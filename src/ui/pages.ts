import { lookupMarketName } from '../contract/marketNames.js';
/**
 * A 首页 / B 研究中 / D 行动计划 —— 三个页面壳，纯函数返回 HTML 字符串。
 *
 * 与 C 报告页同一套约定：不依赖 DOM、外部文本一律 esc()、文案全部取自 copy 包。
 * 页面之间不共享状态，由 store.ts 的 state 决定渲染哪一个。
 *
 * 硬约束：
 *  - 首页表单为空时不得可提交（disabled + 校验提示）
 *  - 研究中页进度必须由 status.step 驱动，不得用定时器伪造
 *  - 失败态必须给出可执行动作，不能只显示错误码
 *  - 行动计划页与报告页共用同一份 action_plan，不重算
 */

import type {
  ActionStep,
  ErrorCode,
  GoScoutResult,
  LocalizedCopy,
  Product,
  Status,
} from '../contract/types.js';
import {
  ERROR_ACTION_LABELS,
  ERROR_COPY,
  GLOBAL,
  HOME,
  HOME_TRUST,
  INPUT_MAX_LENGTH,
  RESEARCHING,
  STAGE_ORDER,
  STAGE_TITLES,
} from '../copy/index.js';
import { esc } from './report.js';
import { animForStage, renderMascot } from './mascot.js';

/* ------------------------------ A 首页 ------------------------------ */

/** 首页输入方式：form=先填表，image=先传图；两种入口最终提交同一份表单数据。 */
export interface HomeState {
  product: Partial<Product> & { auto_markets?: boolean; quick_mode?: boolean };
  errors: { field: keyof typeof HOME.fields; message: string }[];
  submitting?: boolean;
}

export function validateHome(p: Partial<Product>): { field: string; message: string }[] {
  const errs: { field: string; message: string }[] = [];
  const invalidMarket = p.considered_markets?.find(value => !lookupMarketName(value));
  if (invalidMarket) errs.push({ field: 'consideredMarkets', message: '无法识别市场「' + invalidMarket + '」，请输入国家或地区名称，也可从右侧箭头选择。' });
  if (!p.name || !p.name.trim()) errs.push({ field: 'name', message: HOME.validation.nameEmpty });
  if (!p.description || !p.description.trim())
    errs.push({ field: 'description', message: HOME.validation.descriptionEmpty });
  if ((p.name?.length ?? 0) > INPUT_MAX_LENGTH)
    errs.push({ field: 'name', message: HOME.validation.tooLong });
  if ((p.description?.length ?? 0) > INPUT_MAX_LENGTH)
    errs.push({ field: 'description', message: HOME.validation.tooLong });
  return errs;
}

/**
 * 首屏三条读数。全部是产品自身可验证的设计事实，不是效果指标：
 * 六个阶段来自 STAGE_ORDER，证据分级来自 GRADE_LEGEND，分区来自三区设计。
 * 没有一条读作效果承诺，也不含任何市场数字。
 * 数值 + 短语 + 一句说明：数值负责被记住，短语负责被读懂。
 */
const HOME_STATS = [
  { value: '06', title: '个阶段', label: '理解产品 → 检索 → 分级 → 比较 → 计划' },
  { value: 'A/B/C', title: '三级证据', label: '事实只认 A/B，C 级只进「AI 推断」' },
  { value: '3 区', title: '分开写', label: '事实 / 推断 / 待验证，灰度打印仍可辨' },
] as const;

