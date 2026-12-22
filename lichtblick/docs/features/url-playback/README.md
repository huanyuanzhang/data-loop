---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/Workspace.tsx
  - packages/suite-base/src/util/appURLState.ts
  - packages/suite-base/src/Workspace.test.tsx
  - packages/suite-base/src/util/appURLState.test.ts
last_updated: 2026-07-21
---

# URL 播放控制

> 用户帮助文档：[url-playback 使用说明](../../user-guide/data-connectivity/url-playback.md)

> 产品思考见 [design.md](./design.md)，技术实现见 [impl.md](./impl.md)

## 架构概览

```text
URL query
  ├─ autoplay / loop / time
  ▼
parseAppURLState()
  ▼
WorkspaceContent
  ├─ source ready + seek applied → startPlayback()
  └─ loop → playbackControlActions.setRepeat()
```

## 参数

| 参数 | 示例 | 说明 |
| --- | --- | --- |
| `autoplay` | `autoplay=1` | 数据源就绪且 URL seek 应用后自动开始播放 |
| `loop` | `loop=1` | 设置循环播放；`0`、`false`、`off` 等表示关闭 |
| `time` | `time=2026-07-21T04:17:06.537Z` | 在自动播放前应用时间定位 |

## 子文档

| 文档 | 内容 |
| --- | --- |
| [design.md](./design.md) | 参数语义和时序取舍 |
| [impl.md](./impl.md) | 解析、应用顺序和测试 |
