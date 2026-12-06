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

import { createMockSource, createRealSource, type DataSource } from '../data/dataSource.js';
import { createStore } from '../data/store.js';
import { createBrowserHost } from './browserHost.js';
import { mount } from './mount.js';

import mockResult from '../fixtures/goscout_mock_result.json' with { type: 'json' };
import mockStates from '../fixtures/goscout_mock_states.json' with { type: 'json' };

type Fixtures = { result: unknown; states: Record<string, unknown> };

function mockSource(fixtures: Fixtures, scenario: string): DataSource {
  // 开发期可用 ?scenario=failed_rate_limited 等直接看错误态
  return createMockSource(fixtures, {
    scenario: scenario as Parameters<typeof createMockSource>[1] extends { scenario?: infer S }
      ? S
      : never,
    stepDelay: 900,
  });
}

function realSource(baseUrl: string): DataSource {
  return createRealSource({ baseUrl, sampleFixture: mockResult as unknown, interval: 1500 });
}

/** 真实源下记录进行中的任务，供刷新后恢复；回到首页时清除。 */
function wireJobPersistence(store: ReturnType<typeof createStore>): void {
  store.subscribe((st) => {
    try {
      if (store.sourceKind() !== 'real') return;
      if (st.jobId && st.input && st.phase !== 'idle') {
        sessionStorage.setItem(
          'goscout:job',
          JSON.stringify({ jobId: st.jobId, input: st.input, at: Date.now() }),
        );
      } else if (st.phase === 'idle') {
        sessionStorage.removeItem('goscout:job');
      }
    } catch {
      /* 忽略存储异常 */
    }
  });
}

/** 误刷新后恢复仍在跑的任务：只续订结果，不重新检索（不重复消耗额度）。 */
function tryResume(store: ReturnType<typeof createStore>): void {
  if (store.sourceKind() !== 'real' || store.getState().phase !== 'idle') return;
  try {
    const saved = JSON.parse(sessionStorage.getItem('goscout:job') || 'null') as
      | { jobId: string; input: Record<string, unknown>; at: number }
      | null;
    if (saved && saved.jobId && Date.now() - saved.at < 30 * 60_000) {
      store.resume(saved.jobId, saved.input as never);
    }
  } catch {
    /* sessionStorage 不可用时忽略 */
  }
}

/**
 * 探测本机是否有可用的分析后端。
 * 有后端时默认走真实分析（评委输入任意产品都会真的检索并生成报告）；
 * 静态托管时探不到，自动回退到内置示例，页面不会白屏。
 */
async function probeBackend(): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch('/api/health', { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean; secretConfigured?: boolean };
    return body.ok === true && body.secretConfigured === true;
  } catch {
    return false;
  }
}

export async function boot(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) throw new Error('缺少 #app 容器');

  const q = new URLSearchParams(location.search);
  const fixtures: Fixtures = {
    result: mockResult as unknown,
    states: mockStates as Record<string, unknown>,
  };
  const scenario = q.get('scenario') ?? 'success';
  const want = q.get('source');
  const auto = q.get('auto');

  // 关键：首屏不再等后端探测。有显式 source 直接决定；否则先用内置示例立即渲染，
  // 后台探到后端再就地切真实源（静态托管下 probe 不再挡住第一帧）。
  const realBase = want === 'real' ? q.get('api') || '/api' : '/api';
  const initialSource = want === 'real' ? realSource(realBase) : mockSource(fixtures, scenario);
  const store = createStore(initialSource);
  mount(createBrowserHost(root), store);

  // 数据源写进 dataset，截图与排障时一眼能看出这一跑用的是什么源。
  document.body.dataset.source =
    want === 'real' ? `real @ ${realBase}` : want === 'mock' ? 'mock' : 'mock (探测后端中)';

  // 只有真实源才做任务记录与刷新恢复
  if (initialSource.kind === 'real') {
    wireJobPersistence(store);
    tryResume(store);
  }

  /** 后台探测到真实后端后切源：只切一次，且不打断已开始的分析。 */
  let swapped = false;
  const swapToReal = (): void => {
    if (swapped || store.getState().phase !== 'idle') return;
    swapped = true;
    store.setSource(realSource('/api'));
    document.body.dataset.source = 'real @ /api';
    wireJobPersistence(store);
    tryResume(store);
  };

  if (!want) {
    if (auto) {
      // 录屏场景不介意多等一次探测：让 ?auto 也能走真实后端
      if (await probeBackend()) swapToReal();
    } else {
      void probeBackend().then((ready) => {
        if (ready) swapToReal();
      });
    }
  }

  // 一键演示：?auto=产品名 自动填表并提交，便于录屏，不改变正常交互
  if (auto && store.getState().phase === 'idle') {
    const preset =
      auto === '1'
        ? { name: '宠物自动循环饮水机', description: '自动循环过滤、静音设计、适合猫和小型犬', price: '299 CNY' }
        : { name: auto, description: '参考产品页描述填写卖点与使用场景', price: '' };
    requestAnimationFrame(() => {
      const set = (id: string, v: string) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        if (el) el.value = v;
      };
      set('f-name', preset.name);
      set('f-description', preset.description);
      set('f-price', preset.price);
      (document.querySelector('[data-action="submit"]') as HTMLButtonElement | null)?.click();
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void boot());
  } else {
    void boot();
  }
}