export function renderHome(state: HomeState = { product: {}, errors: [] }): string {
  const p = state.product;
  const errOf = (f: string) => state.errors.find((e) => e.field === f)?.message;
  const field = (
    key: 'name' | 'description' | 'price' | 'image' | 'consideredMarkets' | 'quickMode',
    input: string,
    extraClass = '',
    no = '',
  ) => {
    const conf = HOME.fields[key];
    const err = errOf(key);
    return `
      <div class="field ${extraClass}${err ? ' field--err' : ''}">
        <label for="f-${key}"${no ? ` data-no="${no}"` : ''}>${esc(conf.label)}</label>
        ${input}
        ${'note' in conf && conf.note ? `<p class="field__note">${esc(conf.note)}</p>` : ''}
        ${err ? `<p class="field__err" data-error="${esc(key)}">${esc(err)}</p>` : ''}
      </div>`;
  };

  const disabled = state.submitting ? ' disabled' : '';
  const marketOptions = ['美国', '德国', '日本', '英国', '法国', '加拿大', '澳大利亚', '新加坡'];
  const englishNames = ['United States', 'Germany', 'Japan', 'United Kingdom', 'France', 'Canada', 'Australia', 'Singapore'];
  const chosen = (p.considered_markets ?? []).map(name => marketOptions[englishNames.indexOf(name)] ?? name);
  const marketSelects = [0, 1, 2].map(i => `<div class="market-combo">
    <input id="f-consideredMarkets${i || ''}" name="consideredMarkets" type="text"
      aria-label="候选市场 ${i + 1}" placeholder="输入市场 ${i + 1}" value="${esc(chosen[i] ?? '')}" maxlength="80" />
    <label class="market-combo__arrow">
      <span aria-hidden="true">▾</span>
      <select data-market-picker aria-label="选择第 ${i + 1} 个常用市场">
        <option value="">选常用市场</option>
        ${marketOptions.map(country => `<option value="${country}">${country}</option>`).join('')}
      </select>
    </label>
  </div>`).join('');
  const trust = HOME_TRUST.map((t) => `<span>${esc(t)}</span>`).join('');
  const stats = HOME_STATS.map(
    (s) =>
      `<li><b>${esc(s.value)}</b><em>${esc(s.title)}</em><span>${esc(s.label)}</span></li>`,
  ).join('');

  return `
    <main class="home">
      <header class="home__head">
        <div class="night-grid" aria-hidden="true"></div>
        <div class="home__head-inner">
          <div class="home__head-row">
            <div class="home__head-text">
              <div class="home__brand"><span class="home__pulse" aria-hidden="true"></span>AI × 出海 · 市场侦察</div>
              <h1>${esc(GLOBAL.productName)}</h1>
              <p class="home__lead">${esc(GLOBAL.valueProp)}</p>
              <p class="home__sub">${esc(GLOBAL.subtitle)}</p>
            </div>
            <div class="home__buddy" aria-hidden="true">
              <div class="radar home__radar">${renderMascot('greet', { size: 'sm' })}</div>
              <span class="home__buddy-tag">你的出海侦察搭档</span>
            </div>
          </div>
          <ul class="home__stats">${stats}</ul>
        </div>
      </header>

      <div class="home__body">
        <form class="home__form" data-form="product" novalidate>
          <div class="home__grid">
            ${field(
              'name',
              `<input id="f-name" name="name" type="text" maxlength="${INPUT_MAX_LENGTH}"
                value="${esc(p.name ?? '')}" placeholder="${esc(HOME.fields.name.placeholder)}" />`,
              'field--full',
              '01',
            )}
            ${field(
              'description',
              `<textarea id="f-description" name="description" rows="3" maxlength="${INPUT_MAX_LENGTH}"
                placeholder="${esc(HOME.fields.description.placeholder)}">${esc(p.description ?? '')}</textarea>`,
              'field--full',
              '02',
            )}
            ${field(
              'price',
              `<input id="f-price" name="price" type="text" value="${esc(p.price ?? '')}"
                placeholder="${esc(HOME.fields.price.placeholder)}" />`,
              '',
              '03',
            )}
            ${field(
              'consideredMarkets',
              `<div class="market-options">${marketSelects}</div>
              <label class="market-auto"><input type="checkbox" name="auto_markets"${p.auto_markets ? ' checked' : ''}> 按产品补选市场</label>
              <p class="field__note">可输入国家或地区，例如巴西、United Arab Emirates，也可点箭头选择常用市场。最多 3 个，留空时默认比较美国、德国、日本。</p>`,
              '',
              '04',
            )}
            ${field(
              'quickMode',
              `<label class="quick-mode">
                <input type="checkbox" name="quick_mode" id="quick-mode-box"${p.quick_mode ? ' checked' : ''}>
                <span class="quick-mode__title">${esc(HOME.quickMode.label)}</span>
              </label>
              <p class="field__note">${esc(HOME.quickMode.note)}</p>
              <p class="quick-mode__warn">${esc(HOME.quickMode.warning)}</p>`,
              'field--full',
              '',
            )}
            <div class="field field--full field--upload" data-upload-zone>
              <label for="f-image" class="upload__label">可选：上传图片辅助分析（最多 3 张）</label>
              <div class="upload__pick-row">
                <label class="upload__pick" for="f-image">
                  <span class="upload__pick-icon" aria-hidden="true"></span>
                  选择图片
                </label>
                <span class="upload__filename" data-upload-filename>未选择文件</span>
                <input id="f-image" name="image" type="file" class="upload__native" multiple
                  accept="image/jpeg,image/png,image/webp,image/gif" data-action="pick-image" />
              </div>
              <p class="field__note">${esc(HOME.fields.image.note)}</p>
              <div class="upload__status" data-upload-status aria-live="polite"></div>
              <div class="upload__preview" data-upload-preview hidden>
                <img alt="产品图预览" data-preview-img hidden />
                <div class="upload__result" data-upload-result></div>
              </div>
            </div>
          </div>

          <div class="home__actions">
            <button type="submit" data-action="submit"${disabled}>${esc(HOME.submit)}</button>
            <button type="button" class="btn--ghost" data-action="fill-example">${esc(HOME.fillExample)}</button>
            <span class="hint">${esc(HOME.formHint)}</span>
          </div>
        </form>

        <div class="home__trust">${trust}</div>

        <section class="home__cases">
          <p class="home__live-link"><span>想亲手试一次真实检索？<a href="live-search.html">打开现场检索（调知乎全网搜索，结果实时返回）</a></span>
            <span class="home__live-sub">也可以先看<a href="preview/api-evidence.html" target="_blank" rel="noopener noreferrer">离线调用记录</a></span>
          </p>
        </section>
      </div>
    </main>`;
}

