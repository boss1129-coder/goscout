/**
 * 本地来源与证据等级守卫（静态检查，不依赖网络）。
 * 防止后续改动把 B 级白名单或官方统计导出悄悄删掉。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { collectOfficialStats, localSourceStatus } from '../local_sources.mjs';

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok    ${name}`);
}

const server = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
const bHosts = server.match(/const B_HOSTS = \[([\s\S]*?)\];/)?.[1] || '';

ok('kakaku 定为 B 级来源', () => {
  assert.ok(bHosts.includes("'kakaku.com'"));
});
ok('Open Food Facts 定为 B 级来源', () => {
  assert.ok(bHosts.includes("'openfoodfacts.org'"));
});
ok('官方统计未混入 A 白名单（保持 facts 纪律）', () => {
  const aHosts = server.match(/const A_HOSTS = \[([\s\S]*?)\];/)?.[1] || '';
  assert.ok(!aHosts.includes('kakaku'));
  assert.ok(!aHosts.includes('openfoodfacts'));
});
ok('collectOfficialStats 导出可用', () => {
  assert.equal(typeof collectOfficialStats, 'function');
});
ok('官方统计覆盖德国且如实声明不覆盖耐用品', () => {
  const status = localSourceStatus();
  assert.ok(status.officialStatsMarkets.includes('德国'));
  assert.equal(status.coversDurables, false);
});

const nonEu = await collectOfficialStats('美国');
assert.deepEqual(nonEu, []);
passed += 1;
console.log('  ok    非欧盟市场返回空数组（不伪造数据）');

console.log(`=== ${passed} passed ===`);
