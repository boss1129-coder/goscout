/** 数据层自测：mockSource 推进序列、store 分流、realSource 轮询与错误映射。 */
import { readFileSync } from 'node:fs';
import { createMockSource, createRealSource, type DataSource } from './dataSource.js';
import { createStore } from './store.js';
import { resolveErrorCopy, STAGE_TITLES, STAGE_ORDER } from '../copy/index.js';

const FIX = new URL('../../src/fixtures/', import.meta.url);
const load = (n: string) => JSON.parse(readFileSync(new URL(n, FIX), 'utf8'));
const fixtures = { result: load('goscout_mock_result.json'), states: load('goscout_mock_states.json') };

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass += 1; console.log(`  ok    ${name}`); }
  else { fail += 1; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
};

/** 同步调度：把 setTimeout 换成立即执行，测试不等真实时间。 */
const sync = { schedule: (fn: () => void) => { fn(); return 0; }, cancel: () => {} };

async function flush() { for (let i = 0; i < 20; i += 1) await Promise.resolve(); }

/* ---------------- 1. mockSource 成功序列 ---------------- */
console.log('[1] mockSource 成功路径');
{
  const src = createMockSource(fixtures, { ...sync, stepDelay: 0 });
  const kinds: string[] = [];
  const stages: string[] = [];
  const jobId = await src.start({ name: '便携式咖啡器具', description: '旅行便携' });
  check('start 返回 jobId', jobId.startsWith('mock-job-'), jobId);
  src.subscribe(jobId, (s) => {
    kinds.push(s.outcome.kind);
    if (s.outcome.kind === 'progress') stages.push(s.outcome.status.stage);
    if (s.outcome.kind === 'report') stages.push(s.outcome.data.status.stage);
  });
  check('推送 6 帧（5 进度 + 1 终态）', kinds.length === 6, String(kinds.length));
  check('前 5 帧均为 progress', kinds.slice(0, 5).every((k) => k === 'progress'), JSON.stringify(kinds));
  check('最后一帧为 report', kinds[5] === 'report', kinds[5]);
  check('stage 按契约顺序推进', JSON.stringify(stages) === JSON.stringify(STAGE_ORDER), JSON.stringify(stages));
  check('六个 stage 都有定稿标题', STAGE_ORDER.every((s) => Boolean(STAGE_TITLES[s])));
}

/* ---------------- 2. store 分流 ---------------- */
console.log('\n[2] store 状态机');
{
  const src = createMockSource(fixtures, { ...sync, stepDelay: 0 });
  const store = createStore(src);
  const phases: string[] = [];
  store.subscribe((s) => phases.push(s.phase));
  check('初始 idle', store.getState().phase === 'idle');
  await store.start({ name: '便携式咖啡器具', description: '旅行便携' });
  await flush();
  const st = store.getState();
  check('终态 phase = done', st.phase === 'done', st.phase);
  check('report 已就绪', Boolean(st.report) && st.report!.markets.length === 3);
  check('builtin_mock 走 data_mode 回退 → 示例角标', st.badge.kind === 'mock', JSON.stringify(st.badge));
  check('经历过 running', phases.includes('running'));
  check('progress 百分比满格', st.progress?.percent === 100, String(st.progress?.percent));
  check('isSampleFallback = false', st.isSampleFallback === false);
}

/* ---------------- 3. 进行中态不得渲染报告 ---------------- */
console.log('\n[3] 进行中态隔离');
{
  const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
  store.applyOutcome({
    kind: 'progress',
    status: { stage: 'searching', step: 3, total_steps: 6, ok: true, detail: 'portable espresso maker' },
    product: { name: 'x', description: 'y' },
    raw: { data_mode: 'real' } as never,
    badge: { kind: 'none' },
    warnings: [],
  });
  const s = store.getState();
  check('running 时 report 为空', s.report === undefined);
  check('progress.step 读后端值', s.progress?.step === 3);
  check('detail 可用于当前检索行', s.progress?.detail === 'portable espresso maker');
  check('live 态无角标', s.badge.kind === 'none');
}

/* ---------------- 4. 四种失败样例 ---------------- */
console.log('\n[4] 失败态分流与文案');
for (const scenario of ['failed_search_unavailable', 'failed_rate_limited', 'failed_job_not_found', 'failed_quota_exhausted'] as const) {
  const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0, scenario }));
  await store.start({ name: 'x', description: 'y' });
  await flush();
  const s = store.getState();
  const copy = s.error ? resolveErrorCopy(s.error.code, s.error.backendMessage) : undefined;
  check(`${scenario} → failed`, s.phase === 'failed', s.phase);
  check(`  有错误码 ${s.error?.code ?? '?'}`, Boolean(s.error?.code));
  check(`  文案非空（来源 ${copy?.source}）`, Boolean(copy && copy.message.length > 0), copy?.message);
  check(`  至少一个操作按钮`, Boolean(copy && copy.actions.length > 0));
}

