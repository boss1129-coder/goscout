/**
 * 应用入口。
 *
 * 数据源切换只在这一处：
 *   默认 mock（内置示例，页面带「示例数据」角标）
 *   ?source=real        → 走真实接口，baseUrl 默认 /api
 *   ?source=real&api=…  → 指定后端地址，联调期跨端口用
 *
 * 12/4 下午接后端时只需确认 baseUrl 与两个端点，不改任何页面代码。
 */
import { createMockSource, createRealSource } from '../data/dataSource.js';
import { createStore } from '../data/store.js';
import { createBrowserHost } from './browserHost.js';
import { mount } from './mount.js';
import mockResult from '../fixtures/goscout_mock_result.json' with { type: 'json' };
import mockStates from '../fixtures/goscout_mock_states.json' with { type: 'json' };
function pickSource(backendReady) {
    const q = new URLSearchParams(location.search);
    const want = q.get('source');
    const fixtures = { result: mockResult, states: mockStates };
    // 显式指定 real，或后端探测可用时，都走真实分析
    if (want === 'real' || (want !== 'mock' && backendReady)) {
        const baseUrl = q.get('api') || '/api';
        const sharecode = q.get('sharecode');
        return {
            source: createRealSource({
                baseUrl,
                query: sharecode ? `sharecode=${encodeURIComponent(sharecode)}` : '',
                sampleFixture: mockResult,
                interval: 1500,
            }),
            label: `real @ ${baseUrl}`,
        };
    }
    // 开发期可用 ?scenario=failed_rate_limited 等直接看错误态
    const scenario = (q.get('scenario') ?? 'success');
    return {
        source: createMockSource(fixtures, { scenario: scenario, stepDelay: 900 }),
        label: `mock${q.get('scenario') ? ` / ${q.get('scenario')}` : ''}`,
    };
}
/**
 * 探测本机是否有可用的分析后端。
 * 有后端时默认走真实分析（评委输入任意产品都会真的检索并生成报告）；
 * 静态托管时探不到，自动回退到内置示例，页面不会白屏。
 */
async function probeBackend() {
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2500);
        const sharecode = new URLSearchParams(location.search).get('sharecode');
        const healthUrl = sharecode ? `/api/health?sharecode=${encodeURIComponent(sharecode)}` : '/api/health';
        const res = await fetch(healthUrl, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok)
            return false;
        const body = (await res.json());
        return body.ok === true && body.secretConfigured === true;
    }
    catch {
        return false;
    }
}
export async function boot() {
    const root = document.getElementById('app');
    if (!root)
        throw new Error('缺少 #app 容器');
    /**
     * 移除首屏加载界面（app.html 里的 .boot）。
     *
     * 原则：加载层只是「界面还没出来时的占位」，一旦真实界面渲染完成就立刻撤掉，
     * 不做任何最短停留 —— 加载越快、这一屏越不该被看到，那才是最理想的状态。
     * 若强行让它多停几百毫秒，反而是在用"看起来加载了"换真实速度，得不偿失。
     *
     * 调试用：地址带 ?boot=hold 时永不自动消失，方便截图或检查设计。
     */
    const bootHold = new URLSearchParams(location.search).get('boot') === 'hold';
    const dismissBoot = () => {
        const bootEl = document.getElementById('boot');
        if (!bootEl || bootHold)
            return;
        document.body.classList.add('boot-done');
        // 解除加载期间对页面滚动的锁定，恢复正常上下滚动
        document.body.classList.remove('boot-lock');
        const cleanup = () => bootEl.remove();
        // 与 CSS 里 .42s 的过渡时长对齐；用 transitionend 更稳，超时兜底防事件丢失
        bootEl.addEventListener('transitionend', cleanup, { once: true });
        setTimeout(cleanup, 600);
    };
    const backendReady = await probeBackend();
    const { source, label } = pickSource(backendReady);
    const store = createStore(source);
    mount(createBrowserHost(root), store);
    dismissBoot();
    // 数据源写进 dataset，截图与排障时一眼能看出这一跑用的是什么源。
    document.body.dataset.source = label;
    // 一键演示：?auto=产品名 自动填表并提交，便于录屏，不改变正常交互
    const auto = new URLSearchParams(location.search).get('auto');
    if (auto && store.getState().phase === 'idle') {
        const preset = auto === '1'
            ? { name: '宠物自动循环饮水机', description: '自动循环过滤、静音设计、适合猫和小型犬', price: '299 CNY' }
            : { name: auto, description: '参考产品页描述填写卖点与使用场景', price: '' };
        requestAnimationFrame(() => {
            const set = (id, v) => {
                const el = document.getElementById(id);
                if (el)
                    el.value = v;
            };
            set('f-name', preset.name);
            set('f-description', preset.description);
            set('f-price', preset.price);
            document.querySelector('[data-action="submit"]')?.click();
        });
    }
    // 记录进行中的任务，供刷新后恢复；回到首页时清除
    if (source.kind === 'real') {
        store.subscribe((st) => {
            try {
                if (st.jobId && st.input && st.phase !== 'idle') {
                    sessionStorage.setItem('goscout:job', JSON.stringify({ jobId: st.jobId, input: st.input, at: Date.now() }));
                }
                else if (st.phase === 'idle') {
                    sessionStorage.removeItem('goscout:job');
                }
            }
            catch {
                /* 忽略存储异常 */
            }
        });
    }
    // 误刷新后恢复仍在跑的任务：只续订结果，不重新检索（不重复消耗额度）
    if (source.kind === 'real') {
        try {
            const saved = JSON.parse(sessionStorage.getItem('goscout:job') || 'null');
            if (saved && saved.jobId && Date.now() - saved.at < 30 * 60_000) {
                store.resume(saved.jobId, saved.input);
            }
        }
        catch {
            /* sessionStorage 不可用时忽略 */
        }
    }
}
/** 启动链路任何异常都必须解锁滚动，否则用户会遇到「页面划不动」的死局。 */
function unlockBootOnError(err) {
    console.error('[boot] failed', err);
    document.body.classList.remove('boot-lock');
    document.body.classList.add('boot-done');
    const bootEl = document.getElementById('boot');
    if (bootEl) {
        bootEl.textContent = '启动失败，请刷新页面重试';
    }
}
if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => void boot().catch(unlockBootOnError));
    }
    else {
        void boot().catch(unlockBootOnError);
    }
}
