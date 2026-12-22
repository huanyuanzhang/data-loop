# 微前端架构 — 设计原理

## 解决什么问题

ADC 平台包含多个独立功能域（数据采集、数据管理、数据可视化），每个域可以由不同团队独立开发和部署。开放平台管理后台已改为宿主原生页面，不再属于微前端子应用。问题是：
1. 用户需要在不同系统间来回切换，体验割裂
2. 各系统维护各自的登录和权限，重复建设
3. 难以在统一的导航下组织这些功能

## 四种集成模式

`MicroAppConfig.type` 定义了四种渲染模式：

| Type | 适用场景 | 实现方式 |
|------|---------|---------|
| `main` | admin 平台自身功能 | 使用 MicroLayout 的标准侧边栏+内容区 |
| `standalone` | 数据标注等仍留在宿主仓库内的页面 | 使用宿主路由直接渲染 |
| `micro` | 数据采集、数据管理、pipeline | Wujie 沙箱加载完整子应用 HTML |
| `iframe` | 数据可视化等需要真实子页面 origin 的应用 | 原生 iframe 加载完整子应用页面 |

### 为什么不用纯 iframe 或纯 Web Components？
- 宿主内保留的 `standalone` 页面仍然可以直接复用同仓库组件，不需要额外通信层
- 大多数子应用仍优先使用 `micro` 模式，因为 Wujie 提供了更好的通信机制（props/events）、预加载和保活能力
- 少数依赖真实浏览器子页面上下文的应用，例如需要在子应用 origin 下创建 `Worker()` 的数据可视化，改走 `iframe` 模式，避免 Wujie 沙箱导致的跨 origin Worker 限制

## 统一侧边栏架构

不再使用顶部 Tab 切换子应用。所有子应用入口已融合进宿主统一菜单树，由 `permissionStore.getIntegratedRouters` 驱动单一左侧侧边栏。

- 远程菜单页面项统一指向 `micro/MicroAppHost?appKey=<appKey>`
- 域名可通过已有 `component` 的 `entryUrl` 查询参数在云端维护，主应用优先读取；旧菜单继续使用本地环境配置。保持现有后端协议、应用注册和挂载策略，控制此次改造范围
- 宿主保留隐藏 catch-all，用于承载 `/data-management/annotation/detail/123` 这类深链刷新
- `MicroAppHost` 只负责 `appKey/basePath/innerPath/menus/permissions` 等宿主侧推导，不直接暴露具体挂载实现给远程菜单
- Wujie 子应用识别 `window.$wujie?.props?.embedded` 后隐藏自己的侧边栏和顶栏；iframe 子应用则运行在自己的完整页面上下文中
- 子应用部署既可以走独立域名，也可以走同域路径前缀；`pipeline` 当前已切到独立仓库和独立子域名部署，宿主只保留统一菜单和嵌入承载
- 当宿主通过 HTTPS 访问时，独立域名微应用也必须通过 HTTPS 加载，避免浏览器 Mixed Content 阻断
