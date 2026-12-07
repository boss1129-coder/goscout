/**
 * schema 增补字段的自测：market_scope / source_origin / evidence_coverage。
 *
 * 锁三件事：
 *  1. schema 里这三个字段存在且枚举/类型正确（防止被误删回 v1.3-base）
 *  2. 后端给了 evidence_coverage 时前端不重算、原样采信
 *  3. 后端值与本文件实算不符时只告警，不改写
 */
import { readFileSync } from 'node:fs';
import { validateResult, countValidEvidence } from './validateResult.js';
import { MARKET_SCOPES, SOURCE_ORIGINS } from './types.js';
const FIX = new URL('../../src/fixtures/', import.meta.url);
const schema = JSON.parse(readFileSync(new URL('goscout_result.schema.json', FIX), 'utf8'));
const fixture = JSON.parse(readFileSync(new URL('goscout_mock_result.json', FIX), 'utf8'));
const baseFixture = JSON.parse(readFileSync(new URL('goscout_result.schema.v1.3-base.json', FIX), 'utf8'));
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
/* ---------------- 1. schema 结构 ---------------- */
console.log('[1] schema 增补字段');
{
    const mk = schema.properties.markets.items;
    const ev = mk.properties.evidence.items;
    check('evidence.market_scope 存在', 'market_scope' in ev.properties);
    check('  枚举为 local/foreign/unknown', JSON.stringify(ev.properties.market_scope.enum) === JSON.stringify(['local', 'foreign', 'unknown']));
    check('  与 types.ts 的 MARKET_SCOPES 一致', JSON.stringify(ev.properties.market_scope.enum) === JSON.stringify([...MARKET_SCOPES]));
    check('evidence.source_origin 存在', 'source_origin' in ev.properties);
    check('  枚举为 search/manual', JSON.stringify(ev.properties.source_origin.enum) === JSON.stringify(['search', 'manual']));
    check('  与 types.ts 的 SOURCE_ORIGINS 一致', JSON.stringify(ev.properties.source_origin.enum) === JSON.stringify([...SOURCE_ORIGINS]));
    check('market.evidence_coverage 存在', 'evidence_coverage' in mk.properties);
    const cov = mk.properties.evidence_coverage;
    const need = ['evidence_total', 'valid_sources', 'grade_a', 'grade_ab', 'local_sources', 'foreign_sources', 'unknown_scope', 'has_facts', 'coverage_note'];
    check('  9 个字段全部声明 required', need.every((k) => cov.required.includes(k)), cov.required.join(','));
    check('  grade_ab 的说明写明不可相加', /(禁止|不可).{0,6}相加/.test(cov.properties.grade_ab.description ?? ''));
    // 12/05 组长裁决：schema 采用后端严格版。
    // source_origin 与 evidence_coverage 改为必填——这两个字段决定页面诚不诚实
    // （人工补证要不要标、本地来源是不是零），允许缺失就会漏标。
    // market_scope 仍为可选：它只影响覆盖度统计，缺省按 unknown 计入，不影响结论正确性。
    check('source_origin 为必填（后端已产出，缺了会漏标人工补证）', ev.required.includes('source_origin'));
    check('evidence_coverage 为必填（缺了覆盖度面板会空）', mk.required.includes('evidence_coverage'));
    check('market_scope 保持可选（缺省按 unknown 统计即可）', !ev.required.includes('market_scope'));
    // 与备份的 v1.3 原版比对，确认只增不删
    const baseEv = baseFixture.properties.markets.items.properties.evidence.items;
    const baseMk = baseFixture.properties.markets.items;
    const evKeys = Object.keys(ev.properties);
    const mkKeys = Object.keys(mk.properties);
    const lostEv = Object.keys(baseEv.properties).filter((k) => !evKeys.includes(k));
    const lostMk = Object.keys(baseMk.properties).filter((k) => !mkKeys.includes(k));
    check('未删掉 evidence 原有字段', lostEv.length === 0, lostEv.join(','));
    check('未删掉 market 原有字段', lostMk.length === 0, lostMk.join(','));
    check('原有 required 项一个未少', baseMk.required.every((k) => mk.required.includes(k)) &&
        baseEv.required.every((k) => ev.required.includes(k)));
}
/* ---------------- 2. 真实 fixture 通过 ---------------- */
console.log('\n[2] coverage fixture');
{
    const out = validateResult(fixture);
    check('kind = report', out.kind === 'report', out.kind);
    check('无 COVERAGE_MISMATCH 告警', !out.warnings.some((w) => w.code === 'COVERAGE_MISMATCH'));
    check('无 EXTRA_FIELD 告警（新增字段已入 schema）', !out.warnings.some((w) => w.code === 'UNKNOWN_FIELD'));
    if (out.kind === 'report') {
        for (const m of out.data.markets) {
            const label = m.country_zh ?? m.country;
            const c = m.evidence_coverage;
            const { n } = countValidEvidence(m.evidence);
            check(`${label} 覆盖度已就绪`, Boolean(c));
            check(`  valid_sources 与实算一致（${n}）`, c.valid_sources === n, String(c.valid_sources));
            check(`  grade_ab ≥ grade_a`, c.grade_ab >= c.grade_a, `${c.grade_ab} / ${c.grade_a}`);
            check(`  三类作用域之和 = 总数`, c.local_sources + c.foreign_sources + c.unknown_scope === c.evidence_total, `${c.local_sources}+${c.foreign_sources}+${c.unknown_scope} vs ${c.evidence_total}`);
        }
        const us = out.data.markets.find((m) => m.country_zh === '美国');
        check('美国 A=1 且 AB=2（另两条非 A）', us.evidence_coverage.grade_a === 1 && us.evidence_coverage.grade_ab === 2);
        check('美国 local=2', us.evidence_coverage.local_sources === 2, String(us.evidence_coverage.local_sources));
        const de = out.data.markets.find((m) => m.country_zh === '德国');
        check('德国 coverage_note 非空', (de.evidence_coverage?.coverage_note ?? '').length > 0);
    }
}
/* ---------------- 3. 后端值优先，不重算 ---------------- */
console.log('\n[3] 后端优先');
{
    const clone = () => JSON.parse(JSON.stringify(fixture));
    // 后端给的值与实算不同：应原样采信 + 告警，不改写
    const lying = clone();
    lying.markets[0].evidence_coverage.local_sources = 99;
    const out = validateResult(lying);
    check('不一致仍渲染', out.kind === 'report');
    check('  采信后端值 99 而非实算', out.kind === 'report' && out.data.markets[0].evidence_coverage?.local_sources === 99);
    check('  记 COVERAGE_MISMATCH', out.warnings.some((w) => w.code === 'COVERAGE_MISMATCH'));
    // 移除 coverage：前端现算，且与后端值应一致
    const stripped = clone();
    stripped.markets.forEach((m) => delete m.evidence_coverage);
    const o2 = validateResult(stripped);
    check('缺 coverage 仍渲染', o2.kind === 'report');
    if (o2.kind === 'report') {
        check('  现算出 total=3 / local=2（美国）', o2.data.markets[0].evidence_coverage?.evidence_total === 3 &&
            o2.data.markets[0].evidence_coverage?.local_sources === 2, JSON.stringify(o2.data.markets[0].evidence_coverage));
    }
    check('  现算结果不产生 COVERAGE_MISMATCH', !o2.warnings.some((w) => w.code === 'COVERAGE_MISMATCH'));
    // 缺 market_scope：按 unknown 计入
    const noScope = clone();
    noScope.markets[0].evidence.forEach((e) => delete e.market_scope);
    noScope.markets[0].evidence_coverage.unknown_scope = 3;
    noScope.markets[0].evidence_coverage.local_sources = 0;
    const o3 = validateResult(noScope);
    check('缺 market_scope 按 unknown 计', o3.kind === 'report' && o3.data.markets[0].evidence_coverage?.unknown_scope === 3);
}
/* ---------------- 4. 非法枚举 ---------------- */
console.log('\n[4] 非法取值');
{
    const bad = JSON.parse(JSON.stringify(fixture));
    bad.markets[0].evidence[0].market_scope = 'domestic';
    const out = validateResult(bad);
    check('未知 market_scope 被拦', out.kind === 'invalid');
    check('  报 BAD_ENUM 且指向该字段', out.kind === 'invalid' && out.errors.some((e) => e.code === 'BAD_ENUM' && e.path.includes('market_scope')));
}
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
