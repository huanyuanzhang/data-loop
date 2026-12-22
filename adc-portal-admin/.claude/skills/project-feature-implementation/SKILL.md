# project-feature-implementation

## Purpose

在本项目中实现或修改功能。本 skill 包含通过扫描实际项目代码提取的代码模式，而非通用模板。

## Project Profile

- **Stack**: Vue 3 + Vite + TypeScript + Element Plus
- **State management**: Pinia (8 modules)
- **Routing**: Vue Router 5，基于后端菜单树的动态路由
- **i18n**: vue-i18n 11 (zh-CN / en)
- **Build tool**: pnpm + Vite
- **Micro frontend**: WujieVue
- **Micro frontend shape**: 本仓库只保留宿主接入代码；微应用本体在外部项目中开发，不再存在 `micro-apps/`
- **Project type**: `frontend-app`

## Project Patterns Overview

### 目录结构约定

```
src/
├── api/<domain>/<entity>/index.ts    # API 模块（每个后端 Controller 对应一个）
├── views/<domain>/<entity>/          # 页面组件
│   ├── index.vue                     # 列表页
│   └── XxxForm.vue                   # 创建/编辑表单对话框
├── components/<Name>/src/<Name>.vue  # 可复用组件
├── store/modules/<name>.ts           # Pinia 状态模块
├── router/modules/                   # 静态路由模块
├── hooks/web/                        # 组合式函数
├── locales/                          # 国际化语言包
├── config/axios/                     # Axios 实例与拦截器
├── directives/permission/            # 权限指令 (v-hasPermi/v-hasRole)
├── plugins/                          # 第三方库初始化
├── utils/                            # 纯函数工具
├── styles/                           # 全局样式/变量/主题
└── types/                            # TypeScript 类型声明
```

补充约束：

- 不要在本仓库新建 `micro-apps/` 目录
- 接入外部微应用时，只修改宿主代码和远程菜单
- 若旧文档提到仓库内子应用源码，以当前目录结构为准

### 模块边界约束

```
views  → components  (Props/Emits)
views  → api         (Promise)
views  → store       (Pinia state/actions)
views  → hooks       (Composables)
views  → router      (push/replace)
views  → utils       (纯函数)

components → store   (只读，仅 DictTag / ConfigGlobal)
components → hooks   (仅无 store 依赖的 hooks)

store → api          (Promise)
store → utils        (纯函数)

api → utils          (纯函数)
```

---

## Pattern 1: API 模块

### 文件位置

`src/api/<domain>/<entity>/index.ts`

- `<domain>`: `login` | `system` | `infra`
- `<entity>`: 实体名，如 `user`、`role`、`notice`、`config`

### 实际参考文件

- 简单 CRUD: `src/api/system/notice/index.ts`
- 标准 CRUD: `src/api/system/role/index.ts`
- 带子模块: `src/api/system/user/index.ts`（还拆出 `profile.ts`、`socialUser.ts`）
- 命名空间对象模式: `src/api/infra/demo/demo01/index.ts`

### 标准模板

```typescript
import request from '@/config/axios'

// 类型定义（内联 export interface，命名规范: <Entity>VO）
export interface XxxVO {
  id: number | undefined
  name: string
  // ... 业务字段
  status: number
  createTime: Date
}

// 分页查询
export const getXxxPage = (params: PageParam) => {
  return request.get({ url: '/<domain>/<entity>/page', params })
}

// 查询详情
export const getXxx = (id: number) => {
  return request.get({ url: '/<domain>/<entity>/get?id=' + id })
}

// 新增
export const createXxx = (data: XxxVO) => {
  return request.post({ url: '/<domain>/<entity>/create', data })
}

// 修改
export const updateXxx = (data: XxxVO) => {
  return request.put({ url: '/<domain>/<entity>/update', data })
}

// 删除（单个）
export const deleteXxx = (id: number) => {
  return request.delete({ url: '/<domain>/<entity>/delete?id=' + id })
}

// 批量删除
export const deleteXxxList = (ids: number[]) => {
  return request.delete({ url: '/<domain>/<entity>/delete-list', params: { ids: ids.join(',') } })
}

// Excel 导出（可选）
export const exportXxx = (params: any) => {
  return request.download({ url: '/<domain>/<entity>/export-excel', params })
}

// 精简列表（用于下拉选择，可选）
export const getSimpleXxxList = async (): Promise<XxxVO[]> => {
  return await request.get({ url: '/<domain>/<entity>/simple-list' })
}
```

