/**
 * 五页并排预览：首页 / 研究中 / 报告页 / 行动计划 / 失败态。
 *
 * 用途：给组长和 C 一次性看完整流程，不用跑服务。
 * 所有数据取自真实结果文件或契约 fixture，不手造数字。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { validateResult } from '../contract/validateResult.js';
import type { GoScoutResult, Status } from '../contract/types.js';
import { renderReport } from './report.js';
import { renderFailed, renderHome, renderPage, renderResearching } from './pages.js';
import { setMascotBase } from './mascot.js';
import { CSS } from './css.js';
import { finalizePreviewHtml } from './previewLinks.mjs';

// 预览页写在 preview/ 下，形象素材在仓库根的 assets/kanshan/，相对路径要退一级。
// 曾在交付版里漏了这行，导致 preview/pages.html 里刘看山全是裂图。
setMascotBase('../assets/kanshan/');

const base = JSON.parse(
  readFileSync(new URL('../../src/fixtures/goscout_mock_result.json', import.meta.url), 'utf8'),
) as GoScoutResult;

const blocks: string[] = [];

/* 1. 首页 —— 空表单 + 校验错误态 */
blocks.push(`
  <section data-page="home">
    <p class="muted page-label">◤ A 首页（初始态）</p>
    ${renderHome({ product: {}, errors: [] })}
  </section>`);

blocks.push(`
  <section data-page="home-error">
    <p class="muted page-label">◤ A 首页（提交时校验失败）</p>
    ${renderHome({
      product: { name: '', description: '' },
      errors: [
        { field: 'name', message: '请填写产品名称，这是检索的起点。' },
        { field: 'description', message: '请至少写一个卖点或使用场景，否则无法判断适配市场。' },
      ],
    })}
  </section>`);

/* 2. 研究中 —— 六个阶段各截一次，验证进度由 step 驱动 */
const stages: Status['stage'][] = [
  'product_parsed',
  'markets_selected',
  'searching',
  'evidence_ready',
  'compared',
];
stages.forEach((stage, i) => {
  blocks.push(`
  <section data-page="running-${stage}">
    <p class="muted page-label">◤ B 研究中（${stage}）</p>
    ${renderResearching(
      { stage, step: i + 1, total_steps: 6, detail: '', ok: true, error_code: null, message: '', retryable: false },
      stage === 'searching' ? 'portable espresso maker United States price' : '',
    )}
  </section>`);
});

/* 3. 报告页 —— 用真实的 mock 数据走一遍校验再渲染 */
const out = validateResult(base);
if (out.kind !== 'report') throw new Error(`mock 未通过校验：${out.kind}`);
blocks.push(`
  <section data-page="report">
    <p class="muted page-label">◤ C 市场报告页（含覆盖度面板）</p>
    ${renderReport(out.data)}
  </section>`);

/* 4. 行动计划页 */
blocks.push(`
  <section data-page="plan">
    <p class="muted page-label">◤ D 行动计划页</p>
    ${renderPage({ kind: 'report', data: out.data })}
  </section>`);

/* 5. 失败态 —— 两个代表：额度耗尽（需等待）与检索不可用（需重试） */
const failCases: { code: 'QUOTA_EXHAUSTED' | 'SEARCH_UNAVAILABLE'; msg: string }[] = [
  { code: 'QUOTA_EXHAUSTED', msg: '今日检索额度已用完，请明天再试。' },
  { code: 'SEARCH_UNAVAILABLE', msg: '检索服务暂时不可用，请稍后重试。' },
];
failCases.forEach(({ code, msg }) => {
  blocks.push(`
  <section data-page="failed-${code}">
    <p class="muted page-label">◤ 失败态（${code}）</p>
    ${renderFailed(
      {
        stage: 'failed',
        step: 3,
        total_steps: 6,
        detail: '',
        ok: false,
        error_code: code,
        message: msg,
        retryable: code === 'SEARCH_UNAVAILABLE',
      },
      code,
    )}
  </section>`);
});

writeFileSync(
  new URL('../../preview/pages.html', import.meta.url),
  finalizePreviewHtml(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GoScout 五页预览</title><style>${CSS}</style>
<style>
/* 仅预览页特有：分隔线与标签。页面壳样式已并入共享 CSS，禁止在此重复定义。 */
.page-label{padding-top:28px;border-top:1px dashed #d5d9de;margin:0 0 8px;color:var(--faint)}
section[data-page]{padding-bottom:12px}
section[data-page] .home,section[data-page] .rs,section[data-page] .failed,section[data-page] .planpage{padding-top:16px}
/* 预览页在 preview/ 子目录：背景素材路径要退一级（运行时页面用根路径） */
:root{--bg-photo:url('../assets/earth-night.jpg');--bg-routes:url('../assets/recon-routes.svg')}
</style></head><body>${blocks.join('')}
<script src="../assets/detail-dialog.js"></script></body></html>`),
);
console.log('已生成 preview/pages.html');
