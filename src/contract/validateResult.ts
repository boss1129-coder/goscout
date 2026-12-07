import { deriveCoverageStrength } from './evidenceCoverage.js';
/**
 * validateResult() —— GoScout 契约 v1.2 前端校验与归一化
 *
 * 为什么前端还要校一遍：
 *  1. v1.2 把 markets / action_plan 的 minItems 删掉了（只剩 maxItems），
 *     「done 时 5—7 条」只写在 description 里，机器读不到。
 *     一个 stage=done 却带 0 个 market 的响应能通过 JSON Schema 校验。
 *     终态下限只能由本文件兜住。
 *  2. JSON Schema 引用不到兄弟数组长度，facts[].evidence_index 的越界
 *     无法用 schema 表达，必须在代码里查。
 *
 * 分级原则：
 *  - 结构性问题（缺必填、类型错、枚举错、终态下限不满足）→ errors，整单拦掉，
 *    页面按文案包显示「结果格式异常，已拦截以避免显示错误内容。」
 *  - 可降级问题（越界下标、后端判定与规则不符、分数对不上）→ warnings，
 *    照常渲染但剔掉坏数据，并在控制台留痕。宁可少显示一个链接，不要白屏。
 *
 * 不依赖 ajv：契约字段量级很小，手写校验避免给首屏加一个运行时依赖。
 */

import {
  CONFIDENCES,
  DATA_SOURCES,
  ERROR_CODES,
  EVIDENCE_STRENGTHS,
  GRADES,
  MARKET_SCOPES,
  SCORE_WEIGHTS,
  SOURCE_ORIGINS,
  STAGES,
  SUFFICIENCY_BY_STRENGTH,
  type BadgeState,
  type Confidence,
  type Diagnostic,
  type DiagnosticCode,
  type DataMode,
  type DataSourceKind,
  type ErrorCode,
  type Evidence,
  type EvidenceCoverage,
  type EvidenceStrength,
  type Fact,
  type FactView,
  type GoScoutResult,
  type Market,
  type MarketView,
  type ScoreDimension,
  type Stage,
  type ValidationOutcome,
} from './types.js';

/* ------------------------------ 诊断收集器 ------------------------------ */

class Bag {
  readonly errors: Diagnostic[] = [];
  readonly warnings: Diagnostic[] = [];

  err(code: DiagnosticCode, path: string, message: string): void {
    this.errors.push({ code, path, message });
  }
  warn(code: DiagnosticCode, path: string, message: string): void {
    this.warnings.push({ code, path, message });
  }
}

/* ------------------------------ 基础断言 ------------------------------ */

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function requireKeys(bag: Bag, node: Record<string, unknown>, path: string, keys: string[]): boolean {
  let ok = true;
  for (const k of keys) {
    if (!(k in node)) {
      bag.err('MISSING_REQUIRED', `${path}.${k}`, `缺少必填字段 ${k}`);
      ok = false;
    }
  }
  return ok;
}

function readEnum<T extends string>(
  bag: Bag,
  value: unknown,
  allowed: readonly T[],
  path: string,
): T | undefined {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
  bag.err('BAD_ENUM', path, `取值 ${JSON.stringify(value)} 不在允许集合 [${allowed.join(', ')}] 内`);
  return undefined;
}

function readIntInRange(
  bag: Bag,
  value: unknown,
  path: string,
  min: number,
  max: number,
): number | undefined {
  if (!isInt(value)) {
    bag.err('WRONG_TYPE', path, `应为整数，实际为 ${typeof value}`);
    return undefined;
  }
  if (value < min || value > max) {
    bag.err('OUT_OF_RANGE', path, `${value} 超出允许区间 [${min}, ${max}]`);
    return undefined;
  }
  return value;
}

/* ------------------------------ 业务规则 ------------------------------ */

/** 有效来源：url 与 title 非空、grade ∈ {A,B,C}。grade=未知 不计入。 */
export function countValidEvidence(evidence: Evidence[]): { n: number; a: number; k: number } {
  const valid = evidence.filter(
    (e) => isNonEmptyString(e.url) && isNonEmptyString(e.title) && e.grade !== '未知',
  );
  const a = valid.filter((e) => e.grade === 'A').length;
  const k = a + valid.filter((e) => e.grade === 'B').length;
  return { n: valid.length, a, k };
}

/** 变更说明第三节的唯一判定规则，前端只用于交叉校验，不覆盖后端取值。 */
export function deriveStrength(evidence: Evidence[]): EvidenceStrength {
  const { n, a, k } = countValidEvidence(evidence);
  if (n <= 1) return '不足';
  if (n >= 3 && a >= 2) return '高';
  return k >= 1 ? '中' : '低';
}

