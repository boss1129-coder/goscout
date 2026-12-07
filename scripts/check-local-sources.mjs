/**
 * 本地来源与证据等级守卫（静态检查，不依赖网络）。
 * 1207 复核：旧版引用的 collectOfficialStats 已移除，改为校验当前实际契约。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { localSourceStatus } from '../local_sources.mjs';

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok    ${name}`);
}

const server = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
const stores = server.match(/const MARKET_STORES = \{([\s\S]*?)\};/)?.[1] || '';
const status = localSourceStatus();

ok('kakaku 仍作为日本本地渠道', () => {
  assert.ok(stores.includes("'kakaku.com'"));
});
ok('Open Food Facts 仍作为本地商品库渠道', () => {
  assert.ok(Array.isArray(status.channels.openFoodFacts) && status.channels.openFoodFacts.length > 0);
});
ok('本地来源成本为 free 且免 key', () => {
  assert.equal(status.cost, 'free');
  assert.equal(status.keyRequired, false);
});
ok('本地通道状态可读', () => {
  assert.ok(Array.isArray(status.channels.kakaku));
  assert.ok(Array.isArray(status.channels.openFoodFacts));
});
ok('耐用品仍明确标记不覆盖', () => {
  assert.equal(status.coversDurables, false);
});

console.log(`=== ${passed} passed ===`);
