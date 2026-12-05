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
];
/** v1.2 扩到 7 个。QUOTA_EXHAUSTED 与 JOB_NOT_FOUND 的定稿文案待组长补。 */
export const ERROR_CODES = [
    'SEARCH_UNAVAILABLE',
    'QUOTA_EXHAUSTED',
    'RATE_LIMITED',
    'MODEL_TIMEOUT',
    'SCHEMA_INVALID',
    'JOB_NOT_FOUND',
    'UNKNOWN',
];
export const GRADES = ['A', 'B', 'C', '未知'];
export const EVIDENCE_STRENGTHS = ['高', '中', '低', '不足'];
export const CONFIDENCES = ['高', '中', '低'];
/**
 * v1.3：角标由 data_source 三态驱动，不再看 data_mode。
 *  - live_official_search → 实时检索，不显示角标
 *  - cached_snapshot      → 离线快照，内容真实但非实时，必须显示「快照数据」
 *  - builtin_mock         → 内置示例，显示「示例数据」
 *
 * cached_snapshot 是必须做出来的一态：额度耗尽时后端读离线快照，
 * 不给角标就等于把快照当实时结果演示。
 */
export const DATA_SOURCES = ['live_official_search', 'cached_snapshot', 'builtin_mock'];
/** 五维权重，前端硬编码；后端只给 1—5 分级。 */
export const SCORE_WEIGHTS = {
    demand_signal: 0.3,
    product_fit: 0.25,
    competition_entry: 0.2,
    feasibility: 0.15,
    evidence_sufficiency: 0.1,
};
/** evidence_strength → evidence_sufficiency 的绑定取值（变更说明第三节）。 */
export const SUFFICIENCY_BY_STRENGTH = {
    不足: 1,
    低: 2,
    中: 3,
    高: 5,
};
export const MARKET_SCOPES = ['local', 'foreign', 'unknown'];
export const SOURCE_ORIGINS = ['search', 'manual'];