### 关键规则

1. **Import**: 始终 `import request from '@/config/axios'` — 认证 Token 由 service.ts 拦截器自动注入，无需手动处理
2. **URL 模式**: `/{domain}/{entity}/{action}` — 如 `/system/notice/page`、`/infra/config/create`
3. **GET 单 ID 参数**: 使用字符串拼接 `'?id=' + id`（不要用模板字符串）
4. **GET 多参数**: 使用 `params` 对象
5. **批量删除**: 使用 `params: { ids: ids.join(',') }` — 将数组转为逗号分隔字符串
6. **类型**: 内联 `export interface XxxVO`，不单独建 types.ts（除非像 login 那样多个类型）
7. **PageParam**: 全局类型，定义在 `types/global.d.ts`，包含 `pageNo?: number` 和 `pageSize?: number`
8. **PageResult<T>**: 全局类型，包含 `list: T` 和 `total: number`
9. **request 方法**: `get()`, `post()`, `put()`, `delete()`, `download()` (blob), `upload()` (multipart), `postOriginal()` (返回完整 AxiosResponse)
10. **不要写 dead code**: 只创建后端实际支持的 API 函数，不需要为每个实体都创建 `exportXxx`

---

## Pattern 2: CRUD 列表页

### 文件位置

`src/views/<domain>/<entity>/index.vue`

### 实际参考文件

- 最简单: `src/views/system/notice/index.vue`（2 个搜索字段 + 表格 + 批量删除）
- 标准: `src/views/system/role/index.vue`（含导出 + 多个对话框）
- 复杂: `src/views/system/user/index.vue`（左侧树 + 内联状态切换 + 下拉菜单）

### 标准模板

```vue
<template>
  <DataTablePage title="XX 管理" description="一句话说明这个页面能做什么。">
    <!-- 表格相关操作：表格右上方，右对齐 -->
    <template #toolbar>
      <div class="table-actions">
        <el-button
          type="primary"
          plain
          @click="openForm('create')"
          v-hasPermi="['<domain>:<entity>:create']"
        >
          <Icon icon="ep:plus" class="mr-5px" /> 新增
        </el-button>
        <el-button
          type="danger"
          plain
          :disabled="checkedIds.length === 0"
          @click="handleDeleteBatch"
          v-hasPermi="['<domain>:<entity>:delete']"
        >
          <Icon icon="ep:delete" class="mr-5px" /> 批量删除
        </el-button>
      </div>
    </template>
    <!-- 筛选：栅格与操作行定位由 DataTablePage 提供 -->
    <template #filter>
      <el-form :model="queryParams" ref="queryFormRef" :inline="true" label-width="68px">
        <el-form-item label="名称" prop="name">
          <el-input
            v-model="queryParams.name"
            placeholder="请输入名称"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-select v-model="queryParams.status" placeholder="请选择状态" clearable>
            <el-option
              v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
              :key="dict.value"
              :label="dict.label"
              :value="dict.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button @click="resetQuery">重置</el-button>
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" /> 搜索
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #default="{ tableHeight }">
      <el-table
        :height="tableHeight"
        v-loading="loading"
        :data="list"
        border
        @selection-change="handleRowCheckboxChange"
      >
        <el-table-column type="selection" width="55" />
        <el-table-column label="编号" align="center" prop="id" />
        <el-table-column label="名称" align="center" prop="name" />
        <el-table-column label="状态" align="center" prop="status">
          <template #default="scope">
            <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="scope.row.status" />
          </template>
        </el-table-column>
        <el-table-column
          label="创建时间"
          align="center"
          prop="createTime"
          width="180"
          :formatter="dateFormatter"
        />
        <el-table-column label="操作" align="center">
          <template #default="scope">
            <el-button
              link
              type="primary"
              @click="openForm('update', scope.row.id)"
              v-hasPermi="['<domain>:<entity>:update']"
            >
              编辑
            </el-button>
            <el-button
              link
              type="danger"
              @click="handleDelete(scope.row.id)"
              v-hasPermi="['<domain>:<entity>:delete']"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 表单弹窗 -->
  <XxxForm ref="formRef" @success="getList" />
</template>

<script lang="ts" setup>
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import { dateFormatter } from '@/utils/formatTime'
import * as XxxApi from '@/api/<domain>/<entity>'
import DataTablePage from '@/components/DataTablePage/index.vue'
import XxxForm from './XxxForm.vue'

defineOptions({ name: 'SystemXxx' })

const message = useMessage()
const { t } = useI18n()

const loading = ref(true)
const total = ref(0)
const list = ref([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: '',
  status: undefined
})
const queryFormRef = ref()

/** 查询列表 */
const getList = async () => {
  loading.value = true
  try {
    const data = await XxxApi.getXxxPage(queryParams)
    list.value = data.list
    total.value = data.total
  } finally {
    loading.value = false
  }
}

/** 搜索 */
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  handleQuery()
}

/** 打开表单弹窗 */
const formRef = ref()
const openForm = (type: string, id?: number) => {
  formRef.value.open(type, id)
}

/** 删除 */
const handleDelete = async (id: number) => {
  try {
    await message.delConfirm()
    await XxxApi.deleteXxx(id)
    message.success(t('common.delSuccess'))
    await getList()
  } catch {}
}

/** 批量删除 */
const checkedIds = ref<number[]>([])
const handleRowCheckboxChange = (rows: XxxApi.XxxVO[]) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm()
    await XxxApi.deleteXxxList(checkedIds.value)
    checkedIds.value = []
    message.success(t('common.delSuccess'))
    await getList()
  } catch {}
}

onMounted(() => {
  getList()
})
</script>
```

