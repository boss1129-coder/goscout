/**
 * 挂载层 —— 把 store 的状态接到 DOM 上，并用事件委托处理全部交互。
 *
 * 为什么用事件委托而不是逐元素 addEventListener：
 * 每次状态变化都整块重写 innerHTML，绑在元素上的监听器会随之失效。
 * 委托绑在容器上，只注册一次，重渲染后仍然生效。
 *
 * 职责边界：
 *  - 本文件只做「状态 → HTML」和「用户动作 → store 方法」的接线
 *  - 不做校验（validateHome）、不做渲染（pages.ts / report.ts）、不碰契约
 *  - 不在这里判断角标：store.badge 已由契约层算好
 */

import type { ReportView, Status } from '../contract/types.js';
import { ACTION_PLAN, COVERAGE, GLOBAL } from '../copy/index.js';
import { esc, renderReport } from '../ui/report.js';
import { renderFailed, renderHome, renderResearching, validateHome } from '../ui/pages.js';
import { CSS } from '../ui/css.js';
import type { AnalyzeInput } from '../data/dataSource.js';
import type { AppState, ProgressState, Store } from '../data/store.js';

/* ------------------------------ DOM 抽象 ------------------------------ */

/**
 * 只依赖这几个能力，方便在 Node 下用替身测试，不引 jsdom。
 */
export interface MountHost {
  /** 页面容器，innerHTML 会被整块替换。 */
  root: { innerHTML: string };
  /** 事件委托注册，只调用一次。 */
  on(type: 'click' | 'submit', handler: (ev: HostEvent) => void): void;
  /** 注入样式，可选。 */
  injectStyle?(css: string): void;
  /** 复制到剪贴板，失败返回 false。 */
  copy?(text: string): Promise<boolean>;
  /** 读取当前表单的全部字段值。 */
  readForm?(): Partial<AnalyzeInput> & { consideredMarkets?: string };
  /** 一次性提示，用于「已复制到剪贴板」。 */
  toast?(text: string): void;
  /** 渲染后把焦点放回第一个出错的输入框。 */
  focusField?(name: string): void;
  scrollToTop?(): void;
  /** 局部回填一段 HTML，用于现场重查结果，避免整页重渲染。Node 替身可不实现。 */
  writePanel?(selector: string, html: string): void;
  /** 给后端请求补上网关参数（如 sharecode）；Node 替身可不实现。 */
  apiUrl?(path: string): string;
}

export interface HostEvent {
  /** 触发元素上的 data-action 值，沿 DOM 向上查找。 */
  action?: string;
  /** 触发元素上的 data-* 集合，用于给动作带参数（市场下标、国家名）。可选。 */
  dataset?: Record<string, string | undefined>;
  /** 阻止默认行为，表单提交必须调用。 */
  preventDefault(): void;
}

/* ------------------------------ 本地表单态 ------------------------------ */

/**
 * 表单内容是「尚未提交」的 UI 态，不属于分析结果，所以不进 store。
 * 校验错误同理：它由一次提交动作产生，刷新即弃。
 */
interface FormState {
  product: Partial<AnalyzeInput>;
  errors: { field: string; message: string }[];
}

/**
 * store 的 ProgressState 是派生态（totalSteps / percent），
 * pages.ts 的渲染函数要的是契约原型 Status，这里做一次转换。
 */
function toStatus(p: ProgressState | undefined, fallback: Partial<Status> = {}): Status {
  if (!p) {
    return {
      stage: 'product_parsed',
      step: 1,
      total_steps: 6,
      ok: true,
      detail: '',
      ...fallback,
    } as Status;
  }
  return {
    stage: p.stage,
    step: p.step,
    total_steps: p.totalSteps,
    detail: p.detail,
    ok: p.stage !== 'failed',
    ...fallback,
  } as Status;
}

