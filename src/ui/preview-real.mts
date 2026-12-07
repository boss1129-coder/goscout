/**
 * 真实结果渲染验证：拿 B 的三份 live 结果过一遍校验 + 渲染，
 * 确认页面在没有本地来源、facts 全为 C 级的情况下不崩、不空白、不显示假事实。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { validateResult } from '../contract/validateResult.js';
import type { GoScoutResult } from '../contract/types.js';
import { renderReport } from './report.js';
import { CSS } from './css.js';
import { finalizePreviewHtml } from './previewLinks.mjs';

// 真实结果已复制进包内，解压即可跑，不依赖包外路径。
const ROOT = new URL('../../src/fixtures/real/', import.meta.url);
const FILES = [
  'goscout_result_live_1204.json',
  'goscout_result_pet_1204.json',
  'goscout_result_bottle_1204.json',
];

const blocks: string[] = [];
const summary: string[] = [];

for (const f of FILES) {
  const raw = JSON.parse(readFileSync(new URL(f, ROOT), 'utf8')) as GoScoutResult;
  const out = validateResult(raw);
  if (out.kind !== 'report') {
    summary.push(`${f}: 未通过（${out.kind}）`);
    continue;
  }
  const rows = out.data.markets.map((m) => {
    const cov = m.evidence_coverage!;
    return `  ${m.country_zh} n=${cov.evidence_total} A/B=${cov.grade_ab} 本地=${cov.local_sources} ` +
      `facts=${m.facts.length} 提示=${m.showInsufficientHint ? 'Y' : 'N'}`;
  });
  summary.push(`${f}:\n${rows.join('\n')}\n  告警 ${out.warnings.length} 条：${[...new Set(out.warnings.map((w) => w.code))].join(', ')}`);
  blocks.push(`
    <section data-file="${f}">
      <p class="page-label">◤ 真实结果：${f}</p>
      ${renderReport(out.data)}
    </section>`);
}

writeFileSync(
  new URL('../../preview/real.html', import.meta.url),
  finalizePreviewHtml(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GoScout 真实结果渲染</title><style>${CSS}</style>
<style>.page-label{padding-top:28px;border-top:2px solid #c9d2da;margin-top:0;font-weight:600}
section[data-file]{padding-bottom:16px}
:root{--bg-photo:url('../assets/earth-night.jpg');--bg-routes:url('../assets/recon-routes.svg')}</style></head>
<body>${blocks.join('')}
<script src="../assets/detail-dialog.js"></script></body></html>`),
);

console.log(summary.join('\n\n'));
console.log('\n已生成 preview/real.html');