/** score = 20 × Σ(wᵢ × 分级ᵢ)，分级为 1—5，结果落在 20—100。 */
export function deriveScore(breakdown: Record<ScoreDimension, number>): number {
  let sum = 0;
  for (const [dim, weight] of Object.entries(SCORE_WEIGHTS) as [ScoreDimension, number][]) {
    sum += weight * breakdown[dim];
  }
  return Math.round(sum * 20);
}

/* ------------------------------ 子结构校验 ------------------------------ */

function validateEvidence(bag: Bag, raw: unknown, path: string): Evidence | undefined {
  if (!isObject(raw)) {
    bag.err('WRONG_TYPE', path, '证据项应为对象');
    return undefined;
  }
  if (!requireKeys(bag, raw, path, ['title', 'url', 'snippet', 'grade'])) return undefined;

  const grade = readEnum(bag, raw.grade, GRADES, `${path}.grade`);
  if (!grade) return undefined;
  if (typeof raw.title !== 'string' || typeof raw.url !== 'string' || typeof raw.snippet !== 'string') {
    bag.err('WRONG_TYPE', path, 'title / url / snippet 必须是字符串');
    return undefined;
  }

  const date = typeof raw.date === 'string' ? raw.date : '';
  const indexedAt = typeof raw.indexed_at === 'string' ? raw.indexed_at : undefined;

  // date 只能是发布日期，禁止用 EditTime 填充。两者完全相同时提示人工确认。
  if (isNonEmptyString(date) && indexedAt && date === indexedAt) {
    bag.warn(
      'DATE_LOOKS_LIKE_INDEXED_AT',
      `${path}.date`,
      `date 与 indexed_at 完全相同（${date}），确认未把索引时间当发布日期`,
    );
  }

  return {
    title: raw.title,
    url: raw.url,
    site: typeof raw.site === 'string' ? raw.site : undefined,
    snippet: raw.snippet,
    date,
    grade,
    supports: typeof raw.supports === 'string' ? raw.supports : undefined,
    // 模型生成的详细解读：限长，仅详情浮窗用；缺失不报错。
    detail:
      typeof raw.detail === 'string' && raw.detail.trim() ? raw.detail.trim().slice(0, 600) : undefined,
    indexed_at: indexedAt,
    authority_level: isInt(raw.authority_level) ? raw.authority_level : undefined,
    // v1.3：来源作用域与出处分。漏带会让覆盖度的 local/foreign/unknown 全落 0，
    // 进而与后端给的 evidence_coverage 全面不符。
    // 两者均为 v1.3 可选字段：缺失时不报错，交给覆盖度落 unknown。
    market_scope:
      raw.market_scope === undefined
        ? undefined
        : readEnum(bag, raw.market_scope, MARKET_SCOPES, `${path}.market_scope`),
    ...(typeof raw.publisher === 'string' ? { publisher: raw.publisher } : {}),
    source_origin:
      raw.source_origin === undefined
 ? undefined
 : readEnum(bag, raw.source_origin, SOURCE_ORIGINS, `${path}.source_origin`),
  };
}

/**
 * facts[].evidence_index 越界检查。
 * schema 只能约束元素是 ≥0 的整数，表达不了「< 同级 evidence.length」。
 * 越界、重复、非整数一律剔除，text 照常渲染，绝不因此抛错。
 */
function validateFact(bag: Bag, raw: unknown, path: string, evidenceCount: number): FactView | undefined {
  if (!isObject(raw)) {
    // v1.0 的 string[] 残留：不拦整单，降级成无来源事实并告警，便于联调期发现版本不一致。
    if (typeof raw === 'string') {
      bag.warn('WRONG_TYPE', path, 'facts 仍是字符串（v1.0 格式），已降级为无来源事实');
      return { text: raw, evidenceIndex: [], droppedIndex: [] };
    }
    bag.err('WRONG_TYPE', path, 'facts 项应为 { text, evidence_index } 对象');
    return undefined;
  }
  if (!requireKeys(bag, raw, path, ['text', 'evidence_index'])) return undefined;
  if (typeof raw.text !== 'string') {
    bag.err('WRONG_TYPE', `${path}.text`, 'text 必须是字符串');
    return undefined;
  }
  if (!Array.isArray(raw.evidence_index)) {
    bag.err('WRONG_TYPE', `${path}.evidence_index`, 'evidence_index 必须是数组');
    return undefined;
  }

  const kept: number[] = [];
  const dropped: number[] = [];
  for (const idx of raw.evidence_index) {
    if (!isInt(idx) || idx < 0 || idx >= evidenceCount || kept.includes(idx)) {
      dropped.push(idx as number);
      continue;
    }
    kept.push(idx);
  }

  if (dropped.length > 0) {
    bag.warn(
      'EVIDENCE_INDEX_OUT_OF_RANGE',
      `${path}.evidence_index`,
      `下标 [${dropped.join(', ')}] 非法或越界（evidence 共 ${evidenceCount} 条），已剔除并仅渲染事实文本`,
    );
  }
  if (kept.length === 0) {
    bag.warn(
      'EVIDENCE_INDEX_EMPTY',
      `${path}.evidence_index`,
      '该事实没有任何可用来源下标，将不显示来源跳转',
    );
  }

  return { text: raw.text, evidenceIndex: kept, droppedIndex: dropped };
}

