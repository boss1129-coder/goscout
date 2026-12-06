/**
 * 来源证据详情浮窗的样式（1206 追加）。
 *
 * 交互脚本不在这里：它是一份真实的静态文件 assets/detail-dialog.js，
 * 由 app.html 与各静态预览页用 <script> 引用（预览页路径退一级 ../assets/）。
 * 这样脚本只有一份物理文件，运行时与静态预览共用，不需要在构建时内联。
 *
 * 数据来自卡片内的 .ev__detail-data（隐藏 div，见 report.ts 的 renderEvidenceItem）：
 *  - data-generated=1 时正文是模型生成的 detail；否则回退到来源原文摘要 snippet。
 */

export const DETAIL_DIALOG_CSS = `
/* ---- 证据详情浮窗 ---- */
.ev__open{display:inline-flex;align-items:center;gap:5px;margin-top:6px;padding:3px 10px;
  font-size:11px;font-weight:600;color:var(--a-deep);background:var(--a-soft);
  border:1px solid var(--a-line);border-radius:999px;cursor:pointer;
  transition:background .16s,border-color .16s}
.ev__open:hover{background:#dce8f6;border-color:var(--a)}
.ev__open::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--a);flex:none}
.ev__open:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.ev__detail-data{display:none}

.ev-dialog{position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;
  padding:24px;background:rgba(4,9,20,.62);backdrop-filter:blur(3px)}
.ev-dialog[data-open="true"]{display:flex}
.ev-dialog__panel{position:relative;width:100%;max-width:560px;max-height:82vh;overflow:auto;
  background:#fff;color:var(--ink);border:1px solid var(--line);border-radius:var(--r-lg);
  box-shadow:0 24px 70px -18px rgba(8,18,40,.55);padding:24px 26px 22px}
.ev-dialog__close{position:absolute;top:14px;right:14px;width:30px;height:30px;border-radius:50%;
  border:1px solid var(--line);background:#f6f8fc;color:var(--muted);font-size:17px;line-height:1;
  cursor:pointer;display:grid;place-items:center}
.ev-dialog__close:hover{background:#eef2f9;color:var(--ink)}
.ev-dialog__close:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.ev-dialog__eyebrow{font-family:var(--mono);font-size:10px;letter-spacing:.16em;text-transform:uppercase;
  color:#2a5aa8;margin:0 0 6px}
.ev-dialog__title{font-size:18px;line-height:1.4;margin:0 34px 10px 0;color:var(--ink);font-weight:750;
  overflow-wrap:anywhere}
.ev-dialog__meta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--muted);
  margin:0 0 16px;padding-bottom:14px;border-bottom:1px solid var(--line)}
.ev-dialog__meta b{font-weight:600;color:#344054}
.ev-dialog__tag{display:inline-block;font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;
  background:var(--a-soft);color:var(--a-deep)}
.ev-dialog__label{font-size:11px;font-weight:700;letter-spacing:.06em;color:var(--a-deep);
  margin:18px 0 7px}
.ev-dialog__body{font-size:14px;line-height:1.8;color:#344054;white-space:pre-wrap;
  background:#f7f9fc;border:1px solid var(--line);border-left:3px solid var(--a);
  border-radius:var(--r-sm);padding:13px 15px;margin:0;overflow-wrap:anywhere}
.ev-dialog__body--raw{border-left-color:#94a8b8;background:#fafbfd;color:var(--muted)}
.ev-dialog__foot{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:18px}
.ev-dialog__link{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;
  color:#0b4f8a;text-decoration:none;border:1px solid var(--a-line);background:var(--a-soft);
  border-radius:var(--r-sm);padding:8px 14px}
.ev-dialog__link:hover{background:#dce8f6}
.ev-dialog__note{font-size:11px;color:var(--faint);margin:12px 0 0}
@media(max-width:520px){
  .ev-dialog{padding:10px}
  .ev-dialog__panel{padding:20px 18px 18px;max-height:90vh}
  .ev-dialog__title{font-size:16px}
}
@media(prefers-reduced-motion:reduce){.ev-dialog{backdrop-filter:none}}
`;
