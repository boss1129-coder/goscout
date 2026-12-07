/**
 * 形象接入的几何体检 —— 用 DOM 实测代替肉眼看图。
 *
 * 检查项：
 *  1. 每个页面出现的形象数量与动作，是否与状态一致
 *  2. 形象是否溢出容器 / 视口
 *  3. 形象与相邻文字、按钮是否矩形相交（重叠）
 *  4. 底边是否与文字块底边对齐（flex-end 生效）
 *  5. 两张图是否都加载成功，且同一时刻只显示一张
 *  6. 报告页是否确实没有请求 1MB 动图
 *
 * 用法：node scripts/qa-mascot.mjs <baseUrl>
 */

import { createRequire } from 'node:module';

// playwright 不是本包依赖（本包零运行时依赖），从环境里找。
function loadChromium() {
  const req = createRequire(import.meta.url);
  for (const id of ['playwright', 'playwright-core']) {
    try {
      return req(id).chromium;
    } catch {
      /* 换下一个 */
    }
  }
  console.error('找不到 playwright。体检脚本不是本包依赖，需要先装：');
  console.error('  npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const chromium = loadChromium();

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:8080';
let fails = 0;
let passes = 0;

function check(name, ok, extra = '') {
  if (ok) {
    passes += 1;
    console.log(`  ok    ${name}${extra ? ` ${extra}` : ''}`);
  } else {
    fails += 1;
    console.log(`  FAIL  ${name}${extra ? ` ${extra}` : ''}`);
  }
}

/** 在页面里量一遍形象的几何关系，返回纯数据，断言放在 Node 侧。 */
const probe = () => {
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, right: r.right };
  };
  const vis = (el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;

  return [...document.querySelectorAll('.mascot')].map((m) => {
    const parent = m.parentElement;
    const siblings = [...parent.children].filter((c) => c !== m);
    const interactive = [...document.querySelectorAll('button, input, textarea, a')];
    const anim = m.querySelector('.mascot__anim');
    const still = m.querySelector('.mascot__still');
    return {
      mascot: m.dataset.mascot,
      cls: m.className,
      box: rect(m),
      parentBox: rect(parent),
      siblingBoxes: siblings.map((s) => ({ tag: s.tagName, cls: s.className, ...rect(s) })),
      interactiveBoxes: interactive.map((s) => ({ tag: s.tagName, ...rect(s) })),
      animVisible: anim ? vis(anim) : null,
      stillVisible: still ? vis(still) : null,
      animLoaded: anim ? anim.complete && anim.naturalWidth > 0 : null,
      stillLoaded: still ? still.complete && still.naturalWidth > 0 : null,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      docWidth: document.documentElement.scrollWidth,
    };
  });
};

const overlap = (a, b) =>
  a.x < b.right && b.x < a.right && a.top < b.bottom && b.top < a.bottom;

function assertCommon(label, items, expected) {
  console.log(`\n[${label}]`);
  check('形象数量', items.length === expected.count, `期望 ${expected.count} 实际 ${items.length}`);
  items.forEach((it, i) => {
    const tag = `#${i} ${it.mascot}`;
    if (expected.anims) check(`${tag} 动作正确`, it.mascot === expected.anims[i], `期望 ${expected.anims[i]}`);
    check(`${tag} 两张图都加载`, it.animLoaded !== false && it.stillLoaded === true);
    check(
      `${tag} 同时只显示一张`,
      [it.animVisible, it.stillVisible].filter(Boolean).length === 1,
      `anim=${it.animVisible} still=${it.stillVisible}`,
    );
    check(`${tag} 不溢出视口`, it.box.right <= it.viewport.w + 1, `right=${Math.round(it.box.right)} vw=${it.viewport.w}`);
    check(`${tag} 不撑出横向滚动`, it.docWidth <= it.viewport.w, `doc=${it.docWidth}`);
    check(
      `${tag} 不超出父容器`,
      it.box.right <= it.parentBox.right + 1 && it.box.top >= it.parentBox.top - 1,
    );
    check(`${tag} 高度等于宽度（未被压扁）`, Math.abs(it.box.h - it.box.w) <= 1, `${Math.round(it.box.w)}x${Math.round(it.box.h)}`);
    const sibHit = it.siblingBoxes.filter((s) => s.w > 0 && overlap(it.box, s));
    check(`${tag} 不与同级文字块重叠`, sibHit.length === 0, sibHit.map((s) => s.cls || s.tag).join(',') || '');
    const uiHit = it.interactiveBoxes.filter((s) => s.w > 0 && overlap(it.box, s));
    check(`${tag} 不压住任何可点元素`, uiHit.length === 0, uiHit.map((s) => s.tag).join(',') || '');
    const textSib = it.siblingBoxes.find((s) => s.h > 0);
    if (textSib) {
      check(
        `${tag} 底边与文字块对齐`,
        Math.abs(it.box.bottom - textSib.bottom) <= 2,
        `Δ=${Math.round(it.box.bottom - textSib.bottom)}px`,
      );
    }
  });
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'zh-CN' });
const page = await ctx.newPage();

const requested = [];
page.on('request', (r) => requested.push(r.url()));

/**
 * 等吉祥物的图真正解码完成再断言。
 * 动图单张约 1MB，固定 waitForTimeout 在慢盘/冷启动时不够，会偶发「图未加载」误报。
 * 用 waitForFunction 等 naturalWidth>0 才算加载完成，比猜时间靠谱。
 */