function validateMarket(bag: Bag, raw: unknown, path: string): MarketView | undefined {
  if (!isObject(raw)) {
    bag.err('WRONG_TYPE', path, '市场项应为对象');
    return undefined;
  }
  const required = [
    'country',
    'score',
    'score_breakdown',
    'evidence',
    'insufficient_evidence',
    'facts',
    'inferences',
    'unknowns',
    'evidence_strength',
  ];
  if (!requireKeys(bag, raw, path, required)) return undefined;

  if (!isNonEmptyString(raw.country)) {
    bag.err('WRONG_TYPE', `${path}.country`, 'country 必须是非空字符串');
    return undefined;
  }
  const label = raw.country_zh && isNonEmptyString(raw.country_zh) ? raw.country_zh : raw.country;

  const score = readIntInRange(bag, raw.score, `${path}.score`, 0, 100);
  const strength = readEnum(bag, raw.evidence_strength, EVIDENCE_STRENGTHS, `${path}.evidence_strength`);

  if (typeof raw.insufficient_evidence !== 'boolean') {
    bag.err('WRONG_TYPE', `${path}.insufficient_evidence`, '必须是布尔值');
    return undefined;
  }

  // score_breakdown 五维必须齐、每维 1—5
  if (!isObject(raw.score_breakdown)) {
    bag.err('WRONG_TYPE', `${path}.score_breakdown`, '应为对象');
    return undefined;
  }
  const breakdown = {} as Record<ScoreDimension, number>;
  let breakdownOk = true;
  for (const dim of Object.keys(SCORE_WEIGHTS) as ScoreDimension[]) {
    const v = readIntInRange(bag, raw.score_breakdown[dim], `${path}.score_breakdown.${dim}`, 1, 5);
    if (v === undefined) breakdownOk = false;
    else breakdown[dim] = v;
  }

  if (!Array.isArray(raw.evidence) || !Array.isArray(raw.facts)) {
    bag.err('WRONG_TYPE', path, 'evidence 与 facts 必须是数组');
    return undefined;
  }

  const evidence: Evidence[] = [];
  raw.evidence.forEach((e, i) => {
    const parsed = validateEvidence(bag, e, `${path}.evidence[${i}]`);
    if (parsed) evidence.push(parsed);
  });

  const facts: FactView[] = [];
  raw.facts.forEach((f, i) => {
    const parsed = validateFact(bag, f, `${path}.facts[${i}]`, evidence.length);
    if (parsed) facts.push(parsed);
  });

  if (score === undefined || !strength || !breakdownOk) return undefined;

  const { n } = countValidEvidence(evidence);

  // 三项强绑定交叉校验。后端是权威，不一致只告警，照常渲染后端取值。
  const dimensions = Object.keys(SCORE_WEIGHTS) as ScoreDimension[];
  const scoreUnknown = Array.isArray(raw.score_unknown)
    ? dimensions.filter(dim => (raw.score_unknown as unknown[]).includes(dim))
    : undefined;
  const scoreEvidence: NonNullable<MarketView['score_evidence']> = {};
  const rawBasis = raw.score_evidence;
  if (isObject(rawBasis)) {
    for (const dim of dimensions) {
      const basis = rawBasis[dim];
      if (!isObject(basis) || typeof basis.reason !== 'string' || !Array.isArray(basis.evidence_index)) continue;
      const indexes = basis.evidence_index.filter((index): index is number =>
        typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < evidence.length);
      if (indexes.length) scoreEvidence[dim] = { evidence_index: indexes, reason: basis.reason };
    }
  }
  const evidenceRule = raw.evidence_rule;
  const newEvidenceRule = evidenceRule === 'scored_coverage' || evidenceRule === 'scored_coverage_v2';
  const expectedStrength = newEvidenceRule ? deriveCoverageStrength(evidence, scoreEvidence, evidenceRule) : deriveStrength(evidence);
  if (expectedStrength !== strength) {
    bag.warn(
      'STRENGTH_RULE_MISMATCH',
      `${path}.evidence_strength`,
      `${label}：按本报告的证据规则应判「${expectedStrength}」，后端给「${strength}」`,
    );
  }
  if (raw.insufficient_evidence !== (strength === '不足')) {
    bag.warn(
      'INSUFFICIENT_FLAG_MISMATCH',
      `${path}.insufficient_evidence`,
      `${label}：insufficient_evidence=${raw.insufficient_evidence} 与 evidence_strength「${strength}」不自洽`,
    );
  }
  if (breakdown.evidence_sufficiency !== SUFFICIENCY_BY_STRENGTH[strength]) {
    bag.warn(
      'SUFFICIENCY_BINDING_MISMATCH',
      `${path}.score_breakdown.evidence_sufficiency`,
      `${label}：「${strength}」应绑定 ${SUFFICIENCY_BY_STRENGTH[strength]}，实际 ${breakdown.evidence_sufficiency}`,
    );
  }

  const expectedScore = deriveScore(breakdown);
  if (Math.abs(expectedScore - score) > 2) {
    bag.warn(
      'SCORE_MISMATCH',
      `${path}.score`,
      `${label}：score=${score}，按五维与固定权重应为 ${expectedScore}（容差 2）`,
    );
  }

  // v1.3 新增：裁决三规定 facts 只认 A/B 级。这里只告警、不删数据——
  // 删掉会让内容凭空消失，且会破坏 evidenceIndex 的去重/越界语义（既有测试依赖）。
  // 真正降级在渲染层：指向全为非 A/B 的事实按「待验证」渲染，不冒充事实。
  facts.forEach((f, fi) => {
    const bad = f.evidenceIndex.filter((i) => i < evidence.length && !['A', 'B'].includes(evidence[i].grade));
    if (bad.length) {
      bag.warn(
        'FACT_GRADE_NOT_ALLOWED',
        `${path}.facts[${fi}]`,
        `${label}：事实指向非 A/B 级证据（下标 ${bad.join(',')}），将按「待验证」渲染，请后端修正`,
      );
    }
  });

  // v1.3 新增：覆盖度。后端没给时前端按 evidence 现算，避免面板空白。
  const coverage = normalizeCoverage(
    bag,
    path,
    label,
    isObject(raw.evidence_coverage) ? (raw.evidence_coverage as unknown as EvidenceCoverage) : undefined,
    evidence,
    facts.length > 0,
  );

  evidence.forEach((e, i) => {
    if (e.grade === '未知') {
      bag.warn('GRADE_FALLBACK', `${path}.evidence[${i}].grade`, `${label}：等级「未知」，按仅作线索渲染`);
    }
    if (e.source_origin === 'manual' && e.market_scope !== 'local') {
      bag.warn(
        'MANUAL_NOT_LOCAL',
        `${path}.evidence[${i}].market_scope`,
        `${label}：人工补证但未标为本地来源，无法证明对应该市场`,
      );
    }
  });

  /**
   * insufficient_evidence 由后端判定，判据是「有效来源 n<2 或 facts 为空」。
   * 前端不自行加严——曾加过「facts 未指向 A/B 级也算不足」的规则，
   * 会把 n=3、facts 指向 C 级的合法市场误标成不足（饮水器日本即此例）。
   *
   * 唯一的兜底是 schema 授权的那一条：后端说够但实际 n<2 时，提示照出并留痕。
   */
  const showInsufficientHint = raw.insufficient_evidence || n < 2;
  if (!raw.insufficient_evidence && n < 2) {
    bag.warn(
      'INSUFFICIENT_FLAG_MISMATCH',
      `${path}.insufficient_evidence`,
      `${label}：后端判定为 false 但有效来源仅 ${n} 条，前端兜底展示资料不足提示`,
    );
  }
  if (!raw.insufficient_evidence && facts.length === 0) {
    bag.warn(
      'INSUFFICIENT_FLAG_MISMATCH',
      `${path}.insufficient_evidence`,
      `${label}：后端判定为 false 但 facts 为空，按后端判据「facts 为空即不足」应为 true，请后端确认`,
    );
  }

  return {
    country: raw.country,
    country_zh: isNonEmptyString(raw.country_zh) ? raw.country_zh : undefined,
    score,
    score_label: isNonEmptyString(raw.score_label) ? raw.score_label : undefined,
    score_breakdown: breakdown,
    ...(typeof raw.tie_break_tenths === 'number' && Number.isInteger(raw.tie_break_tenths)
      && (score === 100 ? raw.tie_break_tenths >= -2 && raw.tie_break_tenths <= 0 : raw.tie_break_tenths >= 0 && raw.tie_break_tenths <= 2)
      ? { tie_break_tenths: raw.tie_break_tenths } : {}),
    ...(scoreUnknown ? { score_unknown: scoreUnknown, score_evidence: scoreEvidence } : {}),
    ...(typeof raw.selection_reason === 'string' ? { selection_reason: raw.selection_reason } : {}),
    demand_signals: Array.isArray(raw.demand_signals) ? raw.demand_signals.filter(isNonEmptyString) : [],
    competition: typeof raw.competition === 'string' ? raw.competition : undefined,
    product_fit: typeof raw.product_fit === 'string' ? raw.product_fit : undefined,
    entry_risks: Array.isArray(raw.entry_risks) ? raw.entry_risks.filter(isNonEmptyString) : [],
    evidence_strength: strength,
    ...(newEvidenceRule ? { evidence_rule: evidenceRule } : {}),
    insufficient_evidence: raw.insufficient_evidence,
    evidence,
    evidence_coverage: coverage,
    facts,
    inferences: Array.isArray(raw.inferences) ? raw.inferences.filter(isNonEmptyString) : [],
    unknowns: Array.isArray(raw.unknowns) ? raw.unknowns.filter(isNonEmptyString) : [],
    validEvidenceCount: n,
    showInsufficientHint,
  };
}

