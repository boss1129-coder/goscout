/** C 报告页渲染自测：逐条断言验收项，而不是看截图。 */
import { readFileSync } from 'node:fs';
import { validateResult } from '../contract/validateResult.js';
import { renderReport, esc } from './report.js';
import { REPORT, SCORE_DIMENSIONS } from '../copy/index.js';
const FIX = new URL('../../src/fixtures/', import.meta.url);
const base = JSON.parse(readFileSync(new URL('goscout_mock_result.json', FIX), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(base));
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
const render = (payload) => {
    const out = validateResult(payload);
    if (out.kind !== 'report')
        throw new Error(`fixture 未通过校验: ${out.kind}`);
    return renderReport(out.data);
};
/* ---------------- 1. 基础结构 ---------------- */
console.log('[1] 结构');
const html = render(clone());
check('渲染出三个市场卡', (html.match(/class="market"/g) ?? []).length === 3);
check('有推荐区', html.includes(REPORT.recommendTitle));
check('有跨境文案区', html.includes('目标市场文案建议'));
check('免责声明在页脚（用结果自带 disclaimer）', /<footer[\s\S]*不构成法律/.test(html));
/* ---------------- 2. 评分必须完整 ---------------- */
console.log('\n[2] 评分口径');
check('显示「优先验证匹配分」全称', html.includes(REPORT.scoreName));
check('未简写成「得分」', !/\b得分\b/.test(html));
check('评分说明默认展开（details open）', html.includes('<details class="score__note" open>'));
check('说明含「不代表市场规模」', html.includes('不代表市场规模、销量或成功概率'));
for (const d of SCORE_DIMENSIONS) {
    check(`五维标签「${d.label}」与权重 ${d.weight}`, html.includes(d.label) && html.includes(d.weight));
}
check('竞争误读提示在场', html.includes(REPORT.competitionNote));
/* ---------------- 3. 三类结论分区 ---------------- */
console.log('\n[3] 事实/推断/待验证');
check('来源事实区', html.includes('来源事实') && html.includes('conclusion--facts'));
check('AI 推断区', html.includes('AI 推断') && html.includes('conclusion--inferences'));
check('待验证区', html.includes('待验证') && html.includes('conclusion--unknowns'));
check('三区是不同容器类名', new Set(['conclusion--facts', 'conclusion--inferences', 'conclusion--unknowns'].filter((c) => html.includes(c))).size === 3);
/* ---------------- 4. 证据卡 ---------------- */
console.log('\n[4] 证据卡');
check('链接可点击且新窗口', html.includes('target="_blank"') && html.includes('rel="noopener noreferrer"'));
check('显示站点', html.includes('来源站点'));
check('显示支持的结论', html.includes('支持的结论'));
check('grade 四态都用查表标签', html.includes('A 较强证据') && html.includes('C 用户声音'));
check('date 全空 → 显示日期未知', html.includes('日期未知'));
check('indexed_at 只在折叠区', html.includes('索引时间') && html.includes('非发布日期'));
check('indexed_at 出现在 details 内', /<details class="ev__indexed">[\s\S]*?索引时间/.test(html));
check('主卡不把 indexed_at 当采集日期', !/采集日期：2026-12-03/.test(html));
/* ---------------- 5. 证据不足提示 ---------------- */
console.log('\n[5] 资料不足提示');
check('日本出提示', html.includes(REPORT.insufficientEvidence));
const count = (html.match(/data-insufficient="true"/g) ?? []).length;
check('只有日本一个市场出提示', count === 1, String(count));
/* ---------------- 6. 角标三态 ---------------- */
console.log('\n[6] 角标');
const mockHtml = render(clone());
check('builtin_mock 回退 → 示例角标', mockHtml.includes('data-badge="mock"') && mockHtml.includes('示例数据'));
const snap = clone();
snap.data_source = 'cached_snapshot';
snap.data_mode = 'real';
snap.snapshot_collected_at = '2026-11-28';
const snapHtml = render(snap);
check('cached_snapshot → 快照角标', snapHtml.includes('data-badge="snapshot"') && snapHtml.includes('快照数据'));
check('  角标带采集日期', snapHtml.includes('2026-11-28'));
check('  明确说明不是实时数据', snapHtml.includes('不是实时数据'));
const live = clone();
live.data_source = 'live_official_search';
live.data_mode = 'real';
check('live → 无角标', !render(live).includes('data-badge='));
check('角标在报告最前面（sticky 前提）', render(snap).indexOf('data-badge=') < render(snap).indexOf('report__head'));
/* ---------------- 7. 缺字段兜底 ---------------- */
console.log('\n[7] 缺字段');
const sparse = clone();
sparse.markets[0].evidence[0].site = '';
sparse.markets[0].evidence[0].supports = '';
sparse.markets[0].evidence[1].indexed_at = '';
delete sparse.localized_copy;
delete sparse.disclaimer;
sparse.product.price = '';
const sparseHtml = render(sparse);
check('site 空 → 暂无数据', sparseHtml.includes('暂无数据'));
check('localized_copy 缺失 → 不渲染该区且不崩', !sparseHtml.includes('目标市场文案建议'));
check('disclaimer 缺失 → 用全局文案', sparseHtml.includes('不构成法律、税务、合规或投资建议'));
check('price 空 → 暂无数据', sparseHtml.includes('暂无数据'));
check('无 undefined / null 字样', !/undefined|>null</.test(sparseHtml));
/* ---------------- 8. 市场数量不写死 ---------------- */
console.log('\n[8] 市场数量自适应');
const one = clone();
one.markets = [one.markets[2]];
one.recommendation.country = one.markets[0].country;
one.recommendation.not_recommended = [];
const oneHtml = render(one);
check('单市场能渲染', (oneHtml.match(/class="market"/g) ?? []).length === 1);
check('不写死三列（容器带实际数量）', oneHtml.includes('data-count="1"'));
const two = clone();
two.markets = two.markets.slice(0, 2);
two.recommendation.country = two.markets[0].country;
check('两市场能渲染', (render(two).match(/class="market"/g) ?? []).length === 2);
/* ---------------- 9. XSS 与转义 ---------------- */
console.log('\n[9] 转义');
const evil = clone();
evil.markets[0].evidence[0].title = '<img src=x onerror=alert(1)>';
evil.markets[0].evidence[0].snippet = '</li><script>alert(2)</script>';
evil.markets[0].country_zh = '<b>美国</b>';
const evilHtml = render(evil);
check('标题里的标签被转义', !evilHtml.includes('<img src=x'));
check('  img 标签未被还原（onerror 只在转义文本里）', !evilHtml.includes('<img'));
check('  转义后的 img 文本保留可读性', evilHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));
check('摘要里的 script 被转义', !evilHtml.includes('<script>alert(2)</script>'));
check('国家名被转义', !evilHtml.includes('<b>美国</b>'));
check('esc 处理五种字符', esc(`<>&"'`) === '&lt;&gt;&amp;&quot;&#39;');
/* ---------------- 10. 禁用词 ---------------- */
console.log('\n[10] 禁用词不出现');
const banned = ['市场规模', '市占率', '年增长率', '月销量', '预计销售额', '成功率', '稳赚', '必火', '已通过 FDA 认证', '已获 CE 认证'];
// 两处合法出现：评分说明里的否定句，与「待验证」区里待人工核实的条目。
// 结论性叙述（含具体数字断言）不得出现。
for (const w of banned) {
    const illegal = [];
    const re = new RegExp(w, 'g');
    for (const hit of html.matchAll(re)) {
        const at = hit.index ?? 0;
        const before = html.slice(Math.max(0, at - 120), at);
        const after = html.slice(at, Math.min(html.length, at + 120));
        const ctx = before + after;
        // 合法出现只有两种情况：
        //  1) 出现在否定句里（评分说明「不代表市场规模…」）
        //  2) 出现在「待验证」区，列的是本次检索未能确认的项，本身不是断言
        const negated = /(不代表|不构成|不是|而非)/.test(ctx);
        const lastContainer = [...html.slice(0, at).matchAll(/conclusion--(\w+)/g)].pop();
        const inUnknowns = lastContainer?.[1] === 'unknowns';
        if (!negated && !inUnknowns)
            illegal.push(ctx.replace(/\s+/g, ' ').slice(0, 80));
    }
    check(`「${w}」未作为结论性表述出现`, illegal.length === 0, JSON.stringify(illegal));
}
check('未出现「数据来源：AI 分析」', !html.includes('数据来源：AI 分析'));
/* ---------------- 11. 空结果 ---------------- */
console.log('\n[11] 空结果');
check('无市场时显示明确提示', (() => {
    const out = validateResult(clone());
    if (out.kind !== 'report')
        return false;
    return renderReport({ ...out.data, markets: [] }).includes(REPORT.emptyResult);
})());
/* ---------------- 12/06：三市场对比条的颜色分层 ---------------- */
console.log('\n[VIZ] 对比条颜色');
const vizHtml = render(clone());
check('对比条存在', vizHtml.includes('data-viz="comparison"'));
// 主分数条：深绿 .viz__fill，不带修饰类
// 本地证据条：必须带 .viz__fill--local（浅绿），不能与主分数同色
check('本地证据条用浅绿类', vizHtml.includes('viz__fill--local'));
check('浅绿条不是主分数条的同款类名', /viz__fill viz__fill--local/.test(vizHtml));
// 本地来源为 0 的市场：加 muted，显示灰点
check('本地来源为 0 时走灰点', /viz__fill viz__fill--local viz__fill--muted/.test(vizHtml));
// 图例必须同时说明三种状态，否则读者会以为浅绿是另一条分数
check('图例说明深绿=匹配分', vizHtml.includes('优先验证匹配分'));
check('图例说明浅绿=本地来源条', /浅绿/.test(vizHtml));
check('图例说明灰点=无数据', /灰点/.test(vizHtml));
/* ---------------- 12/06：报告另存为 PDF ---------------- */
console.log('\n[PDF] 报告打印');
const pdfHtml = render(clone());
check('报告页有「保存为 PDF」按钮', pdfHtml.includes('data-action="print-report"'));
check('按钮文案正确', pdfHtml.includes('保存为 PDF'));
check('有提示说明另存为 PDF', pdfHtml.includes('打印可另存 PDF') || pdfHtml.includes('另存为 PDF'));
// 位置：导出按钮放在报告末尾（行动计划之后、页脚之前），符合「读完再存」的顺序。
// 放在页头会让读者还没看内容就先看到导出入口，也挤占首屏。
const atTools = pdfHtml.indexOf('data-action="print-report"');
const atPlan = pdfHtml.indexOf('id="plan"');
const atFoot = pdfHtml.indexOf('report__foot');
check('导出按钮在行动计划之后', atPlan > -1 && atTools > atPlan, `plan=${atPlan} tools=${atTools}`);
check('导出按钮在页脚之前', atFoot > -1 && atTools < atFoot, `tools=${atTools} foot=${atFoot}`);
check('导出区带末尾标记类', pdfHtml.includes('report__tools--end'));
const partial = clone();
partial.markets[0].score_unknown = ['product_fit'];
const partialHtml = render(partial);
check('待补证市场的总分只显示数字', !partialHtml.includes('≥'));
check('环形图与横向对比显示同一个总分', new RegExp('score__value">' + partial.markets[0].score + '<').test(partialHtml)
    && new RegExp('viz__num">' + partial.markets[0].score + '<').test(partialHtml));
check('分项标注待补证并说明计分规则', partialHtml.includes('标为初筛估分的维度计入总分') && /dim__num">\d（估）</.test(partialHtml));
check('报告页有「生成知乎草稿」按钮', pdfHtml.includes('data-action="copy-zhihu"'));
check('知乎草稿按钮文案正确', pdfHtml.includes('生成知乎草稿'));
check('提示说明草稿用途', pdfHtml.includes('草稿可直接粘贴到知乎回答/文章'));
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
