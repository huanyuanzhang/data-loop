---
title: URL 播放控制
feature_id: url-playback
order: 4
source_paths:
  - packages/suite-base/src/util/appURLState.ts
  - packages/suite-base/src/Workspace.tsx
ai:
  capabilities:
    - playback.seek
    - playback.status
    - data-source.connect
---

# URL 播放控制

![时间轴定位与自动播放](../../images/timeline.png)

## 功能是什么

把"打开哪个数据源、播到哪个时间点、是否自动播放/循环"编码进 URL，用于分享一个**点开就直接播到问题现场**的链接。适合贴进工单、聊天工具，让接手的人免去手动连源、找时间点的步骤。

## 入口与按钮位置

在浏览器地址栏或分享链接的 query 中加参数：

| 参数       | 示例                            | 说明                                 |
| ---------- | ------------------------------- | ------------------------------------ |
| `autoplay` | `autoplay=1`                    | 数据源就绪且 URL seek 应用后自动播放 |
| `loop`     | `loop=1`                        | 循环播放；`0`/`false`/`off` 关闭     |
| `time`     | `time=2026-07-21T04:17:06.537Z` | 自动播放前先定位到该时刻（ISO 时间） |

数据源本身也通过 URL 指定（`ds` 等），与桌面端命令行打开使用同一套状态参数。

## 展示逻辑与"为什么看不到"排查

1. **打开没自动播**：
   - `autoplay` 未识别——只有"数据源就绪 + seek 应用完成"后才触发，源很大或连不上时会停在等待态；
   - 值写成了非 `1` 的写法（`true`/`yes` 也接受，但 `0`/`false`/`off` 表示关闭）。
2. **没播到指定时间点**：`time` 必须是合法 ISO 时间且落在数据源时间范围内，否则忽略定位；检查时区（示例为 UTC `Z`）。
3. **整个链接打开是空白页**：URL 里的数据源参数（如 `ds.url`）不可达或被浏览器拦截（HTTPS 页面连 `ws://`）。
4. **每次改参数没生效**：部分参数在初始化时读取一次，改完请刷新页面。

## 技术备注

- 解析：`parseAppURLState()` → WorkspaceContent 在 source ready + seek applied 后 `startPlayback()`，loop 走 `playbackControlActions.setRepeat()`。
- 与时间基准联动：URL 定位的时间仍受"业务 / 到达"时间基准影响，见[时间轴](../playback-and-timeline/timeline)。
- 功能文档：`docs/features/url-playback/`