/**
 * 覆盖度：优先用后端值，缺失时按 evidence 现算，使面板始终有数可显。
 *
 * 后端给了值但与本文件实算不一致时只告警、不覆盖——后端是权威，
 * 但硬编码 grade_ab 是最常见的错（把 grade_a + grade_ab 当成合计）。
 * 这类矛盾必须在联调期暴露，不能静默采信。
 */
function normalizeCoverage(
  bag: Bag,
  path: string,
  label: string,
  rawCov: EvidenceCoverage | undefined,
  evidence: Evidence[],
  hasFacts: boolean,
): EvidenceCoverage {
  const count = (pred: (e: Evidence) => boolean) => evidence.filter(pred).length;
  const computed: EvidenceCoverage = {
    evidence_total: evidence.length,
    valid_sources: count((e) => !!e.url && ['A', 'B', 'C'].includes(e.grade)),
    grade_a: count((e) => e.grade === 'A'),
    grade_ab: count((e) => e.grade === 'A' || e.grade === 'B'),
    local_sources: count((e) => e.market_scope === 'local'),
    foreign_sources: count((e) => e.market_scope === 'foreign'),
    unknown_scope: count((e) => e.market_scope === 'unknown' || !e.market_scope),
    has_facts: hasFacts,
    coverage_note: '',
  };
  if (!rawCov) return computed;

  // 逐字段交叉校验。只报不一致的字段，避免刷屏。
  const diffs: string[] = [];
  const cmp = (k: keyof EvidenceCoverage, actual: number) => {
    const given = rawCov[k];
    if (typeof given === 'number' && given !== actual) diffs.push(`${k} 后端 ${given} / 实算 ${actual}`);
  };
  cmp('evidence_total', computed.evidence_total);
  cmp('valid_sources', computed.valid_sources);
  cmp('grade_a', computed.grade_a);
  cmp('grade_ab', computed.grade_ab);
  cmp('local_sources', computed.local_sources);
  cmp('foreign_sources', computed.foreign_sources);
  cmp('unknown_scope', computed.unknown_scope);
  if (diffs.length) {
    bag.warn(
      'COVERAGE_MISMATCH',
      `${path}.evidence_coverage`,
      `${label}：覆盖度与实算不符（${diffs.join('；')}）。注意 grade_ab 本身已包含 grade_a，不可相加`,
    );
  }

  return {
    evidence_total: rawCov.evidence_total ?? computed.evidence_total,
    valid_sources: rawCov.valid_sources ?? computed.valid_sources,
    grade_a: rawCov.grade_a ?? computed.grade_a,
    grade_ab: rawCov.grade_ab ?? computed.grade_ab,
    local_sources: rawCov.local_sources ?? computed.local_sources,
    foreign_sources: rawCov.foreign_sources ?? computed.foreign_sources,
    unknown_scope: rawCov.unknown_scope ?? computed.unknown_scope,
    has_facts: hasFacts,
    coverage_note: rawCov.coverage_note ?? computed.coverage_note,
  };
}

