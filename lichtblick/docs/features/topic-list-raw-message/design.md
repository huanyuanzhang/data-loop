# 独立 Topics 列表原始数据查看：产品思考

> 技术实现见 [README.md](./README.md) 和 [impl.md](./impl.md)

## 要解决的问题

左侧与 Panel、Alerts、Layouts 同级的 Topics 列表展示了当前数据源的 topic。用户点击 topic 时，应能直接查看该 topic 的原始消息，不需要再手动打开 RawMessages 并重新选择 topic。

## 交互范围

- 点击独立 Topics 列表中的 topic 行后，自动打开右侧栏的 Raw Messages 标签并展示对应数据。
- 搜索结果中的消息字段路径行不触发 RawMessages 打开逻辑。
- topic 的列表选中、多选、右键菜单和拖拽行为保持不变。

## 局限

右侧栏 Raw Messages 是独立的轻量展示容器，不会改变主布局中的面板排列；在未通过 Workspace 右侧栏承载的旧 Topics 入口中，仍保留原有的主布局 RawMessages 兜底行为。
