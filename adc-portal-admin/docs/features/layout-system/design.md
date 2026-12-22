# 布局系统 — 设计原理

## 解决的问题

后台管理系统需要统一的页面结构：侧边栏/顶栏导航 + 主内容区 + 标签页导航。不同角色和用户偏好需要灵活切换布局模式。

## 布局模式

### 主布局（Layout.vue）
标准后台布局：左侧垂直菜单 + 顶部水平工具栏 + 中间 TagsView + 右侧内容区。支持以下配置：
- 侧边栏展开/收起
- 布局风格切换（经典、顶部、混合等）
- 主题色切换（亮色/暗色）

### 微前端布局（MicroLayout.vue）
为微前端子应用提供统一侧边栏布局。所有子应用（数据采集、数据管理、数据可视化）与主应用共享同一棵左侧菜单树，不再使用顶部子应用 Tab 切换。菜单树由宿主权限路由树驱动，`permissionStore.getIntegratedRouters` 负责将主应用路由与子应用路由融合为统一菜单。

子应用页面本身不再直接挂在 `DataManagement.vue` 之类的占位页上，而是统一进入 `MicroAppHost`。宿主在这里计算 `appKey/basePath/currentPath/innerPath` 等上下文，再按应用类型选择挂载方式：数据采集、数据管理继续走 Wujie props 嵌入态；数据可视化改走原生 iframe，保留独立页面上下文以支持 `Worker()`。

## 状态管理

布局状态集中在 `store/modules/app.ts`：
- `sidebar` — 侧边栏展开/收起
- `device` — 桌面端/移动端
- `size` — 组件尺寸
- `theme` — 主题模式

标签页状态集中在 `store/modules/tagsView.ts`：
- `visitedViews` — 已访问页面列表
- `cachedViews` — 缓存页面列表
- 操作：添加、关闭、刷新、关闭其他、关闭全部

## 局限与方向

- 布局模式切换目前在前端本地持久化，未同步到服务端
- 未支持水平菜单布局
- TagsView 未支持拖拽排序
- `data-visualization` 子应用内部导航尚未向宿主暴露菜单协议，当前仍仅作为统一菜单入口
- iframe 模式下宿主与子应用的通信能力弱于 Wujie；若后续需要 token/baseUrl 注入或双向事件，需要补单独通信协议
