# 动态路由与权限 — 实现细节

## permission.ts 路由守卫

```
router.beforeEach(async (to, from, next) => {
  // 1. 白名单放行
  if (whiteList.includes(to.path)) return next()

  // 2. 无 Token → 跳转登录页
  if (!getToken()) return next(`/login?redirect=${to.path}`)

  // 3. 已获取用户信息 → 继续
  if (userStore.userId) return next()

  // 4. 首次加载：获取用户信息并生成路由
  await userStore.getUserInfo()
  await permissionStore.generateRoutes()
  permissionStore.dynamicRoutes.forEach(route => router.addRoute(route))
  next({ ...to, replace: true })
})
```

## permissionStore.generateRoutes()

1. 调用后端菜单 API 获取菜单树
2. 将菜单树转换为 Vue Router 的 RouteRecordRaw 格式
3. 根据菜单配置动态加载对应组件（component 映射）；如果 `component` 带 `?`，则先把 query 解析到 `route.meta.query`
4. 如果组件是 `micro/MicroAppHost`，则强制写入 `route.meta.noCache = true`，禁止微应用页面进入宿主标签页缓存
5. 注入到根路由的 children 中
6. 添加 404 兜底路由

`permissionStore` 现在还提供了“按 `appKey` / `basePath` 裁剪子应用菜单树”的能力，供 `MicroAppHost` 生成当前子应用的 `menus` 和 `permissions` 上下文。

## 权限指令

```vue
<el-button v-hasPermi="['system:user:create']">新增用户</el-button>
<el-button v-hasRole="['admin']">管理员操作</el-button>
```

`hasPermi.ts` 实现：
- 从 userStore 获取用户权限列表
- 指令参数为数组，满足任一即显示（OR 逻辑）
- 通过 `el.parentNode?.removeChild(el)` 隐藏无权限元素

## 路由模块结构

`router/modules/remaining.ts` — 存放无需权限的常驻路由（登录页、404、redirect 等），始终注册。

当前额外约束：

- `/` 不再承载静态首页页面，而是作为隐藏根路由重定向到 `/data/slice`
- 因此系统默认落地页改为“数据资产-切片数据”
- 原静态首页入口不再出现在左侧菜单，也不会生成 affix 首页标签

## 根级路由 path 归一化（错误兜底）

- vue-router 5 的 `tokenizePath` 对不以 `/` 开头的路径直接抛 `Invalid path "<path>"`，不再像 v4 那样容忍。
- 后端菜单树的根级目录/菜单路径若缺前导 `/`（例如顶级目录 `path: "open"`），`generateRoute()` 会在生成根路由 record 时把该 path 原样透传，登录后 `router.addRoute()` 阶段整体崩溃白屏。
- `generateRoute(routes, isRoot=true)`（`src/utils/routerHelper.ts`）对**根级**路由做归一化：非外部链接且未以 `/` 开头时自动补 `/`；子路由保持后端相对路径语义不变。
- 权限 store 调用点为 `generateRoute(res, true)`（`src/store/modules/permission.ts` `generateRoutes()`）。
- 菜单管理约定（`.claude/skills/menu-management/SKILL.md`）：目录 `path` 必须以 `/` 开头、页面 `path` 必须是相对路径。若线上仍发现此类误配，应通过 `--action update` 修正菜单数据。
