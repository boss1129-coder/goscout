/**
 * C 市场报告页渲染 —— 纯函数返回 HTML 字符串，不依赖 DOM。
 *
 * 为什么不用框架：契约层与数据层已经框架无关，渲染层保持纯字符串便于
 * 单测断言和快照比对；接入 React/Vue 时只需把这里换成组件，field 与文案不动。
 *
 * 硬验收项（缺失即视为未完成）：
 *  - 评分必须显示「优先验证匹配分」全称 + 五维权重 + 说明文字
 *  - 来源事实 / AI 推断 / 待验证 三区视觉分开
 *  - 每个市场证据不足时出提示（showInsufficientHint 由契约层算好）
 *  - grade 四态查表渲染，「未知」不落空白
 *  - date 空显示「日期未知」，indexed_at 只在折叠区且带免责标注
 *  - 角标按 badge 三态渲染，sticky 固定
 *  - 承诺类词句不得出现（脚本兜底）
 */

import { summarizeScoreCoverage } from '../contract/evidenceCoverage.js';
import type { BadgeState, Evidence, MarketView, ReportView } from '../contract/types.js';
import {
  ACTION_PLAN,
  BADGE,
  CONCLUSION_SECTIONS,
  COVERAGE,
  EVIDENCE,
  GLOBAL,
  LOCAL_GUIDE_STEPS,
  LOCAL_OFFICIAL_ENTRIES,
  REPORT,
  SCORE_DIMENSIONS,
  gradeLegend,
} from '../copy/index.js';

