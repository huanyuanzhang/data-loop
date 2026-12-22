# 布局系统 — 实现细节

## 组件结构

```
Layout.vue                          # 主布局容器
├── components/
│   ├── Logo/index.vue               # 侧边栏 Logo
│   ├── Menu/index.vue               # 侧边导航菜单
│   ├── Collapse/index.vue           # 侧边栏折叠按钮
│   ├── Breadcrumb/index.vue         # 面包屑导航
│   ├── TagsView/index.vue           # 标签页导航
│   ├── ToolHeader.vue               # 顶栏容器
│   ├── ThemeSwitch/index.vue        # 主题切换
│   ├── LocaleDropdown/index.vue     # 语言切换
│   ├── UserInfo/index.vue           # 用户信息下拉
│   ├── Setting/index.vue            # 设置面板
│   ├── Footer/index.vue             # 页脚
│   └── AppView.vue                  # 路由视图容器
```

## 关键逻辑

### `MicroLayout.vue` — 统一侧边栏布局

`MicroLayout.vue` 是微前端场景下的唯一布局容器，结构为：

```
MicroLayout
└── Body
    ├── Sidebar（Logo + Menu：统一菜单树）
    └── Main（ToolHeader + TagsView + 独立滚动的 AppView）
```

- 不再使用顶部子应用 Tab 栏
- 侧边栏始终可见，数据源为 `permissionStore.getIntegratedRouters`
- 内容区统一承载 TagsView 和 AppView（router-view），无论 main/standalone/micro 类型
- 子应用页面叶子节点统一落到 `src/views/micro/MicroAppHost.vue`，由宿主继续承载 Wujie 或 iframe 子应用内容

### 统一菜单树构建（`permissionStore.getIntegratedRouters`）

`getIntegratedRouters` 基于宿主权限路由树（`this.routers`）构建单一菜单树：

1. 过滤隐藏挂载点（`remaining.ts` 中 `hidden: true` 的子应用根路由）
2. 过滤 `HIDDEN_MENU_PREFIXES` 对应的“隐藏 catch-all 挂载路由”——真实菜单仍由后端远程菜单驱动展示
3. 数据可视化 作为顶级菜单项，通过 sibling 插入方式放置到"数据资产"菜单项下方
4. 主应用路由（无前缀）保持原样作为顶级菜单项

### 子应用配置增强（`micro-apps.ts`）

`MicroAppConfig` 新增字段：
- `icon`：Element Plus 图标名
- `order`：菜单排序
- `supportsUnifiedMenu`：是否参与统一菜单融合
- `menuMode`：统一菜单模式
- `sidebarTitle`：菜单中显示标题
- `basePath`：子应用在宿主中的基础路径

### `MicroAppHost.vue` — 子应用页面承载器

- 从动态路由 `meta.query.appKey` 读取子应用标识
- 根据当前宿主路径计算 `currentPath/currentFullPath/innerPath`
- 从 `permissionStore` 裁剪当前子应用菜单子树和权限集合
- `type === 'micro'` 时，将 `embedded/appKey/basePath/menus/permissions` 通过 `WujieView` 传递给子应用
- `type === 'iframe'` 时，使用 `IFrame` 组件加载由 `appConfig.url + innerPath` 计算出的真实子页面地址

### TagsView 实现
- 监听路由变化，自动添加 visitedViews
- 使用 `keep-alive` + `include` 属性控制页面缓存
- `tagsView` 保存的是路由快照，而不是直接持有可变的当前路由对象，避免 `MicroAppHost` 动态修改 `route.meta.title/activeMenu` 时串改已有标签页
- `visitedViews` 以 `route.path` 作为同一路径的唯一标识；当左侧菜单重复进入同一路径，已有 tag 会被最新路由快照覆盖，不再生成 `标题 (1)`、`标题 (2)` 这类重复标签
- 微应用页面通过 `meta.noCache = true` 被排除在 `keep-alive` 之外，标签页只保留访问记录，不保留页面实例
- 右键菜单支持：关闭当前、关闭其他、关闭全部
- `useTagsView` hook 封装标签页操作逻辑

### 主题切换
- CSS 变量驱动主题色，`ThemeSwitch` 组件切换亮色/暗色模式
- 主题保存在 `appStore`，通过 `useCache` 写入 localStorage；`isDark` 与 `theme` 分别存储。
- GI 预设、组件与列表页面规范见 [GI 主题与交互](gi-theme.md)。
