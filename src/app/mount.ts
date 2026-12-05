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
import { ACTION_PLAN, GLOBAL } from '../copy/index.js';
import { renderReport } from '../ui/report.js';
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
}

export interface HostEvent {
  /** 触发元素上的 data-action 值，沿 DOM 向上查找。 */
  action?: string;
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
    if (!document.body.dataset.source?.startsWith('real')) {
      host.toast?.('当前为示例模式，接入后端后可重新生成文案');
      return;
    }
    const market = lastReport.markets.find((m) => m.country === lastReport!.recommendation.country);
    host.toast?.('正在按目标市场重新生成…');
    try {
      const res = await fetch('/api/copy', {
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

  const dispatch = (action: string | undefined, ev: HostEvent): void => {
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
      default:
        return;
    }
  };

  host.on('click', (ev) => dispatch(ev.action, ev));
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
