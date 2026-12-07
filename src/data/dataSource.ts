/**
 * 数据源抽象 —— 页面只认这个接口，不认 fetch、不认定时器。
 *
 * 12/4 下午切真实接口时只替换实现，页面代码零改动。
 *
 * 契约 v1.2 的进度通道是轮询：POST /api/analyze 创建任务拿 job_id，
 * 再轮询 GET /api/analyze/{job_id}。进度一律来自后端 status.step / status.stage，
 * 前端不得用定时器递增伪造（执行方案两处明确要求，组长每天收工亲自验收）。
 */

import { validateResult } from '../contract/validateResult.js';
import type { ValidationOutcome } from '../contract/types.js';

export interface AnalyzeInput {
  name: string;
  description: string;
  price?: string;
  considered_markets?: string[];
  auto_markets?: boolean;
  /** 快速模式：跳过 AI 检索规划与竞品二轮检索，省调用量但证据更少。 */
  quick_mode?: boolean;
  /**
   * 识图得到、表单装不下的补充信息（材质/规格/认证/场景等）。
   * 由后端分析模型作为辅助参考，优先级低于上面的表单字段；
   * 不作为检索证据、不参与评分、不进结果 JSON。
   */
  image_supplement?: string[];
}

/** 一次订阅推送的快照。页面只读 outcome.kind 分流。 */
export interface Snapshot {
  jobId: string;
  outcome: ValidationOutcome;
  /** 第几次轮询，调试用。 */
  poll: number;
  /** 本次快照是否为终止态（report / failed / invalid），终止后不再推送。 */
  settled: boolean;
  /** AI 追加的检索角度（来自后端 X-AI-Queries 响应头），用于研究中页面展示。 */
  aiQueries?: string[];
}

export type SnapshotHandler = (snapshot: Snapshot) => void;

/** 取消订阅。调用后不再收到推送，并停止底层轮询。 */
export type Unsubscribe = () => void;

export interface DataSource {
  readonly kind: 'mock' | 'real';
  start(input: AnalyzeInput): Promise<string>;
  subscribe(jobId: string, onSnapshot: SnapshotHandler): Unsubscribe;
  /** 降级示例模式：错误态点「查看示例报告」时取同一份 mock，不伪装成真实结果。 */
  loadSample(): Promise<ValidationOutcome>;
}

const SETTLED_KINDS = new Set(['report', 'failed', 'invalid']);

export const isSettled = (outcome: ValidationOutcome): boolean => SETTLED_KINDS.has(outcome.kind);

/* ------------------------------ mockSource ------------------------------ */

export interface MockFixtures {
  /** goscout_mock_result.json */
  result: unknown;
  /** goscout_mock_states.json */
  states: Record<string, unknown>;
}

