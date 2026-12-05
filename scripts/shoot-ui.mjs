/**
 * UI 截图脚本 —— 走完整链路截图，供汇报与版式核对。
 *
 * 为什么自己起浏览器：MCP 那条通道的 Page.captureScreenshot 在本机超时，
 * 这里用本地 playwright 另起一个无头实例，截图逻辑和交互步骤都写死在脚本里，
 * 任何人重跑都得到同一组图。
 *
 * 用法：node scripts/shoot-ui.mjs <baseUrl> <输出目录>
 */

import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

// playwright 不是本包依赖（本包零运行时依赖），从环境里找：
// 先按普通 node_modules 解析，再退到宿主 browser-tools 的 NODE_PATH。
function loadChromium() {
  const req = createRequire(import.meta.url);
  for (const id of ['playwright', 'playwright-core']) {
    try {
      return req(id).chromium;
    } catch {
      /* 换下一个 */
    }
  }
  console.error('找不到 playwright。截图脚本不是本包依赖，需要先装：');
  console.error('  npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const chromium = loadChromium();

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:8080';
const outDir = process.argv[3] ?? 'preview';
mkdirSync(outDir, { recursive: true });

const shots = [];

async function shoot(page, name, opts = {}) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, timeout: 30000, ...opts });
  shots.push(name);
  console.log('✓', file);
}

const browser = await chromium.launch();
// 动图在截图里会抓到任意一帧，统一用 reduce 偏好走每个动作对应的静帧，
// 这样同一张图重跑结果一致，姿态也仍然跟状态对得上。
const ctx = await browser.newContext({
  viewport: { width: 1200, height: 900 },
  deviceScaleFactor: 2,
  reducedMotion: 'reduce',
  locale: 'zh-CN',
});
const page = await ctx.newPage();

/* ---------- A 首页 ---------- */
await page.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
// reduce 偏好下动图是 display:none，等的是实际会显示的那张静帧。
await page.waitForSelector('.home .mascot__still', { state: 'visible' });
await page.waitForTimeout(300);
await shoot(page, 'ui-k01-home');

/* ---------- B 研究中：等到 searching 阶段，此时形象切到「电脑」 ---------- */
await page.click('[data-action="fill-example"]');
await page.click('[data-action="submit"]');
await page.waitForSelector('.rs');
await page.waitForFunction(
  () => document.querySelector('.mascot')?.getAttribute('data-mascot') === 'computer',
  null,
  { timeout: 15000 },
);
await page.waitForTimeout(300);
await shoot(page, 'ui-k02-researching');

/* ---------- C 报告页 ---------- */
await page.waitForSelector('.report', { timeout: 30000 });
await page.waitForTimeout(400);
await shoot(page, 'ui-k03-report-top');

/* ---------- 失败态：瞌睡 ---------- */
await page.goto(`${baseUrl}/index.html?scenario=failed_quota_exhausted`, { waitUntil: 'load' });
await page.click('[data-action="fill-example"]');
await page.click('[data-action="submit"]');
await page.waitForSelector('.failed', { timeout: 30000 });
await page.waitForTimeout(300);
await shoot(page, 'ui-k04-failed');

/* ---------- D 行动计划页：取自五页预览里的独立 D 页 ---------- */
await page.goto(`${baseUrl}/preview/pages.html`, { waitUntil: 'load' });
const plan = page.locator('section[data-page="plan"]');
await plan.scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await shoot(page, 'ui-k05-plan', { clip: await plan.boundingBox() });

/* ---------- B 六阶段一览：证明形象由 status.stage 驱动 ---------- */
const stageInfo = await page.evaluate(() =>
  [...document.querySelectorAll('section[data-page^="running-"]')].map((s) => ({
    page: s.getAttribute('data-page'),
    mascot: s.querySelector('.mascot')?.getAttribute('data-mascot'),
    activeStage: s.querySelector('.stage--active')?.getAttribute('data-stage') ?? null,
  })),
);
console.log('\n阶段 → 动作映射（页面实测）：');
for (const r of stageInfo) console.log(`  ${r.page.padEnd(28)} active=${String(r.activeStage).padEnd(16)} mascot=${r.mascot}`);

// 整页截图后再裁：视口高度一改版式会重排，裁剪框必须在最终版式上重新量。
const box = await page.evaluate(() => {
  const sections = [...document.querySelectorAll('section[data-page^="running-"]')];
  const first = sections[0].getBoundingClientRect();
  const last = sections[sections.length - 1].getBoundingClientRect();
  const y = first.top + window.scrollY;
  return { x: 0, y, width: 1200, height: last.bottom + window.scrollY - y };
});
await shoot(page, 'ui-k06-stages', { fullPage: true, clip: box });

await browser.close();
console.log(`\n共 ${shots.length} 张：${shots.join(', ')}`);
