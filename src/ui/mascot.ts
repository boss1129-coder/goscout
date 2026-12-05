/**
 * 刘看山形象层 —— 把组织方给的素材包接到页面状态上。
 *
 * 为什么单独一层：
 *  - 素材路径随部署位置变（根目录入口 vs preview/ 子目录），集中一处可配置
 *  - 动作与状态的映射是产品决定，不该散落在各个 render 函数里
 *  - 报告页用静态图、流程页用动图，两种策略要有统一出口
 *
 * 硬约束：
 *  - 形象是装饰，不承载任何信息：每处都有文字说明同一件事，图挂了也不影响可用性
 *  - 所以统一 aria-hidden + alt=""，不进无障碍树，读屏不会念「一只驼鹿」
 *  - prefers-reduced-motion 下不播动图，回落同一角色的静帧
 *  - 素材为知乎官方吉祥物，仅限本次黑客松作品内使用，见 assets/kanshan/README.md
 */

import type { Status } from '../contract/types.js';

/** 六个动作对应素材包里的六个透明 GIF，320x320 / 20fps。 */
export type MascotAnim = 'greet' | 'sway' | 'computer' | 'idle' | 'sleepy' | 'dribble';

export const MASCOT_FILES: Record<MascotAnim, string> = {
  greet: 'kanshan-greet.gif',
  sway: 'kanshan-sway.gif',
  computer: 'kanshan-computer.gif',
  idle: 'kanshan-idle.gif',
  sleepy: 'kanshan-sleepy.gif',
  dribble: 'kanshan-dribble.gif',
};

/**
 * 每个动作各有一张静帧（约 18–25KB）：
 * 降低动效偏好下不该把六个姿态都退化成同一张待机图，
 * 否则「正在检索」和「没跑完」在视觉上就分不开了。
 */
export const MASCOT_STILLS: Record<MascotAnim, string> = {
  greet: 'kanshan-greet-still.png',
  sway: 'kanshan-sway-still.png',
  computer: 'kanshan-computer-still.png',
  idle: 'kanshan-idle-still.png',
  sleepy: 'kanshan-sleepy-still.png',
  dribble: 'kanshan-dribble-still.png',
};

/** 报告页角标用的固定静帧（待机姿态），长页面不加载动图。 */
export const MASCOT_STILL = 'kanshan-still.png';

let base = 'assets/kanshan/';

/**
 * 预览脚本会把 HTML 写到 preview/ 下，相对路径要退一级。
 * 真实入口 index.html 在根目录，用默认值即可。
 */
export function setMascotBase(next: string): void {
  base = next.endsWith('/') ? next : `${next}/`;
}

export function mascotBase(): string {
  return base;
}

/**
 * 研究中页的动作由 status.stage 决定，不用定时器轮播：
 * 和进度条同一个数据源，图在做什么和文字说的就是同一件事。
 */
export function animForStage(stage: Status['stage']): MascotAnim {
  switch (stage) {
    case 'product_parsed':
    case 'markets_selected':
      return 'sway';
    case 'searching':
    case 'evidence_ready':
      return 'computer';
    case 'compared':
      return 'dribble';
    case 'failed':
      return 'sleepy';
    default:
      return 'idle';
  }
}

export interface MascotOptions {
  /** 尺寸档位，对应 CSS 里的三个宽度，不接受任意像素值。 */
  size?: 'sm' | 'md' | 'lg';
  /** true 则只输出静帧，不加载 1MB 动图（报告页用）。 */
  staticOnly?: boolean;
  /** 额外类名，用于定位（如首页的绝对定位）。 */
  className?: string;
}

/**
 * 装饰性形象。两张图并存，由 CSS 决定显示哪一张：
 * 默认放动图，prefers-reduced-motion: reduce 时切静帧。
 */
export function renderMascot(anim: MascotAnim, opts: MascotOptions = {}): string {
  const size = opts.size ?? 'md';
  const extra = opts.className ? ` ${opts.className}` : '';

  if (opts.staticOnly) {
    return `<span class="mascot mascot--${size} mascot--static${extra}" data-mascot="still" aria-hidden="true"><img class="mascot__still" src="${base}${MASCOT_STILL}" alt="" width="200" height="200" decoding="async"></span>`;
  }

  return `<span class="mascot mascot--${size}${extra}" data-mascot="${anim}" aria-hidden="true">
      <img class="mascot__anim" src="${base}${MASCOT_FILES[anim]}" alt="" width="320" height="320" decoding="async" loading="lazy">
      <img class="mascot__still" src="${base}${MASCOT_STILLS[anim]}" alt="" width="200" height="200" decoding="async">
    </span>`;
}
