/**
 * 轻量 Markdown → 打印用 HTML（仅覆盖本计划书用到的语法）
 * 用法: node scripts/md-to-html.mjs <input.md> <output.html> [title]
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inPath, outPath, title = 'GoScout 产品说明计划书'] = process.argv;
const md = readFileSync(inPath, 'utf8');

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** 行内标记：粗体、行内代码、链接 */
function inline(text) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return s;
}

const lines = md.split(/\r?\n/);
const out = [];
let inCode = false;
let codeBuf = [];
let listType = null; // 'ul' | 'ol'
let tableBuf = [];

const closeList = () => {
  if (listType) {
    out.push(`</${listType}>`);
    listType = null;
  }
};

const flushTable = () => {
  if (!tableBuf.length) return;
  const rows = tableBuf.filter((r) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r));
  if (!rows.length) {
    tableBuf = [];
    return;
  }
  const parse = (r) =>
    r
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
  const head = parse(rows[0]);
  const body = rows.slice(1).map(parse);
  out.push('<table>');
  out.push(`<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`);
  out.push('<tbody>');
  for (const r of body) {
    out.push(`<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`);
  }
  out.push('</tbody></table>');
  tableBuf = [];
};

for (let i = 0; i < lines.length; i += 1) {
  const line = lines[i];

  // 代码块
  if (/^```/.test(line.trim())) {
    if (inCode) {
      out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
      codeBuf = [];
      inCode = false;
    } else {
      closeList();
      flushTable();
      inCode = true;
    }
    continue;
  }
  if (inCode) {
    codeBuf.push(line);
    continue;
  }

  // 表格
  if (/^\s*\|.*\|\s*$/.test(line)) {
    closeList();
    tableBuf.push(line);
    continue;
  }
  flushTable();

  const t = line.trim();

  if (!t) {
    closeList();
    continue;
  }

  // 分隔线
  if (/^---+$/.test(t)) {
    closeList();
    out.push('<hr/>');
    continue;
  }

  // 标题
  const h = /^(#{1,4})\s+(.*)$/.exec(t);
  if (h) {
    closeList();
    const level = h[1].length;
    out.push(`<h${level}>${inline(h[2])}</h${level}>`);
    continue;
  }

  // 引用
  if (/^>\s?/.test(t)) {
    closeList();
    out.push(`<blockquote>${inline(t.replace(/^>\s?/, ''))}</blockquote>`);
    continue;
  }

  // 无序列表
  if (/^[-*]\s+/.test(t)) {
    if (listType !== 'ul') {
      closeList();
      out.push('<ul>');
      listType = 'ul';
    }
    out.push(`<li>${inline(t.replace(/^[-*]\s+/, ''))}</li>`);
    continue;
  }

  // 有序列表
  if (/^\d+\.\s+/.test(t)) {
    if (listType !== 'ol') {
      closeList();
      out.push('<ol>');
      listType = 'ol';
    }
    out.push(`<li>${inline(t.replace(/^\d+\.\s+/, ''))}</li>`);
    continue;
  }

  closeList();
  out.push(`<p>${inline(t)}</p>`);
}

closeList();
flushTable();
if (inCode && codeBuf.length) out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0; color: #141a20;
    font: 10.8pt/1.72 -apple-system, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  h1 { font-size: 20pt; margin: 0 0 10pt; letter-spacing: -.01em; line-height: 1.3; }
  h2 { font-size: 14pt; margin: 18pt 0 7pt; padding-bottom: 4pt;
       border-bottom: 1.5pt solid #0f6b4f; color: #0a4d39; page-break-after: avoid; }
  h3 { font-size: 11.6pt; margin: 13pt 0 5pt; color: #1a2b25; page-break-after: avoid; }
  h4 { font-size: 10.4pt; margin: 10pt 0 4pt; page-break-after: avoid; }
  p { margin: 6pt 0 7pt; }
  ul, ol { margin: 8pt 0 10pt; padding-left: 20pt; }
  li { margin: 4.5pt 0; padding-left: 2pt; }
  li > p { margin: 3pt 0; }
  hr { border: none; border-top: .6pt solid #d8dde2; margin: 14pt 0; }
  strong { font-weight: 700; }
  code {
    font-family: "Consolas", "SF Mono", monospace; font-size: 9.6pt;
    background: #f2f4f6; padding: 1pt 3pt; border-radius: 2pt; color: #1f3b32;
  }
  pre {
    background: #f7f9f8; border: .6pt solid #dde3e6; border-radius: 4pt;
    padding: 8pt 10pt; overflow: hidden; page-break-inside: avoid; margin: 8pt 0;
  }
  pre code { background: none; padding: 0; font-size: 9pt; line-height: 1.55; }
  blockquote {
    margin: 8pt 0; padding: 6pt 10pt; border-left: 2.5pt solid #0f6b4f;
    background: #f3f8f5; color: #24463c; font-size: 10.2pt;
  }
  table {
    width: 100%; border-collapse: collapse; margin: 8pt 0 10pt;
    font-size: 9.8pt; page-break-inside: avoid;
  }
  th, td { border: .6pt solid #d8dde2; padding: 4.5pt 6pt; text-align: left; vertical-align: top; }
  th { background: #eef4f1; font-weight: 700; color: #17453a; }
  tr:nth-child(even) td { background: #fafbfb; }
  a { color: #0b4f8a; text-decoration: none; }
  h1 + p, h2 + p { margin-top: 4pt; }
</style></head>
<body>
${out.join('\n')}
</body></html>`;

writeFileSync(outPath, html, 'utf8');
console.log(`已生成 ${outPath}`);