/* ---------------- 5. 错误码文案优先级 ---------------- */
console.log('\n[5] 文案优先级');
{
  const a = resolveErrorCopy('SEARCH_UNAVAILABLE', '后端自己的话');
  check('已定稿 → 用文案包', a.source === 'copybook' && a.message.startsWith('当前无法完成实时证据检索'));

  // 12/05 组长定稿 QUOTA_EXHAUSTED 与 JOB_NOT_FOUND，confirmed 由 false 改 true。
  // 这两条原本回落后端 message，定稿后必须以文案包为准，否则后端随口一句话会直接上页面。
  const b = resolveErrorCopy('QUOTA_EXHAUSTED', '今日检索额度已用完，请稍后再试。');
  check('已定稿 → 文案包优先于后端 message', b.source === 'copybook' && b.message.includes('示例报告'));
  const c = resolveErrorCopy('JOB_NOT_FOUND', '');
  check('已定稿 → 无 message 也用文案包', c.source === 'copybook' && c.message.length > 0);
  check('  仍有出口按钮', c.actions.length > 0);

  // 回落链路本身仍要可用：构造一个不在文案包里的码，验证兜底没被删掉。
  const d = resolveErrorCopy('NOT_A_REAL_CODE' as never, '');
  check('未知码 → UNKNOWN 兜底且有文案', d.message.length > 0 && d.actions.length > 0);
}

/* ---------------- 6. 降级示例报告 ---------------- */
console.log('\n[6] 查看示例报告');
{
  const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0, scenario: 'failed_search_unavailable' }));
  await store.start({ name: 'x', description: 'y' });
  await flush();
  check('先进入 failed', store.getState().phase === 'failed');
  await store.viewSample();
  const s = store.getState();
  check('示例报告可渲染', s.phase === 'done' && Boolean(s.report));
  check('isSampleFallback = true', s.isSampleFallback === true);
  check('角标仍为示例数据', s.badge.kind === 'mock');
}

/* ---------------- 7. 重试与重置 ---------------- */
console.log('\n[7] 重试与重置');
{
  const store = createStore(createMockSource(fixtures, { ...sync, stepDelay: 0 }));
  await store.start({ name: '便携式咖啡器具', description: '旅行便携' });
  await flush();
  await store.retry();
  await flush();
  check('重试沿用输入无需重填', store.getState().input?.name === '便携式咖啡器具');
  check('重试后仍为 done', store.getState().phase === 'done');
  store.reset();
  check('reset 回到 idle 且清空报告', store.getState().phase === 'idle' && store.getState().report === undefined);
}

/* ---------------- 8. realSource 轮询与错误映射 ---------------- */
console.log('\n[8] realSource');
{
  const frames = [
    { ...JSON.parse(JSON.stringify(fixtures.states.in_progress_step3)) },
    fixtures.result,
  ];
  let call = 0;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/analyze') && init?.method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ job_id: 'real-job-1' }) } as Response;
    }
    const body = frames[Math.min(call, frames.length - 1)];
    call += 1;
    return { ok: true, status: 200, json: async () => body } as Response;
  }) as unknown as typeof fetch;

  const src = createRealSource({ fetchImpl, interval: 0, sampleFixture: fixtures.result, ...sync });
  const store = createStore(src);
  await store.start({ name: 'x', description: 'y' });
  await flush();
  check('轮询到终态', store.getState().phase === 'done', store.getState().phase);
  // 这条喂的是 mock fixture（无 data_source），应回退成示例角标——
  // 真实链路拿到 live 数据时才是无角标，见 badge.test.mts 第 1、2 组。
  check('mock fixture 经真实链路仍标示例', store.getState().badge.kind === 'mock', JSON.stringify(store.getState().badge));
  check('页面代码零改动即可换源', src.kind === 'real');

  // HTTP 状态码 → error_code 映射
  const codes: Record<number, string> = { 404: 'JOB_NOT_FOUND', 429: 'RATE_LIMITED', 402: 'QUOTA_EXHAUSTED', 504: 'MODEL_TIMEOUT', 500: 'SEARCH_UNAVAILABLE' };
  for (const [httpStatus, expected] of Object.entries(codes)) {
    const f = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/analyze') && init?.method === 'POST') {
        return { ok: true, status: 200, json: async () => ({ job_id: 'j' }) } as Response;
      }
      return { ok: false, status: Number(httpStatus), json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;
    const s2 = createStore(createRealSource({ fetchImpl: f, interval: 0, ...sync }));
    await s2.start({ name: 'x', description: 'y' });
    await flush();
    check(`HTTP ${httpStatus} → ${expected}`, s2.getState().error?.code === expected, s2.getState().error?.code);
  }

  // 响应结构不合契约 → 拦成 SCHEMA_INVALID
  const bad = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/analyze') && init?.method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ job_id: 'j' }) } as Response;
    }
    return { ok: true, status: 200, json: async () => ({ hello: 'world' }) } as Response;
  }) as unknown as typeof fetch;
  const s3 = createStore(createRealSource({ fetchImpl: bad, interval: 0, ...sync }));
  await s3.start({ name: 'x', description: 'y' });
  await flush();
  check('垃圾响应 → SCHEMA_INVALID 而非白屏', s3.getState().error?.code === 'SCHEMA_INVALID', s3.getState().error?.code);
}

/* ---------------- 平台 sharecode 透传 ---------------- */
console.log('\n[sharecode] 网关参数透传');
{
  const seen: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    seen.push(String(url));
    return { ok: true, status: 200, json: async () => ({ job_id: 'j' }) } as Response;
  }) as unknown as typeof fetch;
  const src = createRealSource({ fetchImpl, query: 'sharecode=abc123', ...sync });
  await src.start({ name: 'x', description: 'y' } as never);
  check('启动请求带 sharecode', seen.some((u) => u.includes('/analyze?sharecode=abc123')), seen.join(' | '));
  const src2 = createRealSource({ fetchImpl, sampleFixture: fixtures.result, ...sync });
  const store = createStore(src2);
  await store.start({ name: 'x', description: 'y' });
  check('未传 query 时 URL 不变', seen.some((u) => u.endsWith('/analyze')), seen.join(' | '));
}

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
