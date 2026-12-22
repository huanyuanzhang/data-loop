# packages 状态与流程

## 根级装配流程

根级流程的核心目标是：先把“环境能力”和“全局上下文”建好，再进入工作区。

### Web

1. `suite-web/src/index.tsx` 检查浏览器兼容性
2. 动态加载 `suite-base`
3. 初始化字体、i18n、devtools formatter、fetch 覆盖
4. `WebRoot` 组装配置、扩展加载器、数据源工厂
5. `SharedRoot` 注入共享上下文
6. `StudioApp` 注入工作区级 Provider
7. `Workspace` 承担主要交互

### Desktop

1. `suite-desktop/src/main/index.ts` 初始化 Electron 主进程
2. 建立窗口、协议、IPC、深链、文件打开、主题与语言同步
3. `suite-desktop/src/renderer/index.tsx` 初始化 renderer
4. `renderer/Root.tsx` 把桥接能力包装为 `App` 所需依赖
5. `suite-base/App.tsx` 注入完整根级 Provider
6. `Workspace` 承担主要交互

## Provider 组织思路

从 `App.tsx` 和 `StudioApp.tsx` 可以看出，项目大量依赖 Provider 分层装配。

主要目标：

- 让状态拥有者和消费者解耦
- 让不同功能域可以独立增减
- 让 Web/Desktop 共用大部分工作区逻辑

典型根级 Provider 包括：

- 布局管理
- 用户资料本地存储
- 当前布局
- 告警
- 事件
- 扩展市场与扩展目录
- PlayerManager
- 用户脚本状态
- 时间轴交互状态
- 日志设置
- 原生窗口与原生菜单

## Workspace 的角色

`Workspace.tsx` 不是普通页面组件，而是工作区编排中心。

它负责：

- 连接消息管线与播放控制
- 管理侧边栏与对话框
- 协调面板布局
- 管理文件拖拽与打开
- 管理事件列表、变量列表、topic 列表等工作区视图
- 决定不同 UI 能力何时显示

可以把它理解为“应用交互层总线”。

## 状态拥有者分布

### 平台状态

- 桌面窗口是否最大化、全屏
- 原生菜单和窗口控制
- CLI 参数与深链

这些状态主要存在 `suite-desktop` 桥接层与 `App` 根组件之间。

### 配置状态

- `AppSetting` 驱动的用户设置
- 颜色主题、语言、调试开关、新导航等

这些状态通过 `IAppConfiguration` 提供读取与监听能力。

### 布局状态

- 当前选择布局
- 面板树结构
- 布局来源（本地 / 远端）

### 消息与播放状态

- 当前 player
- 是否播放
- 时间位置
- 当前帧消息
- seek 与播放控制

这些状态主要经由 `PlayerManager`、`players/*` 与 `MessagePipeline` 流动。

## 为什么状态是分散的

项目没有把所有状态塞进单一 store，原因有三点：

1. 平台能力差异很大，强行统一会让边界变脆。
2. 数据播放、布局编辑、扩展加载、设置同步本身就是不同生命周期。
3. 大量面板和 UI 组件只应感知自己需要的状态切片。

## 典型数据流

### 数据源到面板

1. 平台入口注入可用数据源工厂
2. 用户或启动参数选择数据源
3. player 建立连接或回放实例
4. MessagePipeline 产出统一消息上下文
5. `PanelAPI` / hooks / context 将消息提供给面板
6. 面板渲染或产生派生视图

### 设置变更到平台效果

1. 用户修改 `AppSetting`
2. `IAppConfiguration` 通知监听者
3. Web 或 Desktop 根组件响应变化
4. 例如颜色方案、语言、窗口行为被同步到平台能力
