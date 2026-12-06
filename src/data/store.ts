/**
 * 全局状态机 idle → running → done | failed
 *
 * 两条硬规则：
 *  1. 角标由 result.data_source 三态决定，不看 data_mode，也不看环境变量：
 *     live_official_search → 无角标 / cached_snapshot → 「快照数据」+ 采集日期 /
 *     builtin_mock → 「示例数据」。cached_snapshot 尤其不能漏，否则等于把
 *     离线快照当实时结果演示（v1.3 验收项）。
 *  2. 只有 outcome.kind === 'report' 才允许渲染 C/D 页面。
 *     进行中态的 recommendation 是占位值（confidence: '低'、country: ''），
 *     一旦提前渲染就会显示一个空推荐，属于把未完成结果当结论展示。
 */

import type {
  BadgeState,
  ErrorCode,
  Product,
  ReportView,
  Stage,
  Status,
  ValidationOutcome,
  Diagnostic,
} from '../contract/types.js';
import { STAGE_ORDER } from '../copy/index.js';
import type { AnalyzeInput, DataSource, Snapshot, Unsubscribe } from './dataSource.js';

export type AppPhase = 'idle' | 'running' | 'done' | 'failed';

export interface ProgressState {
  stage: Stage;
  /** 1—6，直接来自后端，不是前端计时器累加的。 */
  step: number;
  totalSteps: number;
  /** 当前检索关键词；空字符串时隐藏整行。 */
  detail: string;
  /** 进度百分比，供进度条使用。 */
  percent: number;
}

export interface AppState {
  phase: AppPhase;
  /** 角标三态。页面直接渲染，不在组件里重算。 */
  badge: BadgeState;
  jobId?: string;
  input?: AnalyzeInput;
  progress?: ProgressState;
  product?: Product;
  report?: ReportView;
  error?: { code: ErrorCode; backendMessage?: string };
  /** 本次运行累计的告警，收工前可导出给组长。 */
  warnings: Diagnostic[];
  /** 当前展示的是降级示例报告，而非本次检索结果。 */
  isSampleFallback: boolean;
}

export type Listener = (state: AppState) => void;

const initialState = (): AppState => ({
  phase: 'idle',
  badge: { kind: 'none' },
  warnings: [],
  isSampleFallback: false,
});

function toProgress(status: Status): ProgressState {
  const total = status.total_steps || STAGE_ORDER.length;
  const step = Math.min(Math.max(status.step, 1), total);
  return {
    stage: status.stage,
    step,
    totalSteps: total,
    detail: (status.detail ?? '').trim(),
    percent: Math.round((step / total) * 100),
  };
}

export function createStore(source: DataSource) {
  let state = initialState();
  /** 数据源可在首屏渲染后切换（后台探测到真实后端时），不影响已开始的任务。 */
  let currentSource = source;
  const listeners = new Set<Listener>();
  let unsubscribe: Unsubscribe | undefined;

  const emit = () => {
    const snapshot = state;
    listeners.forEach((l) => l(snapshot));
  };

  const patch = (next: Partial<AppState>) => {
    state = { ...state, ...next };
    emit();
  };

  /** 把一次 outcome 落到状态上。导出以便单测直接驱动，不必起轮询。 */
  function applyOutcome(outcome: ValidationOutcome, jobId?: string): void {
    const warnings = [...state.warnings, ...outcome.warnings];

    switch (outcome.kind) {
      case 'progress':
        patch({
          phase: 'running',
          jobId,
          progress: toProgress(outcome.status),
          product: outcome.product,
          badge: outcome.badge,
          warnings,
        });
        return;

      case 'report':
        patch({
          phase: 'done',
          jobId,
          report: outcome.data,
          product: outcome.data.product,
          progress: toProgress(outcome.data.status),
          badge: outcome.data.badge,
          isSampleFallback: false,
          warnings,
        });
        return;

      case 'failed':
        patch({
          phase: 'failed',
          jobId,
          progress: toProgress(outcome.status),
          badge: outcome.badge,
          error: { code: outcome.errorCode, backendMessage: outcome.status.message },
          warnings,
        });
        return;

      case 'invalid':
        // 契约不符：按文案包显示「结果格式异常，已拦截…」，不渲染任何业务内容。
        if (typeof console !== 'undefined') {
          console.warn('[GoScout] 结果未通过契约校验，已拦截', outcome.errors);
        }
        patch({
          phase: 'failed',
          jobId,
          error: { code: 'SCHEMA_INVALID' },
          warnings: [...warnings, ...outcome.errors],
        });
        return;
    }
  }

  /** 订阅某次任务的结果流；settled 后自动退订。 */
  function attach(jobId: string): void {
    unsubscribe = currentSource.subscribe(jobId, (snap: Snapshot) => {
      applyOutcome(snap.outcome, snap.jobId);
      if (snap.settled) {
        unsubscribe?.();
        unsubscribe = undefined;
      }
    });
  }

  return {
    getState: () => state,

    /** 后台探测到真实后端后切源；只影响之后新发起的分析，不中断进行中的任务。 */
    setSource(next: DataSource): void {
      currentSource = next;
    },

    /** 当前数据源类型，供「刷新恢复」等只在真实模式下才做的逻辑判断。 */
    sourceKind(): DataSource['kind'] {
      return currentSource.kind;
    },

    subscribe(listener: Listener): Unsubscribe {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },

    /** A 首页「开始侦察」：一次操作即启动，不需要二次确认。 */
    async start(input: AnalyzeInput): Promise<void> {
      unsubscribe?.();
      state = { ...initialState(), phase: 'running', input };
      emit();

      let jobId: string;
      try {
        jobId = await currentSource.start(input);
      } catch {
        patch({ phase: 'failed', error: { code: 'SEARCH_UNAVAILABLE' } });
        return;
      }

      patch({ jobId });
      attach(jobId);
    },

    /**
     * 恢复一次仍在进行的任务（页面误刷新后用）。
     * 只恢复进度与结果，不重新发起检索，避免重复消耗额度。
     */
    resume(jobId: string, input: AnalyzeInput): void {
      unsubscribe?.();
      state = { ...initialState(), phase: 'running', input, jobId };
      emit();
      attach(jobId);
    },

    /** 错误态「重试」：沿用同一份输入重新发起，不要求用户重填表单。 */
    async retry(): Promise<void> {
      const input = state.input;
      if (!input) return;
      await this.start(input);
    },

    /** 错误态「查看示例报告」：展示降级示例，必须保留示例角标。 */
    async viewSample(): Promise<void> {
      const outcome = await currentSource.loadSample();
      if (outcome.kind !== 'report') {
        patch({ phase: 'failed', error: { code: 'SCHEMA_INVALID' } });
        return;
      }
      patch({
        phase: 'done',
        report: outcome.data,
        product: outcome.data.product,
        badge: outcome.data.badge,
        isSampleFallback: true,
        error: undefined,
        warnings: [...state.warnings, ...outcome.warnings],
      });
    },

    /** 「重新开始」：回首页，清空状态。 */
    reset(): void {
      unsubscribe?.();
      unsubscribe = undefined;
      state = initialState();
      emit();
    },

    /** 单测直接驱动用。 */
    applyOutcome,

    dispose(): void {
      unsubscribe?.();
      unsubscribe = undefined;
      listeners.clear();
    },
  };
}

export type Store = ReturnType<typeof createStore>;
