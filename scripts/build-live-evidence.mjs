/**
 * 生成「真实 API 调用记录」页面。
 *
 * 用途：评委可以亲眼看到知乎全网搜索在 2026-12-05 真实返回了什么，
 * 每条结果都带可点击的真实链接。这不是一份分析报告，是检索原始记录。
 *
 * 为什么单独做一页而不是塞进报告：
 *  - 报告页的 score 必须由后端五维评分算出，前端不重算（裁决一）
 *  - 把原始检索结果伪装成完整分析，等于违反「不编造」原则
 *  - 这一页只陈述事实：调了什么查询、返回了什么、域名分布如何
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { CSS } from '../dist/ui/css.js';

const ROOT = new URL('../', import.meta.url);

const raw = JSON.parse(readFileSync(new URL('live_evidence.json', ROOT), 'utf8'));

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fmtDate = (ts) => {
  if (!ts || ts <= 0) return '日期未知';
  return new Date(ts * 1000).toISOString().slice(0, 10);
};

const marketBlocks = raw.markets
  .map((m) => {
    const rows = m.items
      .map(
        (it, i) => `
      <li class="ev">
        <div class="ev__head">
          <span class="grade grade--${it.authority <= 3 ? 'B' : 'A'}">权威度 ${esc(it.authority)}</span>
          <a class="ev__title" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>
        </div>
        <p class="ev__site">来源站点：${esc(it.site)}</p>
        <p class="ev__snippet">${esc(it.snippet)}</p>
        <p class="ev__date">采集日期：${esc(fmtDate(it.editTime))}</p>
      </li>`,
      )
      .join('');
    return `
    <article class="market">
      <header class="market__head">
        <h3>${esc(m.label)}</h3>
        <span class="chip">${m.items.length} 条 · ${esc(m.query)}</span>
      </header>
      <div class="cov">
        <div class="cov__grid">
          <div class="cov__cell"><span class="cov__num">${m.items.length}</span><span class="cov__label">返回条数</span></div>
          <div class="cov__cell${m.aggregatorCount ? ' cov__cell--zero' : ''}"><span class="cov__num">${m.aggregatorCount}</span><span class="cov__label">聚合/报告站</span></div>
          <div class="cov__cell"><span class="cov__num">${m.localCount}</span><span class="cov__label">旧口径「本地」</span></div>
          <div class="cov__cell${(m.localCountV2 ?? 0) === 0 ? ' cov__cell--zero' : ''}"><span class="cov__num">${m.localCountV2 ?? 0}</span><span class="cov__label">现行口径本地</span></div>
        </div>
      </div>
      <ol class="ev__list">${rows}</ol>
    </article>`;
  })
  .join('');

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GoScout · 真实 API 调用记录（2026-12-05）</title><style>${CSS}</style>
<style>
.live-head{max-width:1040px;margin:0 auto;padding:32px 20px 0}
.live-note{background:#eef6f2;border:1px solid #cfe4da;border-radius:10px;padding:14px 16px;
font-size:13px;color:#1a4d3c;margin:16px 0 24px}
.live-note>strong:first-child{display:block;margin-bottom:6px;font-size:14px}
.live-stat{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:20px 0 28px}
.live-stat__item{background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px 16px;text-align:center}
.live-stat__num{display:block;font-size:26px;font-weight:750;color:var(--a-deep);font-variant-numeric:tabular-nums}
.live-stat__label{display:block;font-size:12px;color:var(--muted);margin-top:4px}
.live-scope{margin:12px 0 0;padding-top:10px;border-top:1px solid #cfe4da;font-size:12px;line-height:1.7}
</style></head><body>
<div class="live-head">
  <h1>真实 API 调用记录</h1>
  <p class="muted">2026-12-05 · 知乎全网搜索（zhihu-cli search global）· 共 ${raw.total} 条真实返回</p>

  <div class="live-note">
    <strong>这一页是什么</strong>
    这是我们用知乎官方开放能力真实发起的检索记录，每条结果都带可点击的原始链接，采集日期取自检索返回。
    它<strong>不是</strong>一份完整的市场分析报告——五维评分需要后端模型判定，本页不伪造。我们展示这一页，是想让评委亲眼验证两件事：
    ① 公开检索通道确实可用；② 它返回的结果里，聚合站占比很高、目标市场本地来源很少。后者正是 GoScout 把「本地证据为零」做成可见面板的原因。
    <p class="live-scope"><strong>口径说明（${esc(raw.baselineLabel)}）</strong><br>${esc(raw.scopeNote)}<br>${esc(raw.statNote)}</p>
  </div>

  <div class="live-stat">
    <div class="live-stat__item"><span class="live-stat__num">${raw.total}</span><span class="live-stat__label">真实返回条数</span></div>
    <div class="live-stat__item"><span class="live-stat__num">${raw.aggregatorCount}</span><span class="live-stat__label">聚合/报告站条数</span></div>
    <div class="live-stat__item"><span class="live-stat__num">${raw.aggregatorPct}%</span><span class="live-stat__label">聚合/报告站占比（首次实测基线）</span></div>
    <div class="live-stat__item"><span class="live-stat__num">${raw.localCountV2 ?? 0}</span><span class="live-stat__label">可确认本地来源（现行口径）</span></div>
  </div>

  ${marketBlocks}

  <footer class="report__foot"><p>检索时间：${esc(raw.searchedAt)}　|　${esc(raw.baselineLabel)}　|　接口：知乎全网搜索（配额 5000 次/用户/天）　|　本页不含任何推测性市场数字。</p></footer>
</div>
</body></html>`;

writeFileSync(new URL("preview/api-evidence.html", ROOT), html, 'utf8');
console.log('已生成 preview/api-evidence.html');