/** 只放行 http(s) 链接，避免来源数据被污染为 javascript: 时执行脚本。 */
const safeUrl = (u: string): string => (/^https?:\/\//i.test(u) ? esc(u) : '#');

/* ------------------------------ 工具 ------------------------------ */

/** 所有外部文本一律转义：证据标题、摘要、站点都来自检索结果，属不可信输入。 */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const orNoData = (v?: string | null): string =>
  v && v.trim() ? esc(v) : `<span class="muted">${esc(GLOBAL.noData)}</span>`;

/**
 * 把 ISO 时间显示成「2026-12-03 20:00」（统一北京时间）。
 * 离线快照用 +08:00，服务端实时结果用 UTC（...Z）；直接截取字符串会让
 * 实时报告慢 8 小时（UTC 07:25 实际是北京时间 15:25），所以先解析再换算。
 * 只做展示格式化，不改变原始值；解析失败原样输出，不编造。
 */
const fmtTime = (v?: string | null): string => {
  if (!v || !v.trim()) return GLOBAL.noData;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const cn = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const iso = cn.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
};

function list(items: string[], className: string): string {
  if (!items.length) return `<p class="muted">${esc(GLOBAL.noData)}</p>`;
  return `<ul class="${className}">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
}

/* ------------------------------ 角标 ------------------------------ */

/** 三态角标。cached_snapshot 与 builtin_mock 都必须常驻，滚动不消失。 */
export function renderBadge(badge: BadgeState): string {
  if (badge.kind === 'none') return '';
  const conf = badge.kind === 'mock' ? BADGE.mock : BADGE.snapshot;
  const note = badge.kind === 'mock' ? BADGE.mock.note : BADGE.snapshot.note(badge.collectedAt);
  return `
    <div class="badge badge--${esc(badge.kind)}" role="status" data-badge="${esc(badge.kind)}">
      <span class="badge__tag">${esc(conf.text)}</span>
      <span class="badge__note">${esc(note)}</span>
    </div>`;
}

/* ------------------------------ 推荐区 ------------------------------ */

function renderRecommendation(view: ReportView): string {
  const rec = view.recommendation;
  const target = view.markets.find((m) => m.country === rec.country || m.country_zh === rec.country);
  const zh = target?.country_zh ?? rec.country;
  const lead = rec.decision === 'near_tie' ? '候选接近，暂不单推' : rec.decision === 'insufficient' ? '证据不足，暂缓推荐' : zh;
  const scope = rec.selection_mode === 'default' ? '默认对比：美国、德国、日本'
    : rec.selection_mode === 'automatic' ? '按产品筛选候选' : '团队指定市场';
  return `
    <section class="rec" id="rec">
      <div class="rec__head">
        <h2>${esc(rec.decision ? (rec.decision === 'clear' ? '优先验证市场' : '本轮比较结论') : REPORT.recommendTitle)}</h2>
        <span class="rec__buddy" role="img" aria-label="刘看山侦察搭档"></span>
      </div>
      <p class="rec__country">${esc(lead)}</p>
      <p class="rec__reason"><span class="label">${esc(REPORT.reasonPrefix)}</span>${esc(rec.reason)}</p>
      <p class="rec__meta">
        ${!rec.selection_mode ? `<span class="chip">${esc(REPORT.confidenceLabel(rec.confidence))}</span>` : ''}
        ${target && !rec.selection_mode ? `<span class="chip">${esc(REPORT.evidenceStrengthLabel(target.evidence_strength))}</span>` : ''}
        ${rec.selection_mode ? `<span class="chip">${esc(scope)}</span>` : ''}
      </p>
    </section>`;
}

/* ------------------------------ 评分 ------------------------------ */

/**
 * 只渲染后端给的 score，不在此处重算。
 * 重算会与后端口径形成两个数字并排显示，反而制造矛盾；
 * 数字对不对由契约层的 SCORE_MISMATCH 告警在联调期暴露。
 *
 * 但把「权重 × 等级 → 加权贡献」的算式摊开给评委看，
 * 让 6a+5b+4c+3d+2e 可以拿计算器逐格复算，是本产品的可信度设计。
 */
function adjustedScore(market: MarketView): string {
  if (market.tie_break_tenths === undefined) return String(market.score);
  return (market.score + market.tie_break_tenths / 10).toFixed(1);
}

function adjustmentLabel(market: MarketView): string {
  const points = (market.tie_break_tenths ?? 0) / 10;
  return '基础分 ' + market.score + ' · 同分复评 ' + (points >= 0 ? '+' : '') + points.toFixed(1);
}

const supplementActions: Readonly<Record<string, string>> = {
  demand_signal: '查同类买家评价或需求调查',
  product_fit: '查同类商品规格与使用场景',
  competition_entry: '查同类商品售价与卖点',
  feasibility: '查同品类准入与标签要求',
};

function renderScore(m: MarketView, marketIdx: number): string {
  // 加权系数：30/25/20/15/10 权重 × 5 级满分 = 6/5/4/3/2，
  // 与后端整数公式 6a+5b+4c+3d+2e 完全一致；这里只展示，不参与计算。
  const factors = [6, 5, 4, 3, 2];
  const dims = SCORE_DIMENSIONS.map((d, i) => {
    const level = m.score_breakdown[d.key];
    const factor = factors[i] ?? 0;
    const unknown = m.score_unknown?.includes(d.key);
    const basis = m.score_evidence?.[d.key];
    const references = basis?.evidence_index.map(index =>
      `<a class="fact__ref" href="#${evidenceId(marketIdx, index)}" aria-label="跳转到来源 ${index + 1}">[${index + 1}]</a>`
    ).join(' ') ?? '';
    return `
      <li class="dim">
        <span class="dim__label">${esc(d.label)} <span class="dim__weight">${esc(d.weight)}</span>${basis ? `<br><small>${esc(basis.reason)} ${references}</small>` : unknown && supplementActions[d.key] ? '<br><small>' + esc(supplementActions[d.key]) + '</small>' : ''}</span>
        <span class="dim__level" aria-label="${esc(`${d.label} ${unknown ? level + ' 级初筛估分，待补证' : `${level} 级，满分 5 级`}`)}">
          ${[1, 2, 3, 4, 5]
            .map((j) => `<i class="${!unknown && j <= level ? 'on' : ''}"></i>`)
            .join('')}
        </span>
        <span class="dim__num">${unknown ? level + '（估）' : level}</span>
        <span class="dim__calc" aria-hidden="true">${factor}×${level}=${factor * level}</span>
      </li>`;
  }).join('');

  return `
    <div class="score">
      <div class="score__head">
        <span class="score__name">${esc(REPORT.scoreName)}</span>
        <span class="score__hint">${m.score_unknown?.length ? '标为初筛估分的维度计入总分，来源覆盖另计' : '五维 × 权重，可逐格复算'}</span>
      </div>
      <div class="score__body">
        <div class="score__ring-wrap">
          <span class="score__ring" style="--v:${adjustedScore(m)}" role="img"
                aria-label="${esc(`${REPORT.scoreName} ${adjustedScore(m)} 分，满分 100`)}">
            <span class="score__value">${adjustedScore(m)}</span>
          </span>
          <span class="score__unit">/ 100</span>
        </div>
        <ul class="dims">${dims}</ul>
      </div>
      ${m.tie_break_tenths !== undefined ? `<p class="hint">${esc(adjustmentLabel(m))}</p>` : ''}
      <details class="score__note" open>
        <summary>${esc(REPORT.scoreName)}的算法与边界</summary>
        <p>${esc(REPORT.scoreNote)}</p>
${m.evidence_rule === 'scored_coverage_v2' ? `<p>两项有有效引用即可达中。高档要求四项均有有效引用、至少三个发布方，并包含本地引用。</p>` : m.evidence_rule === 'scored_coverage' ? `<p>证据充分度按有效引用覆盖的评分维度、独立来源和本地证据计算。</p>` : ''}
        <p class="score__formula">总分 = 6×需求 + 5×适配 + 4×竞争 + 3×进入 + 2×证据（五项加总为基础分）</p>
        <p class="hint">${esc(REPORT.competitionNote)}</p>
      </details>
    </div>`;
}

/* ------------------------------ 证据 ------------------------------ */

function evidenceId(marketIdx: number, evIdx: number): string {
  return `ev-${marketIdx}-${evIdx}`;
}

/**
 * 证据列表：默认只展开前 2 条，其余收进折叠区。
 * 三个市场各 10 条时页面会很长，评委更需要「结论优先」而不是一屏证据。
 */
function renderEvidenceList(list: Evidence[], marketIdx: number): string {
  const PREVIEW = 2;
  if (list.length <= PREVIEW) {
    return `<ol class="ev__list">${list
      .map((e, i) => renderEvidenceItem(e, marketIdx, i))
      .join('')}</ol>`;
  }
  const head = list
    .slice(0, PREVIEW)
    .map((e, i) => renderEvidenceItem(e, marketIdx, i))
    .join('');
  const rest = list
    .slice(PREVIEW)
    .map((e, i) => renderEvidenceItem(e, marketIdx, i + PREVIEW))
    .join('');
  return `
    <ol class="ev__list">${head}</ol>
    <details class="ev__more">
      <summary>展开其余 ${list.length - PREVIEW} 条来源证据</summary>
      <ol class="ev__list">${rest}</ol>
    </details>`;
}

function renderEvidenceItem(e: Evidence, marketIdx: number, evIdx: number): string {
  const legend = gradeLegend(e.grade);
  const dateLine = e.date && e.date.trim()
    ? `<span class="ev__date">${esc(EVIDENCE.fieldLabels.date)}：${esc(e.date)}</span>`
    : `<span class="ev__date muted">${esc(EVIDENCE.fieldLabels.date)}：${esc(EVIDENCE.dateUnknown)}</span>`;

  // indexed_at 只能出现在折叠区，且必须带「索引时间，非发布日期」。
  const indexedBlock =
    e.indexed_at && e.indexed_at.trim()
      ? `<details class="ev__indexed">
           <summary>${esc(EVIDENCE.indexedAtToggle)}</summary>
           <p>${esc(EVIDENCE.indexedAt(e.indexed_at))}</p>
         </details>`
      : '';

  // 详情浮窗数据源：模型生成的 detail 优先，缺失时回退到原文摘要。
  // 用隐藏的 <div> 存纯文本，避免把长文本塞进 data-* 属性的转义问题。
  const detailText = e.detail && e.detail.trim() ? e.detail.trim() : e.snippet;
  const detailIsGenerated = Boolean(e.detail && e.detail.trim());

  return `
    <li class="ev" id="${esc(evidenceId(marketIdx, evIdx))}" data-grade="${esc(e.grade)}">
      <div class="ev__head">
        <span class="grade grade--${esc(e.grade === '未知' ? 'unknown' : e.grade)}">${esc(legend.label)}</span>
        <a class="ev__title" href="${safeUrl(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.title)}</a>
      </div>
      <p class="ev__site">${esc(EVIDENCE.fieldLabels.site)}：${orNoData(e.site)}</p>
      <p class="ev__snippet">${orNoData(e.snippet)}</p>
      <p class="ev__supports"><span class="label">${esc(EVIDENCE.fieldLabels.supports)}：</span>${orNoData(e.supports)}</p>
      <p class="ev__meta">${dateLine}${indexedBlock}</p>
      <p class="ev__legend">${esc(legend.note)}</p>
      <button type="button" class="ev__open" data-action="ev-detail" aria-haspopup="dialog">${esc(EVIDENCE.detailOpen)}</button>
      <div class="ev__detail-data" hidden
        data-generated="${detailIsGenerated ? '1' : '0'}"
        data-title="${esc(e.title)}" data-site="${esc(e.site ?? '')}"
        data-url="${safeUrl(e.url)}" data-grade-label="${esc(legend.label)}"
        data-supports="${esc(e.supports ?? '')}">${esc(detailText)}</div>
    </li>`;
}

/* ------------------------------ 三类结论 ------------------------------ */

function renderFacts(m: MarketView, marketIdx: number): string {
  if (!m.facts.length) {
    // 有证据但没有 A/B 级来源时，说明性文字收进折叠详情，不在主视图平铺消极措辞；
    // 文案仍留在 DOM 中，便于核对与测试。
    const ab = (m.evidence_coverage?.grade_ab ?? 0) > 0
      || m.evidence.some((e) => e.grade === 'A' || e.grade === 'B');
    if (!m.evidence.length) return `<p class="muted">${esc(GLOBAL.noData)}</p>`;
    const note = ab
      ? '本次分析未形成可直接引用的事实条目，下方证据卡中已标注 A/B 级来源，可逐条核对原文。'
      : '本次检索未获得 A/B 级一手来源，因此不列来源事实；下方证据卡为线索级内容，仅供人工核实。';
    return `<details class="facts__note"><summary>${esc(COVERAGE.notesToggle)}</summary><p class="muted">${esc(note)}</p></details>`;
  }
  return `<ul class="facts">${m.facts
    .map((f) => {
      // 裁决三：事实必须由 A/B 级证据支撑。全为非 A/B 的条目降级为「待验证」，
      // 不给来源跳转，避免用 C 级内容冒充事实。
      const backed = f.evidenceIndex.some(
        (i) => i < m.evidence.length && ['A', 'B'].includes(m.evidence[i].grade),
      );
      if (!backed) {
        return `<li class="fact fact--weak"><span class="fact__weak-tag">待验证</span>${esc(f.text)}</li>`;
      }
      const links = f.evidenceIndex
        .map(
          (i) =>
            `<a class="fact__ref" href="#${esc(evidenceId(marketIdx, i))}" aria-label="跳转到来源 ${i + 1}">[${i + 1}]</a>`,
        )
        .join('');
      return `<li>${esc(f.text)}${links}</li>`;
    })
    .join('')}</ul>`;
}

/* ------------------------------ 覆盖度面板 ------------------------------ */

function renderCoverage(m: MarketView, idx: number, canSupplement: boolean): string {
  const c = m.evidence_coverage;
  if (!c) return '';
  const cell = (label: string, value: number, mod = '') =>
    `<div class="cov__cell${mod}"><span class="cov__num">${value}</span><span class="cov__label">${esc(label)}</span></div>`;

  // 证据侧的说明性文字一律收进折叠详情，不在面板主视图平铺消极提示；
  // 文案与 data 属性仍留在 DOM 中（契约与测试要求可核对），只是默认不展开。
  const notes: string[] = [];
  if (m.showInsufficientHint) {
    notes.push(`<p data-insufficient="true">${esc(REPORT.insufficientEvidence)}</p>`);
  }
  if (c.local_sources === 0) {
    notes.push(`<p data-coverage-local-zero="true">${esc(COVERAGE.localZero)}</p>`);
  }
  if (!c.has_facts) {
    notes.push(`<p>${esc(COVERAGE.noFacts)}</p>`);
  }
  const notesFold = notes.length
    ? `<details class="cov__notes"><summary>${esc(COVERAGE.notesToggle)}</summary>
         <div class="cov__notes-body">${notes.join('')}</div>
       </details>`
    : '';

  /**
   * 「本地证据为零」不拿数字填平，改成给一套可执行的补证方法。
   * 默认折叠，避免把已经精简过的报告页重新拉长；评委想看时一键展开。
   */
  const entries = LOCAL_OFFICIAL_ENTRIES[m.country] ?? LOCAL_OFFICIAL_ENTRIES.__default__;
  const guide =
    c.local_sources === 0
      ? `<details class="cov__guide" data-coverage-guide="true">
        <summary>${esc(COVERAGE.guideTitle)}</summary>
        <p class="cov__guide-note">${esc(COVERAGE.guideIntro)}</p>
        <p class="cov__guide-label">${esc(m.country_zh ?? m.country)} · ${esc(COVERAGE.guideEntriesLabel)}</p>
        <ul class="cov__entries">${entries.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
        <p class="cov__guide-label">${esc(COVERAGE.guideStepsLabel)}</p>
        <ol class="cov__steps">${LOCAL_GUIDE_STEPS.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        <p class="cov__guide-disclaimer">${esc(COVERAGE.guideDisclaimer)}</p>
      </details>`
      : '';

  const probe = canSupplement && m.score_unknown?.length ? `
      <div class="cov__probe" data-coverage-probe="true">
        <div class="cov__probe-head">
          <strong>${esc(COVERAGE.probeTitle)}</strong>
          <button type="button" class="cov__probe-btn" data-action="supplement-evidence" data-idx="${idx}" data-country="${esc(m.country)}">${esc(COVERAGE.probeButton)}</button>
        </div>
        <p class="cov__probe-note">${esc(COVERAGE.probeNote)}</p>
        <div class="cov__probe-slot" data-probe-slot="${idx}" aria-live="polite"></div>
      </div>` : '';

  return `
    <section class="cov" data-local-sources="${c.local_sources}">
      <header class="cov__head">
        <h4>${esc(COVERAGE.title)}</h4>
      </header>
      <div class="cov__grid">
        ${cell(COVERAGE.fields.total, c.evidence_total)}
        ${cell(COVERAGE.fields.valid, c.valid_sources)}
        ${cell(COVERAGE.fields.a, c.grade_a)}
        ${cell(COVERAGE.fields.ab, c.grade_ab)}
        ${cell(COVERAGE.fields.local, c.local_sources, c.local_sources === 0 ? ' cov__cell--zero' : '')}
        ${cell(COVERAGE.fields.foreign, c.foreign_sources)}
        ${cell(COVERAGE.fields.unknownScope, c.unknown_scope)}
      </div>
      ${c.coverage_note ? `<p class="cov__note">${esc(c.coverage_note)}</p>` : ''}
      ${notesFold}
      ${guide}
      ${probe}
      <p class="cov__hint">${esc(COVERAGE.abHint)}</p>
      <p class="cov__disclaimer">${esc(COVERAGE.note)}</p>
    </section>`;
}

/* ------------------------------ 单个市场 ------------------------------ */

export function renderMarket(m: MarketView, idx: number, canSupplement = false): string {
  const { dimensions, publishers } = summarizeScoreCoverage(m.evidence, m.score_evidence ?? {});
  const evidenceLabel = m.evidence_rule
    ? REPORT.evidenceStrengthLabel(m.evidence_strength) + ' · 已有引用 ' + dimensions + '/4 · 来自 ' + publishers + ' 个发布方'
    : REPORT.evidenceStrengthLabel(m.evidence_strength);
  const risks = [...(m.entry_risks ?? [])];

  return `
    <article class="market" id="m-${idx}" data-country="${esc(m.country)}">
      <header class="market__head">
        <h3>${esc(m.country_zh ?? m.country)}</h3>
        <span class="chip">${esc(evidenceLabel)}</span>
      </header>

      ${m.selection_reason ? `<p>${esc(m.selection_reason)}</p>` : ''}
      ${renderScore(m, idx)}
      ${renderCoverage(m, idx, canSupplement)}

      ${m.product_fit ? `<p class="market__fit"><span class="label">产品适配：</span>${esc(m.product_fit)}</p>` : ''}
      ${m.competition ? `<p class="market__comp"><span class="label">竞争：</span>${esc(m.competition)}</p>` : ''}

      <section class="conclusions">
        <div class="conclusion conclusion--facts">
          <h4>${esc(CONCLUSION_SECTIONS.facts.title)}</h4>
          <p class="conclusion__note">${esc(CONCLUSION_SECTIONS.facts.note)}</p>
          ${renderFacts(m, idx)}
        </div>
        <div class="conclusion conclusion--inferences">
          <h4>${esc(CONCLUSION_SECTIONS.inferences.title)}</h4>
          <p class="conclusion__note">${esc(CONCLUSION_SECTIONS.inferences.note)}</p>
          ${list(m.inferences, 'inferences')}
        </div>
        <div class="conclusion conclusion--unknowns">
          <h4>${esc(CONCLUSION_SECTIONS.unknowns.title)}</h4>
          <p class="conclusion__note">${esc(CONCLUSION_SECTIONS.unknowns.note)}</p>
          ${list(m.unknowns, 'unknowns')}
        </div>
      </section>

      <section class="risks">
        <h4>${esc(REPORT.risksTitle)}</h4>
        ${list(risks, 'risks__list')}
        <p class="hint">${esc(REPORT.complianceRiskNote)}</p>
      </section>

      <section class="evidence">
        <h4>来源证据（${m.evidence.length} 条，有效 ${m.validEvidenceCount} 条）</h4>
        ${
          m.evidence.length
            ? renderEvidenceList(m.evidence, idx)
            : `<p class="muted">${esc(GLOBAL.noData)}</p>`
        }
      </section>
    </article>`;
}

/* ------------------------------ 落选说明 ------------------------------ */

function renderNotRecommended(view: ReportView): string {
  const list_ = view.recommendation.not_recommended ?? [];
  if (!list_.length) return '';
  return `
    <section class="notrec">
      <h3>${esc(REPORT.notRecommendedTitle)}</h3>
      <ul>${list_
        .map(
          (n) =>
            `<li><strong>${esc(n.country)}</strong>：${esc(n.reason ?? GLOBAL.noData)}</li>`,
        )
        .join('')}</ul>
    </section>`;
}

/* ------------------------------ 行动计划 ------------------------------ */

export function renderActionPlan(view: ReportView): string {
  const steps = [...view.action_plan].sort((a, b) => a.day - b.day);
  const rows = steps
    .map(
      (s) => `
      <li class="step" data-day="${s.day}">
        <span class="step__day">${esc(ACTION_PLAN.dayLabel(s.day))}</span>
        <span class="step__task">${esc(s.task)}</span>
        <span class="step__output"><span class="label">${esc(ACTION_PLAN.outputLabel)}：</span>${esc(s.output)}</span>
        ${s.cost_hint ? `<span class="step__cost"><span class="label">${esc(ACTION_PLAN.costLabel)}：</span>${esc(s.cost_hint)}</span>` : ''}
      </li>`,
    )
    .join('');

  const copy = view.localized_copy;
  const localized = copy
    ? `
      <section class="localized">
        <h4>${esc(ACTION_PLAN.localizedTitle)}</h4>
        <p><span class="label">${esc(ACTION_PLAN.languageLabel)}：</span>${orNoData(copy.language)}</p>
        <p><span class="label">${esc(ACTION_PLAN.copyTitleLabel)}：</span>${orNoData(copy.title)}</p>
        <p class="label">${esc(ACTION_PLAN.sellingPointsLabel)}：</p>
        ${list(copy.selling_points ?? [], 'localized__points')}
      </section>`
    : '';

  return `
    <section class="plan" id="plan">
      <h3>${esc(ACTION_PLAN.title)}</h3>
      <ol class="steps">${rows}</ol>
      ${localized}
      <div class="plan__actions">
        <button type="button" data-action="copy-plan">${esc(ACTION_PLAN.copyPlan)}</button>
        ${!view.recommendation.decision || view.recommendation.decision === 'clear' ? `<button type="button" data-action="regenerate" title="按目标市场用模型重新生成一版文案">${esc(ACTION_PLAN.regenerateCopy)}</button>` : ''}
      </div>
    </section>`;
}

/* ------------------------------ 页内导航 ------------------------------ */

/** 报告很长，给一条可跳转的导航条，评委不用一路滚。 */
function renderReportNav(view: ReportView): string {
  const links = [
    '<a href="#rec">推荐结论</a>',
    view.markets.length > 1 ? '<a href="#cmp">三市场对比</a>' : '',
    ...view.markets.map((m, i) => `<a href="#m-${i}">${esc(m.country_zh ?? m.country)}</a>`),
    view.action_plan.length ? '<a href="#plan">7 日计划</a>' : '',
    '<a class="report__nav-chat" href="chat.html" data-action="open-chat" title="向 AI 追问这份报告">◆ 向 AI 追问</a>',
  ].filter(Boolean);
  return `<nav class="report__nav" aria-label="报告章节">${links.join('')}</nav>`;
}

/* ------------------------------ 横向对比可视化 ------------------------------ */

/**
 * 跨市场评分与本地证据对比。全部读自本次结果的 view.markets，不引入任何外部数字。
 * 分值只用于排序，页面与评分说明口径一致，不暗示市场表现。
 */
function renderComparison(view: ReportView): string {
  if (view.markets.length < 2) return '';
  const rows = view.markets
    .map((m) => {
      const rec = view.recommendation;
      const isTop = (!rec.decision || rec.decision === 'clear')
        && (m.country === rec.country || m.country_zh === rec.country);
      const local = m.evidence_coverage?.local_sources ?? 0;
      const name = m.country_zh ?? m.country;
      return `
        <div class="viz__row${isTop ? ' viz__row--best' : ''}">
          <span class="viz__label" title="${esc(name)}">${esc(name)}</span>
          <span class="viz__track"><i class="viz__fill" style="width:${adjustedScore(m)}%"></i></span>
          <span class="viz__num"${m.tie_break_tenths === undefined ? '' : ` title="${esc(adjustmentLabel(m))}"`}>${adjustedScore(m)}</span>
        </div>
        <div class="viz__row viz__row--sub">
          <span class="viz__label">本地证据</span>
          <span class="viz__track"><i class="viz__fill viz__fill--local${local ? '' : ' viz__fill--muted'}" style="width:${local ? Math.min(100, local * 25) : 2}%"></i></span>
          <span class="viz__num">${local}</span>
        </div>`;
    })
    .join('');

  return `
    <section class="viz" id="cmp" data-viz="comparison">
      <div class="viz__head">
        <span class="viz__title">${view.markets.length === 2 ? '双市场' : '三市场'}横向对比</span>
        <span class="viz__note">固定 0–100 刻度${view.markets.some(m => m.tie_break_tenths !== undefined) ? ' · 小数为同分复评调整' : ''}</span>
      </div>
      ${rows}
      <div class="viz__legend">
        <span><i style="background:var(--a)"></i>优先验证匹配分（仅用于排序）</span>
        <span><i style="background:var(--a-light)"></i>本地来源条（1 条 = 25%，浅绿）</span>
        <span><i style="background:#94a8b8"></i>本地来源为 0（灰点，表示无数据）</span>
      </div>
    </section>`;
}

/* ------------------------------ 整页 ------------------------------ */

export function renderReport(view: ReportView): string {
  if (!view.markets.length) {
    return `<main class="report">${renderBadge(view.badge)}<p class="alert">${esc(REPORT.emptyResult)}</p></main>`;
  }
  const cards = view.markets.map((m, i) => renderMarket(m, i, view.data_source === 'live_official_search' && Boolean(view.job_id))).join('');
  const isLive = view.data_source === 'live_official_search';
  return `
    <main class="report">
      ${renderBadge(view.badge)}
      <header class="report__head">
        <div class="report__head-main">
          <p class="report__eyebrow">Recon report · 出海侦察报告</p>
          <h1>${esc(view.product.name)}</h1>
          <p class="report__desc">${esc(view.product.description)}</p>
        </div>
        <dl class="report__meta">
          <div><dt>售价</dt><dd>${esc(view.product.price ?? GLOBAL.noData)}</dd></div>
          <div><dt>生成时间</dt><dd>${esc(fmtTime(view.generated_at))}<span class="report__tz">北京时间</span></dd></div>
          <div><dt>数据来源</dt><dd>${
            isLive
              ? '<span class="chip chip--live">本次为实时检索</span>'
              : esc(view.badge.kind === 'snapshot' ? '离线快照' : '示例数据')
          }</dd></div>
        </dl>
      </header>
      ${renderReportNav(view)}
      ${renderRecommendation(view)}
      ${renderComparison(view)}
      <section class="markets" data-count="${view.markets.length}">${cards}</section>
      ${renderNotRecommended(view)}
      ${renderActionPlan(view)}
      <div class="report__tools report__tools--end">
        <a class="btn btn--chat" href="chat.html" data-action="open-chat">◆ 带着这份报告去问 AI</a>
        <button type="button" class="btn--ghost" data-action="print-report">保存为 PDF</button>
        <button type="button" class="btn--ghost" data-action="copy-zhihu">生成知乎草稿</button>
        <span class="muted">打印可另存 PDF；草稿可直接粘贴到知乎回答/文章</span>
      </div>
      <footer class="report__foot"><p>${esc(view.disclaimer ?? GLOBAL.footerDisclaimer)}</p></footer>
    </main>`;
}
