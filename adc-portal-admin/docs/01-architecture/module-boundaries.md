# Module Boundaries

## 模块总览

```
src/
├── api/          # 网络请求层 — 只与后端通信，不含 UI 逻辑
├── views/        # 页面层 — 对应路由的页面组件
├── components/   # 组件层 — 可复用 UI 组件，无业务逻辑
├── store/        # 状态管理层 — 桥接 API 与 UI
├── router/       # 路由层 — 路由配置 + 导航守卫
├── layout/       # 布局层 — 页面骨架
├── hooks/        # 组合式函数 — 可复用逻辑
├── locales/      # 国际化 — 语言包
├── config/       # 配置层 — Axios 实例、错误码
├── directives/   # 指令层 — 权限指令
├── plugins/      # 插件层 — 第三方库初始化
├── utils/        # 工具层 — 纯函数工具
├── styles/       # 样式层 — 全局样式 / 变量 / 主题
└── types/        # 类型层 — TypeScript 类型声明
```

## 各模块职责与边界规则

### `api/` — 网络请求层
- **职责**：封装所有后端 API 调用，每个模块对应一个后端 Controller
- **边界**：不引用任何 UI 组件、路由、布局代码；只返回 Promise<AxiosResponse>
- **禁止**：在 api 文件中写业务逻辑判断或 UI 状态
- **推荐落点**：新增后端接口时在此层添加对应 API 函数

### `views/` — 页面层
- **职责**：路由对应的页面级组件，组织子组件和数据流
- **边界**：可使用 api/、components/、hooks/、store/
- **禁止**：不直接创建 Axios 实例，必须通过 api/ 层调用
- **推荐落点**：新增页面时在此层按业务域建目录

### `components/` — 组件层
- **职责**：可复用 UI 组件，通过 Props + Emits 通信
- **边界**：无业务逻辑，不引用 store/、router/、api/
- **例外**：DictTag 使用 dictStore（只读字典缓存），ConfigGlobal 使用 appStore
- **推荐落点**：出现 2 次以上的 UI 模式 → 提炼为通用组件

### `store/` — 状态管理层
- **职责**：管理跨组件共享状态，桥接 API 数据和 UI 层
- **边界**：可调用 api/，可被 views/、components/、hooks/、router/ 消费
- **禁止**：不引用 Vue Router、UI 组件、布局
- **推荐落点**：跨页面/跨组件共享的状态 → 建 Pinia module

### `router/` — 路由层
- **职责**：路由配置 + 导航守卫
- **边界**：可引用 store/（权限检查），不引用 views/（除路由懒加载外）
- **禁止**：不在路由文件中写业务逻辑
- **推荐落点**：新增页面 → 在路由模块中注册

### `hooks/` — 组合式函数层
- **职责**：封装可复用的 Vue Composition API 逻辑
- **边界**：纯逻辑复用，可引用 store/、api/、utils/，不直接渲染 DOM
- **推荐落点**：跨组件共享的 Vue 响应式逻辑

### `utils/` — 工具层
- **职责**：纯函数，无 Vue 依赖
- **边界**：不引用 Vue API、store、router
- **推荐落点**：通用工具函数

## 跨模块调用约束

```
views ──→ components  (Props/Emits)
views ──→ api         (Promise)
views ──→ store       (Pinia state/actions)
views ──→ hooks       (Composables)
views ──→ router      (push/replace)
views ──→ utils       (纯函数)

components ──→ store  (只读，仅 DictTag / ConfigGlobal)
components ──→ hooks  (仅无 store 依赖的 hooks)
components ←── views  (Props down, Emits up)

store ──→ api         (Promise)
store ──→ utils       (纯函数)

api ──→ utils         (纯函数)
```

## 新增功能推荐落点

| 新增内容 | 落点 |
|---|---|
| 新后端接口 | `src/api/<domain>/<module>/index.ts` |
| 新页面 | `src/views/<domain>/<module>/index.vue` |
| 新通用 UI 组件 | `src/components/<ComponentName>/index.ts` |
| 新共享状态 | `src/store/modules/<name>.ts` |
| 新工具函数 | `src/utils/<name>.ts` |
| 新组合式函数 | `src/hooks/<type>/use<Name>.ts` |
| 新路由 | `src/router/modules/<name>.ts` |
| 新国际化翻译 | `src/locales/zh-CN.ts` + `en.ts` |