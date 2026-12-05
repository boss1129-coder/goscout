/**
 * validateResult 自测：先跑真实 fixture，再跑手造的坏数据。
 * 运行：npx tsc -p tsconfig.json && node dist/contract/validateResult.test.mjs
 */
import { readFileSync } from 'node:fs';
import { validateResult } from './validateResult.js';

const FIX = new URL('../../src/fixtures/', import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(name, FIX), 'utf8'));

let pass = 0;
let fail = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    pass += 1;
    console.log(`  ok    ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

/* ---------------- 1. 真实 fixture ---------------- */
console.log('[1] 终态 goscout_mock_result.json');
const result = load('goscout_mock_result.json');
const r = validateResult(result);
check('kind = report', r.kind === 'report', `实际 ${r.kind}`);
if (r.kind === 'report') {
  check('3 个市场', r.data.markets.length === 3);
  check('action_plan 7 条且按 day 升序', r.data.action_plan.length === 7 && r.data.action_plan.every((s, i, a) => i === 0 || a[i - 1].day <= s.day));
  check('data_mode = mock', r.data.data_mode === 'mock');
  const jp = r.data.markets.find((m) => m.country_zh === '日本')!;
  check('日本 validEvidenceCount = 1', jp.validEvidenceCount === 1, String(jp.validEvidenceCount));
  check('日本 showInsufficientHint = true', jp.showInsufficientHint === true);
  const us = r.data.markets.find((m) => m.country_zh === '美国')!;
  check('美国 showInsufficientHint = false', us.showInsufficientHint === false);
  check('facts 已转为 FactView', typeof us.facts[0].text === 'string' && Array.isArray(us.facts[0].evidenceIndex));
  check('合法下标全部保留', us.facts.every((f) => f.droppedIndex.length === 0));
  check('三项强绑定无告警', !r.warnings.some((w) => w.code === 'STRENGTH_RULE_MISMATCH' || w.code === 'SUFFICIENCY_BINDING_MISMATCH'), JSON.stringify(r.warnings.map((w) => w.code)));
}

/* ---------------- 2. 非终态 ---------------- */
console.log('\n[2] goscout_mock_states.json');
const states = load('goscout_mock_states.json');
const expectKind: Record<string, string> = {
  in_progress_step3: 'progress',
  failed_search_unavailable: 'failed',
  failed_rate_limited: 'failed',
  failed_job_not_found: 'failed',
  failed_quota_exhausted: 'failed',
};
for (const [key, expected] of Object.entries(expectKind)) {
  const out = validateResult(states[key]);
  check(`${key} → ${expected}`, out.kind === expected, `实际 ${out.kind}${out.kind === 'invalid' ? ' / ' + JSON.stringify(out.errors.map((e) => e.code)) : ''}`);
  if (out.kind === 'failed') {
    check(`  ${key} 带 errorCode`, typeof out.errorCode === 'string' && out.errorCode.length > 0, out.errorCode);
  }
}

/* ---------------- 3. 终态断言 ---------------- */
console.log('\n[3] 终态断言（schema 已无 minItems，必须由前端拦）');
const clone = () => JSON.parse(JSON.stringify(result));

const emptyMarkets = clone();
emptyMarkets.markets = [];
const e1 = validateResult(emptyMarkets);
check('done + markets=[] → invalid', e1.kind === 'invalid');
check('  报 TERMINAL_MARKETS_EMPTY', e1.kind === 'invalid' && e1.errors.some((x) => x.code === 'TERMINAL_MARKETS_EMPTY'));

const shortPlan = clone();
shortPlan.action_plan = shortPlan.action_plan.slice(0, 3);
const e2 = validateResult(shortPlan);
check('done + action_plan=3 → invalid', e2.kind === 'invalid');
check('  报 TERMINAL_PLAN_TOO_SHORT', e2.kind === 'invalid' && e2.errors.some((x) => x.code === 'TERMINAL_PLAN_TOO_SHORT'));

const fourMarkets = clone();
fourMarkets.markets.push(JSON.parse(JSON.stringify(fourMarkets.markets[0])));
const e3 = validateResult(fourMarkets);
check('markets=4 → invalid', e3.kind === 'invalid' && e3.errors.some((x) => x.code === 'TERMINAL_MARKETS_OVERFLOW'));

// 同一份数据在进行中态不该被下限拦住
const progressEmpty = clone();
progressEmpty.status = { stage: 'searching', step: 3, total_steps: 6, ok: true, error_code: null };
progressEmpty.markets = [];
progressEmpty.action_plan = [];
check('searching + 空数组 → progress', validateResult(progressEmpty).kind === 'progress');

/* ---------------- 4. evidence_index 越界 ---------------- */
console.log('\n[4] evidence_index 越界与异常下标');
const oob = clone();
oob.markets[0].facts = [
  { text: '越界下标应被剔除', evidence_index: [0, 5, -1, 99] },
  { text: '全部越界只剩文本', evidence_index: [7, 8] },
  { text: '重复下标去重', evidence_index: [1, 1, 0] },
  { text: '非整数下标剔除', evidence_index: [0, 1.5, '2'] },
];
const o = validateResult(oob);
check('越界不拦整单，仍是 report', o.kind === 'report', o.kind);
if (o.kind === 'report') {
  const f = o.data.markets[0].facts;
  check('保留 [0]，剔除 [5,-1,99]', JSON.stringify(f[0].evidenceIndex) === '[0]' && f[0].droppedIndex.length === 3, JSON.stringify(f[0]));
  check('全越界 → evidenceIndex 为空但 text 保留', f[1].evidenceIndex.length === 0 && f[1].text.length > 0);
  check('重复下标去重为 [1,0]', JSON.stringify(f[2].evidenceIndex) === '[1,0]', JSON.stringify(f[2].evidenceIndex));
  check('非整数被剔除', JSON.stringify(f[3].evidenceIndex) === '[0,1]' || JSON.stringify(f[3].evidenceIndex) === '[0]', JSON.stringify(f[3].evidenceIndex));
  check('产生越界告警', o.warnings.filter((w) => w.code === 'EVIDENCE_INDEX_OUT_OF_RANGE').length >= 3);
  check('产生空下标告警', o.warnings.some((w) => w.code === 'EVIDENCE_INDEX_EMPTY'));
}

/* ---------------- 5. 兜底与绑定 ---------------- */
console.log('\n[5] insufficient_evidence 兜底与 grade 未知');
const flagLie = clone();
flagLie.markets[2].insufficient_evidence = false; // 日本只有 1 条来源
const fl = validateResult(flagLie);
check('后端说够但只 1 条 → 仍渲染', fl.kind === 'report');
if (fl.kind === 'report') {
  check('  showInsufficientHint 兜底为 true', fl.data.markets[2].showInsufficientHint === true);
  check('  记录 INSUFFICIENT_FLAG_MISMATCH 告警', fl.warnings.some((w) => w.code === 'INSUFFICIENT_FLAG_MISMATCH'));
}

const unknownGrade = clone();
const usTotal = unknownGrade.markets[0].evidence.length;
// 把美国全部证据标成「未知」，有效来源必为 0，「未知」不计入 n。
unknownGrade.markets[0].evidence.forEach((e: { grade: string }) => { e.grade = '未知'; });
const ug = validateResult(unknownGrade);
check('grade=未知 不计入有效来源', ug.kind === 'report' && ug.data.markets[0].validEvidenceCount === 0, `总证据 ${usTotal}`);
check('  触发 GRADE_FALLBACK 告警', ug.kind === 'report' && ug.warnings.some((w) => w.code === 'GRADE_FALLBACK'));
check('  触发 STRENGTH_RULE_MISMATCH', ug.kind === 'report' && ug.warnings.some((w) => w.code === 'STRENGTH_RULE_MISMATCH'));

/* ---------------- 6. 结构性拦截 ---------------- */
console.log('\n[6] 结构性问题必须拦');
check('null → invalid', validateResult(null).kind === 'invalid');
check('字符串 → invalid', validateResult('{}').kind === 'invalid');
check('空对象 → invalid', validateResult({}).kind === 'invalid');

const noStatus = clone();
delete noStatus.status;
check('缺 status → invalid', validateResult(noStatus).kind === 'invalid');

const badStage = clone();
badStage.status.stage = 'finished';
check('未知 stage → invalid', validateResult(badStage).kind === 'invalid');

const contradiction = clone();
contradiction.status.error_code = 'RATE_LIMITED'; // ok 仍为 true
const c = validateResult(contradiction);
check('ok=true 带 error_code → invalid', c.kind === 'invalid' && c.errors.some((x) => x.code === 'STATUS_CONTRADICTION'));

const orphanRec = clone();
orphanRec.recommendation.country = 'France';
const or = validateResult(orphanRec);
check('推荐市场不在候选 → invalid', or.kind === 'invalid');

const unknownCode = clone();
unknownCode.status = { stage: 'failed', step: 2, total_steps: 6, ok: false, error_code: 'TEAPOT', message: '后端自定义错误' };
const uc = validateResult(unknownCode);
check('未知 error_code → failed 且降级为 UNKNOWN', uc.kind === 'failed' && uc.errorCode === 'UNKNOWN', uc.kind);
check('  记录 UNKNOWN_ERROR_CODE 告警', uc.kind === 'failed' && uc.warnings.some((w) => w.code === 'UNKNOWN_ERROR_CODE'));

const v10facts = clone();
v10facts.markets[0].facts = ['v1.0 的字符串事实'];
const v10 = validateResult(v10facts);
check('v1.0 字符串 facts → 降级不崩', v10.kind === 'report');

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