export interface MockSourceOptions {
  /** 每次推送间隔（ms）。开发桩用，真实链路由后端事件驱动。 */
  stepDelay?: number;
  /** 强制走某个失败样例，用于开发错误态：传 mock_states 里的键名。 */
  scenario?: 'success' | 'failed_search_unavailable' | 'failed_rate_limited' | 'failed_job_not_found' | 'failed_quota_exhausted';
  /** 注入 setTimeout，便于测试里立刻推进。 */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

/**
 * 开发桩：按 stage 枚举顺序依次 emit，最后给终态。
 *
 * 这是本地开发用的替身，不是"伪造进度"——真实链路走 realSource，
 * 进度完全来自后端 status。mock 数据的 data_mode 恒为 mock，
 * 页面会持久显示「示例数据」角标，不会被误认为真实检索结果。
 */
export function createMockSource(fixtures: MockFixtures, options: MockSourceOptions = {}): DataSource {
  const {
    stepDelay = 700,
    scenario = 'success',
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  } = options;

  let seq = 0;
  const inputs = new Map<string, AnalyzeInput>();

  /** 用 in_progress_step3 当模板，逐步改写 stage/step，模拟后端推进。 */
  function progressFrames(): unknown[] {
    const template = fixtures.states.in_progress_step3;
    if (!template) return [];
    const stages: [string, number][] = [
      ['product_parsed', 1],
      ['markets_selected', 2],
      ['searching', 3],
      ['evidence_ready', 4],
      ['compared', 5],
    ];
    return stages.map(([stage, step]) => {
      const frame = JSON.parse(JSON.stringify(template)) as Record<string, any>;
      frame.status.stage = stage;
      frame.status.step = step;
      if (stage !== 'searching') frame.status.detail = '';
      return frame;
    });
  }

  return {
    kind: 'mock',

    async start(input) {
      seq += 1;
      const jobId = `mock-job-${String(seq).padStart(4, '0')}`;
      inputs.set(jobId, input);
      return jobId;
    },

    subscribe(jobId, onSnapshot) {
      const frames: unknown[] =
        scenario === 'success'
          ? [...progressFrames(), fixtures.result]
          : [...progressFrames().slice(0, 3), fixtures.states[scenario]].filter(Boolean);

      let index = 0;
      let stopped = false;
      let handle: unknown;

      const push = () => {
        if (stopped || index >= frames.length) return;
        const raw = frames[index];
        index += 1;
        const outcome = validateResult(raw);
        const settled = isSettled(outcome);
        onSnapshot({ jobId, outcome, poll: index, settled });
        if (!settled && !stopped) handle = schedule(push, stepDelay);
      };

      handle = schedule(push, 0);

      return () => {
        stopped = true;
        if (handle !== undefined) cancel(handle);
      };
    },

    async loadSample() {
      return validateResult(fixtures.result);
    },
  };
}

/* ------------------------------ realSource ------------------------------ */

export interface RealSourceOptions {
  baseUrl?: string;
  /** 轮询间隔（ms）。 */
  interval?: number;
  /** 最多轮询多少次后判超时，默认 150 次 ≈ 5 分钟。 */
  maxPolls?: number;
  fetchImpl?: typeof fetch;
  /** 平台网关的附加查询串（sharecode），每个 API 请求都要带。 */
  query?: string;
  /** 降级示例模式的数据，复用同一份 mock，使角标仍显示为示例数据。 */
  sampleFixture?: unknown;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

/**
 * 真实数据源。12/4 下午接后端时只需确认 baseUrl 与两个端点路径。
 *
 * 失败处理口径：
 *  - HTTP 非 2xx 或响应不是 JSON → 合成一个 failed 快照，error_code 按状态码映射，
 *    绝不把网络错误原文抛给页面（status.message 不得暴露内部堆栈）。
 *  - 轮询超过 maxPolls → MODEL_TIMEOUT。
 *  - 响应结构不合契约 → validateResult 返回 invalid，页面显示格式异常提示。
 */
export function createRealSource(options: RealSourceOptions = {}): DataSource {
  const {
    baseUrl = '/api',
    interval = 2000,
    maxPolls = 150,
    fetchImpl = fetch,
    query = '',
    sampleFixture,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  } = options;

  const suffix = query && !query.startsWith('?') ? `?${query}` : query;
  const apiUrl = (path: string): string => `${baseUrl}${path}${suffix}`;

  const synthesizeFailure = (code: string, message: string, step = 1): unknown => ({
    // v1.3：data_source 必填。合成的失败响应一律标 live_official_search，
    // 因为失败时不存在快照或示例数据可展示。
    data_source: 'live_official_search',
    data_mode: 'real',
    generated_at: new Date().toISOString(),
    status: {
      stage: 'failed',
      step,
      total_steps: 6,
      detail: '',
      ok: false,
      error_code: code,
      message,
      retryable: code !== 'JOB_NOT_FOUND' && code !== 'QUOTA_EXHAUSTED',
    },
    product: { name: '', description: '' },
    markets: [],
    recommendation: { country: '', reason: '', confidence: '低' },
    action_plan: [],
  });

  const mapHttpStatus = (httpStatus: number): string => {
    if (httpStatus === 404) return 'JOB_NOT_FOUND';
    if (httpStatus === 429) return 'RATE_LIMITED';
    if (httpStatus === 402 || httpStatus === 403) return 'QUOTA_EXHAUSTED';
    if (httpStatus === 504 || httpStatus === 408) return 'MODEL_TIMEOUT';
    if (httpStatus >= 500) return 'SEARCH_UNAVAILABLE';
    return 'UNKNOWN';
  };

  return {
    kind: 'real',

    async start(input) {
      const res = await fetchImpl(apiUrl('/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`START_FAILED_${res.status}`);
      const body = (await res.json()) as { job_id?: string };
      if (!body.job_id) throw new Error('START_FAILED_NO_JOB_ID');
      return body.job_id;
    },

    subscribe(jobId, onSnapshot) {
      let stopped = false;
      let poll = 0;
      let handle: unknown;
      /** AI 检索词只在首帧下发，这里缓存住供后续快照复用。 */
      let aiFromHeader: string[] | undefined;

      const emit = (raw: unknown, aiQueries?: string[]) => {
        const outcome = validateResult(raw);
        const settled = isSettled(outcome);
        onSnapshot({ jobId, outcome, poll, settled, aiQueries });
        return settled;
      };

      /** 从响应头解析 AI 检索词；解析失败返回 undefined，不影响主流程。 */
      const readAiQueries = (res: Response): string[] | undefined => {
        try {
          const raw = res.headers.get('X-AI-Queries');
          if (!raw) return undefined;
          const parsed = JSON.parse(decodeURIComponent(raw));
          return Array.isArray(parsed) && parsed.length ? parsed.map(String).slice(0, 5) : undefined;
        } catch {
          return undefined;
        }
      };

      const tick = async () => {
        if (stopped) return;
        poll += 1;

        if (poll > maxPolls) {
          emit(synthesizeFailure('MODEL_TIMEOUT', '分析超时，已中断。可以重试一次。'));
          return;
        }

        let raw: unknown;
        try {
          const res = await fetchImpl(apiUrl(`/analyze/${encodeURIComponent(jobId)}`), {
            headers: { Accept: 'application/json' },
          });
          if (!res.ok) {
            emit(synthesizeFailure(mapHttpStatus(res.status), ''));
            return;
          }
          aiFromHeader = readAiQueries(res) ?? aiFromHeader;
          raw = await res.json();
        } catch {
          // 网络抖动不立刻判死，继续轮询，直到 maxPolls 兜底
          if (!stopped) handle = schedule(() => void tick(), interval);
          return;
        }

        if (emit(raw, aiFromHeader)) return;
        if (!stopped) handle = schedule(() => void tick(), interval);
      };

      handle = schedule(() => void tick(), 0);

      return () => {
        stopped = true;
        if (handle !== undefined) cancel(handle);
      };
    },

    async loadSample() {
      if (sampleFixture === undefined) {
        return validateResult(null);
      }
      return validateResult(sampleFixture);
    },
  };
}
