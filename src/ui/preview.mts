/** 生成报告页预览 HTML：把渲染结果套上样式，供人眼核对版式。 */
import { readFileSync, writeFileSync } from 'node:fs';
import { validateResult } from '../contract/validateResult.js';
import { renderReport } from './report.js';
import { CSS } from './css.js';
import { finalizePreviewHtml } from './previewLinks.mjs';

const FIX = new URL('../../src/fixtures/', import.meta.url);
const base = JSON.parse(readFileSync(new URL('goscout_mock_result.json', FIX), 'utf8'));

const cases: [string, Record<string, unknown>][] = [];
const mock = JSON.parse(JSON.stringify(base));
cases.push(['builtin_mock（示例数据）', mock]);

const snap = JSON.parse(JSON.stringify(base));
snap.data_source = 'cached_snapshot';
snap.data_mode = 'real';
snap.snapshot_collected_at = '2026-11-28';
delete snap.mock_source;
cases.push(['cached_snapshot（快照数据 + 采集日期）', snap]);

const snapNoDate = JSON.parse(JSON.stringify(snap));
delete snapNoDate.snapshot_collected_at;
cases.push(['cached_snapshot（缺采集日期，角标仍在）', snapNoDate]);

const live = JSON.parse(JSON.stringify(base));
live.data_source = 'live_official_search';
live.data_mode = 'real';
delete live.mock_source;
cases.push(['live_official_search（无角标）', live]);

const parts = cases.map(([name, payload]) => {
  const out = validateResult(payload);
  if (out.kind !== 'report') throw new Error(`${name} 未通过校验: ${out.kind}`);
  return `<section data-case="${name}"><p class="muted" style="padding-top:24px">◤ ${name}</p>${renderReport(out.data)}</section>`;
});

writeFileSync(
  new URL('../../preview/report.html', import.meta.url),
  finalizePreviewHtml(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GoScout 报告页预览</title><style>${CSS}</style>
<style>:root{--bg-photo:url('../assets/earth-night.jpg');--bg-routes:url('../assets/recon-routes.svg')}</style></head>
<body>${parts.join('\n<hr>')}
<script src="../assets/detail-dialog.js"></script></body></html>`),
  'utf8',
);
console.log('已生成 preview/report.html');
