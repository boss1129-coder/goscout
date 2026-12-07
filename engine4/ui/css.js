/**
 * 共享样式表 —— 首页 / 研究中 / 报告页 / 行动计划 / 失败态 / 静态预览共用一份。
 *
 * 重要：所有页面壳（home / rs / failed / planpage）的样式必须写在这里。
 * 曾经有一版把页面壳样式写在 preview-pages.mts 的独立 <style> 里，
 * 导致静态预览好看、运行时首页裸奔。合并后禁止再拆出去。
 *
 * ── 视觉母题（1206 改版）────────────────────────────────────
 * 产品叫「出海侦察兵」，界面就该有侦察的气质：雷达、坐标网格、
 * 等宽字体的读数标签。所以整站分两层明暗：
 *   深色 = 侦察进行时（首页 hero / 研究中），像一间作战室；
 *   浅色 = 交付物（报告 / 行动计划），可读、可打印、可灰度复印。
 * 这层明暗对比不是装饰，它对应产品的两半：找信号，和交出结论。
 *
 * 视觉原则不变：
 *  - 事实 / 推断 / 待验证靠边框样式 + 缩进区分，灰度打印仍可辨
 *  - 角标 sticky 常驻，三种数据来源状态一眼可辨
 *  - 证据分级 A/B/C/未知 用底色 + 文字双重编码
 *  - 所有动效在 prefers-reduced-motion 下关闭，退化为静态构图
 */