### 关键规则

> 列表页的筛选栅格、按钮归属与表格细节以 `.agents/skills/portal-table/SKILL.md` 为准，本节只列生成页面时的最小步骤。

1. **Template 结构**: 一个 `DataTablePage` — `#filter` 放搜索表单，`#toolbar` 放表格操作（`<div class="table-actions">`），`#default` 放表格，`#pagination` 放分页。不再用两个 `ContentWrap` 手拼。
2. **搜索表单**: `<el-form :inline="true" label-width="68px">`；栅格（默认 4 列 / ≥1920px 5 列 / ≤1280px 3 列 / ≤1024px 2 列）、控件撑满和日期范围占两列都由 `DataTablePage` 提供，不要再写内联 flex 或 `-mb-15px`。
3. **输入框宽度**: 不再写 `class="!w-240px"` 固定宽度（会被公共栅格覆盖）；需要额外宽度的字段用 `grid-column: span 2`。
4. **搜索触发**: 文本输入框绑定 `@keyup.enter="handleQuery"`。
5. **筛选按钮**: 只放 `<el-form-item class="portal-filter-actions">` 内的「重置（默认按钮）+ 搜索（`type="primary"`）」，搜索加 `<Icon icon="ep:search" class="mr-5px" />`。
6. **新增按钮**: 放 `#toolbar .table-actions`，`type="primary"` + `<Icon icon="ep:plus" class="mr-5px" />` + `v-hasPermi`。
7. **批量删除**: 同样放 `#toolbar .table-actions`，`type="danger" plain` + `:disabled="checkedIds.length === 0"` + `<Icon icon="ep:delete" class="mr-5px" />`。
8. **表格操作列**: `link` 类型的 el-button，编辑用 `type="primary"`，删除用 `type="danger"`
9. **分页组件**: `<Pagination>` 使用 `v-model:page` + `v-model:limit`，监听 `@pagination="getList"`
10. **API 导入**: 使用命名空间导入 `import * as XxxApi from '@/api/...'`
11. **queryParams**: 使用 `reactive()` 而非 `ref()`，初始值包含 `pageNo: 1, pageSize: 10`
12. **handleQuery**: 必须重置 `queryParams.pageNo = 1`
13. **删除确认**: 使用 `await message.delConfirm()`（带 try/catch 包裹，catch 为空）
14. **defineOptions**: 设置 `{ name: 'SystemXxx' }` 用于 Vue DevTools 调试
15. **Status 初始值**: 搜索参数中 status 为 `undefined`（表示不筛选），表单中默认 `CommonStatusEnum.ENABLE`

