# 嵌入「数采产能」Quick BI 看板到菜单

## Context（背景）

用户提供了一个阿里云 Quick BI 看板链接，需要把它嵌入门户主应用菜单「数据看板 → 数采产能（新增）」：

```
https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=8b067c52-6b4b-4122-8583-3c9d3861fa4a&accessTicket=5bf3dda7-6fb8-49d0-b13a-50a345e9f4bd&dd_orientation=auto
```

「数据看板」目录下已有同类 Quick BI 看板（Clip、Tag、切片）。经与用户确认，采用**与 Clip/Tag 完全一致的「本地 IFrame 页面」模式**，菜单**仅在测试环境**创建。该模式改动最小、视觉与同目录看板一致，无需改动路由、环境变量或微应用注册表。

## 现状与复用依据

- 菜单为**云端动态下发**，不在 `remaining.ts` 写静态路由（见 [dataset-menu-test-config.md](file:///Users/deepway/workshop/gitcode/adc-portal-admin/docs/dataset-menu-test-config.md)）。
- 前端通过 [routerHelper.ts](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/utils/routerHelper.ts) 的 `import.meta.glob('../views/**/*.{vue,tsx}')` 把菜单 `component` 字段精确映射到本地 vue 文件，新增文件会被自动收录，**无需改路由**。
- 现有先例 [index.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/mining/dashboard/index.vue)（Clip）、[tag.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/mining/dashboard/tag.vue)（Tag）：模板仅 `<IFrame :src="dashboardUrl" />`，URL 硬编码。
- 公共 [IFrame.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/components/IFrame/src/IFrame.vue) 已处理 loading、全屏、高度（`calc(100vh - 顶栏 - 页签 - 2*内容padding - 2px)`），**无需任何样式改动**，与 Clip/Tag 渲染一致。
- 菜单通过 [menu-cli.ts](file:///Users/deepway/workshop/gitcode/adc-portal-admin/.claude/skills/menu-management/menu-cli.ts) 调后端 API 创建，默认测试网关 `https://adc-gw-test.deepway-inc.com/admin-api`。

## 实施步骤

### 1. 新增本地看板页面（唯一代码改动）

新建 `src/views/data/mining/dashboard/collection-capacity.vue`，完全仿照 `tag.vue`：

```vue
<template>
  <IFrame :src="dashboardUrl" />
</template>

<script setup lang="ts">
import { IFrame } from '@/components/IFrame'

defineOptions({ name: 'DataCollectionCapacity' })

const dashboardUrl =
  'https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=8b067c52-6b4b-4122-8583-3c9d3861fa4a&accessTicket=5bf3dda7-6fb8-49d0-b13a-50a345e9f4bd&dd_orientation=auto'
</script>
```

- 组件名 `DataCollectionCapacity` 全局唯一（与现有 `ClipAssetAnalysis`/`TagAnalysis` 不冲突）。
- 不加 `ContentWrap`、不写额外样式，沿用 IFrame 公共高度与 AppView 默认内容留白。

### 2. 测试环境创建云端菜单（menu CLI）

先查询菜单树，定位「数据看板」目录 ID 及现有子菜单排序：

```bash
npx tsx .claude/skills/menu-management/menu-cli.ts --action list
```

再创建子菜单（`<数据看板ID>`、`<sort>` 用上一步结果替换，sort 取现有子菜单最大值 +1，排在 Tag 之后）：

```bash
npx tsx .claude/skills/menu-management/menu-cli.ts --action create \
  --type menu --name "数采产能" --path "collection-capacity" \
  --parentId <数据看板ID> \
  --component "data/mining/dashboard/collection-capacity" \
  --componentName "DataCollectionCapacity" \
  --sort <sort> --status 0 --visible true --alwaysShow true --keepAlive false
```

字段口径（对齐 dataset-menu-test-config.md）：
- `path` 相对路径 `collection-capacity` → 最终路由 `/data-dashboard/collection-capacity`。
- `component` 指向本地组件 `data/mining/dashboard/collection-capacity`（非 MicroAppHost）。
- `permission` 留空（只读看板，文档建议）；如需访问控制后续可加 `data:collection-capacity:query`。
- `keepAlive=false`（不缓存）、`visible=true`、`alwaysShow=true`、`status=0`（开启）。
- Token：CLI 自动打开 Playwright 有头浏览器，由用户手动登录超管后提取；或 `--token` 直传。
- 创建后 `--action get --id <新菜单ID>` 回读确认 `component`/`componentName` 正确。

### 3. 角色授权与刷新缓存

- 在「系统管理 → 角色管理」给需要访问的角色勾选「数采产能」菜单（超管通常自动可见；CLI 不含角色分配，此步在管理界面手动完成）。
- 退出并重新登录，让前端重新拉取角色路由缓存。

## 关键文件

| 操作 | 文件 |
| --- | --- |
| 新增 | `src/views/data/mining/dashboard/collection-capacity.vue` |
| 复用（不改） | `src/components/IFrame/src/IFrame.vue`、`src/utils/routerHelper.ts`、`src/layout/components/AppView.vue` |
| 工具（不改） | `.claude/skills/menu-management/menu-cli.ts` |
| 云端数据 | 测试环境菜单表新增 1 条记录（非代码） |

## 验证

1. 重新登录后，左侧「数据看板」下出现「数采产能」，点击跳转 `/data-dashboard/collection-capacity`。
2. 浏览器观察：Quick BI 看板正常渲染、loading 消失、iframe 高度撑满内容区（与 Clip/Tag 一致）、菜单高亮正确、页签切走再返回正常。
3. 源码检查：`pnpm check:ui`（本次仅新增一个 IFrame 页，无固定色/数字字号类，预期无新增违规）。
4. 如实区分：源码检查 / 真实浏览器观察 / 菜单 API 调用结果；未执行项注明。

## 风险与注意事项

- **accessTicket 时效**：Quick BI token3rd 链接的 `accessTicket` 可能过期。本方案与 Clip/Tag 一致将 URL 写死在代码，换链接需改代码发版。若看板打不开（ticket 失效），需用户更新 URL 后重新发版；如希望免发版换链接，可改用 MicroAppHost + 菜单 `entryUrl` 模式（本次未选）。
- **环境范围**：仅测试环境。生产菜单需另行用生产网关 + 超管凭证创建，并确认该链接在生产可访问，本次不覆盖。
- **角色授权**为管理界面手动步骤，CLI 不处理。
- 不修改后端业务配置、不提交业务数据；iframe 内部页面不属主应用样式范围。
