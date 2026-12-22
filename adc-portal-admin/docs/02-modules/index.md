# Module Index

## 主应用模块

| 模块 | 职责 | 关键入口 | 关联 Feature |
|---|---|---|---|
| `src/api/` | 后端 API 请求封装，48+ 模块 | `src/api/index.ts` | [[http-api-layer]] |
| `src/api/login/` | 登录/认证 API | `src/api/login/index.ts` | [[authentication]] |
| `src/api/system/` | 系统管理 CRUD API | `src/api/system/user/index.ts` | [[system-management]] |
| `src/api/infra/` | 基础设施管理 API | `src/api/infra/config/index.ts` | [[infrastructure]] |
| `src/views/Login/` | 登录页（5 种登录方式） | `src/views/Login/Login.vue` | [[authentication]] |
| `src/views/system/` | 系统管理页面（24+ 页面） | `src/views/system/user/index.vue` | [[system-management]] |
| `src/views/infra/` | 基础设施页面（17+ 页面） | `src/views/infra/job/index.vue` | [[infrastructure]] |
| `src/views/micro/` | 微前端子应用宿主页面 | `src/views/micro/WujieView.vue` | [[micro-frontend]] |
| `src/components/` | 可复用 UI 组件（50+） | `src/components/index.ts` | [[component-library]] |
| `src/layout/` | 页面布局系统（主布局/微前端布局） | `src/layout/Layout.vue` | [[layout-system]] |
| `src/store/` | Pinia 状态管理（8 模块） | `src/store/index.ts` | [[state-management]] |
| `src/store/modules/user.ts` | 用户认证状态 | — | [[authentication]] |
| `src/store/modules/permission.ts` | 动态路由 + 权限标识 | — | [[dynamic-routing-permission]] |
| `src/store/modules/app.ts` | 布局/主题/尺寸配置 | — | [[layout-system]], [[configuration]] |
| `src/store/modules/dict.ts` | 字典数据缓存 | — | [[data-dictionary]] |
| `src/store/modules/tagsView.ts` | 标签页导航状态 | — | [[layout-system]] |
| `src/store/modules/locale.ts` | 语言偏好 | — | [[i18n]] |
| `src/router/` | 路由配置 + 导航守卫 | `src/router/index.ts` | [[dynamic-routing-permission]] |
| `src/router/modules/remaining.ts` | 常驻路由（登录/404/redirect） | — | [[dynamic-routing-permission]] |
| `src/hooks/` | 组合式函数（22 个） | `src/hooks/web/` | 通用 |
| `src/locales/` | 国际化语言包（zh-CN / en） | `src/locales/zh-CN.ts` | [[i18n]] |
| `src/config/` | Axios 请求配置 | `src/config/axios/service.ts` | [[http-api-layer]] |
| `src/directives/` | 权限指令 | `src/directives/permission/hasPermi.ts` | [[dynamic-routing-permission]] |
| `src/plugins/` | 第三方库初始化（9 个插件） | `src/plugins/elementPlus/` | 通用 |
| `src/utils/` | 纯函数工具（25+ 文件） | `src/utils/index.ts` | 通用 |
| `src/styles/` | 全局样式 / 主题变量 | `src/styles/index.scss` | [[configuration]] |

## 微前端子应用

| 子应用 | 职责 | 关键入口 | 宿主页面 |
|---|---|---|---|
| `micro-apps/data-collection/` | 数据采集管理 | `micro-apps/data-collection/src/main.ts` | `src/views/micro/DataCollection.vue` |
| `micro-apps/data-management/` | 数据标注/分发/质检 | `micro-apps/data-management/src/main.ts` | `src/views/micro/DataManagement.vue` |

## 构建配置

| 文件 | 职责 |
|---|---|
| `vite.config.ts` | Vite 主构建配置 |
| `build/vite/index.ts` | Vite 构建选项（压缩、分包、EJS） |
| `tsconfig.json` | TypeScript 编译配置 |
| `uno.config.ts` | UnoCSS 原子化样式配置 |
| `eslint.config.mjs` | ESLint 代码规范 |
| `postcss.config.js` | PostCSS 配置 |
| `prettier.config.js` | 代码格式化配置 |
| `pnpm-workspace.yaml` | pnpm 工作区配置 |