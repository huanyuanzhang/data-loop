# 独立 Topics 列表原始数据查看：实现细节

> 产品思考见 [design.md](./design.md)

## 数据流

1. `TopicList` 渲染搜索结果，并区分 `topic` 行和消息字段 `schema` 行。
2. Workspace 传入 `onTopicClick` 时，点击 `topic` 行先执行原有列表选择逻辑，再更新当前 topic 并选择右侧 `raw-messages` 标签。
3. `RawMessagesSidebar` 使用拆出的 `RawMessagesContent`，在不依赖 Mosaic PanelContext 的情况下复用原始消息查询和树形展示逻辑。
4. 没有 Workspace 回调的旧入口仍调用 `openTopicInRawMessages`，复用或新增主布局中的 RawMessages 面板。

## 维护要点

- 不要把打开逻辑绑定到 `MessagePathRow`，否则点击字段路径也会切换 RawMessages。
- 更新面板配置时只覆盖 `topicPath` 和 `expansion`，保留用户已有的 diff、字号等配置。
- 右侧栏展示不写入主布局；主布局兜底逻辑会展开当前 Tab 的活动布局，避免更新隐藏 Tab 后用户看不到变化。
- 本功能没有新增用户可见文案，不需要增加 i18n 翻译。
- `DirectTopicStatsUpdater` 直接更新虚拟列表行的 DOM 以避免高频 React 重渲染。除监听节点新增外，还必须监听 `data-topic` 属性变化；`react-window` 复用同一个行节点时，否则会保留前一 topic 的 Hz 和消息数。