/* ------------------------------ B 研究中 ------------------------------ */

/**
 * 研究中页拆成「壳」与「动态区」两部分。
 *
 * 为什么拆：mount 每收到一步 status 就整块重写 innerHTML，节点被销毁重建，
 * 挂在它上面的 CSS 动画（雷达扫描）会从第 0 帧重新开始 —— 表现就是每步重置一次。
 * 把雷达放进只创建一次的壳里，后续只增量替换动态区，动画就连续了。
 *
 * renderResearching 仍然返回完整页（预览与单测依赖它），
 * 增量更新走 renderResearchingBody + renderResearchingMascot。
 */

/** 阶段归一：failed 是分支不是节点，按 searching 的姿态渲染。 */
function normalizeStage(status: Status): Exclude<Status['stage'], 'failed'> {
  return (status.stage === 'failed' ? 'searching' : status.stage) as Exclude<Status['stage'], 'failed'>;
}

/** 六段进度条 + 步数说明 + 阶段列表 + 当前检索词。全部由 status 驱动，无定时器。 */
export function renderResearchingBody(status: Status, detail = '', aiQueries?: string[]): string {
  const stage = normalizeStage(status);
  const step = Math.max(1, Math.min(status.total_steps || STAGE_ORDER.length, status.step || 1));
  const total = status.total_steps || STAGE_ORDER.length;
  const doneIdx = STAGE_ORDER.indexOf(stage);

  const nodes = STAGE_ORDER.map((s, i) => {
    const state = i < doneIdx ? 'done' : i === doneIdx ? 'active' : 'todo';
    return `<li class="stage stage--${state}" data-stage="${esc(s)}" data-state="${state}">
      <span class="stage__dot" aria-hidden="true"></span>
      <span class="stage__title">${esc(STAGE_TITLES[s])}</span>
      <span class="stage__no" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
    </li>`;
  }).join('');

  /**
   * 六段式进度：段数固定按阶段数，填充按 status.step。
   * 仍是同一份数据驱动的进度，不引入任何定时器伪造。
   */
  const segs = STAGE_ORDER.map((s, i) => {
    const filled = i < step;
    const cls = filled ? (i === step - 1 ? 'rs__seg--active' : 'rs__seg--done') : '';
    return `<span class="rs__seg ${cls}" data-seg="${esc(s)}" aria-hidden="true"></span>`;
  }).join('');

  const queryLine = detail.trim()
    ? `<p class="rs__query" data-query="true"><span>${esc(RESEARCHING.currentQuery(detail))}</span></p>`
    : '';

  /**
   * AI 搜索策略区块（1207 新增）：
   * 把后端为这个产品专门设计的检索角度展示出来，让评委看见「AI 按产品特性定制检索方向」，
   * 而不是套一个对所有产品都一样的固定模板。没有 AI 检索词时整块不渲染。
   */
  const aiBlock = Array.isArray(aiQueries) && aiQueries.length
    ? `<section class="rs__ai" data-ai-queries="true">
        <p class="rs__ai-head"><span class="rs__ai-tag">AI 策略</span>为这个产品追加了 ${aiQueries.length} 个检索角度</p>
        <ul class="rs__ai-list">${aiQueries.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
      </section>`
    : '';

  return `<div class="rs__bar" role="progressbar" aria-valuenow="${step}"
             aria-valuemin="1" aria-valuemax="${total}">${segs}</div>
        <p class="rs__meta">第 ${step} / ${total} 步 · ${esc(STAGE_TITLES[stage])}</p>

        <ol class="rs__stages">${nodes}</ol>
        ${queryLine}
        ${aiBlock}`;
}

/** 只换吉祥物，不动雷达。stage 决定它的动作。 */
export function renderResearchingMascot(status: Status): string {
  return renderMascot(animForStage(status.stage), { size: 'sm' });
}

