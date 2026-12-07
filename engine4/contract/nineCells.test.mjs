/**
 * B 提供的九格真实数据用例。
 *
 * 两个反直觉点，这里锁死：
 *  1. 咖啡机美国 grade_a=1、grade_ab=1 —— grade_ab 已含 grade_a，不可相加
 *  2. 保温杯德国 strength=中 但 insuf=true —— judged by (n<2 || facts empty)，不是由 strength 反推
 *
 * 这两条一旦实现成"用 strength 推 insuf"，页面会在三个保温杯市场全部漏提示。
 */
import { validateResult } from './validateResult.js';
import { SUFFICIENCY_BY_STRENGTH } from './types.js';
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
/** B 给的九格原始数据：score / strength / insuf / facts 数 / grades / 作用域计数 */
const NINE = [
    { c: '咖啡机', mk: '美国', score: 74, st: '中', insuf: false, facts: 1, grades: ['A', 'C', 'C'], loc: 2, frn: 0, unk: 1 },
    { c: '咖啡机', mk: '德国', score: 60, st: '中', insuf: false, facts: 1, grades: ['B', 'C'], loc: 0, frn: 1, unk: 1 },
    { c: '咖啡机', mk: '日本', score: 54, st: '低', insuf: true, facts: 0, grades: ['C', 'C'], loc: 0, frn: 0, unk: 2 },
    { c: '饮水器', mk: '美国', score: 54, st: '低', insuf: true, facts: 0, grades: ['C', 'C', 'C'], loc: 1, frn: 0, unk: 2 },
    { c: '饮水器', mk: '德国', score: 53, st: '中', insuf: false, facts: 1, grades: ['B', 'B', 'C'], loc: 0, frn: 2, unk: 1 },
    { c: '饮水器', mk: '日本', score: 62, st: '中', insuf: false, facts: 1, grades: ['C', 'B', 'B'], loc: 1, frn: 2, unk: 0 },
    { c: '保温杯', mk: '美国', score: 59, st: '低', insuf: true, facts: 0, grades: ['C', 'C', 'C'], loc: 0, frn: 0, unk: 3 },
    { c: '保温杯', mk: '德国', score: 58, st: '中', insuf: true, facts: 0, grades: ['B', 'C', 'C'], loc: 0, frn: 0, unk: 3 },
    { c: '保温杯', mk: '日本', score: 56, st: '低', insuf: true, facts: 0, grades: ['C', 'C', 'C'], loc: 0, frn: 0, unk: 3 },
];
/** 按格子数据造一份最小可校验响应。 */
function build(n, opts = {}) {
    const scopes = [];
    for (let i = 0; i < n.loc; i += 1)
        scopes.push('local');
    for (let i = 0; i < n.frn; i += 1)
        scopes.push('foreign');
    for (let i = 0; i < n.unk; i += 1)
        scopes.push('unknown');
    // 条数以 grades 为准；作用域按给定计数补齐或截断
    while (scopes.length < n.grades.length)
        scopes.push('unknown');
    scopes.length = n.grades.length;
    const valid = n.grades.filter((g) => g !== '未知').length;
    const ga = n.grades.filter((g) => g === 'A').length;
    const gab = n.grades.filter((g) => g === 'A' || g === 'B').length;
    const market = {
        country: `M-${n.mk}`,
        country_zh: n.mk,
        score: n.score,
        score_breakdown: {
            demand_signal: 3, product_fit: 3, competition_entry: 3, feasibility: 3,
            evidence_sufficiency: SUFFICIENCY_BY_STRENGTH[n.st] ?? 3,
        },
        evidence_strength: n.st,
        insufficient_evidence: n.insuf,
        evidence: n.grades.map((g, i) => ({
            title: `来源 ${i + 1}`,
            url: `https://real.example/${n.c}/${n.mk}/${i}`,
            snippet: '摘要',
            grade: g,
            date: '',
            market_scope: scopes[i],
            source_origin: 'search',
            supports: '支持某结论',
        })),
        facts: Array.from({ length: n.facts }, (_, i) => ({
            text: `事实 ${i + 1}`,
            evidence_index: [0],
        })),
        inferences: [],
        unknowns: n.insuf ? ['待人工验证项'] : [],
    };
    if (opts.withCoverage) {
        market.evidence_coverage = {
            evidence_total: n.grades.length,
            valid_sources: valid,
            grade_a: ga,
            grade_ab: opts.coverageGradeAb ?? gab,
            local_sources: n.loc,
            foreign_sources: n.frn,
            unknown_scope: n.unk,
            has_facts: n.facts > 0,
            coverage_note: n.insuf ? '证据不足以支撑结论。' : '',
        };
    }
    return {
        data_mode: 'real',
        data_source: 'live_official_search',
        generated_at: '2026-12-04T09:00:00+08:00',
        status: { stage: 'done', step: 6, total_steps: 6, detail: '', ok: true, error_code: null },
        product: { name: n.c, description: '测试', price: '' },
        markets: [market],
        recommendation: { country: `M-${n.mk}`, reason: '理由', confidence: '中', not_recommended: [] },
        action_plan: Array.from({ length: 5 }, (_, i) => ({
            day: i + 1, task: `任务 ${i + 1}`, output: `产出 ${i + 1}`,
        })),
    };
}
/* ---------------- 1. 九格逐条 ---------------- */
console.log('[1] 九格：后端布尔值被原样采信');
for (const n of NINE) {
    const out = validateResult(build(n));
    const label = `${n.c}-${n.mk}`;
    check(`${label} 通过校验`, out.kind === 'report', out.kind);
    if (out.kind !== 'report')
        continue;
    const m = out.data.markets[0];
    check(`  strength 原样 ${n.st}`, m.evidence_strength === n.st, m.evidence_strength);
    check(`  insufficient_evidence 原样 ${n.insuf}`, m.insufficient_evidence === n.insuf, String(m.insufficient_evidence));
    check(`  提示可见`, m.showInsufficientHint === n.insuf, `show=${m.showInsufficientHint}`);
}
/* ---------------- 2. 反直觉用例逐条强调 ---------------- */
console.log('\n[2] 反直觉用例');
{
    const de = NINE.find((n) => n.c === '保温杯' && n.mk === '德国');
    const out = validateResult(build(de));
    check('保温杯德国 strength=中', out.kind === 'report' && out.data.markets[0].evidence_strength === '中');
    check('保温杯德国 insuf=true（3 条来源达标，但 facts 为空）', out.kind === 'report' && out.data.markets[0].insufficient_evidence === true);
    check('提示必须出现', out.kind === 'report' && out.data.markets[0].showInsufficientHint === true);
    check('不得因 strength≠不足 而抑制提示', out.kind === 'report' && !(out.data.markets[0].evidence_strength !== '不足' && !out.data.markets[0].showInsufficientHint));
}
/* ---------------- 3. grade_ab 不可相加 ---------------- */
console.log('\n[3] grade_ab 语义');
{
    const us = NINE.find((n) => n.c === '咖啡机' && n.mk === '美国');
    const okOut = validateResult(build(us, { withCoverage: true }));
    check('咖啡机美国 A=1, AB=1（另两条 C 级）', okOut.kind === 'report' && okOut.data.markets[0].evidence_coverage?.grade_a === 1
        && okOut.data.markets[0].evidence_coverage?.grade_ab === 1);
    check('正确值不触发 COVERAGE_MISMATCH', !okOut.warnings.some((w) => w.code === 'COVERAGE_MISMATCH'));
    const wrongOut = validateResult(build(us, { withCoverage: true, coverageGradeAb: 2 }));
    check('写成 A+AB=2 被抓', wrongOut.warnings.some((w) => w.code === 'COVERAGE_MISMATCH'));
    const w = wrongOut.warnings.find((x) => x.code === 'COVERAGE_MISMATCH');
    check('  告警文案点明不可相加', Boolean(w?.message.includes('不可相加')), w?.message);
}
/* ---------------- 4. coverage_note ---------------- */
console.log('\n[4] coverage_note 透传');
{
    const insuf = NINE.find((n) => n.insuf && n.facts === 0);
    const out = validateResult(build(insuf, { withCoverage: true }));
    check('note 原样透传', out.kind === 'report' && out.data.markets[0].evidence_coverage?.coverage_note === '证据不足以支撑结论。');
    const noNote = NINE.find((n) => !n.insuf);
    const o2 = validateResult(build(noNote, { withCoverage: true }));
    check('note 为空时也透传空串（不填默认文案）', o2.kind === 'report' && o2.data.markets[0].evidence_coverage?.coverage_note === '');
}
/* ---------------- 5. 无 coverage 时现算 ---------------- */
console.log('\n[5] 后端未给 coverage 时前端现算');
{
    const n = NINE.find((x) => x.c === '咖啡机' && x.mk === '美国');
    const out = validateResult(build(n));
    const c = out.kind === 'report' ? out.data.markets[0].evidence_coverage : undefined;
    check('现算出 total=3', c?.evidence_total === 3, String(c?.evidence_total));
    check('现算出 valid=3', c?.valid_sources === 3, String(c?.valid_sources));
    check('现算出 local=2 / unknown=1', c?.local_sources === 2 && c?.unknown_scope === 1, `${c?.local_sources}/${c?.unknown_scope}`);
}
/* ---------------- 6. 增值差额 ---------------- */
console.log('\n[6] 分值口径');
{
    for (const n of NINE) {
        const out = validateResult(build(n));
        if (out.kind !== 'report') {
            check(`${n.mk} 校验通过`, false);
            continue;
        }
        // 单市场用例的 breakdown 是占位值，不验 score，只确认没有因分数不符拦单
        check(`${n.c}-${n.mk} 分数差异只告警不拦单`, out.kind === 'report');
    }
    console.log('  （九格 score 与占位 breakdown 不匹配，属预期：这些用例只验 strength/insuf）');
}
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