### 常见变体

- **导出按钮**: 在批量删除按钮后添加 `<el-button @click="handleExport" v-hasPermi>导出</el-button>`，调用 `XxxApi.exportXxx(params)` + `download.excel(data, 'filename.xls')`
- **左侧树**: 在搜索区域外包一层 `<el-row :gutter="20">`，左侧 `<el-col :span="4">` 放树组件，右侧 `<el-col :span="20">` 放现有内容
- **日期范围搜索**: 使用 `<el-date-picker type="datetimerange" value-format="YYYY-MM-DD HH:mm:ss" />`
- **内联状态切换**: 在表格列中用 `<el-switch>` 代替 `<dict-tag>`，监听 `@change`

---

## Pattern 3: 表单对话框

### 文件位置

`src/views/<domain>/<entity>/XxxForm.vue`

### 实际参考文件

- 简单: `src/views/system/notice/NoticeForm.vue`
- 标准: `src/views/system/post/PostForm.vue`
- 复杂（多列 + 异步数据）: `src/views/system/user/UserForm.vue`

### 标准模板

```vue
<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="80px"
    >
      <el-form-item label="名称" prop="name">
        <el-input v-model="formData.name" placeholder="请输入名称" />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-select v-model="formData.status" clearable placeholder="请选择状态">
          <el-option
            v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
            :key="parseInt(dict.value as any)"
            :label="dict.label"
            :value="parseInt(dict.value as any)"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script lang="ts" setup>
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import { CommonStatusEnum } from '@/utils/constants'
import * as XxxApi from '@/api/<domain>/<entity>'

defineOptions({ name: 'SystemXxxForm' })

const { t } = useI18n()
const message = useMessage()

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref('') // 'create' | 'update'
const formData = ref({
  id: undefined,
  name: '',
  status: CommonStatusEnum.ENABLE
})
const formRules = reactive({
  name: [{ required: true, message: '名称不能为空', trigger: 'blur' }],
  status: [{ required: true, message: '状态不能为空', trigger: 'change' }]
})
const formRef = ref()

/** 打开弹窗 — 由父组件通过 ref 调用 */
const open = async (type: string, id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  resetForm()
  if (id) {
    formLoading.value = true
    try {
      formData.value = await XxxApi.getXxx(id)
    } finally {
      formLoading.value = false
    }
  }
}
defineExpose({ open })

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  if (!formRef) return
  const valid = await formRef.value.validate()
  if (!valid) return
  formLoading.value = true
  try {
    const data = formData.value as unknown as XxxApi.XxxVO
    if (formType.value === 'create') {
      await XxxApi.createXxx(data)
      message.success(t('common.createSuccess'))
    } else {
      await XxxApi.updateXxx(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}

/** 重置表单 */
const resetForm = () => {
  formData.value = {
    id: undefined,
    name: '',
    status: CommonStatusEnum.ENABLE
  }
  formRef.value?.resetFields()
}
</script>
```

### 关键规则

1. **Dialog 组件**: 使用项目封装的 `<Dialog>`（来自 `src/components/Dialog/`），非 Element Plus 原生 `<el-dialog>`
2. **Dialog 特性**: 自动支持 `destroy-on-close`、`draggable`、`lock-scroll`、全屏切换
3. **open 方法**: 通过 `defineExpose({ open })` 暴露给父组件，由父组件 `ref.open(type, id)` 调用
4. **成功回调**: 通过 `emit('success')` 通知父组件刷新列表
5. **formType**: 使用字符串 `'create'` / `'update'` 区分模式
6. **formLoading**: 双重作用 — 1) 编辑时加载数据，2) 提交时禁用按钮
7. **表单重置**: `resetForm()` 必须在 `open()` 中先调用，再设置编辑数据
8. **字典选项**: `el-option` 中使用 `parseInt(dict.value as any)` 处理整数类型字典值
9. **Dialog 宽度**: 默认 `40%`，复杂表单可通过 `width="800"` 覆盖
10. **Status 默认值**: 使用 `CommonStatusEnum.ENABLE`（来自 `@/utils/constants`）

