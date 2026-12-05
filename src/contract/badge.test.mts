/**
 * 角标三态自测（v1.3）。
 * 重点：cached_snapshot 必须出「快照数据」并带采集日期，不能退化成无角标。
 */
import { readFileSync } from 'node:fs';
import { validateResult, deriveBadge } from '../contract/validateResult.js';
import { deriveBadge as _unused } from '../contract/validateResult.js';
import type { BadgeState } from '../contract/types.js';
import { BADGE } from '../copy/index.js';

const FIX = new URL('../../src/fixtures/', import.meta.url);
const base = JSON.parse(readFileSync(new URL('goscout_mock_result.json', FIX), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(base));

let pass = 0, fail = 0;
const check = (n: string, c: boolean, d = '') => {
  if (c) { pass += 1; console.log(`  ok    ${n}`); }
  else { fail += 1; console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`); }
};

const badgeOf = (payload: Record<string, unknown>): BadgeState => {
  const out = validateResult(payload);
  if (out.kind === 'report') return out.data.badge;
  return out.kind === 'invalid' ? { kind: 'none' } : out.badge;
};

/* ---------------- 1. 三态主路径 ---------------- */
console.log('[1] data_source 三态');
{
  const live = clone();
  live.data_source = 'live_official_search';
  live.data_mode = 'real';
  check('live_official_search → 无角标', badgeOf(live).kind === 'none');

  const snap = clone();
  snap.data_source = 'cached_snapshot';
  snap.data_mode = 'real';
  snap.snapshot_collected_at = '2026-11-28T09:30:00+08:00';
  const b = badgeOf(snap);
  check('cached_snapshot → snapshot 态', b.kind === 'snapshot', JSON.stringify(b));
  check('  带采集日期（截到日）', b.kind === 'snapshot' && b.collectedAt === '2026-11-28', b.kind === 'snapshot' ? b.collectedAt : '');

  const mock = clone();
  mock.data_source = 'builtin_mock';
  check('builtin_mock → mock 态', badgeOf(mock).kind === 'mock');
}

/* ---------------- 2. data_source 优先于 data_mode ---------------- */
console.log('\n[2] data_source 优先，不再看 data_mode');
{
  const snapButRealMode = clone();
  snapButRealMode.data_mode = 'real';           // v1.2 的二态说"真实"
  snapButRealMode.data_source = 'cached_snapshot'; // v1.3 的三态说"快照"
  snapButRealMode.snapshot_collected_at = '2026-11-01';
  check('data_mode=real + cached_snapshot → 仍显示快照角标', badgeOf(snapButRealMode).kind === 'snapshot');

  const liveButMockMode = clone();
  liveButMockMode.data_mode = 'mock';
  liveButMockMode.data_source = 'live_official_search';
  check('data_mode=mock + live → 无角标（以 data_source 为准）', badgeOf(liveButMockMode).kind === 'none');
}

/* ---------------- 3. data_source 必填 ---------------- */
console.log('\n[3] data_source 为必填（v1.3 进 required）');
{
  const noSource = clone();
  delete noSource.data_source;
  const out = validateResult(noSource);
  check('缺 data_source → invalid', out.kind === 'invalid', out.kind);
  check(
    '  报 MISSING_REQUIRED 指向 data_source',
    out.kind === 'invalid' &&
      out.errors.some((e) => e.code === 'MISSING_REQUIRED' && e.path === '$.data_source'),
  );
  check(
    '  不再静默回退成角标',
    out.kind === 'invalid',
    '缺必填字段应拦住，而不是猜一个角标',
  );
}

/* ---------------- 4. 快照日期缺失 ---------------- */
console.log('\n[4] cached_snapshot 缺采集日期');
{
  const noDate = clone();
  noDate.data_source = 'cached_snapshot';
  noDate.data_mode = 'real';
  noDate.snapshot_collected_at = '';
  const out = validateResult(noDate);
  check('仍返回 snapshot 态（角标不能丢）', out.kind === 'report' && out.data.badge.kind === 'snapshot');
  check('  collectedAt 为空字符串，不编造日期', out.kind === 'report' && out.data.badge.kind === 'snapshot' && out.data.badge.collectedAt === '');
  check('  记 SNAPSHOT_DATE_MISSING 告警', out.warnings.some((w) => w.code === 'SNAPSHOT_DATE_MISSING'));

  const badDate = clone();
  badDate.data_source = 'cached_snapshot';
  badDate.snapshot_collected_at = '上周三';
  const o2 = validateResult(badDate);
  check('无法解析的日期 → 不带日期但仍出角标', o2.kind === 'report' && o2.data.badge.kind === 'snapshot' && o2.data.badge.collectedAt === '');
}

/* ---------------- 4b. builtin_mock 需 mock_source ---------------- */
console.log('\n[4b] builtin_mock 的 mock_source');
{
  const noMockSource = clone();
  noMockSource.data_source = 'builtin_mock';
  noMockSource.data_mode = 'mock';
  delete noMockSource.mock_source;
  const out = validateResult(noMockSource);
  check('缺 mock_source 仍出示例角标', out.kind === 'report' && out.data.badge.kind === 'mock');
  check('  记 MOCK_SOURCE_MISSING 告警', out.warnings.some((w) => w.code === 'MOCK_SOURCE_MISSING'));

  const withSource = clone();
  withSource.data_source = 'builtin_mock';
  withSource.data_mode = 'mock';
  withSource.mock_source = 'goscout_mock_result.json@v1.3';
  const o2 = validateResult(withSource);
  check('有 mock_source 时透传到 view', o2.kind === 'report' && o2.data.mock_source === 'goscout_mock_result.json@v1.3');
  check('  不产生 MOCK_SOURCE_MISSING', !o2.warnings.some((w) => w.code === 'MOCK_SOURCE_MISSING'));
}

/* ---------------- 4c. mock ⟺ builtin_mock 派生约束 ---------------- */
console.log('\n[4c] data_mode 与 data_source 自洽');
{
  const conflict = clone();
  conflict.data_source = 'cached_snapshot';
  conflict.data_mode = 'mock';           // mock 却给快照，违反派生约束
  conflict.snapshot_collected_at = '2026-11-28';
  const out = validateResult(conflict);
  check('冲突不拦整单（角标以 data_source 为准）', out.kind === 'report');
  check('  角标仍是快照', out.kind === 'report' && out.data.badge.kind === 'snapshot');
  check('  记 SOURCE_MODE_CONFLICT 告警', out.warnings.some((w) => w.code === 'SOURCE_MODE_CONFLICT'));
}

/* ---------------- 5. 非法枚举值 ---------------- */
console.log('\n[5] 非法 data_source');
{
  const bad = clone();
  bad.data_source = 'realtime';
  const out = validateResult(bad);
  check('未知 data_source → 拦为 invalid', out.kind === 'invalid');
  check('  BAD_ENUM 指向 data_source', out.kind === 'invalid' && out.errors.some((e) => e.path === '$.data_source'));
}

/* ---------------- 6. 角标文案 ---------------- */
console.log('\n[6] 角标文案可直接渲染');
{
  check('mock 文案存在', BADGE.mock.text.length > 0 && BADGE.mock.note.length > 0);
  check('snapshot 文案存在', BADGE.snapshot.text.length > 0);
  check('snapshot 带日期时不重复括号', BADGE.snapshot.note('2026-11-28').includes('2026-11-28'));
  check('snapshot 无日期时降级文案', BADGE.snapshot.note('').length > 0 && !BADGE.snapshot.note('').includes('undefined'));
}

/* ---------------- 7. store 透传 badge ---------------- */
console.log('\n[7] store 透传');
{
  const snap = clone();
  snap.data_source = 'cached_snapshot';
  snap.snapshot_collected_at = '2026-11-28';
  const out = validateResult(snap);
  check('report.badge 已就绪', out.kind === 'report' && out.data.badge.kind === 'snapshot');
}

/* ---------------- 8. 直接调 deriveBadge ---------------- */
console.log('\n[8] deriveBadge 单元行为');
{
  const fakeBag = { warn: () => {}, err: () => {} } as never;
  check('显式 live → none', deriveBadge(fakeBag, 'live_official_search', 'mock', undefined).kind === 'none');
  check('显式 mock → mock', deriveBadge(fakeBag, 'builtin_mock', 'real', undefined).kind === 'mock');
  check('snapshot 日期只保留 10 位', (() => {
    const b = deriveBadge(fakeBag, 'cached_snapshot', 'real', '2026-11-28T09:30:00+08:00');
    return b.kind === 'snapshot' && b.collectedAt === '2026-11-28';
  })());
}

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
