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
  CASE_TEASERS,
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

/* ------------------------------ A 首页 ------------------------------ */

/** 首页输入方式：form=先填表，image=先传图；两种入口最终提交同一份表单数据。 */
export type HomeMode = 'form' | 'image';

export interface HomeState {
  product: Partial<Product>;
  errors: { field: keyof typeof HOME.fields; message: string }[];
  submitting?: boolean;
  /** 首页入口模式，仅影响 UI，不进分析结果 */
  mode?: HomeMode;
}

export function validateHome(p: Partial<Product>): { field: string; message: string }[] {
  const errs: { field: string; message: string }[] = [];
  if (!p.name || !p.name.trim()) errs.push({ field: 'name', message: HOME.validation.nameEmpty });
  if (!p.description || !p.description.trim())
    errs.push({ field: 'description', message: HOME.validation.descriptionEmpty });
  if ((p.name?.length ?? 0) > INPUT_MAX_LENGTH || (p.description?.length ?? 0) > INPUT_MAX_LENGTH)
    errs.push({ field: 'description', message: HOME.validation.tooLong });
  return errs;
}

export function renderHome(state: HomeState = { product: {}, errors: [] }): string {
  const p = state.product;
  const mode: HomeMode = state.mode ?? 'form';
  const errOf = (f: string) => state.errors.find((e) => e.field === f)?.message;
  const field = (
    key: 'name' | 'description' | 'price' | 'image' | 'consideredMarkets',
    input: string,
    extraClass = '',
  ) => {
    const conf = HOME.fields[key];
    const err = errOf(key);
    return `
      <div class="field ${extraClass}${err ? ' field--err' : ''}">
        <label for="f-${key}">${esc(conf.label)}</label>
        ${input}
        ${'note' in conf && conf.note ? `<p class="field__note">${esc(conf.note)}</p>` : ''}
        ${err ? `<p class="field__err" data-error="${esc(key)}">${esc(err)}</p>` : ''}
      </div>`;
  };

  const disabled = state.submitting ? ' disabled' : '';
  const teaserCards = CASE_TEASERS.map(
    (c) => `
      <div class="case-strip__item">
        <p class="case-strip__name">${esc(c.name)}</p>
        <p class="case-strip__meta">${esc(c.note)}</p>
        <div class="case-strip__bar"><i style="width:${c.score}%"></i></div>
        <p class="case-strip__score">${esc(c.top)} · 优先验证匹配分 ${c.score}</p>
      </div>`,
  ).join('');
  const trust = HOME_TRUST.map((t) => `<span>${esc(t)}</span>`).join('');

  return `
    <main class="home">
      <header class="home__head">
        <div class="home__head-row">
          <div class="home__head-text">
            <div class="home__brand">AI × 出海 · 市场侦察</div>
            <h1>${esc(GLOBAL.productName)}</h1>
            <p class="home__lead">${esc(GLOBAL.valueProp)}</p>
            <p class="home__sub">${esc(GLOBAL.subtitle)}</p>
          </div>
          <div class="home__buddy" aria-hidden="true">
            <img src="assets/kanshan-wave.gif" alt="" width="72" height="72" />
            <span>你的出海侦察搭档</span>
          </div>
        </div>
      </header>

      <div class="home__modes" role="tablist" aria-label="输入方式">
        <button type="button" role="tab" data-action="mode-form"
          aria-selected="${mode === 'form'}" class="${mode === 'form' ? 'is-active' : ''}">
          填写表单
        </button>
        <button type="button" role="tab" data-action="mode-image"
          aria-selected="${mode === 'image'}" class="${mode === 'image' ? 'is-active' : ''}">
          上传图片
        </button>
      </div>
      <p class="home__mode-note">${mode === 'image'
        ? '先上传产品宣传图，识别后会自动填入表单；以表单内容为准，可继续修改。'
        : '按文字填写产品信息；末尾可选上传图片辅助补充卖点。'}</p>

      <form class="home__form" data-form="product" novalidate>
        <div class="home__grid">
          ${field(
            'name',
            `<input id="f-name" name="name" type="text" maxlength="${INPUT_MAX_LENGTH}"
              value="${esc(p.name ?? '')}" placeholder="${esc(HOME.fields.name.placeholder)}" />`,
            'field--full',
          )}
          ${field(
            'description',
            `<textarea id="f-description" name="description" rows="3" maxlength="${INPUT_MAX_LENGTH}"
              placeholder="${esc(HOME.fields.description.placeholder)}">${esc(p.description ?? '')}</textarea>`,
            'field--full',
          )}
          ${field(
            'price',
            `<input id="f-price" name="price" type="text" value="${esc(p.price ?? '')}"
              placeholder="${esc(HOME.fields.price.placeholder)}" />`,
          )}
          ${field(
            'consideredMarkets',
            `<input id="f-markets" name="consideredMarkets" type="text"
              value="${esc((p.considered_markets ?? []).join('、'))}"
              placeholder="${esc(HOME.fields.consideredMarkets.placeholder)}" />`,
          )}
          <div class="field field--full field--upload" data-upload-zone>
            <label for="f-image">${mode === 'image'
              ? '上传产品宣传图或详情页截图（必选）'
              : '可选：上传图片辅助识别'}</label>
            <input id="f-image" name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-action="pick-image" />
            <p class="field__note">${esc(HOME.fields.image.note)}</p>
            <div class="upload__status" data-upload-status aria-live="polite"></div>
            <div class="upload__preview" data-upload-preview hidden>
              <img alt="产品图预览" data-preview-img />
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
        <h3>三个已跑通的真实案例（分数取自已验证结果，非新采集数据）</h3>
        <div class="case-strip">${teaserCards}</div>
        <p class="hint">分数仅用于候选市场排序，不代表市场表现；完整证据见<a href="preview/real.html" target="_blank" rel="noopener noreferrer">真实案例报告</a>。</p>
        <p class="home__live-link">想亲手试一次真实检索？<a href="live-search.html">打开现场检索（调知乎全网搜索，结果实时返回）</a>
          <span class="home__live-sub">也可以先看<a href="preview/api-evidence.html" target="_blank" rel="noopener noreferrer">离线调用记录</a></span>
        </p>
      </section>
    </main>`;
}

