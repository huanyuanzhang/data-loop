# packages 系统地图

## 总体结构

可以把 `packages/` 理解为一个“核心应用内核 + 多个支撑包 + 两个平台外壳”的系统。

```text
基础类型与约定
  └─ suite, @types/*

通用工具与通用能力
  ├─ den
  ├─ hooks
  ├─ log
  ├─ theme
  ├─ typescript-transformers

  └─ eslint-plugin-suite

协议与解析支持
  ├─ message-path
  ├─ mcap-support
  └─ comlink-transfer-handlers

应用核心
  └─ suite-base

平台入口与集成
  ├─ suite-web
  └─ suite-desktop
```

## 关键包地图

### `suite-base`

这是整个系统的主引擎，负责：

- 应用级 Provider 装配
- 工作区 `Workspace`
- 面板系统 `panels/`
- 通用 UI 组件 `components/`
- 数据源工厂 `dataSources/`
- 播放器和消息管线 `players/`
- 业务上下文与 Provider
- 服务、布局、扩展、拖拽、迁移等能力

其内部大致结构为：

- `components/`：大量共享 UI 组件与容器
- `panels/`：具体面板能力，是产品特性最密集的区域
- `players/`：数据回放/订阅/消息传递能力
- `services/`：布局、扩展、HTTP、迁移等服务
- `context/` 与 `providers/`：状态拥有者与注入层
- `dataSources/`：不同数据源接入工厂
- `util/`：共享工具与中间层
- `PanelAPI/`：面板消费消息与配置的 API

### `suite-web`

负责 Web 环境下的入口装配：

- 浏览器兼容性检查
- 主题与根节点挂载前的准备
- 本地存储版应用配置
- Web 端数据源和扩展加载器选择
- 最终把上下文交给 `SharedRoot + StudioApp`

### `suite-desktop`

负责 Electron 平台集成：

- 主进程窗口与协议处理
- 预加载桥与渲染进程桥接
- 桌面端存储、扩展、菜单、窗口控制
- 将桌面环境能力封装后传入 `suite-base/App`

### `suite`

负责跨包复用的领域模型与基础类型，避免每个上层包重复定义：

- 消息事件
- Topic / Subscription
- 参数与变量类型
- 时间结构
- 相机模型接口

### `theme`

负责视觉层统一：

- MUI 主题组装
- palette
- typography
- 组件级主题覆盖

### `den`

负责与业务相对无关的纯工具能力：

- 并发与异步工具
- 集合结构
- 格式化
- 图像与相机模型辅助
- URDF / 视频 / worker 支持

## 平台装配差异

### Web 路径

- `WebRoot` 创建 `LocalStorageAppConfiguration`
- 组装默认 `IExtensionLoader[]`
- 组装默认 `IDataSourceFactory[]`
- 将这些环境输入放入 `SharedRoot`
- 再由 `StudioApp` 进入真正的工作区

### Desktop 路径

- 主进程先建立 Electron 环境、窗口与 IPC
- 渲染进程建立桥接对象与 socket 通道
- `renderer/Root.tsx` 创建桌面端扩展与布局加载器
- 将原生菜单、窗口控制、深链、CLI 参数等传给 `App`
- `App` 负责比 `StudioApp` 更多的通用根级装配

## 为什么有 `SharedRoot`、`StudioApp`、`App` 三层

- `SharedRoot`：只负责跨平台共享的最外层上下文和主题装配。
- `StudioApp`：偏向共享工作区应用层，适合 Web 场景和共享入口。
- `App`：偏向完整桌面能力装配，接收 layout loader、native menu、native window 等更完整的环境依赖。

这种分层避免把桌面平台细节直接渗透到共享根组件里。