---

## Pattern 4: 路由注册

### 核心机制

本项目**不需要手动为每个页面添加路由**。路由由后端菜单树驱动：

1. 后端 API `GET /system/auth/get-permission-info` 返回用户菜单树
2. `src/store/modules/permission.ts` 的 `generateRoutes()` 将菜单转为 vue-router 路由
3. `src/utils/routerHelper.ts` 使用 `import.meta.glob('../views/**/*.{vue,tsx}')` 解析组件
4. `src/permission.ts` 的路由守卫中调用 `router.addRoute()` 动态注入

### 需要手动添加路由的场景

以下情况需要手动添加路由到 `src/router/modules/remaining.ts`：

- **不受权限控制的页面**: 如首页、登录、错误页、个人中心
- **详情页（隐藏路由）**: 如 `/dict/type/data/:dictType` — 不在菜单中显示但可导航
- **微前端宿主承载路由**: 外部微应用的隐藏 catch-all，如 `/:subPath(.*)* -> MicroAppHost`

### 路由模块结构

```typescript
// src/router/modules/remaining.ts
const remainingRouter: AppRouteRecordRaw[] = [
  {
    path: '/redirect',
    component: Layout,
    name: 'RedirectRoot',
    children: [{ path: '/redirect/:path(.*)', name: 'Redirect', component: () => import('...') }],
    meta: { hidden: true, noTagsView: true }
  },
  // ... 更多静态路由
]
```

### 路由 Meta 关键字段

| 字段 | 用途 |
|---|---|
| `hidden: true` | 不在侧边栏显示 |
| `noTagsView: true` | 不在标签页中显示 |
| `alwaysShow: true` | 目录即使只有一个子路由也显示 |
| `noCache: true` | 页面不缓存 |
| `canTo: true` | 隐藏路由仍可导航 |
| `followAuth` | 跟随其他路由的权限 |

补充规则：

- 远程菜单组件如果是 `micro/MicroAppHost?appKey=...`，宿主会在 `src/utils/routerHelper.ts` 中强制覆盖为 `meta.noCache = true`
- 因此外部微应用页面不要依赖后端菜单的 `keepAlive=true`；标签页只保留访问记录，不保留页面实例

### 权限指令

在模板中使用:
- `v-hasPermi="['system:user:create']"` — 按钮级权限控制
- `v-hasRole="['admin']"` — 角色级权限控制

### 外部微应用接入模式

如果任务是“接入其他子项目/子应用/微应用”，按下面的宿主模式实现，不要在本仓库创建子应用页面源码：

1. 在 `src/micro-apps.ts` 注册子应用配置：
   - `name`
   - `path`
   - `basePath`
   - `type: 'micro'`
   - `url`
   - `alive/exec`
   - 默认 `alive: false`，除非你能证明开启保活不会造成旧上下文、串页或状态污染
2. 在 `src/router/modules/remaining.ts` 添加或更新隐藏 catch-all 路由，让深链继续落到宿主承载组件
3. 复用 `src/views/micro/MicroAppHost.vue` 和 `src/views/micro/WujieView.vue`，不要为外部微应用创建本地 `src/views/<app>/...` 页面实现
4. 如需菜单接入，远程菜单页面项必须使用：
   - `component=micro/MicroAppHost?appKey=<appKey>`
   - `path=<真实业务相对路径>`
   - `componentName=<全局唯一名称>`
   - 即使菜单模型上传了 `keepAlive=true`，宿主仍会强制该页面 `noCache`
5. 如需菜单落库，联动 `menu-management` skill 创建目录、页面菜单和按钮权限
6. 如需权限/菜单上下文，沿用 `src/store/modules/permission.ts` 的子应用菜单裁剪逻辑，不要新增第二套菜单源

判断标准：

- “创建页面”如果是宿主页面，按 `src/views/**` 常规模式实现
- “接入子项目”如果是外部微应用，只做宿主承载、路由、菜单和文档，不写子项目业务页面代码

---

## Pattern 5: 组件使用规范

### 全局注册（无需导入）