/** 把「美国、德国」这类输入切成数组，兼容中英文逗号与顿号。 */
export function parseMarkets(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 行动计划的纯文本版，供复制按钮使用。 */
export function planToText(view: ReportView): string {
  const lines: string[] = [`${view.product.name} · ${ACTION_PLAN.title}`];
  for (const s of [...view.action_plan].sort((a, b) => a.day - b.day)) {
    const cost = s.cost_hint ? `（${s.cost_hint}）` : '';
    lines.push(`${ACTION_PLAN.dayLabel(s.day)} ${s.task} → ${s.output}${cost}`);
  }
  const copy = view.localized_copy;
  if (copy?.title) {
    lines.push('', `${ACTION_PLAN.localizedTitle}`, copy.title);
    for (const p of copy.selling_points ?? []) lines.push(`· ${p}`);
  }
  lines.push('', view.disclaimer ?? GLOBAL.footerDisclaimer);
  return lines.join('\n');
}

/* ------------------------------ 挂载 ------------------------------ */

export function mount(host: MountHost, store: Store) {
  host.injectStyle?.(CSS);

  let form: FormState = { product: {}, errors: [] };
  /** 最近一次可渲染的报告，复制计划时要用。 */
  let lastReport: ReportView | undefined;

  const render = (state: AppState): void => {
    switch (state.phase) {
      case 'idle':
        host.root.innerHTML = renderHome({
          product: form.product as never,
          errors: form.errors as never,
        });
        if (form.errors.length) host.focusField?.(form.errors[0].field);
        return;

      case 'running': {
        // 还没收到第一帧 status 时给一个起始态，避免空白闪屏。
        const status = toStatus(state.progress);
        host.root.innerHTML = renderResearching(status, state.progress?.detail ?? '');
        return;
      }

      case 'done':
        if (!state.report) {
          // 理论上不会走到：phase=done 必有 report。兜底回首页而不是白屏。
          host.root.innerHTML = renderHome({ product: form.product as never, errors: [] });
          return;
        }
        lastReport = state.report;
        host.root.innerHTML = renderReport(state.report);
        host.scrollToTop?.();
        return;

      case 'failed': {
        const status = toStatus(state.progress, {
          stage: 'failed',
          ok: false,
          message: state.error?.backendMessage ?? '',
        });
        host.root.innerHTML = renderFailed(status, state.error?.code ?? 'UNKNOWN');
        return;
      }
    }
  };

  const submit = (): void => {
    const raw = host.readForm?.() ?? {};
    const product: Partial<AnalyzeInput> = {
      name: (raw.name ?? '').trim(),
      description: (raw.description ?? '').trim(),
      price: (raw.price ?? '').trim() || undefined,
      considered_markets: parseMarkets(raw.consideredMarkets),
    };
    const errors = validateHome(product as never);
    form = { product, errors };
    if (errors.length) {
      render(store.getState());
      return;
    }
    // 校验通过即启动，不再要求二次确认：验收要求「从填完到启动只允许 1 次操作」。
    void store.start(product as AnalyzeInput);
  };

  const fillExample = (): void => {
    form = {
      product: {
        name: '便携式咖啡器具',
        description: '旅行便携、无需插电、手压萃取',
        price: '199 CNY',
        considered_markets: [],
      },
      errors: [],
    };
    render(store.getState());
  };

  const copyPlan = async (): Promise<void> => {
    if (!lastReport || !host.copy) return;
    const ok = await host.copy(planToText(lastReport));
    host.toast?.(ok ? ACTION_PLAN.copied : '复制失败，请手动选择文本');
  };

  /**
   * 重新生成本地化文案：调用后端 /api/copy（知乎直答模型）。
   * 静态示例模式下没有后端，给出明确提示而不是静默失败。
   */
  const regenerateCopy = async (): Promise<void> => {
    if (!lastReport) return;
    if (typeof document === 'undefined' || !document.body.dataset.source?.startsWith('real')) {
      host.toast?.('当前为示例模式，接入后端后可重新生成文案');
      return;
    }
    const market = lastReport.markets.find((m) => m.country === lastReport!.recommendation.country);
    host.toast?.('正在按目标市场重新生成…');
    try {
      const res = await fetch(host.apiUrl?.('/api/copy') ?? '/api/copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: lastReport.product.name,
          description: lastReport.product.description,
          market_zh: market?.country_zh ?? lastReport.recommendation.country,
        }),
      });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const copy = (await res.json()) as { language?: string; title?: string; selling_points?: string[] };
      if (!copy.title) throw new Error('EMPTY');
      lastReport = { ...lastReport, localized_copy: copy as never };
      render(store.getState());
      host.toast?.('文案已更新');
    } catch {
      host.toast?.('重新生成失败，请稍后重试');
    }
  };

  /* ------------------------------ 现场重查本地来源 ------------------------------ */

  interface ProbeItem {
    title?: string;
    url?: string;
    site?: string;
    snippet?: string;
    grade?: string;
    scope?: string;
  }
  interface ProbePayload {
    ok?: boolean;
    count?: number;
    scanned?: number;
    queries?: string[];
    items?: ProbeItem[];
    note?: string;
  }

  /** 检索结果里的 URL 属不可信输入：只放行 http/https，杜绝 javascript: / data:。 */
  const safeHref = (u: string): string => (/^https?:\/\//i.test(u) ? esc(u) : '#');

  /** 同一市场同时只跑一次，避免连点重复消耗检索额度。 */
  const probeBusy = new Set<string>();

  const probeHtml = (body: ProbePayload): string => {
    const items = (body.items ?? []).filter((x) => x.url && x.title);
    if (!items.length) return `<p class="probe__state">${esc(COVERAGE.probeEmpty)}</p>`;
    const qn = (body.queries ?? []).length;
    const rows = items
      .map((x) => {
        const tag = x.scope === 'local' ? `<span class="probe__tag">${esc(COVERAGE.probeScopeTag)}</span>` : '';
        const snip = x.snippet ? ` · ${esc(x.snippet.slice(0, 90))}` : '';
        return `<li class="probe__item">
          <a href="${safeHref(String(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>${tag}
          <span class="probe__site">${esc(x.site ?? '')} · ${esc(x.grade ?? '')} 级${snip}</span>
        </li>`;
      })
      .join('');
    return `<p class="probe__ok">${esc(COVERAGE.probeDone(items.length))}</p>
      <p class="probe__meta">${esc(COVERAGE.probeQueryCount(qn))}　候选 ${esc(body.scanned ?? items.length)} 条${body.note ? ' · ' + esc(body.note) : ''}</p>
      <ul class="probe__list">${rows}</ul>`;
  };

  /**
   * 只做一次轻量定向检索，不调用模型、不改写已生成的报告。
   * 结果局部回填到该市场覆盖度面板的 slot，页面其余部分保持不动。
   */
  const localRecheck = async (ev: HostEvent): Promise<void> => {
    const idx = String(ev.dataset?.idx ?? '');
    const country = String(ev.dataset?.country ?? '');
    if (!idx || !country || !lastReport) return;
    if (typeof document === 'undefined' || !document.body.dataset.source?.startsWith('real')) {
      host.toast?.(COVERAGE.probeSampleMode);
      return;
    }
    if (probeBusy.has(idx)) return;
    probeBusy.add(idx);

    const slot = `.cov__probe-slot[data-probe-slot="${idx}"]`;
    host.writePanel?.(slot, `<p class="probe__state">${esc(COVERAGE.probeRunning)}</p>`);
    try {
      const res = await fetch(host.apiUrl?.('/api/local-probe') ?? '/api/local-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country,
          name: lastReport.product.name,
          description: lastReport.product.description,
          price: lastReport.product.price ?? '',
        }),
      });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const body = (await res.json()) as ProbePayload;
      if (!body.ok) throw new Error('PROBE_FAILED');
      host.writePanel?.(slot, probeHtml(body));
    } catch {
      host.writePanel?.(slot, `<p class="probe__state">${esc(COVERAGE.probeFailed)}</p>`);
    } finally {
      probeBusy.delete(idx);
    }
  };

  const dispatch = (ev: HostEvent): void => {
    const action = ev.action;
    if (!action) return;
    switch (action) {
      case 'submit':
        ev.preventDefault();
        submit();
        return;
      case 'fill-example':
        fillExample();
        return;
      case 'copy-plan':
        void copyPlan();
        return;
      case 'error-retry':
        void store.retry();
        return;
      case 'error-viewSample':
        void store.viewSample();
        return;
      case 'error-restart':
        form = { product: {}, errors: [] };
        lastReport = undefined;
        store.reset();
        return;
      case 'regenerate':
        void regenerateCopy();
        return;
      case 'local-recheck':
        void localRecheck(ev);
        return;
      default:
        return;
    }
  };

  host.on('click', (ev) => dispatch(ev));
  host.on('submit', (ev) => {
    ev.preventDefault();
    submit();
  });

  const unsubscribe = store.subscribe(render);

  return {
    /** 供测试与调试读取当前表单态。 */
    getForm: () => form,
    dispose: () => unsubscribe(),
  };
}