/* ------------------------------ B 研究中 ------------------------------ */

export function renderResearching(status: Status, detail = ''): string {
  const stage = (status.stage === 'failed' ? 'searching' : status.stage) as Exclude<Status['stage'], 'failed'>;
  const step = Math.max(1, Math.min(status.total_steps || STAGE_ORDER.length, status.step || 1));
  const doneIdx = STAGE_ORDER.indexOf(stage);

  const nodes = STAGE_ORDER.map((s, i) => {
    const state = i < doneIdx ? 'done' : i === doneIdx ? 'active' : 'todo';
    return `<li class="stage stage--${state}" data-stage="${esc(s)}" data-state="${state}">
      <span class="stage__dot" aria-hidden="true"></span>
      <span class="stage__title">${esc(STAGE_TITLES[s])}</span>
    </li>`;
  }).join('');

  const pct = Math.round((step / (status.total_steps || STAGE_ORDER.length)) * 100);
  const queryLine = detail.trim()
    ? `<p class="rs__query" data-query="true">${esc(RESEARCHING.currentQuery(detail))}</p>`
    : '';

  return `
    <main class="rs">
      <div class="rs__head-row">
        <div>
          <h1 class="rs__title">正在侦察</h1>
          <p class="muted">${esc(RESEARCHING.waitingHint)}</p>
        </div>
        <div class="rs__buddy" aria-hidden="true">
          <img src="assets/kanshan-working.gif" alt="" width="64" height="64" />
        </div>
      </div>

      <div class="rs__bar" role="progressbar" aria-valuenow="${step}"
           aria-valuemin="1" aria-valuemax="${status.total_steps || STAGE_ORDER.length}">
        <div class="rs__fill" style="width:${pct}%"></div>
      </div>
      <p class="rs__meta muted">第 ${step} / ${status.total_steps || STAGE_ORDER.length} 步</p>

      <ol class="rs__stages">${nodes}</ol>
      ${queryLine}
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
        <img src="assets/kanshan-sleep.gif" alt="" width="72" height="72" />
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
