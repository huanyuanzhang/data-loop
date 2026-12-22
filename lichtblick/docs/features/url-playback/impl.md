# URL 播放控制：实现细节

## 状态解析

`parseAppURLState()` 解析 `autoplay` 和 `loop`，支持 `1/true/yes/on` 与 `0/false/no/off`。显式 `false` 使用 `_.isUndefined` 过滤，避免被误判为空值。

`updateAppURLState()` 在状态字段存在时写入或删除对应 query 参数，因此 URL 同步不会丢失显式关闭状态。

## Workspace 时序

1. 从 deep link 解析目标 URL 状态。
2. source 参数应用后等待 `PlayerPresence.PRESENT`。
3. 若存在 `time`，先执行 seek 并等待 `unappliedTime` 清空。
4. `loop` 直接调用 `playbackControlActions.setRepeat()`。
5. `autoplay=true` 且前置条件满足时调用 `play()`，随后清除 pending 标志，避免 effect 重复启动。

## 验证

`appURLState.test.ts` 覆盖 true/false 布尔参数；`Workspace.test.tsx` 覆盖 URL 自动播放和循环设置。通过 CDP 打开实际远程数据源时，播放按钮状态为 `Pause`，说明无需用户点击已开始播放。