/* ------------------------------ 角标三态 ------------------------------ */

/**
 * 角标由 data_source 决定，不看 data_mode。
 *
 * v1.3 之前的响应没有 data_source，回退按 data_mode 推断：
 * mock → builtin_mock、real → live_official_search。
 * 回退方向刻意选"宁可多显示"：漏标一个快照比多标一个角标危险得多。
 *
 * cached_snapshot 缺 snapshot_collected_at 时仍返回 snapshot 态，
 * collectedAt 为空字符串，由页面渲染「快照数据」而不编造日期。
 */
export function deriveBadge(
  bag: Bag,
  dataSource: DataSourceKind | undefined,
  dataMode: DataMode | undefined,
  snapshotCollectedAt: unknown,
  mockSource?: unknown,
  path = '$',
): BadgeState {
  if (!dataSource) {
    // 已作为 MISSING_REQUIRED 拦在顶层；这里只返回安全默认值，不重复报错。
    return { kind: 'none' };
  }

  // 派生约束：data_mode = mock ⟺ data_source = builtin_mock（schema description 明确写出）
  if (dataMode !== undefined && (dataMode === 'mock') !== (dataSource === 'builtin_mock')) {
    bag.warn(
      'SOURCE_MODE_CONFLICT',
      `${path}.data_source`,
      `data_mode=${dataMode} 与 data_source=${dataSource} 不自洽（契约要求 mock ⟺ builtin_mock）；角标以 data_source 为准`,
    );
  }

  if (dataSource === 'live_official_search') return { kind: 'none' };

  if (dataSource === 'builtin_mock') {
    if (!isNonEmptyString(mockSource)) {
      bag.warn(
        'MOCK_SOURCE_MISSING',
        `${path}.mock_source`,
        'data_source=builtin_mock 时契约要求给 mock_source（示例数据出处与版本），当前缺失',
      );
    }
    return { kind: 'mock' };
  }

  // cached_snapshot：内容真实但不是实时，必须给角标并带采集日期。
  const collectedAt = typeof snapshotCollectedAt === 'string' ? snapshotCollectedAt.trim() : '';
  if (!collectedAt) {
    bag.warn(
      'SNAPSHOT_DATE_MISSING',
      `${path}.snapshot_collected_at`,
      'data_source=cached_snapshot 时契约要求必填快照采集日期，当前缺失；角标将不显示日期',
    );
    return { kind: 'snapshot', collectedAt: '' };
  }
  if (Number.isNaN(Date.parse(collectedAt))) {
    bag.warn(
      'SNAPSHOT_DATE_MISSING',
      `${path}.snapshot_collected_at`,
      `快照采集日期无法解析：${collectedAt}，角标将不显示日期`,
    );
    return { kind: 'snapshot', collectedAt: '' };
  }
  return { kind: 'snapshot', collectedAt: collectedAt.slice(0, 10) };
}

