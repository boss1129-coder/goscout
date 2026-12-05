/**
 * evidence_strength 覆盖集的前端消费测试。
 *
 * goscout_mock_strength_cases.json 是组长的规则覆盖集：4 个市场、1 条 action_plan，
 * 刻意超出单份报告的边界，因此整体喂 validateResult 必然被终态断言拦掉——
 * 这是正确行为。规则本身逐市场单独验。
 *
 * 文件里还留了两处故意不合格的数据（空 url、unknowns 漏填），
 * 用于确认前端判定正确且不崩，而不是替组长修数据。
 */
import { readFileSync } from 'node:fs';
import { validateResult, countValidEvidence, deriveStrength } from './validateResult.js';
import { SUFFICIENCY_BY_STRENGTH, type EvidenceStrength } from './types.js';
import { renderReport } from '../ui/report.js';

const FIX = new URL('../../src/fixtures/', import.meta.url);
const cases = JSON.parse(readFileSync(new URL('goscout_mock_strength_cases.json', FIX), 'utf8'));

let pass = 0, fail = 0;
const check = (n: string, c: boolean, d = '') => {
  if (c) { pass += 1; console.log(`  ok    ${n}`); }
  else { fail += 1; console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`); }
};

interface RawEvidence { url: string; title: string; grade: string }
interface RawMarket {
  country: string;
  country_zh?: string;
  evidence: RawEvidence[];
  evidence_strength: EvidenceStrength;
  insufficient_evidence: boolean;
  score_breakdown: { evidence_sufficiency: number };
  unknowns: string[];
}

/* ---------------- 1. 整份被终态断言拦住 ---------------- */
console.log('[1] 整份覆盖集');
const whole = validateResult(cases);
check('被终态断言拦住（4 市场 / 1 条计划）', whole.kind === 'invalid', whole.kind);
if (whole.kind === 'invalid') {
  check('  报 markets 超限', whole.errors.some((e) => e.code === 'TERMINAL_MARKETS_OVERFLOW'));
  check('  报 action_plan 过短', whole.errors.some((e) => e.code === 'TERMINAL_PLAN_TOO_SHORT'));
  console.log('  errors:', whole.errors.map((e) => e.code).join(', '));
}

/* ---------------- 2. 逐市场验规则 ---------------- */
console.log('\n[2] 四档强度逐一核对');
const markets = (cases.markets ?? []) as RawMarket[];
check('覆盖集含 4 个市场', markets.length === 4, String(markets.length));

const seen = new Set<string>();
for (const m of markets) {
  const label = m.country_zh ?? m.country;
  const ev = m.evidence as never;
  const { n, a, k } = countValidEvidence(ev);
  const expected = deriveStrength(ev);
  seen.add(m.evidence_strength);
  check(`${label}：规则算「${expected}」= 后端「${m.evidence_strength}」`, expected === m.evidence_strength, `n=${n} a=${a} k=${k}`);
  check(`  ${label}：insufficient 自洽`, m.insufficient_evidence === (m.evidence_strength === '不足'), `flag=${m.insufficient_evidence}`);
  const wantSuff = SUFFICIENCY_BY_STRENGTH[m.evidence_strength];
  check(`  ${label}：sufficiency 绑定 ${wantSuff}`, m.score_breakdown.evidence_sufficiency === wantSuff, String(m.score_breakdown.evidence_sufficiency));
}
check('四档全部覆盖（高/中/低/不足）', seen.size === 4, [...seen].join('/'));

/* ---------------- 3. 组长故意留的不合格项 ---------------- */
console.log('\n[3] 不合格数据的前端判定');
const emptyUrl = markets.find((m) => m.evidence.some((e) => !e.url.trim()));
check('存在空 url 的市场', Boolean(emptyUrl));
if (emptyUrl) {
  const { n } = countValidEvidence(emptyUrl.evidence as never);
  check('  空 url 不计入有效来源 → n = 0', n === 0, `n=${n} / 总 ${emptyUrl.evidence.length}`);
  check('  因此判为「不足」', deriveStrength(emptyUrl.evidence as never) === '不足');
  check('  与后端判定一致', emptyUrl.evidence_strength === '不足');
}

const noUnknowns = markets.filter((m) => m.unknowns.length === 0);
check(`${noUnknowns.length} 个市场 unknowns 为空（B 说的漏填）`, noUnknowns.length > 0);

/* ---------------- 4. 不足档单独渲染 ---------------- */
console.log('\n[4] 「不足」档渲染');
{
  const single = JSON.parse(JSON.stringify(cases));
  const insufficientIdx = (single.markets as RawMarket[]).findIndex((m) => m.evidence_strength === '不足');
  single.markets = [single.markets[insufficientIdx]];
  single.recommendation.country = single.markets[0].country;
  single.recommendation.not_recommended = [];
  single.action_plan = Array.from({ length: 5 }, (_, i) => ({ day: i + 1, task: `任务 ${i + 1}`, output: `产出 ${i + 1}` }));
  const out = validateResult(single);
  check('单市场可通过校验', out.kind === 'report', out.kind === 'invalid' ? JSON.stringify(out.errors.map((e) => e.code)) : out.kind);
  if (out.kind === 'report') {
    const html = renderReport(out.data);
    check('  出「资料不足」提示', html.includes('当前公开资料不足'));
    check('  unknowns 为空走「暂无数据」兜底', html.includes('暂无数据'));
    check('  空 url 的证据仍渲染但不计入有效数', out.data.markets[0].validEvidenceCount === 0);
    check('  有效数显示在小标题里', html.includes('有效 0 条'));
    check('  整页不含 undefined / null', !/undefined|>null</.test(html));
    check('  grade=未知 用查表标签', html.includes('未知'));
  }
}

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
