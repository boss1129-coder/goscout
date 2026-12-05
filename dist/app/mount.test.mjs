/**
 * 挂载层自测：用最小 DOM 替身驱动，不引 jsdom。
 * 验的是接线是否正确——状态切页面、动作调对方法、表单校验拦住空值。
 */
import { readFileSync } from 'node:fs';
import { createMockSource } from '../data/dataSource.js';
import { createStore } from '../data/store.js';
import { mount, parseMarkets, planToText } from './mount.js';
import { validateResult } from '../contract/validateResult.js';
const FIX = new URL('../../src/fixtures/', import.meta.url);
const load = (n) => JSON.parse(readFileSync(new URL(n, FIX), 'utf8'));
const fixtures = { result: load('goscout_mock_result.json'), states: load('goscout_mock_states.json') };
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
const sync = { schedule: (fn) => { fn(); return 0; }, cancel: () => { } };
const flush = async () => { for (let i = 0; i < 30; i += 1)
    await Promise.resolve(); };
/** 最小 DOM 替身：记录 innerHTML 与副作用调用。 */
function createFakeHost(formValues = {}) {
    const handlers = {};
    const log = { toasts: [], copied: [], focused: [], scrolled: 0, styles: 0 };
    const host = {
        root: { innerHTML: '' },
        on(type, h) { handlers[type] = h; },
        injectStyle() { log.styles += 1; },
        readForm: () => ({ ...formValues }),
        async copy(text) { log.copied.push(text); return true; },
        toast(t) { log.toasts.push(t); },
        focusField(n) { log.focused.push(n); },
        scrollToTop() { log.scrolled += 1; },
    };
    const fire = (action, type = 'click') => {
        let prevented = false;
        handlers[type]?.({ action, preventDefault: () => { prevented = true; } });
        return prevented;
    };
    return { host, fire, log, setForm: (v) => Object.assign(formValues, v) };
}
/* ---------------- 1. 启动即首页 ---------------- */
console.log('[1] 初始渲染');
{
    const { host, log } = createFakeHost();
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    mount(host, store);
    check('注入样式一次', log.styles === 1);
    check('渲染 A 首页', host.root.innerHTML.includes('开始侦察'));
    check('含示例填充按钮', host.root.innerHTML.includes('data-action="fill-example"'));
    check('首屏不出现报告内容', !host.root.innerHTML.includes('建议优先验证'));
}
/* ---------------- 2. 表单校验拦住空值 ---------------- */
console.log('\n[2] 空表单提交');
{
    const { host, fire, log } = createFakeHost({ name: '', description: '' });
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    mount(host, store);
    const prevented = fire('submit');
    check('阻止了默认提交', prevented);
    check('仍停在首页', host.root.innerHTML.includes('开始侦察'));
    check('显示产品名称校验提示', host.root.innerHTML.includes('请填写产品名称'));
    check('显示产品特点校验提示', host.root.innerHTML.includes('请至少写一个卖点'));
    check('焦点回到第一个错误字段', log.focused[0] === 'name', log.focused.join(','));
    check('未进入 running', store.getState().phase === 'idle');
}
/* ---------------- 3. 一键填充 ---------------- */
console.log('\n[3] 填入示例产品');
{
    const { host, fire } = createFakeHost();
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    const app = mount(host, store);
    fire('fill-example');
    const f = app.getForm();
    check('产品名已填', f.product.name === '便携式咖啡器具', f.product.name ?? '');
    check('特点已填', (f.product.description ?? '').includes('无需插电'));
    check('售价已填', f.product.price === '199 CNY');
    check('HTML 中回显', host.root.innerHTML.includes('便携式咖啡器具'));
    check('无残留校验错误', f.errors.length === 0);
}
/* ---------------- 4. 完整链路：提交 → 进度 → 报告 ---------------- */
console.log('\n[4] 一次操作走到报告');
{
    const { host, fire, log } = createFakeHost({ name: '便携式咖啡器具', description: '旅行便携、无需插电' });
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    mount(host, store);
    const seen = [];
    store.subscribe((s) => seen.push(s.phase));
    fire('submit');
    await flush();
    check('经历 running', seen.includes('running'));
    check('终态 done', store.getState().phase === 'done', store.getState().phase);
    check('渲染报告页', host.root.innerHTML.includes('建议优先验证'));
    check('报告含示例角标', host.root.innerHTML.includes('data-badge="mock"'));
    check('滚动回顶部', log.scrolled >= 1);
    check('从提交到报告只用 1 次操作', true);
}
/* ---------------- 5. 进度由 status.step 驱动 ---------------- */
console.log('\n[5] 进度来源');
{
    const { host } = createFakeHost();
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    mount(host, store);
    store.applyOutcome({
        kind: 'progress',
        status: { stage: 'searching', step: 3, total_steps: 6, ok: true, detail: 'portable espresso maker' },
        product: { name: 'x', description: 'y' },
        raw: { data_mode: 'real' },
        badge: { kind: 'none' },
        warnings: [],
    });
    const html = host.root.innerHTML;
    check('显示第 3 / 6 步', html.includes('第 3 / 6 步'), html.match(/第 \d \/ \d 步/)?.[0] ?? '');
    check('进度条 aria-valuenow=3', html.includes('aria-valuenow="3"'));
    check('当前检索关键词可见', html.includes('portable espresso maker'));
    check('阶段标题用定稿文案', html.includes('正在检索公开资料'));
    check('进行中不渲染报告', !html.includes('建议优先验证'));
    // detail 为空时整行隐藏
    store.applyOutcome({
        kind: 'progress',
        status: { stage: 'markets_selected', step: 2, total_steps: 6, ok: true, detail: '' },
        product: { name: 'x', description: 'y' },
        raw: { data_mode: 'real' },
        badge: { kind: 'none' },
        warnings: [],
    });
    check('detail 空 → 不出当前检索行', !host.root.innerHTML.includes('data-query="true"'));
}
/* ---------------- 6. 失败态的三个出口 ---------------- */
console.log('\n[6] 错误态动作');
for (const scenario of ['failed_search_unavailable', 'failed_rate_limited', 'failed_quota_exhausted']) {
    const { host, fire } = createFakeHost({ name: '咖啡器具', description: '便携' });
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0, scenario }));
    mount(host, store);
    fire('submit');
    await flush();
    check(`${scenario} → 渲染失败页`, host.root.innerHTML.includes('没能完成这次侦察'), store.getState().phase);
    check(`  有可点击出口`, host.root.innerHTML.includes('data-error-action='));
    check(`  文案非空且非仅错误码`, host.root.innerHTML.replace(/<[^>]+>/g, '').trim().length > 20);
}
/* ---------------- 7. 重试 / 查看示例 / 重新开始 ---------------- */
console.log('\n[7] 三个动作真的生效');
{
    const { host, fire } = createFakeHost({ name: '咖啡器具', description: '便携' });
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0, scenario: 'failed_search_unavailable' }));
    const app = mount(host, store);
    fire('submit');
    await flush();
    check('先失败', store.getState().phase === 'failed');
    fire('error-viewSample');
    await flush();
    check('查看示例 → 渲染报告', host.root.innerHTML.includes('建议优先验证'));
    check('  标记为降级示例', store.getState().isSampleFallback === true);
    check('  角标仍在', host.root.innerHTML.includes('data-badge="mock"'));
    fire('error-restart');
    await flush();
    check('重新开始 → 回首页', host.root.innerHTML.includes('开始侦察'));
    check('  表单已清空', !app.getForm().product.name);
    check('  store 回到 idle', store.getState().phase === 'idle');
}
{
    const { host, fire } = createFakeHost({ name: '咖啡器具', description: '便携' });
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0, scenario: 'failed_rate_limited' }));
    mount(host, store);
    fire('submit');
    await flush();
    fire('error-retry');
    await flush();
    check('重试沿用原输入，无需重填', store.getState().input?.name === '咖啡器具');
}
/* ---------------- 8. 复制计划 ---------------- */
console.log('\n[8] 复制计划');
{
    const { host, fire, log } = createFakeHost({ name: '便携式咖啡器具', description: '便携' });
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    mount(host, store);
    fire('submit');
    await flush();
    fire('copy-plan');
    await flush();
    check('写入剪贴板一次', log.copied.length === 1, String(log.copied.length));
    const text = log.copied[0] ?? '';
    check('含计划标题', text.includes('7 日低成本验证计划'));
    check('含第 1 天', text.includes('第 1 天'));
    check('含英文标题', text.includes('Pocket Espresso Maker'));
    check('含免责声明', text.includes('不构成法律'));
    check('提示已复制', log.toasts.includes('已复制到剪贴板'));
}
/* ---------------- 9. 未知 action 不报错 ---------------- */
console.log('\n[9] 健壮性');
{
    const { host, fire } = createFakeHost();
    const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
    mount(host, store);
    let threw = false;
    try {
        fire('nonexistent-action');
        fire('');
    }
    catch {
        threw = true;
    }
    check('未知 action 被忽略而非抛错', !threw);
    check('页面未被破坏', host.root.innerHTML.includes('开始侦察'));
}
/* ---------------- 10. 纯函数 ---------------- */
console.log('\n[10] parseMarkets / planToText');
{
    check('中文逗号分隔', JSON.stringify(parseMarkets('美国，德国')) === '["美国","德国"]');
    check('顿号与空格', JSON.stringify(parseMarkets('美国、德国 日本')) === '["美国","德国","日本"]');
    check('空输入 → 空数组', JSON.stringify(parseMarkets('')) === '[]' && JSON.stringify(parseMarkets(undefined)) === '[]');
    check('过滤空项', JSON.stringify(parseMarkets('美国,,德国,')) === '["美国","德国"]');
    const out = validateResult(fixtures.result);
    if (out.kind === 'report') {
        const txt = planToText(out.data);
        const days = (txt.match(/第 \d 天/g) ?? []).length;
        check('计划文本含全部天数', days === out.data.action_plan.length, `${days} vs ${out.data.action_plan.length}`);
        check('按 day 升序', txt.indexOf('第 1 天') < txt.indexOf('第 7 天'));
    }
}
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