/**
 * 研究中页的壳：夜间网格 + 标题 + 雷达（只创建一次，动画不中断）+ 动态区。
 * 吉祥物挂在雷达内部，但单独包一层 [data-rs-mascot]：
 * 换吉祥物时只替换这一层的 innerHTML，雷达节点本身不销毁，扫描动画不会重来。
 */
export function renderResearching(status: Status, detail = '', aiQueries?: string[]): string {
  const stage = normalizeStage(status);
  return `
    <main class="rs" data-rs="true">
      <div class="night-grid" aria-hidden="true"></div>
      <div class="rs__inner">
        <div class="rs__head-row">
          <div>
            <p class="rs__eyebrow">Live recon · 实时检索中</p>
            <h1 class="rs__title">正在侦察</h1>
            <p class="muted">${esc(RESEARCHING.waitingHint)}</p>
          </div>
          <div class="rs__buddy" aria-hidden="true">
            <div class="radar"><span data-rs-mascot="true">${renderMascot(animForStage(stage), { size: 'sm' })}</span></div>
          </div>
        </div>
        <div data-rs-body="true">${renderResearchingBody(status, detail, aiQueries)}</div>
      </div>
    </main>`;
}

/* ------------------------------ 失败态 ------------------------------ */

export function renderFailed(status: Status, code: ErrorCode | null): string {
  const key = (code ?? 'UNKNOWN') as ErrorCode;
  const copy = ERROR_COPY[key] ?? ERROR_COPY.UNKNOWN;
  const actions = copy.actions.length ? copy.actions : (['restart'] as const);
  const buttons = actions
    .map(
      (a) =>
        `<button type="button" data-action="error-${esc(a)}" data-error-action="${esc(a)}">${esc(ERROR_ACTION_LABELS[a])}</button>`,
    )
    .join('');
  // 文案包未定稿的码回落后端 message，但必须保留出口，不能只显示错误码。
  const msg = copy.confirmed ? copy.message : status.message || copy.message;

  return `
    <main class="failed" data-error-code="${esc(key)}">
      <div class="failed__buddy" aria-hidden="true">
        ${renderMascot('sleepy', { size: 'sm' })}
      </div>
      <h1 class="failed__title">没能完成这次侦察</h1>
      <p class="failed__msg">${esc(msg)}</p>
      <p class="failed__code">错误码 ${esc(key)}</p>
      <div class="failed__actions">${buttons}</div>
    </main>`;
}

/* ------------------------------ D 行动计划页 ------------------------------ */

export function renderPlanPage(view: {
  product: { name: string };
  action_plan: ActionStep[];
  localized_copy?: LocalizedCopy;
}): string {
  const steps = [...view.action_plan].sort((a, b) => a.day - b.day);
  const rows = steps
    .map(
      (s) => `
      <li class="step" data-day="${s.day}">
        <span class="step__day">第 ${s.day} 天</span>
        <span class="step__task">${esc(s.task)}</span>
        <span class="step__output">产出：${esc(s.output)}</span>
        ${s.cost_hint ? `<span class="step__cost">成本：${esc(s.cost_hint)}</span>` : ''}
      </li>`,
    )
    .join('');

  const copy = view.localized_copy;
  return `
    <main class="planpage">
      <header>
        <h1>7 天行动计划</h1>
        <p class="muted">${esc(view.product.name)}</p>
      </header>
      <ol class="steps">${rows}</ol>
      ${
        copy
          ? `<section class="localized">
               <h4>目标市场文案参考</h4>
               <p><span class="label">语言：</span>${esc(copy.language)}</p>
               <p><span class="label">标题：</span>${esc(copy.title)}</p>
               <p class="label">卖点：</p>
               <ul>${(copy.selling_points ?? []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
             </section>`
          : ''
      }
      <div class="plan__actions">
        <button type="button" data-action="copy-plan">复制计划</button>
      </div>
    </main>`;
}

/* ------------------------------ 分流 ------------------------------ */

/** 由 store 的 ValidationOutcome 决定渲染哪个页面。 */
export function renderPage(
  outcome:
    | { kind: 'progress'; status: Status }
    | { kind: 'failed'; status: Status; errorCode: ErrorCode }
    | { kind: 'report'; data: { product: Product; action_plan: ActionStep[]; localized_copy?: LocalizedCopy } },
  detail = '',
): string {
  if (outcome.kind === 'progress') return renderResearching(outcome.status, detail);
  if (outcome.kind === 'failed') return renderFailed(outcome.status, outcome.errorCode);
  return renderPlanPage(outcome.data);
}

export type { GoScoutResult };
