# packages 数据模型

## 这部分文档关注什么

这里不按目录讲，而是按“项目里的数据怎么被表达、转换、消费”来讲。

## 1. 基础领域对象

基础领域类型主要集中在 `packages/suite/src/index.ts`，这里定义了多个跨包共享概念：

- `Time`
- `Topic`
- `Subscription`
- `MessageEvent`
- `ParameterValue`
- `VariableValue`
- `RenderState`
- 布局动作接口
- 相机模型相关类型

这些类型的作用是把不同平台、不同数据源、不同 UI 面板之间的交流语言统一起来。

## 2. 原始数据从哪里来

原始数据主要来自 `suite-base/dataSources/*` 提供的数据源工厂，例如：

- 本地 ROS1/ROS2 bag
- MCAP
- WebSocket / Rosbridge
- Ulog
- Velodyne
- 远程数据源
- 示例数据源

这些工厂会把“如何连接数据源”抽象成统一能力，再交给 `players/*` 驱动。

## 3. 数据如何进入应用核心

核心入口不是直接把数据给面板，而是先经过消息/播放管线：

1. 平台入口注入 `IDataSourceFactory[]`
2. `suite-base` 中的 `PlayerManager` 选择并创建 player
3. `players/*` 负责回放、订阅、时间推进、seek 与消息整理
4. `MessagePipeline` 将运行态消息暴露给 Workspace 与 Panel API
5. 面板通过 `PanelAPI/*`、hooks 或上下文按需消费消息

这样做的原因是要把“数据源差异”与“面板消费方式”隔离开。

## 4. 结构化消息与 schema

协议与 schema 相关处理主要由这些包负责：

- `mcap-support`：MCAP、schema、解压与消息定义解析
- `message-path`：消息路径解析
- `suite-base/types/*`：内部消费用类型

典型做法是把外部协议描述先转换成内部更稳定的类型结构，再由面板和工具层使用。

## 5. 配置数据

应用配置通过 `IAppConfiguration` 抽象出来，不同平台有不同持久化方案：

- Web：本地存储实现
- Desktop：桥接原生存储与桌面能力

它的设计目的不是只存设置值，而是把“读取、更新、监听变化”统一成平台无关接口。

## 6. 布局数据

布局相关数据主要围绕几个问题组织：

- 当前布局是什么
- 如何加载布局
- 如何保存布局
- 是否有远端布局源
- 面板布局结构如何迁移

相关能力分散在：

- `context/CurrentLayoutContext*`
- `providers/CurrentLayoutProvider*`
- `services/ILayoutLoader`
- `services/ILayoutStorage`
- `services/migrateLayout/*`
- `IdbLayoutStorage`

这说明“布局”在项目里不是简单 JSON，而是一个会被加载、编辑、迁移、同步的核心领域对象。

## 7. UI 状态

UI 状态不是一个单仓库存储，而是按能力域分散管理：

- 工作区状态：侧边栏、对话框、当前视图等
- 当前布局状态
- 用户信息与登录态
- 事件列表状态
- 时间轴交互状态
- 用户脚本状态
- 日志显示设置

这种拆法的原因是 `suite-base` 规模非常大，单一全局状态会让边界失控。

## 8. 派生数据

项目中存在大量“从原始消息计算出来供 UI 使用”的派生数据，例如：

- 当前帧消息
- 全量帧消息
- 当前时间轴位置
- 告警计数
- 可用 topic / datatype / 参数集合
- 已转换 schema 的消息视图

这类数据常通过 hooks、selector、provider 或 `PanelAPI` 暴露。

## 9. 为什么这种数据组织适合这个项目

Lichtblick 同时面向：

- 多种数据源
- 多种消息协议
- 多种运行环境
- 大量交互式面板

因此它必须做到：

- 平台解耦
- 数据源解耦
- 面板消费解耦
- 类型尽量统一
- 复杂状态按域分治
