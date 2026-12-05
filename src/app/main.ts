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

function pickSource(): { source: DataSource; label: string } {
  const q = new URLSearchParams(location.search);
  const want = q.get('source');
  const fixtures = { result: mockResult as unknown, states: mockStates as Record<string, unknown> };

  if (want === 'real') {
    const baseUrl = q.get('api') || '/api';
    return {
      source: createRealSource({ baseUrl, sampleFixture: mockResult as unknown }),
      label: `real @ ${baseUrl}`,
    };
  }

  // 开发期可用 ?scenario=failed_rate_limited 等直接看错误态
  const scenario = (q.get('scenario') ?? 'success') as Parameters<
    typeof createMockSource
  >[1] extends { scenario?: infer S }
    ? S
    : never;

  return {
    source: createMockSource(fixtures, { scenario: scenario as never, stepDelay: 900 }),
    label: `mock${q.get('scenario') ? ` / ${q.get('scenario')}` : ''}`,
  };
}

export function boot(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('缺少 #app 容器');

  const { source, label } = pickSource();
  const store = createStore(source);
  mount(createBrowserHost(root), store);

  // 数据源写进 dataset，截图与排障时一眼能看出这一跑用的是什么源。
  document.body.dataset.source = label;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
