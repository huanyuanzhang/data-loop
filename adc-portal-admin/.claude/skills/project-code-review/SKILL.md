# project-code-review

## Purpose

基于本项目的实际架构、模块边界、代码模式，评审代码变更。

## Review Focus

1. 变更是否落入了正确的模块/目录
2. 是否按项目已有模式实现（API 模式、CRUD 页面模式、表单对话框模式）
3. 是否引入了不必要的新模式/依赖
4. API 契约、数据库、异步、存储变更是否加载了对应的 project skill
5. 验证和测试是否匹配项目的实际工具链
6. `docs/features/` 和 `docs/INDEX.md` 是否在行为变更时同步更新
7. `docs/90-tasks/<task-name>/plan.md`、`process.md`、`docs/90-tasks/index.md` 是否正确维护

## Project Structure Anchors

### Source Paths

```
src/
├── api/                     # 网络请求层 — API 函数
│   ├── login/               # 认证 API
│   ├── system/              # 系统管理域 API（user/role/dept/menu/notice/tenant 等）
│   └── infra/               # 基础设施域 API（config/file/job/redis/codegen 等）
├── views/                   # 页面层 — 路由对应的页面组件
│   ├── system/              # 系统管理页面
│   ├── infra/               # 基础设施页面
│   ├── Error/               # 错误页面 (403/404/500)
│   ├── Home/                # 首页
│   ├── Login/               # 登录
│   ├── Profile/             # 个人中心
│   ├── Redirect/            # 重定向
│   └── micro/               # 微前端页面
├── components/              # 组件层 — 48 个可复用组件
│   ├── ContentWrap/         # 内容卡片包装
│   ├── Dialog/              # 对话框包装
│   ├── Pagination/          # 分页
│   ├── DictTag/             # 字典标签
│   ├── Table/               # 表格封装（schema 驱动）
│   ├── Form/                # 表单封装（schema 驱动）
│   ├── Search/              # 搜索表单封装
│   ├── Editor/              # 富文本编辑器
│   └── ...
├── store/modules/           # Pinia 状态模块（8 个）
├── router/                  # 路由
│   ├── index.ts             # 路由实例 + resetRouter + setupRouter
│   └── modules/remaining.ts # 静态路由
├── hooks/                   # 组合式函数
│   ├── web/                 # useTable, useForm, useDesign, useCache 等
│   └── event/               # 事件 hooks
├── locales/                 # 国际化 (zh-CN, en)
├── config/axios/            # Axios 实例 + 拦截器
├── directives/              # 权限指令 (v-hasPermi, v-hasRole)
├── plugins/                 # 第三方库初始化
├── utils/                   # 纯函数工具 (dict, formatTime, download 等)
├── styles/                  # 全局样式/变量/主题
└── types/                   # TypeScript 类型声明
```

### Module Boundaries

评审时必须检查是否违反模块边界（详见 `docs/01-architecture/module-boundaries.md`）：

```
✅ views  → api, components, store, hooks, router, utils
✅ components → store (仅只读), hooks (无 store 依赖)
✅ store → api, utils
✅ api → utils
❌ api → UI components, store, router
❌ components → router, api (业务逻辑)
❌ utils → Vue API, store, router
```

### Verify Command

```
pnpm build:dev
```

### Test Command

本项目暂无自动化测试。

## Code Pattern Consistency Checks

### API 模块检查

- [ ] API 文件路径: `src/api/<domain>/<entity>/index.ts` 格式
- [ ] 导入: `import request from '@/config/axios'`
- [ ] 类型: 内联 `export interface XxxVO`，命名 `<Entity>VO`
- [ ] 分页: `getXxxPage(params: PageParam)` 使用 `params` 对象
- [ ] 单 ID: `getXxx(id: number)` 使用 `'?id=' + id` 字符串拼接
- [ ] 批量删除: `deleteXxxList(ids: number[])` 使用 `params: { ids: ids.join(',') }`
- [ ] 导出: `exportXxx` 使用 `request.download()`
- [ ] 认证: 无手动 Token 处理（拦截器自动完成）
- [ ] 无业务逻辑: API 文件只做请求转发，不写判断逻辑

### CRUD 页面检查

- [ ] 页面文件: `src/views/<domain>/<entity>/index.vue`
- [ ] 搜索区域: 单个 `DataTablePage` 的 `#filter` + `<el-form :inline="true">`（栅格由组件提供）
- [ ] 输入框: 不写固定宽度；`@keyup.enter="handleQuery"`
- [ ] 筛选按钮: `<el-form-item class="portal-filter-actions">` 内放「重置（默认）+ 搜索（primary）」
- [ ] 表格操作: `#toolbar` 的 `<div class="table-actions">`，不要放页面右上角
- [ ] 表格区域: `#default` + `<el-table border :height="tableHeight">` + `#pagination` 的 `<Pagination>`
- [ ] 分页: `v-model:page` + `v-model:limit` + `@pagination="getList"`
- [ ] API 导入: `import * as XxxApi from '@/api/...'`（命名空间导入）
- [ ] queryParams: `reactive({ pageNo: 1, pageSize: 10, ... })`
- [ ] 删除确认: `await message.delConfirm()` 包裹在 try/catch 中
- [ ] 表单弹窗: `ref="formRef"` + `@success="getList"` + `formRef.value.open(type, id)`
- [ ] 权限指令: `v-hasPermi="['<domain>:<entity>:<action>']"` 在按钮上
- [ ] 组件命名: `defineOptions({ name: 'SystemXxx' })` / `'SystemXxxForm'`

### 表单对话框检查

- [ ] 对话框组件: `src/views/<domain>/<entity>/XxxForm.vue`
- [ ] 包装: `<Dialog v-model="dialogVisible" :title="dialogTitle">`（非原生 el-dialog）
- [ ] 表单: `<el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules">`
- [ ] 暴露方法: `defineExpose({ open })` — 父组件通过 ref 调用
- [ ] 成功回调: `emit('success')` — 通知父组件刷新列表
- [ ] 模式区分: `formType.value === 'create'` / `'update'`
- [ ] 加载状态: `formLoading` 用于编辑数据加载和提交按钮禁用
- [ ] 表单重置: `resetForm()` 在 open 中先调用，清空所有字段

### 路由检查

- [ ] 新增页面: 确定是否需要手动添加路由（大多数 CRUD 页面由后端动态路由覆盖，无需手动添加）
- [ ] 静态路由: 如需添加，在 `src/router/modules/remaining.ts` 中
- [ ] 权限: 使用 `v-hasPermi` 指令而非路由级权限

### 类型/Schema 检查

- [ ] 新增类型: 在对应 API 文件中内联，或放入 `src/types/`
- [ ] 全局类型: `PageParam`, `PageResult<T>` 已存在，不要重复定义
- [ ] 字典类型: 使用 `DICT_TYPE` 常量

## Loaded Rules

- `documentation-rules`
- `quality-gates-rules`
- `api-contract-rules`
- `apifox-rules`

## Verification

- [ ] 评审发现基于实际项目结构，非通用模板
- [ ] 缺少的 task folder/plan/process/task index 更新被标记为问题
- [ ] 契约/数据库/异步/存储问题被标记为 blocker
- [ ] 缺少的文档更新被标记为问题（非可选后续）
- [ ] 引入了新模式的项目被标记并要求说明理由
- [ ] 模块边界违规被标记为 blocker
- [ ] `pnpm build:dev` 编译通过