/* ------------------------------ 主入口 ------------------------------ */

export function validateResult(input: unknown): ValidationOutcome {
  const bag = new Bag();

  if (!isObject(input)) {
    bag.err('NOT_AN_OBJECT', '$', '响应不是 JSON 对象');
    return { kind: 'invalid', errorCode: 'SCHEMA_INVALID', errors: bag.errors, warnings: bag.warnings };
  }

  // ---- 顶层必填（v1.3：status 与 data_source 都在 required 里）----
  requireKeys(bag, input, '$', [
    'data_mode',
    'data_source',
    'generated_at',
    'status',
    'product',
    'markets',
    'recommendation',
    'action_plan',
  ]);

  const dataMode = readEnum(bag, input.data_mode, ['real', 'mock'] as const, '$.data_mode');
  // v1.3：data_source 必填，是角标唯一依据。
  const dataSource = readEnum(bag, input.data_source, DATA_SOURCES, '$.data_source');
  const badge = deriveBadge(bag, dataSource, dataMode, input.snapshot_collected_at, input.mock_source);
  if (!isNonEmptyString(input.generated_at)) {
    bag.err('WRONG_TYPE', '$.generated_at', 'generated_at 必须是非空 ISO8601 字符串');
  } else if (Number.isNaN(Date.parse(input.generated_at))) {
    bag.err('WRONG_TYPE', '$.generated_at', `无法解析为时间：${input.generated_at}`);
  }

  // ---- status ----
  let stage: Stage | undefined;
  let step: number | undefined;
  let ok: boolean | undefined;
  let errorCode: ErrorCode | null = null;

  if (!isObject(input.status)) {
    bag.err('WRONG_TYPE', '$.status', 'status 必须是对象，且每次响应都必带');
  } else {
    const st = input.status;
    requireKeys(bag, st, '$.status', ['stage', 'step', 'total_steps', 'ok']);
    stage = readEnum(bag, st.stage, STAGES, '$.status.stage');
    step = readIntInRange(bag, st.step, '$.status.step', 1, 6);
    if (st.total_steps !== 6) {
      bag.err('OUT_OF_RANGE', '$.status.total_steps', `必须恒为 6，实际 ${JSON.stringify(st.total_steps)}`);
    }
    if (typeof st.ok !== 'boolean') {
      bag.err('WRONG_TYPE', '$.status.ok', 'ok 必须是布尔值');
    } else {
      ok = st.ok;
    }

    if (st.error_code !== null && st.error_code !== undefined) {
      if (typeof st.error_code === 'string' && (ERROR_CODES as readonly string[]).includes(st.error_code)) {
        errorCode = st.error_code as ErrorCode;
      } else {
        // 未知错误码不拦整单：按 UNKNOWN 渲染并直接展示 status.message 兜底。
        bag.warn(
          'UNKNOWN_ERROR_CODE',
          '$.status.error_code',
          `未知错误码 ${JSON.stringify(st.error_code)}，按 UNKNOWN 处理并展示 message 兜底`,
        );
        errorCode = 'UNKNOWN';
      }
    }

    // ok 与 stage / error_code 必须自洽，否则页面会出现「成功但有错误码」
    if (ok === true && errorCode !== null) {
      bag.err('STATUS_CONTRADICTION', '$.status', `ok=true 但 error_code=${errorCode}`);
    }
    if (ok === false && stage !== 'failed') {
      bag.err('STATUS_CONTRADICTION', '$.status', `ok=false 但 stage=${stage}，失败时 stage 必须为 failed`);
    }
    if (stage === 'failed' && errorCode === null) {
      bag.err('STATUS_CONTRADICTION', '$.status', 'stage=failed 但未给出 error_code');
    }
  }

  // ---- product ----
  if (!isObject(input.product)) {
    bag.err('WRONG_TYPE', '$.product', 'product 必须是对象');
  } else {
    requireKeys(bag, input.product, '$.product', ['name', 'description']);
  }

  // ---- 顶层未知字段只告警（契约规定字段只能加不能改名）----
  const known = new Set([
    'data_source',
    'mock_source',
    'snapshot_collected_at',
    'data_mode',
    'generated_at',
    'job_id',
    'status',
    'product',
    'markets',
    'recommendation',
    'action_plan',
    'localized_copy',
    'disclaimer',
  ]);
  for (const key of Object.keys(input)) {
    if (!known.has(key) && !key.startsWith('_')) {
      bag.warn('UNKNOWN_FIELD', `$.${key}`, `字段不在 v1.3 契约中，已忽略`);
    }
  }

  // 结构性问题已经出现时立刻拦掉，不再往下解析业务内容。
  if (bag.errors.length > 0 || stage === undefined || ok === undefined) {
    return { kind: 'invalid', errorCode: 'SCHEMA_INVALID', errors: bag.errors, warnings: bag.warnings };
  }

  const isTerminal = stage === 'done' && ok === true;
  const isFailed = stage === 'failed' || ok === false;

  // ---- 非终态：markets / action_plan 允许为空数组，不校验内容 ----
  if (!isTerminal) {
    const status = input.status as unknown as GoScoutResult['status'];
    const product = input.product as unknown as GoScoutResult['product'];
    const raw = input as unknown as GoScoutResult;
    if (isFailed) {
      return { kind: 'failed', status, errorCode: errorCode ?? 'UNKNOWN', raw, badge, warnings: bag.warnings };
    }
    return { kind: 'progress', status, product, raw, badge, warnings: bag.warnings };
  }

  /* ---------------- 终态断言：v1.2 把 minItems 删了，下限只能在这里兜 ---------------- */

  if (!Array.isArray(input.markets)) {
    bag.err('WRONG_TYPE', '$.markets', 'markets 必须是数组');
  } else {
    if (input.markets.length === 0) {
      bag.err('TERMINAL_MARKETS_EMPTY', '$.markets', 'stage=done 时 markets 不得为空（v1.2 已移除 minItems，由前端兜底）');
    }
    if (input.markets.length > 3) {
      bag.err('TERMINAL_MARKETS_OVERFLOW', '$.markets', `最多 3 个市场，实际 ${input.markets.length} 个`);
    }
  }

  if (!Array.isArray(input.action_plan)) {
    bag.err('WRONG_TYPE', '$.action_plan', 'action_plan 必须是数组');
  } else {
    if (input.action_plan.length < 5) {
      bag.err('TERMINAL_PLAN_TOO_SHORT', '$.action_plan', `stage=done 时至少 5 条，实际 ${input.action_plan.length} 条`);
    }
    if (input.action_plan.length > 7) {
      bag.err('TERMINAL_PLAN_TOO_LONG', '$.action_plan', `最多 7 条，实际 ${input.action_plan.length} 条`);
    }
  }

  if (bag.errors.length > 0) {
    return { kind: 'invalid', errorCode: 'SCHEMA_INVALID', errors: bag.errors, warnings: bag.warnings };
  }

  // ---- 终态内容 ----
  const markets: MarketView[] = [];
  (input.markets as unknown[]).forEach((m, i) => {
    const parsed = validateMarket(bag, m, `$.markets[${i}]`);
    if (parsed) markets.push(parsed);
  });

  let recommendation: GoScoutResult['recommendation'] | undefined;
  if (!isObject(input.recommendation)) {
    bag.err('WRONG_TYPE', '$.recommendation', 'recommendation 必须是对象');
  } else {
    requireKeys(bag, input.recommendation, '$.recommendation', ['country', 'reason', 'confidence']);
    const confidence = readEnum<Confidence>(
      bag,
      input.recommendation.confidence,
      CONFIDENCES,
      '$.recommendation.confidence',
    );
    if (confidence && typeof input.recommendation.country === 'string' && typeof input.recommendation.reason === 'string') {
      recommendation = {
        country: input.recommendation.country,
        reason: input.recommendation.reason,
        confidence,
        ...(['clear', 'near_tie', 'insufficient'].includes(String(input.recommendation.decision))
          ? { decision: input.recommendation.decision as NonNullable<GoScoutResult['recommendation']['decision']> } : {}),
        ...(['explicit', 'automatic', 'default'].includes(String(input.recommendation.selection_mode))
          ? { selection_mode: input.recommendation.selection_mode as NonNullable<GoScoutResult['recommendation']['selection_mode']> } : {}),
        not_recommended: Array.isArray(input.recommendation.not_recommended)
          ? (input.recommendation.not_recommended as { country?: string; reason?: string }[])
          : undefined,
      };
    }
  }

  const actionPlan: GoScoutResult['action_plan'] = [];
  (input.action_plan as unknown[]).forEach((s, i) => {
    const path = `$.action_plan[${i}]`;
    if (!isObject(s)) {
      bag.err('WRONG_TYPE', path, '计划项应为对象');
      return;
    }
    requireKeys(bag, s, path, ['day', 'task', 'output']);
    const day = readIntInRange(bag, s.day, `${path}.day`, 1, 7);
    if (day !== undefined && typeof s.task === 'string' && typeof s.output === 'string') {
      actionPlan.push({
        day,
        task: s.task,
        output: s.output,
        cost_hint: isNonEmptyString(s.cost_hint) ? s.cost_hint : undefined,
      });
    }
  });

  if (bag.errors.length > 0 || !recommendation || markets.length === 0) {
    if (markets.length === 0 && bag.errors.length === 0) {
      bag.err('TERMINAL_MARKETS_EMPTY', '$.markets', '所有市场均校验失败，无可渲染内容');
    }
    return { kind: 'invalid', errorCode: 'SCHEMA_INVALID', errors: bag.errors, warnings: bag.warnings };
  }

  // 推荐市场必须在候选里，否则报告页顶部会指向一个不存在的卡片
  const names = new Set(markets.flatMap((m) => [m.country, m.country_zh].filter(isNonEmptyString)));
  if (!names.has(recommendation.country)) {
    bag.err('STATUS_CONTRADICTION', '$.recommendation.country', `推荐市场 ${recommendation.country} 不在 markets 候选中`);
    return { kind: 'invalid', errorCode: 'SCHEMA_INVALID', errors: bag.errors, warnings: bag.warnings };
  }

  return {
    kind: 'report',
    warnings: bag.warnings,
    data: {
      data_source: dataSource!,
      snapshot_collected_at: isNonEmptyString(input.snapshot_collected_at)
        ? (input.snapshot_collected_at as string)
        : undefined,
      mock_source: isNonEmptyString(input.mock_source) ? (input.mock_source as string) : undefined,
      badge,
      data_mode: dataMode!,
      generated_at: input.generated_at as string,
      job_id: isNonEmptyString(input.job_id) ? input.job_id : undefined,
      status: input.status as unknown as GoScoutResult['status'],
      product: input.product as unknown as GoScoutResult['product'],
      markets,
      recommendation,
      action_plan: actionPlan.sort((x, y) => x.day - y.day),
      localized_copy: isObject(input.localized_copy)
        ? (input.localized_copy as GoScoutResult['localized_copy'])
        : undefined,
      disclaimer: isNonEmptyString(input.disclaimer) ? input.disclaimer : undefined,
    },
  };
}
