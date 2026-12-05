/**
 * v1.3 新增 fixture 的前端消费测试。
 *
 * goscout_mock_states.json      —— 8 个样例，7 个错误码齐全
 * goscout_mock_strength_cases.json —— 组长的 evidence_strength 覆盖集，
 *   其中含故意不合格的数据（空 url、unknowns 漏填），用于验证前端不崩、不误判。
 */
import { readFileSync } from 'node:fs';
import { validateResult, countValidEvidence } from './validateResult.js';
import { ERROR_CODES } from './types.js';
import { resolveErrorCopy } from '../copy/index.js';
import { renderReport } from '../ui/report.js';
const FIX = new URL('../../src/fixtures/', import.meta.url);
const load = (n) => JSON.parse(readFileSync(new URL(n, FIX), 'utf8'));
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
    if (c) {
        pass += 1;
        console.log(`  ok    ${n}`);
    }
    else {
        fail += 1;
        console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`);
    }
};
/* ---------------- 1. 终态 fixture ---------------- */
console.log('[1] v1.3 终态');
const result = load('goscout_mock_result.json');
const r = validateResult(result);
check('kind = report', r.kind === 'report', r.kind);
if (r.kind === 'report') {
    check('data_source = builtin_mock', r.data.data_source === 'builtin_mock');
    check('mock_source 已透传', typeof r.data.mock_source === 'string' && r.data.mock_source.startsWith('goscout_mock_result.json@v1.3'), r.data.mock_source ?? '');
    check('角标为示例数据', r.data.badge.kind === 'mock');
    check('无 MOCK_SOURCE_MISSING 告警', !r.warnings.some((w) => w.code === 'MOCK_SOURCE_MISSING'));
    check('无 SOURCE_MODE_CONFLICT 告警', !r.warnings.some((w) => w.code === 'SOURCE_MODE_CONFLICT'));
    const grades = new Set(r.data.markets.flatMap((m) => m.evidence.map((e) => e.grade)));
    check('fixture 里出现了 grade=未知', grades.has('未知'), [...grades].join('/'));
    const unknownMarket = r.data.markets.find((m) => m.evidence.some((e) => e.grade === '未知'));
    const { n } = countValidEvidence(unknownMarket.evidence);
    check('「未知」未计入有效来源', n < unknownMarket.evidence.length, `n=${n} / 总 ${unknownMarket.evidence.length}`);
    check('渲染不抛错且含未知等级标签', renderReport(r.data).includes('未知'));
}
/* ---------------- 2. 8 个状态样例 ---------------- */
console.log('\n[2] goscout_mock_states.json');
const states = load('goscout_mock_states.json');
const keys = Object.keys(states).filter((k) => !k.startsWith('_'));
check('样例数为 8', keys.length === 8, String(keys.length));
const seenCodes = new Set();
for (const k of keys) {
    const out = validateResult(states[k]);
    const expected = k.startsWith('failed_') ? 'failed' : 'progress';
    check(`${k} → ${expected}`, out.kind === expected, out.kind === 'invalid' ? JSON.stringify(out.errors.map((e) => e.code)) : out.kind);
    if (out.kind === 'failed') {
        seenCodes.add(out.errorCode);
        const copy = resolveErrorCopy(out.errorCode, out.status.message);
        check(`  ${out.errorCode} 有可渲染文案`, copy.message.trim().length > 0, copy.source);
        check(`  ${out.errorCode} 有出口按钮`, copy.actions.length > 0);
    }
    if (out.kind === 'progress' || out.kind === 'failed') {
        check(`  ${k} 非终态无角标（live）`, out.badge.kind === 'none', JSON.stringify(out.badge));
    }
}
const missing = ERROR_CODES.filter((c) => !seenCodes.has(c));
check('7 个错误码全部覆盖', missing.length === 0, `缺 ${missing.join(', ')}`);
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
