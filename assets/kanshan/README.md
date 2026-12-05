# 刘看山素材说明

来源：知乎黑客松 S3 组织方提供的素材包 `kanshan_material.zip`（刘看山为知乎官方吉祥物）。
仅在本次参赛作品内使用，不做二次分发、不改动角色造型、不用于其他项目。

原始包内文件名为中文，解压后在 Windows 下显示为乱码，这里统一重命名为 ASCII，内容未改。

## 动态素材（320x320 / 20fps / 透明背景）

| 本仓库文件名 | 原始文件名 | 帧数 | 时长 | 用在哪 |
| --- | --- | --- | --- | --- |
| `kanshan-greet.gif` | 打招呼_4秒_320x320_20fps_透明.gif | 80 | 4s | A 首页 |
| `kanshan-sway.gif` | 晃悠_320x320_3秒_20fps_透明.gif | 60 | 3s | B 研究中（product_parsed / markets_selected） |
| `kanshan-computer.gif` | 电脑_6秒_320x320_20fps_透明.gif | 120 | 6s | B 研究中（searching / evidence_ready） |
| `kanshan-dribble.gif` | 运球_4秒_320x320_20fps_透明.gif | 80 | 4s | B 研究中（compared）、D 行动计划页 |
| `kanshan-idle.gif` | 待机_5秒_320x320_20fps_透明.gif | 100 | 5s | 兜底动作 |
| `kanshan-sleepy.gif` | 瞌睡_5秒_320x320_20fps_透明.gif | 100 | 5s | 失败态 |

每个 GIF 约 960–980 KB，所以长页面（C 报告页）不放动图。

## 静态素材

| 文件名 | 说明 |
| --- | --- |
| `kanshan-still.png` | 由 `kanshan-idle.gif` 首帧裁掉透明边后缩放到 200x200，18 KB。报告页角标用它，`prefers-reduced-motion: reduce` 时所有动图也回落到它。 |
| `threeview-33f1.jpg` | 三视图参考（1672x941，白底） |
| `threeview-c8d9.jpg` | 三视图参考（1280x1707，白底） |
| `threeview-de23.jpg` | 三视图参考（1280x1707，绿幕 #00F000） |

三视图是设计参考，不进页面，留档供后续出新动作或做静态插画时对齐造型。

## 代码接入点

- `src/ui/mascot.ts`：动作枚举、`status.stage → 动作`映射、`renderMascot()`
- `src/ui/css.ts`：`.mascot*` 样式与 `prefers-reduced-motion` 回落
- 路径默认 `assets/kanshan/`；预览脚本写到 `preview/` 下，调 `setMascotBase('../assets/kanshan/')`
