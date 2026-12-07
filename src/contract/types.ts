/**
 * GoScout 分析结果契约 v1.2 —— 前端类型定义
 * 对应 src/fixtures/goscout_result.schema.json（sha256 84235859814d…）
 *
 * 枚举值一律照抄 schema，不翻译、不简写。改契约先等组长发新版本号。
 */

export const STAGES = [
  'product_parsed',
  'markets_selected',
  'searching',
  'evidence_ready',
  'compared',
  'done',
  'failed',
] as const;
export type Stage = (typeof STAGES)[number];

/** v1.2 扩到 7 个。QUOTA_EXHAUSTED 与 JOB_NOT_FOUND 的定稿文案待组长补。 */
export const ERROR_CODES = [
  'SEARCH_UNAVAILABLE',
  'QUOTA_EXHAUSTED',
  'RATE_LIMITED',
  'MODEL_TIMEOUT',
  'SCHEMA_INVALID',
  'JOB_NOT_FOUND',
  'UNKNOWN',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const GRADES = ['A', 'B', 'C', '未知'] as const;
export type Grade = (typeof GRADES)[number];

export const EVIDENCE_STRENGTHS = ['高', '中', '低', '不足'] as const;
export type EvidenceStrength = (typeof EVIDENCE_STRENGTHS)[number];

export const CONFIDENCES = ['高', '中', '低'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/**
 * v1.3：角标由 data_source 三态驱动，不再看 data_mode。
 *  - live_official_search → 实时检索，不显示角标
 *  - cached_snapshot      → 离线快照，内容真实但非实时，必须显示「快照数据」
 *  - builtin_mock         → 内置示例，显示「示例数据」
 *
 * cached_snapshot 是必须做出来的一态：额度耗尽时后端读离线快照，
 * 不给角标就等于把快照当实时结果演示。
 */
export const DATA_SOURCES = ['live_official_search', 'cached_snapshot', 'builtin_mock'] as const;
export type DataSourceKind = (typeof DATA_SOURCES)[number];

/** v1.2 及以前的二态字段。v1.3 仍保留兼容，但不再用于角标判断。 */
export type DataMode = 'real' | 'mock';

/**
 * 校验通过后由前端派生的角标三态。
 * 隐含规则：data_source 为 undefined（v1.2 及更早的响应）时，
 * 按 data_mode 回退——mock 视作 builtin_mock，real 视作 live_official_search。
 * 宁可多显示一个角标，不可少显示。
 */
export type BadgeState =
  | { kind: 'none' }
  | { kind: 'snapshot'; collectedAt: string }
  | { kind: 'mock' };


/** 五维权重，前端硬编码；后端只给 1—5 分级。 */
export const SCORE_WEIGHTS = {
  demand_signal: 0.3,
  product_fit: 0.25,
  competition_entry: 0.2,
  feasibility: 0.15,
  evidence_sufficiency: 0.1,
} as const;
export type ScoreDimension = keyof typeof SCORE_WEIGHTS;

/** evidence_strength → evidence_sufficiency 的绑定取值（变更说明第三节）。 */
export const SUFFICIENCY_BY_STRENGTH: Record<EvidenceStrength, number> = {
  不足: 1,
  低: 2,
  中: 3,
  高: 5,
};

export interface Status {
  stage: Stage;
  step: number;
  total_steps: number;
  detail?: string;
  ok: boolean;
  error_code?: ErrorCode | null;
  message?: string;
  retryable?: boolean;
}

export interface Product {
  name: string;
  description: string;
  price?: string;
  category?: string;
  considered_markets?: string[];
  missing_info?: string[];
}

export interface Evidence {
  title: string;
  url: string;
  site?: string;
  snippet: string;
  /** 来源自身发布日期；拿不到为空字符串。空值走「日期未知」。 */
  date?: string;
  grade: Grade;
  supports?: string;
  /**
   * 模型基于来源原文生成的详细解读：这条来源讲了什么、为什么支撑该结论、
   * 在其等级/归属下该怎么看。仅用于点击卡片后的详情浮窗，不改变事实与评分。
   * 缺失时浮窗退化为展示 snippet，不编造。
   */
  detail?: string;
  /** 索引时间，非发布日期。只允许折叠区展示。 */
  indexed_at?: string;
  authority_level?: number;
  /** v1.3 新增：来源归属国。local=目标国本地站点；foreign=他国站点；unknown=聚合站/通用站。 */
  market_scope?: MarketScope;
  publisher?: string;
  /** v1.3 新增（必填）：来源是检索得到还是人工补证。 */
  source_origin?: SourceOrigin;
}

export const MARKET_SCOPES = ['local', 'foreign', 'unknown'] as const;
export type MarketScope = (typeof MARKET_SCOPES)[number];

export const SOURCE_ORIGINS = ['search', 'manual'] as const;
export type SourceOrigin = (typeof SOURCE_ORIGINS)[number];

/** v1.3 新增：覆盖度面板。local_sources=0 时必须显式提示，不得暗示为本国调研结果。 */
export interface EvidenceCoverage {
  evidence_total: number;
  valid_sources: number;
  grade_a: number;
  grade_ab: number;
  local_sources: number;
  foreign_sources: number;
  unknown_scope: number;
  has_facts: boolean;
  coverage_note?: string;
}

/** v1.1 破坏性变更：facts 由 string[] 改为对象数组。 */
export interface Fact {
  text: string;
  evidence_index: number[];
}

export interface ScoreBreakdown extends Record<ScoreDimension, number> {}

export interface Market {
  country: string;
  country_zh?: string;
  score: number;
  score_label?: string;
  score_breakdown: ScoreBreakdown;
  tie_break_tenths?: number;
  score_unknown?: ScoreDimension[];
  score_evidence?: Partial<Record<ScoreDimension, { evidence_index: number[]; reason: string }>>;
  selection_reason?: string;
  demand_signals?: string[];
  competition?: string;
  product_fit?: string;
  entry_risks?: string[];
  evidence_strength: EvidenceStrength;
  evidence_rule?: 'scored_coverage' | 'scored_coverage_v2';
  insufficient_evidence: boolean;
  evidence: Evidence[];
  /** v1.3 新增（必填）：覆盖度面板数据。 */
  evidence_coverage?: EvidenceCoverage;
  facts: Fact[];
  inferences: string[];
  unknowns: string[];
}

export interface Recommendation {
  country: string;
  reason: string;
  confidence: Confidence;
  decision?: 'clear' | 'near_tie' | 'insufficient';
  selection_mode?: 'explicit' | 'automatic' | 'default';
  not_recommended?: { country?: string; reason?: string }[];
}

export interface ActionStep {
  day: number;
  task: string;
  output: string;
  cost_hint?: string;
}

export interface LocalizedCopy {
  language?: string;
  title?: string;
  selling_points?: string[];
}

export interface GoScoutResult {
  /** v1.3 必填，角标的唯一依据。 */
  data_source: DataSourceKind;
  /** cached_snapshot 时必填，角标要展示采集日期。 */
  snapshot_collected_at?: string;
  /** builtin_mock 时必填，示例数据出处与版本，用于演示后追溯。 */
  mock_source?: string;
  /** 兼容字段，仅旧逻辑使用；角标一律看 data_source。 */
  data_mode: DataMode;
  generated_at: string;
  job_id?: string;
  status: Status;
  product: Product;
  markets: Market[];
  recommendation: Recommendation;
  action_plan: ActionStep[];
  localized_copy?: LocalizedCopy;
  disclaimer?: string;
}

/* ------------------------------ 诊断与产出 ------------------------------ */

export type DiagnosticCode =
  // 阻塞级
  | 'NOT_AN_OBJECT'
  | 'MISSING_REQUIRED'
  | 'WRONG_TYPE'
  | 'BAD_ENUM'
  | 'OUT_OF_RANGE'
  | 'TERMINAL_MARKETS_EMPTY'
  | 'TERMINAL_MARKETS_OVERFLOW'
  | 'TERMINAL_PLAN_TOO_SHORT'
  | 'TERMINAL_PLAN_TOO_LONG'
  | 'STATUS_CONTRADICTION'
  // 告警级（可降级渲染）
  | 'EVIDENCE_INDEX_OUT_OF_RANGE'
  | 'EVIDENCE_INDEX_EMPTY'
  | 'INSUFFICIENT_FLAG_MISMATCH'
  | 'STRENGTH_RULE_MISMATCH'
  | 'SUFFICIENCY_BINDING_MISMATCH'
  | 'SCORE_MISMATCH'
  | 'UNKNOWN_ERROR_CODE'
  | 'UNKNOWN_FIELD'
  | 'DATE_LOOKS_LIKE_INDEXED_AT'
  | 'GRADE_FALLBACK'
  | 'MISSING_DATA_SOURCE'
  | 'SNAPSHOT_DATE_MISSING'
  | 'MOCK_SOURCE_MISSING'
  | 'SOURCE_MODE_CONFLICT'
  // v1.3 新增
  | 'FACT_GRADE_NOT_ALLOWED'
  | 'MANUAL_NOT_LOCAL'
  | 'COVERAGE_MISMATCH'
  | 'COVERAGE_LOCAL_ZERO';

export interface Diagnostic {
  code: DiagnosticCode;
  path: string;
  message: string;
}

/** 单条事实的渲染视图：越界下标已剔除，text 永远可渲染。 */
export interface FactView {
  text: string;
  /** 合法下标，指向同 market 的 evidence。可能为空数组，此时只渲染 text。 */
  evidenceIndex: number[];
  /** 原始下标里被剔除掉的部分，仅用于调试展示。 */
  droppedIndex: number[];
}

export interface MarketView extends Omit<Market, 'facts'> {
  facts: FactView[];
  /** 有效来源数 n：url/title 非空且 grade ∈ {A,B,C}。 */
  validEvidenceCount: number;
  /** 最终是否展示「资料不足」提示：后端布尔值 OR 前端兜底。 */
  showInsufficientHint: boolean;
}

export interface ReportView extends Omit<GoScoutResult, 'markets'> {
  markets: MarketView[];
  /** 由 data_source 派生的角标状态，页面直接据此渲染。 */
  badge: BadgeState;
}

export type ValidationOutcome =
  /** 阻塞：按文案包显示「结果格式异常，已拦截以避免显示错误内容。」 */
  | { kind: 'invalid'; errorCode: 'SCHEMA_INVALID'; errors: Diagnostic[]; warnings: Diagnostic[] }
  /** 进行中：只渲染 B 页面进度，markets/action_plan 允许为空。 */
  | { kind: 'progress'; status: Status; product: Product; raw: GoScoutResult; badge: BadgeState; warnings: Diagnostic[] }
  /** 失败：按 error_code 走错误态。 */
  | { kind: 'failed'; status: Status; errorCode: ErrorCode; raw: GoScoutResult; badge: BadgeState; warnings: Diagnostic[] }
  /** 终态且通过断言：唯一允许渲染 C/D 页面的分支。 */
  | { kind: 'report'; data: ReportView; warnings: Diagnostic[] };