import { DETAIL_DIALOG_CSS } from './detailDialog.js';
export const CSS = `
/* ==================== 可插值自定义属性 ====================
   conic-gradient 的角度不能直接 transition：浏览器不知道 --v 是数字，
   只会把它当字符串整段替换。把它注册成 <number> 之后才可插值，
   这是环形分数能做到「从 0 长到 80」的前提。
   不支持的浏览器（老 Safari / Firefox <128）会忽略 @property，
   下面的环形图仍显示终值，只是没有增长动画 —— 属可接受的降级。 */
@property --v{syntax:'<number>';inherits:false;initial-value:0}
@property --grow{inherits:false;initial-value:0}

/* ==================== 设计变量 ==================== */
:root{
  /* 030（1206 改蓝）：回到 1205 原版的蓝色主语 —— #2458c9。
     改回蓝色时不能只换 --a：上一版是绿色体系，深色层（作战室）、
     雷达霓虹、正文色、背景都带绿味，只换主色会蓝绿混在一起。
     所以整条色柱一起换：
       --a        主交互蓝  #2458c9（沿用原版）
       --a-light  浅蓝      #7ba3e8（原深绿→浅绿的关系，同样用于本地证据条）
       深色层     近黑蓝    #070c18 系，带蓝底而不是绿底
       雷达霓虹   青蓝      #4aa8ff（原 #4aa8ff 是绿霓虹，换蓝后必须一起换）
       正文/背景  偏蓝灰    #1b2333 / #f6f8fc（与原版一致，不再用绿灰） */
  --ink:#1b2333;--muted:#667085;--faint:#98a2b3;--line:#e5e9f0;--bg:#f6f8fc;--card:#fff;
  --accent:#5a8fe0;--accent-deep:#3f74c4;
  /* 浅蓝：本地证据条专用。同色相、不同明度，
     与主分数条（深蓝）明确区分，灰度打印后仍比深蓝浅一档。 */
  --a-light:#7ba3e8;
  --a:#2458c9;--a-deep:#1b3f94;--a-soft:#e9effb;--a-line:#c9d8f3;
  --snap:#8a5a00;--snap-soft:#fdf3e0;--mock:#7a3d9c;--mock-soft:#f3ebfa;
  --warn:#8a3b12;--warn-soft:#fdf0e8;
  /* 作战室（深色层）：近黑蓝，不用纯黑，保留一点蓝调 */
  --night:#070c18;--night-2:#0b1426;--night-3:#101c34;
  --radar:#4aa8ff;--radar-soft:rgba(74,168,255,.16);--radar-line:rgba(74,168,255,.26);
  --on-night:#e8eefa;--on-night-dim:#9aabc9;--on-night-faint:#6b7d9c;
  /* 出海侦察背景层（1206）：夜色地球照片 + 低透明航线，仅作背景、不抢内容。
     运行时页面（app.html 在根）与 preview/pages.html（在 preview/）分别由
     各自宿主给出正确路径，所以这里只放根路径，预览页在 <style> 尾部覆盖。 */
  --bg-photo:url('assets/earth-panorama.jpg');
  --bg-routes:url('assets/recon-routes.svg');
  --shadow-xs:0 1px 2px rgba(16,24,40,.05);
  --shadow-sm:0 2px 6px rgba(16,24,40,.06);
  --shadow-md:0 8px 24px rgba(16,24,40,.08);
  --shadow-lg:0 24px 60px -18px rgba(8,18,40,.38);
  --r-sm:8px;--r:12px;--r-lg:16px;--r-xl:22px;
  --mono:ui-monospace,SFMono-Regular,"Cascadia Mono",Consolas,"Liberation Mono",monospace;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);
font:15px/1.65 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
-webkit-font-smoothing:antialiased}
h1{font-size:24px;margin:18px 0 6px;letter-spacing:-.01em}
h2{font-size:18px;margin:0 0 8px;letter-spacing:-.01em}
h3{font-size:17px;margin:0}
h4{font-size:14px;margin:0 0 6px;letter-spacing:.02em}
a{color:#0b4f8a}
.muted{color:var(--muted)}
.label{font-weight:600}
.hint{font-size:12px;color:var(--muted);margin:6px 0 0}

/* ==================== 通用按钮 ==================== */
button{font:inherit;cursor:pointer;border-radius:var(--r-sm);transition:background .16s,border-color .16s,transform .16s,box-shadow .16s}
button:active{transform:translateY(1px)}
button:focus-visible{outline:2px solid var(--a);outline-offset:2px}

/* ==================== 雷达底盘（首页 hero / 研究中共用） ====================
   装饰只放在 .radar 自己的背景层与伪元素上，里面只装吉祥物一个元素：
   布局检查、读屏、素材请求都不会被装饰层干扰。 */
.radar{position:relative;flex:none;border-radius:50%;display:grid;place-items:center;
  background:
    radial-gradient(circle 4px at 26% 34%,var(--radar) 0 55%,transparent 60%),
    radial-gradient(circle 3.5px at 66% 27%,var(--radar) 0 55%,transparent 60%),
    radial-gradient(circle 3.5px at 54% 70%,var(--radar) 0 55%,transparent 60%),
    repeating-radial-gradient(circle at 50% 50%,transparent 0 63px,var(--radar-line) 63px 64px),
    radial-gradient(circle at 50% 50%,var(--radar-soft) 0%,transparent 62%);
  border:1px solid var(--radar-line);overflow:hidden}
.radar::before{content:"";position:absolute;inset:0;border-radius:50%;pointer-events:none;
  background:conic-gradient(from 0deg,rgba(74,168,255,.02) 0deg,rgba(74,168,255,.28) 8deg,transparent 50deg,transparent 360deg);
  animation:radar-sweep 6s linear infinite}
.radar::after{content:"";position:absolute;inset:0;border-radius:50%;pointer-events:none;
  background:
    linear-gradient(90deg,transparent calc(50% - .5px),var(--radar-line) calc(50% - .5px),var(--radar-line) calc(50% + .5px),transparent calc(50% + .5px)),
    linear-gradient(180deg,transparent calc(50% - .5px),var(--radar-line) calc(50% - .5px),var(--radar-line) calc(50% + .5px),transparent calc(50% + .5px));
  opacity:.5}
@keyframes radar-sweep{from{transform:rotate(0)}to{transform:rotate(360deg)}}

/* ==================== 出海侦察背景层（只做背景，不抢内容） ====================
   两层固定素材：
   1) 夜色地球（离线随包的 earth-night.jpg，深夜蓝、平均亮度 22/255）
   2) 航线 SVG（经纬虚线 + 淡蓝飞行弧 + 目标节点）
   两层都放在 .night-grid 上，随深色区块走；浅色交付物（报告/计划）
   完全没有这两个类，所以打印/灰度/可读性不受影响。 */
.night-grid{overflow:hidden;isolation:isolate;z-index:0}
.night-grid::before{
  content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
  background-image:
    linear-gradient(180deg,rgba(5,11,24,.86) 0%,rgba(6,14,31,.66) 45%,rgba(4,9,20,.92) 100%),
    var(--bg-photo);
  background-position:center,0 center;
  background-size:cover,auto 100vh;background-repeat:no-repeat,repeat-x;
  background-blend-mode:normal,luminosity;
  filter:saturate(.85) contrast(1.05);
  animation:earth-drift 120s linear infinite}
/* 宽幅地球（2:1 全球夜景）按视口高度铺满，横向平移一个平铺周期首尾无缝衔接，
   模拟缓慢自转；渐变遮罩层固定在 center 不动，只让地球这一层平移。 */
@keyframes earth-drift{
  from{background-position:center,0 center}
  to{background-position:center,200vh center}}
.night-grid::after{
  content:"";position:absolute;inset:0;pointer-events:none;
  background-image:var(--bg-routes);
  background-size:cover;background-position:center top;background-repeat:no-repeat;
  opacity:.24;
  -webkit-mask-image:linear-gradient(180deg,#000 0%,rgba(0,0,0,.65) 62%,transparent 100%);
          mask-image:linear-gradient(180deg,#000 0%,rgba(0,0,0,.65) 62%,transparent 100%)}

/* 细网格：只作背景纹理，靠遮罩淡出，不干扰文字 */
.night-grid{position:absolute;inset:0;pointer-events:none;
  background-image:
    linear-gradient(90deg,rgba(255,255,255,.055) 1px,transparent 1px),
    linear-gradient(180deg,rgba(255,255,255,.055) 1px,transparent 1px);
  background-size:44px 44px;
  -webkit-mask-image:radial-gradient(120% 90% at 78% 34%,#000 0%,transparent 72%);
  mask-image:radial-gradient(120% 90% at 78% 34%,#000 0%,transparent 72%)}

/* ==================== A 首页 ==================== */
.home{padding:0 0 72px}
.home__head{position:relative;overflow:hidden;
  background:radial-gradient(120% 140% at 82% 0%,var(--night-3) 0%,var(--night-2) 42%,var(--night) 100%);
  color:var(--on-night);padding:0 0 96px;
  border-bottom:1px solid rgba(74,168,255,.14)}
.home__head-inner{position:relative;z-index:2;max-width:980px;margin:0 auto;padding:40px 28px 0}
.home__head-row{display:flex;align-items:center;justify-content:space-between;gap:28px}
.home__head-text{flex:1;min-width:0}
.home__brand{display:inline-flex;align-items:center;gap:9px;font-family:var(--mono);
  font-size:11px;font-weight:700;letter-spacing:.18em;color:var(--radar);text-transform:uppercase;
  margin-bottom:20px;padding:5px 11px 5px 9px;border:1px solid var(--radar-line);border-radius:999px;
  background:rgba(74,168,255,.07)}
.home__pulse{width:6px;height:6px;border-radius:50%;background:var(--radar);flex:none;
  box-shadow:0 0 0 0 rgba(74,168,255,.7);animation:blip 2.6s ease-out infinite}
.home__head h1{font-size:clamp(30px,3.6vw,46px);line-height:1.14;margin:0 0 18px;font-weight:750;
  letter-spacing:-.03em;color:#fff;max-width:15em}
.home__lead{font-size:17px;line-height:1.62;color:#c9daf2;margin:0 0 10px;max-width:30em}
.home__sub{font-size:13px;color:var(--on-night-faint);margin:0;max-width:34em}

/* hero 右侧：雷达底盘 + 侦察搭档。
   装饰全部落在 .radar 的背景层与伪元素上，容器内只有吉祥物一个元素：
   布局检查、读屏、素材请求都不受干扰。 */
.home__buddy{position:relative;flex:none;width:300px;height:300px;display:grid;place-items:center}
.home__radar{width:300px;height:300px;display:grid;place-items:center}
.home__radar img{display:block;width:118px;height:118px;object-fit:contain;position:relative;z-index:2;
  filter:drop-shadow(0 10px 26px rgba(0,0,0,.45))}
.home__buddy-tag{position:absolute;left:0;right:0;bottom:16px;z-index:2;text-align:center;
  font-family:var(--mono);font-size:10px;letter-spacing:.16em;color:var(--on-night-dim)}

/* hero 底部的三条读数：全部是产品可验证的设计事实 */
.home__stats{list-style:none;display:flex;flex-wrap:wrap;gap:0;margin:32px 0 0;padding:0;
  border-top:1px solid rgba(255,255,255,.10)}
.home__stats li{flex:1 1 0;min-width:160px;padding:18px 26px 0 0}
.home__stats li+li{padding-left:26px;border-left:1px solid rgba(255,255,255,.10)}
.home__stats b{display:inline-block;font-family:var(--mono);font-size:26px;font-weight:700;color:#fff;
  letter-spacing:-.02em;line-height:1.15;font-variant-numeric:tabular-nums;vertical-align:baseline}
.home__stats em{display:inline-block;margin-left:7px;font-style:normal;font-size:12px;font-weight:700;
  color:var(--radar);letter-spacing:.02em;vertical-align:baseline}
.home__stats span{display:block;margin-top:6px;font-size:12px;color:var(--on-night-faint);line-height:1.55}

.home__body{max-width:980px;margin:-64px auto 0;padding:0 28px;position:relative;z-index:3}
.home__form{background:var(--card);border:1px solid var(--line);border-radius:var(--r-xl);
padding:30px 32px 26px;box-shadow:var(--shadow-lg)}
.home__grid{display:grid;grid-template-columns:1fr 1fr;gap:0 22px}
.home__grid .field--full{grid-column:1/-1}
.field{margin:0 0 18px}
.field label{display:block;font-size:12px;font-weight:700;margin:0 0 7px;color:#2b3a52;
  letter-spacing:.02em;display:flex;align-items:center;gap:7px}
/* 字段序号：像一张任务单，评委一眼看出这是「要填的四件事」 */
.field label::before{content:attr(data-no);font-family:var(--mono);font-size:10px;font-weight:700;
  color:var(--a);background:var(--a-soft);border-radius:4px;padding:1px 5px;letter-spacing:.04em}
.field label:not([data-no])::before{display:none}
.field input,.field textarea,.field select{width:100%;font:inherit;font-size:14px;padding:11px 13px;
border:1px solid #d5dde9;border-radius:var(--r-sm);background:#fcfdfe;color:var(--ink);
transition:border-color .16s,box-shadow .16s,background .16s}
.market-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.market-combo{position:relative;min-width:0}
.market-combo input{min-width:0;padding-inline:8px 32px}
.field .market-combo__arrow{position:absolute;inset:1px 1px 1px auto;width:30px;margin:0;display:grid;place-items:center;border-left:1px solid #d9e1ee;color:#2458c9;cursor:pointer}
.field .market-combo__arrow:focus-within{outline:2px solid var(--a);outline-offset:-2px}
.field .market-combo__arrow select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.field .market-auto{display:flex;align-items:center;gap:6px;margin-top:8px}
.field .market-auto input{width:auto;margin:0;accent-color:var(--a)}
/* 快速模式开关（1207 新增）：标题旁加「快」标记，下方用暖色提示弊端。
   刻意不用危险红，避免看起来像错误；用琥珀色表示「有代价的选项」。 */
.field .quick-mode{display:flex;align-items:center;gap:8px;margin-top:4px}
.field .quick-mode input{width:auto;margin:0;accent-color:var(--a)}
.quick-mode__title{font-weight:600;font-size:14px;color:var(--ink)}
.field .quick-mode__title::after{content:"快";display:inline-block;margin-left:7px;
  font-size:10px;font-weight:700;font-family:var(--mono);color:#8a5a00;
  background:#fff4dc;border:1px solid #f0dcae;border-radius:4px;padding:0 4px;
  vertical-align:1px}
.field .quick-mode__warn{margin:6px 0 0;font-size:12px;line-height:1.6;color:#8a5a00;
  background:#fffaf0;border:1px solid #f5e4bf;border-radius:6px;padding:7px 10px}
/* 警告只在勾选时出现：用 body:has 判断勾选状态，纯 CSS 控制，不依赖 JS 重渲染。
   同时隐藏 [hidden]，保证未勾选时完全不占位、不可被读屏读到。
   不支持 :has 的老浏览器会一直显示这条提示 —— 属可接受的降级（宁可多提示不可少提示）。 */
.quick-mode__warn[hidden]{display:none}
body:not(:has(#quick-mode-box:checked)) .quick-mode__warn{display:none}
.field input::placeholder,.field textarea::placeholder{color:#a4b0c6}
.field input:hover,.field textarea:hover{border-color:#9fb0c6;background:#fff}
.field input:focus,.field textarea:focus{outline:none;border-color:var(--a);background:#fff;
box-shadow:0 0 0 3px var(--a-soft)}
.field textarea{resize:vertical;min-height:86px;line-height:1.6}
.field--err input,.field--err textarea{border-color:#c0563f;background:#fdf6f4}
.field__note{font-size:12px;color:var(--muted);margin:6px 0 0}
.field--notice{background:#f8fafd;border:1px dashed var(--line);border-radius:var(--r-sm);padding:10px 12px;margin-top:-4px}
.field--notice label{color:var(--muted)}
.field--notice .field__note{margin:0}

/* 识图上传区（12/05 后端组员 B 提交，合并进主线）
   1206：原生 <input type=file> 的「选择文件 / 未选择任何文件」按钮无法改样式，
   且自带一圈灰边，套在虚线框里就成了「两层框」。做法是把原生控件做成
   视觉隐藏但仍可聚焦、可点、可读屏，再用 <label for> 画一个与主按钮同族的
   「选择图片」按钮——点它等于点原生控件，行为不变。 */
.field--upload{background:#f8fafd;border:1px dashed var(--a-line);border-radius:var(--r);
padding:14px 15px;margin-top:-2px;transition:border-color .16s,background .16s}
.field--upload:hover{background:#f4f8fe;border-color:var(--a)}
.field--upload .upload__label{font-size:12px;font-weight:700;color:#2b3a52;letter-spacing:.02em}
.upload__pick-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:2px 0 0}
/* 视觉隐藏但保留可访问性：不用 display:none，否则键盘与读屏都拿不到。
   选择器必须带 .field--upload：.field input{width:100%} 特异性更高，
   只写 .upload__native 会被它覆盖成整行宽，绝对定位后把页面撑出横向滚动。 */
.field--upload .upload__native{position:absolute;left:0;top:0;width:1px;height:1px;
  min-width:0;padding:0;margin:-1px;overflow:hidden;border:0;opacity:0;
  clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}
.upload__pick{display:inline-flex;align-items:center;gap:8px;cursor:pointer;
  font-size:13px;font-weight:600;padding:9px 16px;border-radius:var(--r-sm);
  border:1px solid var(--a-line);background:#fff;color:var(--a-deep);
  box-shadow:var(--shadow-xs);transition:background .16s,border-color .16s,box-shadow .16s}
/* 选择器带上 .field--upload：要压过 .field label 的 display:flex 与 7px 下边距 */
.field--upload .upload__pick{display:inline-flex;margin:0;font-weight:600;color:var(--a-deep)}
.field--upload .upload__pick::before{content:none;display:none}
.field--upload .upload__pick:hover{background:var(--a-soft);border-color:var(--a)}
/* 与输入框一致的聚焦环：原生控件拿到键盘焦点时，光环画到替身按钮上 */
.upload__pick-row:focus-within .upload__pick{outline:2px solid var(--a);outline-offset:2px}
.upload__pick-icon{width:14px;height:14px;flex:none;position:relative}
.upload__pick-icon::before{content:"";position:absolute;left:1px;right:1px;bottom:1px;height:6px;
  border:1.6px solid currentColor;border-top:0;border-radius:0 0 3px 3px}
.upload__pick-icon::after{content:"";position:absolute;left:6px;top:0;width:2px;height:8px;
  background:currentColor;border-radius:1px;
  box-shadow:-3px 3px 0 -1px currentColor,3px 3px 0 -1px currentColor}
.upload__filename{font-size:12px;color:var(--muted);font-family:var(--mono);
  max-width:22em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.upload__filename--set{color:#3a6db5;font-weight:600}
.upload__status{font-size:12px;margin-top:8px;color:var(--muted);min-height:0}
.upload__status:empty{display:none}
.upload__status--reading{color:var(--a)}
.upload__status--done{color:#3a6db5;font-weight:600}
.upload__status--error{color:var(--warn);font-weight:600}
/* [hidden] 必须压过这里的 display:flex，否则没选图也会露出一个空的破图框 */
.upload__preview{display:flex;gap:12px;align-items:flex-start;margin-top:10px}
.upload__preview[hidden]{display:none}
.upload__preview img{max-width:132px;max-height:132px;border-radius:var(--r-sm);
  border:1px solid var(--line);object-fit:cover}
.upload__preview img[hidden]{display:none}
/* 多图缩略图墙：主图之外的图片并排展示，最多 3 张，溢出自动换行 */
.upload__thumbs{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start}
.upload__thumbs[hidden]{display:none}
.upload__thumbs img{max-width:72px;max-height:72px;border-radius:var(--r-sm);
  border:1px solid var(--line);object-fit:cover}
.upload__result{font-size:12px;color:var(--muted);line-height:1.7;flex:1}
.upload__result:empty{display:none}

.field__err{font-size:12px;color:var(--warn);margin:6px 0 0;font-weight:600}
.field__count{float:right;font-size:11px;color:var(--faint);font-weight:400;font-variant-numeric:tabular-nums}
.home__actions{display:flex;gap:10px;margin:8px 0 0;align-items:center;flex-wrap:wrap;
  padding-top:20px;border-top:1px solid var(--line)}
.home__actions button,.failed__actions button,.plan__actions button{
font:inherit;font-size:15px;font-weight:700;padding:13px 26px;border-radius:10px;
border:1px solid var(--a);background:var(--a);color:#fff;letter-spacing:.01em;
box-shadow:0 6px 16px -6px rgba(36,88,201,.55),var(--shadow-xs)}
.home__actions button:hover,.failed__actions button:not(.btn--ghost):hover,.plan__actions button:hover{
background:var(--a-deep);border-color:var(--a-deep);box-shadow:0 10px 22px -8px rgba(36,88,201,.6)}
.home__actions button[data-action="submit"]{min-width:168px}
.btn--ghost{background:#fff !important;color:var(--a) !important;box-shadow:var(--shadow-xs) !important;
  border-color:var(--a-line) !important}
.btn--ghost:hover{background:var(--a-soft) !important}
.home__actions .hint{margin:0 0 0 4px;flex:1 1 180px;text-align:right}
.home__trust{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
.home__trust span{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;
  color:#2b3a52;background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 13px}
.home__trust span::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--a);flex:none;
  box-shadow:0 0 0 3px var(--a-soft)}

.home__cases{margin:40px 0 0}
.home__cases h3{font-size:12px;color:var(--muted);font-weight:700;margin:0 0 14px;
  font-family:var(--mono);letter-spacing:.1em;text-transform:uppercase}
.case-strip{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.case-strip__item{position:relative;background:var(--card);border:1px solid var(--line);
border-radius:var(--r);padding:18px 18px 16px;box-shadow:var(--shadow-xs);
transition:transform .18s,box-shadow .18s,border-color .18s;overflow:hidden}
.case-strip__item:hover{transform:translateY(-3px);box-shadow:var(--shadow-md);border-color:var(--a-line)}
.case-strip__item::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--a);opacity:.85}
.case-strip__name{font-size:14px;font-weight:700;margin:0 0 6px}
.case-strip__meta{font-size:12px;color:var(--muted);margin:0;line-height:1.6}
.case-strip__bar{height:6px;background:#eef2f9;border-radius:99px;margin:14px 0 8px;overflow:hidden}
.case-strip__bar i{display:block;height:100%;background:linear-gradient(90deg,var(--a),#4a86e8);border-radius:99px}
.case-strip__score{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;
  font-family:var(--mono);letter-spacing:.01em}
.home__live-link{margin:18px 0 0;padding:16px 20px;border-radius:var(--r);
  background:linear-gradient(120deg,#0d1830,#122a4d);color:#d6e6fa;
  font-size:13.5px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;
  border:1px solid rgba(74,168,255,.2)}
.home__live-link a{color:var(--radar);font-weight:700;text-decoration:none;border-bottom:1px solid rgba(74,168,255,.35)}
.home__live-link a:hover{border-bottom-color:var(--radar)}
.home__live-sub{display:block;margin-top:0;font-size:12px;color:var(--on-night-faint)}
.home__live-sub a{font-weight:500;color:var(--on-night-dim);border-bottom-color:transparent}

/* ==================== B 研究中（作战室进行时） ==================== */
.rs{position:relative;min-height:100vh;overflow:hidden;
  background:radial-gradient(130% 120% at 78% 8%,var(--night-3) 0%,var(--night-2) 46%,var(--night) 100%);
  color:var(--on-night);padding:0}
.rs__inner{position:relative;z-index:2;max-width:760px;margin:0 auto;padding:56px 28px 72px}
.rs__head-row{display:flex;align-items:center;justify-content:space-between;gap:24px}
.rs__buddy{position:relative;flex:none;width:200px;height:200px;display:grid;place-items:center}
.rs__buddy .radar{width:200px;height:200px;display:grid;place-items:center;
  background:
    radial-gradient(circle 3px at 30% 38%,var(--radar) 0 55%,transparent 60%),
    radial-gradient(circle 3px at 62% 62%,var(--radar) 0 55%,transparent 60%),
    repeating-radial-gradient(circle at 50% 50%,transparent 0 42px,var(--radar-line) 42px 43px),
    radial-gradient(circle at 50% 50%,var(--radar-soft) 0%,transparent 62%)}
.rs__buddy .radar::before{animation-duration:5s;
  background:conic-gradient(from 0deg,rgba(74,168,255,.02) 0deg,rgba(74,168,255,.26) 7deg,transparent 46deg,transparent 360deg)}
.rs__buddy img{display:block;width:88px;height:88px;object-fit:contain;position:relative;z-index:2;
  filter:drop-shadow(0 8px 20px rgba(0,0,0,.45))}
.rs__title{font-size:30px;margin:0 0 8px;letter-spacing:-.025em;color:#fff;font-weight:750}
.rs .muted{color:var(--on-night-dim)}
.rs__eyebrow{font-family:var(--mono);font-size:11px;letter-spacing:.18em;color:var(--radar);
  text-transform:uppercase;margin:0 0 12px;display:flex;align-items:center;gap:8px}
.rs__eyebrow::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--radar);
  animation:blip 2.4s ease-out infinite}
/* 分段进度：六段比一根平滑条更像系统在跑 */
.rs__bar{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin:34px 0 10px}
.rs__seg{height:7px;border-radius:99px;background:rgba(255,255,255,.10);overflow:hidden;position:relative}
.rs__seg--done{background:rgba(74,168,255,.45)}
.rs__seg--active{background:rgba(74,168,255,.22)}
.rs__seg--active::after{content:"";position:absolute;inset:0;
  background:linear-gradient(90deg,transparent,rgba(74,168,255,.95),transparent);
  animation:seg-scan 1.4s ease-in-out infinite}
@keyframes seg-scan{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
/* 兼容旧结构（progressbar 容器仍保留 aria 属性，视觉由内部段驱动） */
.rs__fill{display:none}
.rs__meta{font-size:12px;margin:0 0 26px;color:var(--on-night-faint);
  font-variant-numeric:tabular-nums;font-family:var(--mono);letter-spacing:.04em}
.rs__stages{list-style:none;padding:0;margin:0;display:grid;gap:2px;position:relative}
.stage{display:flex;gap:14px;align-items:center;font-size:14px;color:var(--on-night-faint);
padding:11px 14px;border-radius:10px;transition:background .2s,color .2s;
border:1px solid transparent}
.stage__dot{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.18);flex:none;
box-shadow:0 0 0 0 transparent;transition:all .25s}
.stage__title{flex:1}
.stage__no{font-family:var(--mono);font-size:11px;color:var(--on-night-faint);letter-spacing:.08em;flex:none}
.stage--done{color:var(--on-night-dim)}
.stage--done .stage__dot{background:rgba(74,168,255,.55)}
.stage--active{color:#fff;font-weight:700;background:rgba(74,168,255,.10);
  border-color:var(--radar-line)}
.stage--active .stage__dot{background:var(--radar);box-shadow:0 0 0 4px rgba(74,168,255,.18)}
.stage--active .stage__no{color:var(--radar)}
.rs__query{margin:20px 0 0;font-size:12px;color:var(--on-night-dim);
  background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);
  border-radius:10px;padding:11px 14px;font-family:var(--mono);line-height:1.6;
  display:flex;gap:10px;align-items:baseline}
.rs__query::before{content:"›";color:var(--radar);font-weight:700;font-family:var(--mono);flex:none}
.rs__query span{word-break:break-all}

/* AI 搜索策略区块（1207 新增）：研究中页展示 AI 为这个产品定制的检索角度。
   刻意做得比进度条更低调——它是「解释 AI 做了什么」的旁注，不是主信息。 */
.rs__ai{margin:14px 0 0;padding:12px 14px;border-radius:10px;
  background:rgba(74,168,255,.06);border:1px solid rgba(74,168,255,.18)}
.rs__ai-head{margin:0 0 8px;font-size:12px;color:var(--on-night-dim);display:flex;
  gap:8px;align-items:center;flex-wrap:wrap}
.rs__ai-tag{flex:none;font-family:var(--mono);font-size:10px;font-weight:700;letter-spacing:.08em;
  color:var(--radar);border:1px solid rgba(74,168,255,.4);border-radius:4px;padding:2px 6px;
  background:rgba(74,168,255,.1)}
.rs__ai-list{margin:0;padding-left:16px;font-size:11.5px;line-height:1.7;
  color:var(--on-night-dim);font-family:var(--mono)}
.rs__ai-list li{word-break:break-all}
.rs__ai-list li+li{margin-top:2px}

/* ==================== 失败态 ==================== */
.failed{max-width:640px;margin:0 auto;padding:72px 24px;text-align:center}
.failed__buddy{width:96px;height:96px;border-radius:50%;background:var(--warn-soft);
display:flex;align-items:center;justify-content:center;margin:0 auto 20px;border:1px solid #f0d8c8}
.failed__buddy img{display:block;width:82px;height:82px;object-fit:contain}
.failed__title{font-size:26px;margin:0 0 10px;letter-spacing:-.025em}
.failed__msg{font-size:15px;color:#374151;margin:0 auto 8px;max-width:520px;line-height:1.7}
.failed__code{font-size:11px;color:var(--faint);font-family:var(--mono);
margin:0 0 24px;letter-spacing:.08em}
.failed__actions{margin:24px 0 0;display:flex;gap:10px;justify-content:center;flex-wrap:wrap}

/* ==================== D 行动计划页 ==================== */
.planpage{max-width:760px;margin:0 auto;padding:40px 24px 64px}
.planpage header{margin-bottom:24px}
.planpage h1{font-size:28px;margin:0 0 6px}
.planpage .steps{margin-top:14px}
.step__task{font-weight:600}

/* ==================== 报告页（交付物：浅色、可打印） ==================== */
.report{max-width:1040px;margin:0 auto;padding:0 20px 64px}
.badge{position:sticky;top:0;z-index:20;display:flex;gap:10px;align-items:baseline;
padding:10px 14px;margin:0 -20px 20px;font-size:13px;border-bottom:1px solid var(--line);background:#fff}
.badge--snapshot{background:var(--snap-soft);color:var(--snap);border-bottom-color:#e8d5b0}
.badge--mock{background:var(--mock-soft);color:var(--mock);border-bottom-color:#ddc9ee}
.badge__tag{font-weight:700;flex:none}
.badge__note{color:inherit;opacity:.85}
/* 报告头：左边是产品身份，右边是一组可核对的元数据（售价 / 生成时间 / 来源）。
   三列数据让头部不再是「一行标题 + 大片空白」，也把来源讲清楚。 */
.report__head{padding:26px 0 14px;display:flex;align-items:flex-end;justify-content:space-between;
  gap:32px;flex-wrap:wrap;border-bottom:1px solid var(--line)}
.report__head-main{min-width:0;flex:1 1 380px}
.report__eyebrow{font-family:var(--mono);font-size:11px;font-weight:700;letter-spacing:.16em;
  text-transform:uppercase;color:var(--a);margin:0 0 10px}
.report__head h1{font-size:34px;margin:0 0 8px;letter-spacing:-.03em;line-height:1.15}
.report__desc{margin:0;font-size:14px;color:var(--muted);max-width:44em;line-height:1.6}
.report__meta{display:flex;gap:0;margin:0;flex:none;flex-wrap:wrap}
.report__meta>div{padding:0 18px;border-left:1px solid var(--line)}
.report__meta>div:first-child{padding-left:0;border-left:none}
.report__meta>div:last-child{padding-right:0}
.report__meta dt{font-size:10.5px;color:var(--faint);font-weight:700;letter-spacing:.1em;
  text-transform:uppercase;margin:0 0 4px}
.report__meta dd{margin:0;font-size:13px;font-weight:600;color:#2b3a52;font-variant-numeric:tabular-nums;
  white-space:nowrap}
.report__tz{margin-left:5px;font-size:11px;font-weight:400;color:var(--faint)}

/* 推荐结论：整页最该被看见的一条，做成深色结论横幅 */
.rec{position:relative;overflow:hidden;background:linear-gradient(128deg,#081226,#0f2445 62%,#0a1c33);
border:1px solid rgba(74,168,255,.22);border-radius:var(--r-lg);padding:22px 24px;margin:22px 0;
box-shadow:var(--shadow-md);color:#e6eefc}
.rec::after{content:"";position:absolute;right:-90px;top:-90px;width:280px;height:280px;border-radius:50%;
  background:radial-gradient(circle,rgba(74,168,255,.20),transparent 66%);pointer-events:none}
.rec__head{display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;z-index:2}
.rec__head h2{color:var(--on-night-dim);font-size:12px;font-family:var(--mono);font-weight:700;
  letter-spacing:.16em;text-transform:uppercase;margin:0}
.rec__buddy{flex:none;width:56px;height:56px;opacity:1;
  background:url('assets/kanshan-idle.gif') center/contain no-repeat}
.rec__country{font-size:38px;font-weight:750;color:#fff;margin:6px 0 10px;letter-spacing:-.035em;
  line-height:1.1;position:relative;z-index:2}
.rec__reason{margin:8px 0 0;font-size:14.5px;color:#c9dcf2;line-height:1.65;max-width:60em;position:relative;z-index:2}
.rec__reason .label{color:var(--radar)}
.rec__meta{display:flex;gap:8px;margin:14px 0 0;flex-wrap:wrap;position:relative;z-index:2}
.rec .chip{background:rgba(255,255,255,.09);color:#d7e5fa;border:1px solid rgba(255,255,255,.13)}
.chip{display:inline-block;background:#eef2f9;border-radius:999px;padding:3px 11px;font-size:12px;color:#475467}
.chip--live{background:var(--a-soft);color:var(--a-deep);font-weight:600}

.market{background:var(--card);border:1px solid var(--line);border-radius:var(--r-lg);
padding:22px 24px;margin:0 0 20px;box-shadow:var(--shadow-xs)}
.market__head{display:flex;align-items:center;gap:10px;margin-bottom:16px;
padding-bottom:13px;border-bottom:1px solid var(--line)}
.market__head h3{font-size:20px;font-weight:750;letter-spacing:-.02em}
.alert{border-radius:var(--r-sm);padding:11px 13px;font-size:13px;margin:0 0 14px;
background:var(--warn-soft);color:var(--warn);border:1px solid #f0d8c8}

/* 评分：分数环 + 五维刻度并排。
   环是投屏上一眼能读到的形状，五维是评委要核对的算式，两者放同一行，
   评分块从 428px 压到约 210px，报告页少掉近 600px 滚动。 */
.score{border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;margin:0 0 16px;
  background:linear-gradient(180deg,#fbfcfe,#fff)}
.score__head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:14px}
.score__name{font-weight:700;font-size:14px;color:#2b3a52}
.score__hint{font-size:11px;color:var(--faint);font-family:var(--mono);letter-spacing:.04em}
.score__body{display:grid;grid-template-columns:auto 1fr;gap:20px;align-items:center}
.score__ring-wrap{display:flex;flex-direction:column;align-items:center;gap:2px;flex:none}
.score__ring{--p:calc(var(--v, 0) * 3.6deg);position:relative;width:96px;height:96px;
  border-radius:50%;display:grid;place-items:center;
  background:conic-gradient(var(--a) var(--p),#e6ecf5 0);
  box-shadow:inset 0 0 0 1px rgba(36,88,201,.06);
  /* 数据到达时环形从 0 扫到目标角度，播完停在终值。
     --v 由 @property 注册为 <number> 才能插值。

     用普通时间线（与三市场横向对比条一致）：报告渲染后自动播一次 →
     长到目标值 → 保持不动，不再跟随滚动。
     旧版用 animation-timeline:view() 把进度绑在滚动位置上，
     结果下滑才长、上滑就倒退回去；这里改回按时间播放，播完即定格。 */
  animation:ring-grow 1.1s cubic-bezier(.22,.61,.36,1) both}
@keyframes ring-grow{
  from{--v:0}
  /* to 由内联的 --v:目标值 提供，这里不写死，避免覆盖数据 */
}
/* 数值本身也做一次入场：与环形同步，避免「环已经满了但数字还是最终值」的割裂感。
   用普通时间线而不是 view()：数字在环形内部，两者范围一致，
   但数字的位移不需要跟随滚动，固定 0.5s 更干脆。 */
.score__value{--from:0;animation:num-pop .5s cubic-bezier(.34,1.4,.64,1) both}
@keyframes num-pop{
  from{opacity:0;transform:translateY(4px) scale(.94)}
  to{opacity:1;transform:none}
}
.score__ring::before{content:"";position:absolute;inset:8px;border-radius:50%;background:#fff}
.score__value{position:relative;z-index:1;font-size:31px;font-weight:750;color:var(--a-deep);
  font-variant-numeric:tabular-nums;line-height:1}
.score__unit{font-size:10px;color:var(--faint);font-family:var(--mono);letter-spacing:.1em}
.score__note{margin:14px 0 0;font-size:13px;color:var(--muted);padding-top:12px;
  border-top:1px dashed var(--line)}
.score__note summary{cursor:pointer;color:#475467;font-weight:600}
.score__note p{margin:6px 0}
.score__formula{font-family:var(--mono);font-size:12px;
background:#f0f4fa;border-radius:6px;padding:7px 11px;color:#344054;margin:8px 0 0}
.dims{list-style:none;padding:0;margin:0;display:grid;gap:7px}
.dim{display:grid;grid-template-columns:minmax(0,1fr) 84px 3.5em 74px;gap:8px;align-items:center;font-size:13px}
.dim__weight{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right;
  font-family:var(--mono);font-size:11px}
.dim__level{display:inline-flex;gap:3px}
.dim__level i{width:13px;height:7px;border-radius:2px;background:#e5e7eb;display:block}
.dim__level i.on{background:var(--a)}
.dim__num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;color:#475467;font-weight:600}
.dim__calc{text-align:right;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;
font-family:var(--mono)}

.conclusions{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin:16px 0}
.conclusion{border-radius:var(--r-sm);padding:14px 16px;font-size:14px;border:1px solid var(--line)}
.conclusion--facts{background:#f7f9fb;border-color:#dde5ee;border-left:3px solid #4b7fa8}
.conclusion--inferences{background:#fbf8f2;border-color:#ece0ca;border-left:3px solid #b58b45}
.conclusion--unknowns{background:#fbf6f7;border-color:#eed6d9;border-left:3px solid #b96b73}
.conclusion__note{font-size:12px;color:var(--muted);margin:0 0 8px}
.conclusion ul{margin:0;padding-left:18px}
.conclusion li{margin-bottom:5px}
.fact--weak{color:#6b5a1c}
.fact__weak-tag{display:inline-block;font-size:11px;border-radius:4px;padding:0 5px;margin-right:5px;
background:#f3f1e6;color:#6b5a1c;font-weight:700}
.cov{border:1px solid var(--line);border-radius:var(--r-sm);padding:14px 16px;margin:0 0 16px;background:#fcfdfe}
.cov__head{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.cov__grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px;margin:10px 0 0}
.cov__cell{display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 4px;
background:#f4f7fc;border-radius:var(--r-sm)}
.cov__cell--zero{background:var(--warn-soft)}
.cov__cell--zero .cov__num{color:var(--warn)}
.cov__num{font-size:21px;font-weight:700;font-variant-numeric:tabular-nums;color:#2b3a52;line-height:1.2;
  font-family:var(--mono)}
.cov__label{font-size:11px;color:var(--muted);text-align:center}
.cov__warn{margin:10px 0 0;font-size:13px;color:var(--warn);background:var(--warn-soft);
border-radius:6px;padding:8px 11px;border:1px solid #f0d8c8}
.cov__note{margin:8px 0 0;font-size:13px;color:#374151}
.cov__disclaimer{margin:8px 0 0;font-size:11px;color:var(--muted);line-height:1.5}
.cov__hint{margin:6px 0 0;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.cov__ok{margin:10px 0 0;font-size:12px;color:#2a5aa8;background:#e7eefc;border:1px solid #c9dcf5;
border-radius:6px;padding:8px 11px;line-height:1.5}
.cov__guide{margin:10px 0 0;border:1px solid var(--a-line);border-radius:var(--r-sm);
background:var(--a-soft);padding:0 12px}
/* 折叠态上下内边距对称（只有 summary 的 9px），标题垂直居中；
   展开后才有底部 10px 留给详情内容。 */
.cov__guide[open]{padding-bottom:10px}
.cov__guide>summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--a-deep);
padding:9px 0;list-style:none}
.cov__guide>summary::-webkit-details-marker{display:none}
.cov__guide>summary::before{content:'▸  ';font-weight:700}
.cov__guide[open]>summary::before{content:'▾  '}
.cov__guide-note,.cov__guide-disclaimer{margin:0 0 8px;font-size:12px;line-height:1.65;color:#374151}
.cov__guide-disclaimer{color:var(--warn);font-weight:600}
.cov__guide-label{margin:10px 0 4px;font-size:12px;font-weight:700;color:var(--a-deep)}
.cov__entries,.cov__steps{margin:0;padding-left:18px;font-size:12px;line-height:1.75;color:#374151}
/* 证据口径说明：证据侧的消极/说明性文字默认折叠，不在主视图平铺。
   折叠态只是一行灰字链接，展开后用中性色正文，不用警告色块。 */
.cov__notes{margin:10px 0 0;border-top:1px dashed var(--line);padding-top:8px}
.cov__notes>summary{cursor:pointer;font-size:12px;color:var(--muted);list-style:none;
  padding:2px 0;user-select:none}
.cov__notes>summary::-webkit-details-marker{display:none}
.cov__notes>summary::before{content:'▸  '}
.cov__notes[open]>summary::before{content:'▾  '}
.cov__notes>summary:hover{color:var(--a-deep)}
.cov__notes-body{margin-top:6px}
.cov__notes-body p{margin:0 0 6px;font-size:12px;line-height:1.6;color:#475467}
.facts__note{margin:2px 0 0}
.facts__note>summary{cursor:pointer;font-size:12px;color:var(--muted);list-style:none}
.facts__note>summary::-webkit-details-marker{display:none}
.facts__note>summary::before{content:'▸  '}
.facts__note[open]>summary::before{content:'▾  '}
.facts__note>summary:hover{color:var(--a-deep)}
.facts__note p{margin:6px 0 0}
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
.probe__state{margin:0;padding:8px 10px;border-radius:6px;background:#f4f7fc;color:#475467}
.probe__ok{margin:0 0 8px;color:#2a5aa8;font-weight:600}
.probe__meta{margin:0 0 6px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.probe__list{list-style:none;padding:0;margin:0;display:grid;gap:6px}
.probe__item{border:1px solid var(--line);border-radius:6px;padding:8px 10px;background:#fdfdfc}
.probe__item a{color:var(--a-deep);font-weight:600;text-decoration:none;word-break:break-all}
.probe__item a:hover{text-decoration:underline}
.probe__site{display:block;margin-top:3px;font-size:11px;color:var(--muted)}
.probe__tag{display:inline-block;margin-left:6px;font-size:10px;font-weight:700;border-radius:3px;
padding:1px 5px;background:#e7eefc;color:#2a5aa8}
.fact__ref{display:inline-block;margin-left:4px;font-size:11px;text-decoration:none;
background:#e8eef6;color:#0b4f8a;border-radius:4px;padding:0 5px;font-weight:700}
.fact__ref:hover{background:#d5e3f2}
.evidence{margin:20px 0 0}
.evidence h4{padding-bottom:8px;border-bottom:1px solid var(--line)}
.ev__list{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:10px}
.ev{border:1px solid var(--line);border-radius:var(--r-sm);padding:13px 15px;background:#fdfdfc}
.ev__head{display:flex;gap:8px;align-items:flex-start}
.grade{flex:none;font-size:11px;border-radius:4px;padding:2px 7px;font-weight:700}
.grade--A{background:#e7eefc;color:#2a5aa8}
.grade--B{background:#e9eef7;color:#2b4a7d}
.grade--C{background:#f3f1e6;color:#6b5a1c}
.grade--unknown{background:#f0f0f0;color:#5b5b5b}
.ev__title{color:#0b4f8a;text-decoration:none;font-weight:600}
.ev__title:hover{text-decoration:underline}
.ev p{margin:4px 0;font-size:13px}
.ev__date{color:#374151}
.ev__legend{color:var(--muted);font-size:12px}
.ev__indexed{font-size:12px;color:var(--muted);margin-top:4px}
.ev__indexed summary{cursor:pointer}
.risks{margin:18px 0 0;font-size:14px}
.notrec{margin:24px 0;font-size:14px}
.plan{margin:30px 0}
.steps{list-style:none;padding:0;margin:10px 0;display:grid;gap:10px}
.step{display:grid;grid-template-columns:80px 1fr;gap:5px 14px;border-left:3px solid var(--a);
padding:10px 0 10px 14px;font-size:14px;background:linear-gradient(90deg,#f5f8fd,transparent)}
.step__day{font-weight:700;color:var(--a-deep)}
.step__output,.step__cost{grid-column:2;font-size:13px;color:var(--muted)}
.localized{background:#f7f9fb;border:1px solid #dde5ee;border-radius:var(--r-sm);padding:14px 16px;margin:14px 0}
.plan__actions{display:flex;gap:10px;margin-top:14px}
.plan__actions button{font-size:13px;padding:9px 16px;background:#fff;color:var(--a);
  border-color:var(--a-line);box-shadow:none}
.plan__actions button:hover{background:var(--a-soft)}
.plan__actions button[disabled]{opacity:.5;cursor:not-allowed}
.plan__actions button[disabled]:hover{background:#fff}
.report__tools{display:flex;gap:12px;align-items:center;margin:10px 0 4px;flex-wrap:wrap}
/* 报告末尾的导出区：读完才想存，按钮放在最下面比放页头更符合阅读顺序。
   用一条淡分隔线把它和正文分开，避免看着像又一节内容。 */
.report__tools--end{margin:32px 0 0;padding-top:20px;border-top:1px solid var(--line)}
.report__tools--end button{padding:10px 20px}
.report__foot{border-top:1px solid var(--line);margin-top:20px;padding-top:16px;font-size:12px;color:var(--muted)}

/* ==================== 数据可视化（基于已有结果，不编造） ==================== */
.viz{border:1px solid var(--line);border-radius:var(--r-lg);padding:18px 20px;margin:20px 0;
 background:var(--card);box-shadow:var(--shadow-xs)}
.viz__head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:20px}
.viz__title{font-size:15px;font-weight:750}
.viz__note{font-size:11px;color:var(--muted)}
/* 行距放开：主行 14px、本地证据子行与主行之间留出正间距，
   让三个市场成组、组与组之间有呼吸感（原来 -4px 负边距太挤）。 */
.viz__row{display:grid;grid-template-columns:72px 1fr 42px;gap:10px;align-items:center;margin:18px 0;font-size:13px}
.viz__label{color:#475467;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 国家分条 11px，本地证据子行维持 5px，拉开主次层级 */
.viz__track{display:block;height:11px;background:#eef2f9;border-radius:99px;overflow:hidden}
.viz__fill{display:block;height:100%;min-width:2px;border-radius:99px;background:var(--a);
transition:width .6s cubic-bezier(.4,0,.2,1);
/* 条形从 0 长到目标宽度。
   宽度是内联 style 的百分比字符串，直接 transition 不会在首次渲染时触发
   （没有「前一个值」）。用 scaleX 从 0 起步、transform-origin 定在左侧，
   配合目标宽度不变，视觉上就是「从左边长出来」。
   比改 width 更好：transform 不触发重排，也不影响右侧数字的对齐。

   这里用时间线而不是 view()：对比条就在首屏内（实测 534~812px），
   view() 的 entry 阶段在渲染时已经走完，动画会瞬间到终点，等于没有。
   首屏元素本来就会立刻被看到，按时间播一次是对的。 */
transform-origin:left center;
animation:viz-grow .85s cubic-bezier(.22,.61,.36,1) both}
@keyframes viz-grow{
  from{transform:scaleX(0)}
  to{transform:scaleX(1)}
}
/* 三个市场错开出场，读起来像「依次被点亮」而不是同时弹一下。
   滚动时间线下用 animation-range 的起点错开，普通时间线用 delay，
   两种写法并存，各自由 @supports 决定生效哪个。 */
.viz__row:nth-of-type(2) .viz__fill{animation-delay:.10s}
.viz__row:nth-of-type(4) .viz__fill{animation-delay:.20s}
.viz__row:nth-of-type(6) .viz__fill{animation-delay:.30s}
/* 数字和条形同时起步，条形长到一半时数字已经落位 */
.viz__row:nth-of-type(2) .viz__num{animation-delay:.10s}
.viz__row:nth-of-type(4) .viz__num{animation-delay:.20s}
.viz__row:nth-of-type(6) .viz__num{animation-delay:.30s}
/* 本地证据条：浅绿。与主分数条（深绿）同一色相、不同明度，
   既表明「这是同一套数据的另一维」，又不会让人误读成第二条分数。
   0 条时走 muted 灰蓝，表示没有数据而不是「数值很小」。 */
.viz__fill--local{background:var(--a-light)}
.viz__fill--muted{background:#94a8b8}
.viz__num{text-align:right;font-weight:700;color:#344054;font-variant-numeric:tabular-nums;
  font-family:var(--mono);animation:viz-num .6s cubic-bezier(.34,1.4,.64,1) both}
@keyframes viz-num{
  from{opacity:0;transform:translateX(6px)}
  to{opacity:1;transform:none}
}
.viz__row--best .viz__label,.viz__row--best .viz__num{color:var(--a-deep)}
/* 上边距用负值让本地证据条微上移、贴近对应国家行，体现附属关系（幅度小） */
.viz__row--sub{grid-template-columns:72px 1fr 42px;margin:-3px 0 24px;font-size:11px;color:var(--muted)}
.viz__row--sub .viz__track{height:5px}
.viz__row--sub .viz__num{font-weight:500;color:var(--muted)}
.viz__row--sub .viz__label{color:var(--faint)}
.viz__legend{display:flex;gap:16px;margin-top:14px;padding-top:12px;border-top:1px solid var(--line);
font-size:11px;color:var(--muted);flex-wrap:wrap}
.viz__legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}

/* ==================== 交互层（1206 追加） ====================
   原则：按元素大小决定动效幅度。
   - 整张市场卡高约 1800px，放大 1~2% 就是几十像素位移，会让下面的内容"跳一下"，
     所以它只做边框描边 + 极淡的外光晕，不缩放。
   - 证据卡 / 覆盖度格 / 结论区 / 计划步骤这些小块才做轻微 scale。
   - 全部动效在 prefers-reduced-motion 下关闭，且打印时无效。
   - transition 只写在需要的属性上，避免 hover 时触发重排导致滚动条抖动。 */

/* 市场卡：描边 + 外光晕，不缩放 */
.market{transition:border-color .2s ease,box-shadow .2s ease}
.market:hover{border-color:var(--a-line);
  box-shadow:0 2px 4px rgba(16,24,40,.04),0 12px 28px -14px rgba(36,88,201,.22)}
/* 悬停时把「证据充分度」chip 提亮一档，说明这一整块是一个单元 */
.market:hover .market__head h3{color:var(--a-deep)}

/* 证据卡：轻放大 + 左移 2px 让出一点呼吸 */
.ev{transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease,background .18s ease}
.ev:hover{transform:translateX(2px) scale(1.006);border-color:var(--a-line);
  background:#fff;box-shadow:0 6px 18px -10px rgba(16,24,40,.28)}
.ev:hover .ev__title{text-decoration:underline}

/* 覆盖度格：只提亮底色，不缩放（7 个格子一起动会很吵） */
.cov__cell{transition:background .18s ease,transform .18s ease}
.cov__cell:hover{background:#e9f0fb;transform:translateY(-1px)}
.cov__cell--zero:hover{background:#fbe6d8}

/* 结论三区：只加深阴影，绝不动 border-color。
   三区靠左侧 3px 边线区分（蓝/黄/红），改 border-color 会把那条线一起刷成灰绿，
   「事实/推断/待验证」就失去视觉编码 —— 这是硬验收项，不能用 hover 破坏。 */
.conclusion{transition:box-shadow .18s ease}
.conclusion:hover{box-shadow:0 4px 14px -10px rgba(16,24,40,.3)}

/* 推荐结论：光晕轻微增强，不改变布局 */
.rec{transition:box-shadow .25s ease,border-color .25s ease}
.rec:hover{box-shadow:0 18px 44px -16px rgba(8,32,24,.5);border-color:rgba(74,168,255,.38)}

/* 行动计划步骤：左侧竖线变长、整行底色加深 */
.step{transition:background .18s ease,padding-left .18s ease,border-left-color .18s ease}
.step:hover{background:linear-gradient(90deg,#edf3fd,transparent);padding-left:18px}
.step:hover .step__day{color:var(--a)}

/* 对比条行：整行底色提示 */
.viz__row{transition:background .16s ease,transform .16s ease;border-radius:6px}
.viz__row:hover{background:#f4f7fc}
.viz__row--sub:hover{background:#f8fafd}

/* 页内导航：当前悬停项轻微抬起 */
.report__nav a{transition:background .16s ease,border-color .16s ease,color .16s ease,transform .16s ease}
.report__nav a:hover{transform:translateY(-1px)}

/* 评分环：悬停时外圈描边加深，告诉评委「这个数字可以复算」 */
.score{transition:border-color .2s ease,box-shadow .2s ease}
.score:hover{border-color:var(--a-line);box-shadow:0 6px 20px -14px rgba(36,88,201,.4)}
.score__ring{transition:box-shadow .25s ease}
.score:hover .score__ring{box-shadow:inset 0 0 0 1px rgba(36,88,201,.14),0 0 0 4px rgba(36,88,201,.06)}

/* 键盘可达：证据卡与格子不是可点元素，但聚焦到其中的链接时也给同款反馈 */
.ev:focus-within{transform:translateX(2px);border-color:var(--a-line);background:#fff}

/* ---------------------------------------------------------------
   事实条目里的 [1][2] 是跳转到证据卡的锚点。
   跳过去之后如果不做提示，评委落在一屏证据中间，分不清是哪一条 ——
   所以让被跳转到的卡片 :target 时亮一下（底色 + 左侧竖条），
   动画在 2.2s 内回落，不长期占用视觉。
   --------------------------------------------------------------- */
.ev{scroll-margin-top:120px}
.ev:target{border-color:var(--a);background:#f2f7fe;
  animation:ev-flash 2.2s ease-out 1}
@keyframes ev-flash{
  0%{box-shadow:0 0 0 3px rgba(36,88,201,.28)}
  55%{box-shadow:0 0 0 3px rgba(36,88,201,.10)}
  100%{box-shadow:0 0 0 0 rgba(36,88,201,0)}
}
/* 被指到时把等级标签也强调一下，避免只看到一片浅底 */
.ev:target .grade{box-shadow:0 0 0 2px rgba(36,88,201,.18)}

/* 动效开关：以上交互全部在降低动效偏好下退化为「只换颜色，不位移」 */
@media (prefers-reduced-motion:reduce){
.market,.ev,.cov__cell,.conclusion,.rec,.step,.viz__row,.report__nav a,.score,.score__ring{
  transition:background .01ms linear,border-color .01ms linear}
.ev:hover,.cov__cell:hover,.report__nav a:hover,.ev:focus-within{transform:none}
.step:hover{padding-left:14px}
}


/* ==================== 响应式 ==================== */
@media(max-width:900px){
  .home__buddy{width:210px;height:210px}
  .home__radar{width:210px;height:210px}
  .home__radar img{width:88px;height:88px}
}
@media(max-width:700px){
  .home__head{padding-bottom:84px}
  .home__head-inner{padding:30px 20px 0}
  .home__head h1{font-size:30px}
  .home__lead{font-size:15px}
  .home__head-row{flex-direction:column;align-items:flex-start;gap:18px}
  .home__buddy{width:170px;height:170px;align-self:flex-end;margin-top:-8px}
  .home__radar{width:170px;height:170px}
  .home__radar img{width:74px;height:74px}
  .home__buddy-tag{font-size:9px;bottom:12px}
  .home__stats{margin-top:24px}
  .home__stats li{flex:1 1 100%;padding:12px 0 0}
  .home__stats li+li{padding-left:0;border-left:none;border-top:1px solid rgba(255,255,255,.08)}
  .home__stats b{font-size:19px}
  .home__body{padding:0 16px;margin-top:-56px}
  .home__grid{grid-template-columns:1fr}
  .case-strip{grid-template-columns:1fr}
  .home__actions{flex-wrap:wrap}
  .home__actions .hint{text-align:left;margin:6px 0 0}
  .home__form{padding:22px 18px}
  .rs__inner{padding:36px 20px 56px}
  .rs__buddy{width:130px;height:130px}
  .rs__buddy .radar{width:130px;height:130px}
  .rs__buddy img{width:62px;height:62px}
  .rs__title{font-size:24px}
  .dim{grid-template-columns:minmax(0,1fr) 66px 3.5em 58px}
  .dim__calc{font-size:10px}
  .score__body{grid-template-columns:1fr;gap:14px}
  .score__ring{width:82px;height:82px}
  .score__value{font-size:26px}
  .score__ring-wrap{flex-direction:row;justify-content:center;gap:8px}
  .conclusions{grid-template-columns:1fr}
  .rec__country{font-size:30px}
  .report__head{gap:20px}
  .report__meta>div{padding:0 14px}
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
  /* 深色结论横幅转成浅底描边，省墨且不糊字 */
  .rec{background:#fff!important;color:#1b1f24;border:1px solid #c9d6e8}
  .rec::after{display:none}
  .rec__country,.rec__reason,.rec__reason .label{color:#1b1f24!important}
  .rec__head h2{color:#667085!important}
  .rec .chip{background:#eef2f9;color:#475467;border-color:#e5e9f0}
  .rec__buddy{display:none}

  @page{margin:14mm 12mm}
}
/* 页内导航：横向可滚，长报告也能一步跳到目标章节。
   角标与导航都 sticky 在顶部，必须错开：角标是合规信息，优先级更高，
   所以导航默认贴在角标下沿（用 :has 按实际是否渲染角标决定偏移），
   不支持 :has 的环境退化为导航在角标之下（z-index 更低），不会盖住角标。 */
.report__nav{display:flex;gap:6px;overflow-x:auto;margin:14px 0 4px;padding:8px 2px;
position:sticky;top:0;z-index:19;background:var(--bg);
box-shadow:0 4px 12px -8px rgba(16,24,40,.35);
border-bottom:1px solid var(--line);-webkit-overflow-scrolling:touch;scrollbar-width:none}
.report:has(.badge) .report__nav{top:41px}
.report__nav::-webkit-scrollbar{display:none}
.report__nav a{flex:none;font-size:12.5px;color:#475467;text-decoration:none;
background:#f1f4fa;border:1px solid var(--line);border-radius:99px;padding:5px 12px;white-space:nowrap}
.report__nav a:hover{background:var(--a-soft);border-color:var(--a-line);color:var(--a-deep)}
/* AI 追问入口：橙红高对比，导航中一眼可见 */
.report__nav a.report__nav-chat{
  background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700;
  box-shadow:0 2px 10px -2px rgba(90,143,224,.5)}
.report__nav a.report__nav-chat:hover{background:var(--accent-deep);border-color:var(--accent-deep);color:#fff}
/* 报告末尾的大号追问按钮 */
.btn--chat{display:inline-flex;align-items:center;gap:8px;text-decoration:none;
  background:var(--accent);border:1px solid var(--accent);color:#fff;font-weight:700;
  padding:10px 18px;border-radius:var(--r-sm);box-shadow:0 4px 14px -4px rgba(90,143,224,.5)}
.btn--chat:hover{background:var(--accent-deep);border-color:var(--accent-deep);color:#fff;transform:translateY(-1px)}
/* 锚点跳转要给两条 sticky 让位（角标 41px + 导航 50px + 呼吸），否则标题会被压在导航下面 */
.market{scroll-margin-top:104px}
.plan,.rec,.viz{scroll-margin-top:104px}

/* 证据折叠：默认只露 2 条 */
.ev__more{margin-top:10px}
.ev__more>summary{cursor:pointer;font-size:13px;color:var(--a-deep);font-weight:600;
background:var(--a-soft);border:1px solid var(--a-line);border-radius:var(--r-sm);
padding:8px 12px;list-style:none}
.ev__more>summary::-webkit-details-marker{display:none}
.ev__more>summary::before{content:"▸ ";color:var(--a)}
.ev__more[open]>summary::before{content:"▾ "}
.ev__more>summary:hover{background:#dde9fb}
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
/* 主线容器适配：形象层跟着容器走，但始终是正方形（不被压扁）。
   首页 / 研究中把形象放进 .radar 圆盘里，尺寸直接给死，避免 100% 撑成宽条。 */
.home__buddy .mascot,.rs__buddy .mascot,.failed__buddy .mascot{align-self:center}
.home__radar .mascot{width:118px;height:118px}
.rs__buddy .mascot{width:88px;height:88px}
.failed__buddy .mascot{width:82px;height:82px}
.home__radar .mascot__anim,.home__radar .mascot__still{width:118px;height:118px;object-fit:contain}
.rs__buddy .mascot__anim,.rs__buddy .mascot__still{width:88px;height:88px;object-fit:contain}
.failed__buddy .mascot__anim,.failed__buddy .mascot__still{width:82px;height:82px;object-fit:contain}
@media (max-width:900px){
.home__radar .mascot{width:88px;height:88px}
.home__radar .mascot__anim,.home__radar .mascot__still{width:88px;height:88px}
}
@media (max-width:700px){
.home__radar .mascot{width:74px;height:74px}
.home__radar .mascot__anim,.home__radar .mascot__still{width:74px;height:74px}
.rs__buddy .mascot{width:62px;height:62px}
.rs__buddy .mascot__anim,.rs__buddy .mascot__still{width:62px;height:62px}
}

/* 动效开关：深色层的扫描、脉冲在降低动效偏好下全部停下，构图仍成立 */
@media (prefers-reduced-motion:reduce){
.radar::before,.home__pulse,.rs__eyebrow::before,.rs__seg--active::after,
.home__buddy::before,.rs__buddy::before,.night-grid::before{animation:none}
.radar::after,.home__buddy,.rs__buddy{animation:none}
.home__buddy::before,.rs__buddy::before{background:conic-gradient(from 20deg,rgba(74,168,255,.20) 0deg,rgba(74,168,255,.26) 10deg,transparent 40deg,transparent 360deg)}
/* 数据增长的入场动画同样关掉：直接显示终值，不做「从 0 长上来」。
   这不是可选的礼花，而是「用户明确表示不想看动效」时必须尊重。 */
.score__ring,.score__value,.viz__fill,.viz__num{animation:none!important}
.viz__fill{transform:none!important}
}

/* 打印：数据条与环形一律取终值，不打印动画中间态 */
@media print{
.score__ring,.score__value,.viz__fill,.viz__num{animation:none!important}
.viz__fill{transform:none!important}
/* 详情浮窗不进打印稿 */
.ev__open,.ev-dialog{display:none!important}
}

` + DETAIL_DIALOG_CSS;
