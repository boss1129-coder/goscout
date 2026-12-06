/**
 * 共享样式表 —— 首页 / 研究中 / 报告页 / 行动计划 / 失败态 / 静态预览共用一份。
 *
 * 重要：所有页面壳（home / rs / failed / planpage）的样式必须写在这里。
 * 曾经有一版把页面壳样式写在 preview-pages.mts 的独立 <style> 里，
 * 导致静态预览好看、运行时首页裸奔。合并后禁止再拆出去。
 *
 * 视觉原则不变：
 *  - 事实 / 推断 / 待验证靠边框样式 + 缩进区分，灰度打印仍可辨
 *  - 角标 sticky 常驻，三种数据来源状态一眼可辨
 *  - 证据分级 A/B/C/未知 用底色 + 文字双重编码
 */
export const CSS = `
/* ==================== 设计变量 ==================== */
:root{
  /* 刘看山侦察行动：白底为主 + 蓝（主交互/可靠）+ 侦探棕（案卷/强调）+ 便签米色（待验证/注记） */
  --ink:#1b2333;--muted:#667085;--faint:#98a2b3;--line:#e5e9f0;--bg:#f6f8fc;--card:#fff;--paper:#fff;
  --a:#2458c9;--a-deep:#1b3f94;--a-soft:#e9effb;--a-line:#c9d8f3;
  --brown:#7a5a3a;--brown-deep:#5a3f24;--brown-soft:#f5ecdf;--brown-line:#e3d2bb;
  --beige:#fdf6e3;--beige-deep:#f2e3bf;--beige-ink:#6b5a1c;
  --snap:#8a5a00;--snap-soft:#fdf3e0;--mock:#7a3d9c;--mock-soft:#f3ebfa;
  --warn:#8a3b12;--warn-soft:#fdf0e8;
  --shadow-xs:0 1px 2px rgba(16,24,40,.05);
  --shadow-sm:0 2px 6px rgba(16,24,40,.06);
  --shadow-md:0 8px 24px rgba(16,24,40,.08);
  --r-sm:8px;--r:12px;--r-lg:16px;
}
*{box-sizing:border-box}
/* hidden 属性必须压过组件自己的 display:flex/grid（否则上传预览的隐藏态会露出来显示裂图） */
[hidden]{display:none!important}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);
font:15px/1.65 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
-webkit-font-smoothing:antialiased}
h1{font-size:24px;margin:18px 0 6px;letter-spacing:-.01em}
h2{font-size:18px;margin:0 0 8px;letter-spacing:-.01em}
h3{font-size:17px;margin:0}
h4{font-size:14px;margin:0 0 6px;letter-spacing:.02em}
a{color:var(--a-deep)}
.muted{color:var(--muted)}
.label{font-weight:600}
.hint{font-size:12px;color:var(--muted);margin:6px 0 0}

/* ==================== 通用按钮 ==================== */
button{font:inherit;cursor:pointer;border-radius:var(--r-sm);transition:background .16s,border-color .16s,transform .16s,box-shadow .16s}
button:active{transform:translateY(1px)}
button:focus-visible{outline:2px solid var(--a);outline-offset:2px}

/* ==================== A 首页 ==================== */
.home{max-width:880px;margin:0 auto;padding:0 24px 64px}
.home__head{padding:44px 0 26px}
.home__head-row{display:flex;align-items:center;justify-content:space-between;gap:24px}
.home__head-text{flex:1;min-width:0}
.home__buddy{flex:none;display:flex;flex-direction:column;align-items:center;gap:2px;
padding:8px 12px;background:var(--a-soft);border:1px solid var(--a-line);border-radius:var(--r);
color:var(--a-deep);font-size:11px;font-weight:600}
.home__buddy img{display:block;width:72px;height:72px;object-fit:contain;image-rendering:auto}
.home__brand{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:700;
letter-spacing:.08em;color:var(--a);text-transform:uppercase;margin-bottom:14px}
.home__head h1{font-size:36px;line-height:1.2;margin:0 0 12px;font-weight:750;letter-spacing:-.025em}
.home__lead{font-size:16px;color:#374151;margin:0 0 8px;max-width:660px}
.home__sub{font-size:13px;color:var(--muted);margin:0;max-width:660px}
.home__form{background:var(--card);border:1px solid var(--line);border-radius:var(--r-lg);
padding:28px 30px 24px;box-shadow:var(--shadow-md)}
.home__grid{display:grid;grid-template-columns:1fr 1fr;gap:0 20px}
.home__grid .field--full{grid-column:1/-1}
.field{margin:0 0 18px}
.field label{display:block;font-size:13px;font-weight:600;margin:0 0 6px;color:#344054}
.field input,.field textarea{width:100%;font:inherit;font-size:14px;padding:10px 12px;
border:1px solid #d0d5dd;border-radius:var(--r-sm);background:#fff;color:var(--ink);
transition:border-color .16s,box-shadow .16s}
.field input::placeholder,.field textarea::placeholder{color:#a8b0bb}
.field input:hover,.field textarea:hover{border-color:#98a2b3}
.field input:focus,.field textarea:focus{outline:none;border-color:var(--a);
box-shadow:0 0 0 3px var(--a-soft)}
.field textarea{resize:vertical;min-height:84px;line-height:1.6}
.field--err input,.field--err textarea{border-color:#c0563f;background:#fdf6f4}
.field__note{font-size:12px;color:var(--muted);margin:5px 0 0}
.field--notice{background:#f8faf9;border:1px dashed var(--line);border-radius:var(--r-sm);padding:10px 12px;margin-top:-4px}
.field--notice label{color:var(--muted)}
.field--notice .field__note{margin:0}

/* 识图上传区（12/05 后端组员 B 提交，合并进主线；12/05 晚简化为单入口） */
.field--upload{background:#f8faf9;border:1px dashed var(--line);border-radius:var(--r-sm);padding:12px;margin-top:-4px}
.field--upload input[type=file]{font-size:13px;width:100%;padding:6px 0}
.upload__status{font-size:12px;margin-top:8px;color:var(--muted);min-height:16px}
.upload__status--reading{color:var(--a)}
.upload__status--done{color:#2f7d5c;font-weight:600}
.upload__status--error{color:var(--warn);font-weight:600}
.upload__preview{display:flex;gap:12px;align-items:flex-start;margin-top:10px}
.upload__preview img{max-width:132px;max-height:132px;border-radius:var(--r-sm);border:1px solid var(--line);object-fit:cover}
.upload__result{font-size:12px;color:var(--muted);line-height:1.7;flex:1}

.field__err{font-size:12px;color:var(--warn);margin:5px 0 0;font-weight:600}
.field__count{float:right;font-size:11px;color:var(--faint);font-weight:400;font-variant-numeric:tabular-nums}
.home__actions{display:flex;gap:10px;margin:6px 0 14px;align-items:center}
.home__actions button,.failed__actions button,.plan__actions button{
font:inherit;font-size:14px;font-weight:600;padding:11px 22px;border-radius:var(--r-sm);
border:1px solid var(--a);background:var(--a);color:#fff;
box-shadow:var(--shadow-xs)}
.home__actions button:hover,.failed__actions button:not(.btn--ghost):hover,.plan__actions button:hover{
background:var(--a-deep);border-color:var(--a-deep)}
.btn--ghost{background:#fff !important;color:var(--a) !important}
.btn--ghost:hover{background:var(--a-soft) !important}
.home__actions .hint{margin:0 0 0 4px}
.home__trust{display:flex;gap:18px;flex-wrap:wrap;margin-top:22px;padding-top:18px;
border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.home__trust span{display:inline-flex;align-items:center;gap:6px}
.home__trust span::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--a);flex:none}
.home__cases{margin:34px 0 0}
.home__cases h3{font-size:14px;color:var(--muted);font-weight:600;margin:0 0 12px}
.case-strip{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.case-strip__item{background:var(--card);border:1px solid var(--line);border-radius:var(--r);
padding:14px 16px;box-shadow:var(--shadow-xs)}
.case-strip__name{font-size:14px;font-weight:700;margin:0 0 6px}
.case-strip__meta{font-size:12px;color:var(--muted);margin:0;line-height:1.6}
.case-strip__bar{height:5px;background:#eef1f4;border-radius:99px;margin:10px 0 6px;overflow:hidden}
.case-strip__bar i{display:block;height:100%;background:var(--a);border-radius:99px}
.case-strip__score{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.home__live-link{margin:12px 0 0;padding:10px 14px;background:var(--a-soft);border:1px solid var(--a-line);
border-radius:var(--r-sm);font-size:13px;color:var(--a-deep)}
.home__live-link a{font-weight:700}
.home__live-sub{display:block;margin-top:4px;font-size:12px;color:var(--muted)}
.home__live-sub a{font-weight:500;color:var(--muted)}

/* ==================== B 研究中 ==================== */
.rs{max-width:720px;margin:0 auto;padding:44px 24px 64px;position:relative}
/* 研究中页顶部一圈淡淡的镜头圆环，呼应「侦察」主题，纯装饰 */
.rs::before{content:"";position:absolute;top:6px;left:50%;transform:translateX(-50%);
width:250px;height:250px;pointer-events:none;border-radius:50%;
background-image:
  radial-gradient(circle at 50% 50%, transparent 42px, rgba(36,88,201,.07) 43px, transparent 44px),
  radial-gradient(circle at 50% 50%, transparent 74px, rgba(36,88,201,.05) 75px, transparent 76px),
  radial-gradient(circle at 50% 50%, transparent 106px, rgba(36,88,201,.04) 107px, transparent 108px)}
.rs__head-row{display:flex;align-items:center;justify-content:space-between;gap:16px}
.rs__buddy{flex:none;width:64px;height:64px;background:var(--a-soft);border-radius:var(--r);
display:flex;align-items:center;justify-content:center}
.rs__buddy img{display:block;width:64px;height:64px;object-fit:contain}
.rs__title{font-size:28px;margin:0 0 8px;letter-spacing:-.02em}
.rs__bar{height:10px;background:#e9edf1;border-radius:99px;overflow:hidden;margin:24px 0 8px;
box-shadow:inset 0 1px 2px rgba(16,24,40,.06)}
.rs__fill{height:100%;background:linear-gradient(90deg,var(--a),#1c8b66);
border-radius:99px;transition:width .5s cubic-bezier(.4,0,.2,1)}
.rs__meta{font-size:12px;margin:0 0 22px;color:var(--muted);font-variant-numeric:tabular-nums}
.rs__stages{list-style:none;padding:0;margin:0;display:grid;gap:2px}
.stage{display:flex;gap:12px;align-items:center;font-size:14px;color:#98a2b3;
padding:8px 12px;border-radius:var(--r-sm);transition:background .2s}
.stage__dot{width:10px;height:10px;border-radius:50%;background:#d5dae0;flex:none;
box-shadow:0 0 0 0 transparent;transition:all .25s}
.stage__title{flex:1}
.stage--done{color:#475467}
.stage--done .stage__dot{background:#9fb8ac}
.stage--active{color:var(--a-deep);font-weight:700;background:var(--a-soft)}
.stage--active .stage__dot{background:var(--a);box-shadow:0 0 0 4px rgba(15,107,79,.15)}
.rs__query{margin:18px 0 0;font-size:12px;color:var(--beige-ink);background:var(--beige);
border:1px solid var(--beige-deep);border-radius:var(--r-sm);padding:9px 12px;
font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.rs__query::before{content:"检索中 · ";color:var(--a);font-weight:700;font-family:inherit}

/* ==================== 失败态 ==================== */
.failed{max-width:640px;margin:0 auto;padding:64px 24px;text-align:center}
.failed__buddy{width:76px;height:76px;border-radius:50%;background:var(--warn-soft);
display:flex;align-items:center;justify-content:center;margin:0 auto 18px;border:1px solid #f0d8c8}
.failed__buddy img{display:block;width:72px;height:72px;object-fit:contain}
.failed__title{font-size:24px;margin:0 0 10px;letter-spacing:-.02em}
.failed__msg{font-size:15px;color:#374151;margin:0 auto 8px;max-width:520px;line-height:1.7}
.failed__code{font-size:11px;color:var(--faint);font-family:ui-monospace,Consolas,monospace;
margin:0 0 24px;letter-spacing:.04em}
.failed__actions{margin:24px 0 0;display:flex;gap:10px;justify-content:center;flex-wrap:wrap}

/* ==================== D 行动计划页 ==================== */
.planpage{max-width:760px;margin:0 auto;padding:32px 24px 64px}
.planpage header{margin-bottom:24px}
.planpage h1{font-size:28px;margin:0 0 6px}
.planpage .steps{margin-top:14px}
.step__task{font-weight:600}

/* ==================== 报告页 ==================== */
.report{max-width:1040px;margin:0 auto;padding:0 20px 64px}
.badge{position:sticky;top:0;z-index:20;display:flex;gap:10px;align-items:baseline;
padding:10px 14px;margin:0 -20px 20px;font-size:13px;border-bottom:1px solid var(--line);background:#fff}
.badge--snapshot{background:var(--snap-soft);color:var(--snap);border-bottom-color:#e8d5b0}
.badge--mock{background:var(--mock-soft);color:var(--mock);border-bottom-color:#ddc9ee}
.badge__tag{font-weight:700;flex:none}
.badge__note{color:inherit;opacity:.85}
.report__head{padding:24px 0 8px}
.report__head h1{font-size:30px;margin:0 0 6px;letter-spacing:-.025em}
.report__head p{margin:2px 0}
.rec{background:linear-gradient(135deg,#eef3fc,#f7faff);border:1px solid var(--a-line);
border-radius:var(--r);padding:18px 20px;margin:20px 0;box-shadow:var(--shadow-xs)}
.rec__head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.rec__title{display:flex;align-items:center;gap:8px}
.rec__title .ico{color:var(--a);font-size:18px}
.rec__buddy{flex:none;width:48px;height:48px;opacity:.95;
background:url('assets/kanshan-idle.gif') center/contain no-repeat}
.rec__country{font-size:24px;font-weight:750;color:var(--a-deep);margin:0 0 6px}
.rec__reason{margin:8px 0 0;font-size:14px;color:#374151}
.rec__meta{display:flex;gap:8px;margin:12px 0 0;flex-wrap:wrap}
.chip{display:inline-block;background:#eef1f4;border-radius:999px;padding:3px 11px;font-size:12px;color:#475467}
.chip--live{background:var(--a-soft);color:var(--a-deep);font-weight:600}
.market{background:var(--card);border:1px solid var(--line);border-radius:var(--r);
padding:20px 22px;margin:0 0 18px;box-shadow:var(--shadow-xs)}
.market__head{display:flex;align-items:center;gap:10px;margin-bottom:14px;
padding-bottom:12px;border-bottom:1px solid var(--line)}
.market__head h3{font-size:19px;font-weight:700}
.alert{border-radius:var(--r-sm);padding:10px 12px;font-size:13px;margin:0 0 12px;
background:var(--warn-soft);color:var(--warn);border:1px solid #f0d8c8}
.score{border:1px solid var(--line);border-radius:var(--r-sm);padding:14px 16px;margin:0 0 14px;background:#fcfcfb}
.score__head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.score__name{font-weight:700;font-size:14px}
.score__value{font-size:30px;font-weight:750;color:var(--a-deep);font-variant-numeric:tabular-nums;line-height:1}
.score__note{margin:8px 0;font-size:13px;color:var(--muted)}
.score__note summary{cursor:pointer;color:#475467;font-weight:600}
.score__note p{margin:6px 0}
.score__formula{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;
background:#f0f3f5;border-radius:6px;padding:6px 10px;color:#344054;margin:8px 0 0}
.dims{list-style:none;padding:0;margin:12px 0 0;display:grid;gap:8px}
.dim{display:grid;grid-template-columns:1fr 84px 36px 78px;gap:8px;align-items:center;font-size:13px}
.dim__weight{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}
.dim__level{display:inline-flex;gap:3px}
.dim__level i{width:13px;height:7px;border-radius:2px;background:#e5e7eb;display:block}
.dim__level i.on{background:var(--a)}
.dim__num{text-align:right;font-variant-numeric:tabular-nums;color:#475467;font-weight:600}
.dim__calc{text-align:right;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;
font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.dim--total{border-top:1px dashed var(--line);padding-top:9px;margin-top:3px}
.dim__label--total{font-weight:700;color:var(--ink)}
.dim__num--total{font-weight:800;color:var(--a-deep)}
.conclusions{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin:14px 0}
.conclusion{border-radius:var(--r-sm);padding:13px 15px;font-size:14px;border:1px solid var(--line)}
.conclusion--facts{background:#f7f9fc;border-color:#d7e2f2;border-left:3px solid var(--a)}
.conclusion--inferences{background:#faf6ee;border-color:#e9dfca;border-left:3px solid var(--brown)}
.conclusion--unknowns{background:var(--beige);border-color:#ecdfc0;border-left:3px solid #c9a94d}
.conclusion__note{font-size:12px;color:var(--muted);margin:0 0 8px}
.conclusion ul{margin:0;padding-left:18px}
.conclusion li{margin-bottom:5px}
.fact--weak{color:#6b5a1c}
.fact__weak-tag{display:inline-block;font-size:11px;border-radius:4px;padding:0 5px;margin-right:5px;
background:#f3f1e6;color:#6b5a1c;font-weight:700}
.cov{border:1px solid var(--line);border-radius:var(--r-sm);padding:13px 15px;margin:0 0 14px;background:#fcfcfb}
.cov__head{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.cov__grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px;margin:10px 0 0}
.cov__cell{display:flex;flex-direction:column;align-items:center;gap:2px;padding:9px 4px;
background:#f6f7f9;border-radius:var(--r-sm)}
.cov__cell--zero{background:var(--warn-soft)}
.cov__cell--zero .cov__num{color:var(--warn)}
.cov__num{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;color:#344054;line-height:1.2}
.cov__label{font-size:11px;color:var(--muted);text-align:center}
.cov__warn{margin:10px 0 0;font-size:13px;color:var(--warn);background:var(--warn-soft);
border-radius:6px;padding:7px 10px;border:1px solid #f0d8c8}
.cov__note{margin:8px 0 0;font-size:13px;color:#374151}
.cov__disclaimer{margin:8px 0 0;font-size:11px;color:var(--muted);line-height:1.5}
.cov__hint{margin:6px 0 0;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.cov__ok{margin:10px 0 0;font-size:12px;color:#1c6b46;background:#e6f2ea;border:1px solid #c9e4d5;
border-radius:6px;padding:7px 10px;line-height:1.5}
.cov__guide{margin:10px 0 0;border:1px solid var(--a-line);border-radius:var(--r-sm);
background:var(--a-soft);padding:0 12px 10px}
.cov__guide>summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--a-deep);
padding:9px 0;list-style:none}
.cov__guide>summary::-webkit-details-marker{display:none}
.cov__guide>summary::before{content:'▸  ';font-weight:700}
.cov__guide[open]>summary::before{content:'▾  '}
.cov__guide-note,.cov__guide-disclaimer{margin:0 0 8px;font-size:12px;line-height:1.65;color:#374151}
.cov__guide-disclaimer{color:var(--warn);font-weight:600}
.cov__guide-label{margin:10px 0 4px;font-size:12px;font-weight:700;color:var(--a-deep)}
.cov__entries,.cov__steps{margin:0;padding-left:18px;font-size:12px;line-height:1.75;color:#374151}
.cov__probe{margin:12px 0 0;padding-top:10px;border-top:1px dashed var(--line)}
.cov__probe-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.cov__probe-head strong{font-size:13px;color:#344054}
.cov__probe-btn{font-size:12px;padding:6px 12px;border-radius:var(--r-sm);border:1px solid var(--a-line);
background:var(--a-soft);color:var(--a-deep);font-weight:600;cursor:pointer}
.cov__probe-btn:hover{background:#dce8f6}
.cov__probe-btn[disabled]{opacity:.6;cursor:default}
.cov__probe-note{margin:6px 0 0;font-size:11px;color:var(--muted);line-height:1.5}
.cov__probe-slot:empty{display:none}
.cov__probe-slot{margin:10px 0 0;font-size:12px}
.probe__state{margin:0;padding:8px 10px;border-radius:6px;background:#f6f7f9;color:#475467}
.probe__ok{margin:0 0 8px;color:#1c6b46;font-weight:600}
.probe__meta{margin:0 0 6px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.probe__list{list-style:none;padding:0;margin:0;display:grid;gap:6px}
.probe__item{border:1px solid var(--line);border-radius:6px;padding:8px 10px;background:#fdfdfc}
.probe__item a{color:var(--a-deep);font-weight:600;text-decoration:none;word-break:break-all}
.probe__item a:hover{text-decoration:underline}
.probe__site{display:block;margin-top:3px;font-size:11px;color:var(--muted)}
.probe__tag{display:inline-block;margin-left:6px;font-size:10px;font-weight:700;border-radius:3px;
padding:1px 5px;background:#e6f2ea;color:#1c6b46}
.fact__ref{display:inline-block;margin-left:4px;font-size:11px;text-decoration:none;
background:var(--a-soft);color:var(--a-deep);border-radius:4px;padding:1px 6px;font-weight:700}
.fact__ref:hover{background:#d6e2f7}
.evidence{margin:18px 0 0}
.evidence h4{padding-bottom:8px;border-bottom:1px solid var(--line)}
.ev__list{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:10px}
.ev{border:1px solid var(--line);border-radius:var(--r-sm);padding:12px 14px;background:#fdfdfc}
.ev__head{display:flex;gap:8px;align-items:flex-start}
.grade{flex:none;font-size:11px;border-radius:4px;padding:2px 7px;font-weight:700}
.grade--A{background:#e6f2ea;color:#1c6b46}
.grade--B{background:var(--a-soft);color:var(--a-deep)}
.grade--C{background:var(--brown-soft);color:var(--brown-deep)}
.grade--unknown{background:#f0f0f0;color:#5b5b5b}
.ev__title{color:var(--a-deep);text-decoration:none;font-weight:600}
.ev__title:hover{text-decoration:underline}
.ev p{margin:4px 0;font-size:13px}
.ev__date{color:#374151}
.ev__legend{color:var(--muted);font-size:12px}
.ev__indexed{font-size:12px;color:var(--muted);margin-top:4px}
.ev__indexed summary{cursor:pointer}
.risks{margin:16px 0 0;font-size:14px}
.notrec{margin:24px 0;font-size:14px}
.plan{margin:28px 0}
.steps{list-style:none;padding:0;margin:10px 0;display:grid;gap:10px}
.step{display:grid;grid-template-columns:80px 1fr;gap:5px 14px;border-left:3px solid var(--brown);
padding:10px 0 10px 14px;font-size:14px;background:linear-gradient(90deg,#faf6ee,transparent)}
.step__day{font-weight:700;color:var(--brown-deep)}
.step__output,.step__cost{grid-column:2;font-size:13px;color:var(--muted)}
.localized{background:#f7f9fb;border:1px solid #dde5ee;border-radius:var(--r-sm);padding:14px 16px;margin:14px 0}
.plan__actions{display:flex;gap:10px;margin-top:14px}
.plan__actions button{font-size:13px;padding:8px 15px;background:#fff;color:var(--a)}
.plan__actions button:hover{background:var(--a-soft)}
.plan__actions button[disabled]{opacity:.5;cursor:not-allowed}
.plan__actions button[disabled]:hover{background:#fff}
.report__foot{border-top:1px solid var(--line);margin-top:36px;padding-top:16px;font-size:12px;color:var(--muted)}

/* ==================== 数据可视化（基于已有结果，不编造） ==================== */
.viz{border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;margin:18px 0;
background:var(--card);box-shadow:var(--shadow-xs)}
.viz__head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:14px}
.viz__title{font-size:15px;font-weight:700}
.viz__note{font-size:11px;color:var(--muted)}
.viz__row{display:grid;grid-template-columns:72px 1fr 42px;gap:10px;align-items:center;margin:9px 0;font-size:13px}
.viz__label{color:#475467;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.viz__track{display:block;height:10px;background:#eef1f4;border-radius:99px;overflow:hidden}
.viz__fill{display:block;height:100%;min-width:2px;border-radius:99px;background:var(--a);
transition:width .6s cubic-bezier(.4,0,.2,1)}
.viz__fill--muted{background:#94a8b8}
.viz__num{text-align:right;font-weight:700;color:#344054;font-variant-numeric:tabular-nums}
.viz__row--best .viz__label,.viz__row--best .viz__num{color:var(--a-deep)}
.viz__row--sub{grid-template-columns:72px 1fr 42px;margin:-4px 0 10px;font-size:11px;color:var(--muted)}
.viz__row--sub .viz__track{height:5px}
.viz__row--sub .viz__num{font-weight:500;color:var(--muted)}
.viz__legend{display:flex;gap:16px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line);
font-size:11px;color:var(--muted);flex-wrap:wrap}
.viz__legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}

/* ==================== 响应式 ==================== */
@media(max-width:700px){
  .home__head h1{font-size:29px}
  .home__head-row{align-items:flex-start}
  .home__buddy img{width:52px;height:52px}
  .home__buddy span{font-size:10px}
  .home__grid{grid-template-columns:1fr}
  .case-strip{grid-template-columns:1fr}
  .home__actions{flex-wrap:wrap}
  .home__form{padding:22px 18px}
  .dim{grid-template-columns:1fr 66px 30px 60px}
  .dim__calc{font-size:10px}
  .conclusions{grid-template-columns:1fr}
}
@media print{
  /* 报告页打印 / 另存为 PDF 的专用样式 */
  .badge{position:static}
  .home,.rs,.failed,.planpage,.report{box-shadow:none}
  .case-strip__item,.market,.viz,.cov{break-inside:avoid}

  /* 不打印交互元素 */
  .report__tools,.report__nav,.plan__actions,.cov__probe-btn,
  .home__modes,.home__actions,.btn--ghost,button{display:none!important}

  /* 隐藏首页与研究中的壳，只留报告正文 */
  .home,.rs,.failed{display:none!important}

  /* 证据默认折叠，打印时全部展开，避免 PDF 里只有 2 条 */
  .ev--extra{display:block!important}
  .ev__more{display:none!important}

  body{background:#fff}
  .report{margin:0;padding:0;max-width:none}
  a{color:#1b1f24;text-decoration:none}
  a[href^="http"]::after{content:" (" attr(href) ")";font-size:9px;color:#667085}

  /* 保留事实/推断/待验证三区边线，灰度打印仍可辨 */
  .fact,.infer,.todo{border-left-width:2px!important}

  @page{margin:14mm 12mm}
}
/* 页内导航：横向可滚，长报告也能一步跳到目标章节 */
.report__nav{display:flex;gap:6px;overflow-x:auto;margin:14px 0 4px;padding:8px 2px;
position:sticky;top:0;z-index:20;background:var(--bg);
box-shadow:0 4px 12px -8px rgba(16,24,40,.35);
border-bottom:1px solid var(--line);-webkit-overflow-scrolling:touch;scrollbar-width:none}
.report__nav::-webkit-scrollbar{display:none}
.report__nav a{flex:none;font-size:12.5px;color:#475467;text-decoration:none;
background:#f1f4f3;border:1px solid var(--line);border-radius:99px;padding:5px 12px;white-space:nowrap}
.report__nav a:hover{background:var(--a-soft);border-color:var(--a-line);color:var(--a-deep)}
.market{scroll-margin-top:64px}
.plan,.rec,.viz{scroll-margin-top:64px}

/* 证据折叠：默认只露 2 条 */
.ev__more{margin-top:10px}
.ev__more>summary{cursor:pointer;font-size:13px;color:var(--a-deep);font-weight:600;
background:var(--a-soft);border:1px solid var(--a-line);border-radius:var(--r-sm);
padding:8px 12px;list-style:none}
.ev__more>summary::-webkit-details-marker{display:none}
.ev__more>summary::before{content:"▸ ";color:var(--a)}
.ev__more[open]>summary::before{content:"▾ "}
.ev__more>summary:hover{background:#dff0e8}
.ev__more .ev__list{margin-top:10px}

/* ---------- 刘看山形象（来自前端组员 C 的形象层 v2） ----------
   角色是浅灰白配黑描边，直接压在白卡上脚下会"浮"，
   所以用一道淡投影当地面；装饰层不进无障碍树（渲染处已 aria-hidden）。
   动图约 1MB，静帧约 20KB；prefers-reduced-motion 下回落同角色静帧。 */
.mascot{position:relative;flex:none;line-height:0;align-self:flex-end}
.mascot img{display:block;width:100%;height:auto;position:relative;z-index:1}
.mascot::after{content:"";position:absolute;left:14%;right:14%;bottom:3%;height:7px;
border-radius:50%;background:rgba(27,31,36,.09);z-index:0}
.mascot--sm{width:72px}
.mascot--md{width:132px}
.mascot--lg{width:176px}
/* 选择器都带两个类名：要盖住上面的 .mascot img，光靠单类名权重不够 */
.mascot .mascot__still{display:none}
.mascot--static .mascot__still{display:block}
@media (prefers-reduced-motion:reduce){
.mascot .mascot__anim{display:none}
.mascot .mascot__still{display:block}
}
/* 窄屏收窄形象，给正文让位 */
@media (max-width:600px){
.mascot--lg{width:96px}
.mascot--md{width:88px}
.mascot--sm{width:56px}
}
/* 主线容器适配：三个 buddy 容器各有限定尺寸，形象层跟随容器而非档位 */
.home__buddy .mascot,.rs__buddy .mascot,.failed__buddy .mascot{width:100%}
.home__buddy .mascot__anim,.home__buddy .mascot__still{width:72px;height:72px;object-fit:contain}
.rs__buddy .mascot__anim,.rs__buddy .mascot__still{width:64px;height:64px;object-fit:contain}
.failed__buddy .mascot__anim,.failed__buddy .mascot__still{width:72px;height:72px;object-fit:contain}
@media (max-width:600px){
.home__buddy .mascot__anim,.home__buddy .mascot__still{width:52px;height:52px}
}

/* ==================== 侦察主题：图标 / 放大镜纹理 / 空状态 ==================== */
/* 放大镜描边纹理：同心圆环，作镜头隐喻，铺在研究中页与空状态 */
.texture-lens{
  background-image:
    radial-gradient(circle at 50% 44%, transparent 34px, var(--a-line) 35px, transparent 36px),
    radial-gradient(circle at 50% 44%, transparent 58px, rgba(36,88,201,.10) 59px, transparent 60px),
    radial-gradient(circle at 50% 44%, transparent 84px, rgba(36,88,201,.07) 85px, transparent 86px),
    radial-gradient(circle at 50% 44%, transparent 110px, rgba(36,88,201,.05) 111px, transparent 112px);
}
/* 行内 SVG 图标统一尺寸，currentColor 上色 */
.ico{display:inline-flex;width:1em;height:1em;flex:none;vertical-align:-.14em}
.ico svg{width:100%;height:100%;display:block}
/* 分区标题图标（来源事实 / AI 推断 / 待验证） */
.conclusion__hd{display:flex;align-items:center;gap:7px;margin:0 0 4px}
.conclusion__hd h4{margin:0}
.conclusion__hd .ico{font-size:15px}
.conclusion--facts .conclusion__hd .ico{color:var(--a)}
.conclusion--inferences .conclusion__hd .ico{color:var(--brown)}
.conclusion--unknowns .conclusion__hd .ico{color:var(--beige-ink)}
/* 首页品牌放大镜 */
.home__brand{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:700;
letter-spacing:.08em;color:var(--a);text-transform:uppercase;margin-bottom:14px}
.home__brand .ico{font-size:15px}
/* 空状态：刘看山 + 镜头圆环 + 一句说明 + 主操作 */
.empty{position:relative;max-width:520px;margin:40px auto;padding:44px 28px 40px;text-align:center;
border:1px dashed var(--a-line);border-radius:var(--r-lg);background:var(--card);overflow:hidden}
.empty__scene{position:relative;width:150px;height:150px;margin:0 auto 18px}
.empty__lens{position:absolute;inset:0;border-radius:50%;
background-image:
  radial-gradient(circle at 50% 50%, transparent 36px, var(--a-line) 37px, transparent 38px),
  radial-gradient(circle at 50% 50%, transparent 52px, rgba(36,88,201,.10) 53px, transparent 54px),
  radial-gradient(circle at 50% 50%, transparent 66px, rgba(36,88,201,.06) 67px, transparent 68px)}
.empty__lens-ico{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--a);font-size:30px}
.empty__buddy{position:absolute;right:-12px;bottom:-12px;width:72px;height:72px;filter:drop-shadow(0 4px 8px rgba(27,31,36,.12))}
.empty__buddy img{width:100%;height:100%;object-fit:contain}
.empty__title{font-size:18px;margin:0 0 8px;letter-spacing:-.01em}
.empty__desc{font-size:13px;color:var(--muted);margin:0 auto 20px;max-width:340px;line-height:1.7}
.empty__actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.empty__actions button{font-size:14px;font-weight:600;padding:10px 20px;border-radius:var(--r-sm);
border:1px solid var(--a);background:var(--a);color:#fff;box-shadow:var(--shadow-xs);cursor:pointer}
.empty__actions button:hover{background:var(--a-deep);border-color:var(--a-deep)}
/* 便签质感：待验证区右上角折角，像一张便签 */
.conclusion--unknowns{position:relative}
.conclusion--unknowns::after{content:"";position:absolute;top:0;right:0;width:0;height:0;
border-width:0 0 14px 14px;border-style:solid;border-color:transparent transparent var(--beige-deep) transparent;
border-bottom-left-radius:3px}

`;