只有 `Icon` 组件是全局注册的（`src/components/index.ts`）:
```html
<Icon icon="ep:search" class="mr-5px" />
<Icon icon="ep:plus" class="mr-5px" />
<Icon icon="ep:refresh" class="mr-5px" />
<Icon icon="ep:delete" class="mr-5px" />
```

### 本地导入（每个页面都需要）

| 组件 | 导入路径 | 用途 |
|---|---|---|
| `ContentWrap` | 自动可用（auto-import） | 页面内容卡片包装 |
| `Pagination` | `@/components/Pagination` | 分页组件 |
| `Dialog` | `@/components/Dialog` | 表单对话框 |
| `DictTag` | `@/components/DictTag` | 表格中字典值渲染 |
| `Editor` | `@/components/Editor` | 富文本编辑器 |

### 全局 Composable（无需导入）

- `useMessage()` — 消息提示、确认弹窗
  ```typescript
  const message = useMessage()
  message.success('成功')
  message.error('失败')
  message.delConfirm()    // 删除确认
  message.confirm('xxx')  // 自定义确认
  message.exportConfirm() // 导出确认
  ```
- `useI18n()` — 国际化
  ```typescript
  const { t } = useI18n()
  t('common.createSuccess')  // → '新增成功'
  t('action.create')         // → '新增'
  t('action.update')         // → '修改'
  ```

### 工具函数

| 函数 | 导入路径 | 用途 |
|---|---|---|
| `getIntDictOptions(DICT_TYPE.XXX)` | `@/utils/dict` | 获取整数类型字典选项 |
| `getStrDictOptions(DICT_TYPE.XXX)` | `@/utils/dict` | 获取字符串类型字典选项 |
| `dateFormatter` | `@/utils/formatTime` | 表格列日期格式化 |
| `download.excel(data, name)` | `@/utils/download` | Excel 文件下载 |
| `DICT_TYPE` | `@/utils/dict` | 字典类型常量 |
| `CommonStatusEnum` | `@/utils/constants` | 通用状态枚举 |

---

## Steps

1. 创建或更新 `docs/90-tasks/<task-name>/plan.md` 和 `process.md`（从 `docs/90-tasks/_template/` 复制），并在 `docs/90-tasks/index.md` 中添加/更新行
2. 读取 `docs/INDEX.md`、`docs/00-overview/project-summary.md` 和目标 feature 文档
3. **按本 skill 中记录的实际项目模式实现代码**，不要引入新模式
4. 如果任务涉及外部微应用接入，优先检查 `src/micro-apps.ts`、`src/router/modules/remaining.ts`、`src/views/micro/MicroAppHost.vue`、`src/store/modules/permission.ts`
5. 如果改动涉及 API 层，加载 `project-api-change` 并同步 Apifox 契约
6. 如果改动涉及异步任务/队列/MQ，加载 `project-async-integration`
7. 在 `docs/90-tasks/<task-name>/process.md` 中记录关键决策和验证结果
8. 运行合适的构建命令验证编译；如果只是宿主接入外部微应用，至少验证宿主构建
9. 更新 `docs/features/` 中的 feature 文档，同步 `source_paths` 和 `last_updated`
10. 标记任务状态

## Loaded Rules

- `documentation-rules`
- `quality-gates-rules`
- `api-contract-rules`
- `apifox-rules`

## Verification

- [ ] 新增文件落入了正确的目录（api/views/components 等）
- [ ] API 文件遵循了 `src/api/system/notice/index.ts` 的标准模式
- [ ] 列表页遵循了 `DataTablePage`（`#filter` / `#toolbar .table-actions` / `#pagination`）模式
- [ ] 表单对话框遵循了 `Dialog + el-form + defineExpose({ open })` 模式
- [ ] 没有多余的路由手动注册（后端驱动路由）
- [ ] 权限指令 `v-hasPermi` 正确设置
- [ ] 外部微应用接入没有在本仓库创建 `micro-apps/` 子项目源码
- [ ] 外部微应用菜单使用 `micro/MicroAppHost?appKey=...` 协议
- [ ] `pnpm build:dev` 编译通过
- [ ] Task 文档已更新
- [ ] Feature 文档已同步