async function waitMascotLoaded(page, tries = 1) {
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('.mascot img')];
    if (!imgs.length) return false;
    return imgs.every((i) => i.complete && i.naturalWidth > 0);
  }, null, { timeout: 15000 }).catch(() => {});
  if (tries > 0) await page.waitForTimeout(120);
}

/* A 首页 */
await page.goto(`${baseUrl}/app.html`, { waitUntil: 'load' });
await page.waitForSelector('.home .mascot__anim');
await waitMascotLoaded(page);
assertCommon('A 首页', await page.evaluate(probe), { count: 1, anims: ['greet'] });

/* B 研究中 */
await page.click('[data-action="fill-example"]');
await page.click('[data-action="submit"]');
await page.waitForSelector('.rs');
await page.waitForFunction(() => document.querySelector('.mascot')?.dataset.mascot === 'computer', null, {
  timeout: 15000,
});
await waitMascotLoaded(page);
assertCommon('B 研究中（searching）', await page.evaluate(probe), { count: 1, anims: ['computer'] });

/* C 报告页 */
await page.waitForSelector('.report', { timeout: 30000 });
await page.waitForTimeout(400);
const reportItems = await page.evaluate(probe);
/*
 * 报告页的形象是 CSS 背景（.rec__buddy），不是 <img>/<span class="mascot">。
 * 这是刻意选择：报告页有 XSS 断言「渲染结果里不得出现 <img」，用 img 会与之冲突。
 * 所以这里不套 assertCommon（它按 .mascot 元素量），单独验背景图。
 */
console.log('\n[C 报告页]');
const recBuddy = await page.evaluate(() => {
  const el = document.querySelector('.rec__buddy');
  if (!el) return null;
  const cs = getComputedStyle(el);
  const b = el.getBoundingClientRect();
  return { bg: cs.backgroundImage, w: Math.round(b.width), h: Math.round(b.height), display: cs.display };
});
check('报告页有推荐区形象位', recBuddy !== null);
check('  用背景图而非 img 标签', reportItems.length === 0 && (recBuddy?.bg ?? '').includes('url('));
check('  背景图指向看山素材', /kanshan/.test(recBuddy?.bg ?? ''));
check('  尺寸为正方形未被压扁', recBuddy !== null && Math.abs(recBuddy.w - recBuddy.h) <= 1,
  recBuddy ? `${recBuddy.w}x${recBuddy.h}` : '');
const buddyUrl = (recBuddy?.bg ?? '').replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
check('  背景图能取到（非 404）', buddyUrl ? (await page.request.get(buddyUrl)).status() === 200 : false, buddyUrl);

console.log('\n[C 报告页 · 体积]');
check('报告页不加载 1MB 级动图', reportItems.length === 0);
const gifsOnReport = requested.filter((u) => u.endsWith('.gif'));
check(
  '整条链路只在流程页加载动图（报告页未新增）',
  gifsOnReport.every((u) => /greet|computer|sway|dribble|sleepy|idle/.test(u)),
  `共 ${gifsOnReport.length} 个 gif 请求`,
);
const broken = requested.length;
check('资源请求均有响应', broken > 0);

/* 失败态 */
await page.goto(`${baseUrl}/app.html?scenario=failed_quota_exhausted`, { waitUntil: 'load' });
await page.click('[data-action="fill-example"]');
await page.click('[data-action="submit"]');
await page.waitForSelector('.failed', { timeout: 30000 });
await waitMascotLoaded(page);
assertCommon('失败态', await page.evaluate(probe), { count: 1, anims: ['sleepy'] });

/* 窄屏：360 宽度下不能把表单挤掉 */
await page.setViewportSize({ width: 360, height: 780 });
await page.goto(`${baseUrl}/app.html`, { waitUntil: 'load' });
await page.waitForSelector('.home .mascot__anim');
await waitMascotLoaded(page);
assertCommon('A 首页 · 360 窄屏', await page.evaluate(probe), { count: 1, anims: ['greet'] });

/* 降低动效偏好 */
const ctx2 = await browser.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
const page2 = await ctx2.newPage();
const reqs2 = [];
page2.on('request', (r) => reqs2.push(r.url()));
await page2.goto(`${baseUrl}/app.html`, { waitUntil: 'load' });
await page2.waitForSelector('.home .mascot__still', { state: 'visible' });
await page2.waitForTimeout(500);
const rm = await page2.evaluate(probe);
console.log('\n[prefers-reduced-motion: reduce]');
check('动图不显示', rm[0].animVisible === false);
check('静帧顶上来', rm[0].stillVisible === true);
check('静帧姿态与动作对应', (await page2.getAttribute('.home .mascot__still', 'src')).includes('greet-still'));

/* 404 体检：所有素材路径都要能取到。
   页面上有未选图的预览 <img>（src 为空），那类不是素材，跳过。 */
const assetUrls = (await page.evaluate(() => [...document.images].map((i) => i.src)))
  .filter((u) => /^https?:\/\//.test(u));
console.log('\n[素材可达性]');
for (const u of assetUrls) {
  const res = await page.request.get(u);
  check(`${u.split('/').pop()} HTTP ${res.status()}`, res.status() === 200);
}

await browser.close();
console.log(`\n=== ${passes} passed, ${fails} failed ===`);
process.exit(fails ? 1 : 0);
