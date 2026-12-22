# 数据集 - 新建数据集 组件/模块文档

> 涉及文件清单（标 ✏️ 为本次需修改，🆕 为新增）

## 1. 文件清单

### Composables
- ✏️ [useDatasetCreate.ts](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/composables/useDatasetCreate.ts) — 扩展：来源选择 + 挖掘任务状态 + datasetNo 联动
- 🆕 `composables/useMiningTaskList.ts` — 拉取「可建数据集」的挖掘任务列表

### Components - 视图层
- ✏️ [DatasetCreateView.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateView.vue) — 容器：stepper 改为自定义 + 接入新 props
- ✏️ [DatasetCreateStepSource.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepSource.vue) — 3 选 1 来源卡片 + 双模式子配置
- ✏️ [DatasetCreateStepBasic.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepBasic.vue) — 样式细节对齐
- ✏️ [DatasetCreateStepValidate.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepValidate.vue) — 表格 6 列 + KPI 卡

### Components - 通用
- 🆕 `components/DatasetAlert.vue` — 4 种类型 alert 封装（info / warn / ok / error）
- 🆕 `components/DatasetStepper.vue` — 自定义步骤条（3 态：cur/done/pending）

## 2. 组件契约

### 2.1 `DatasetCreateView.vue`（容器）

```ts
// Props in
{
  currentStep: 1 | 2 | 3
  submitting: boolean
  source: 'MINING' | 'MANUAL'           // 新增
  miningTaskOptions: MiningTask[]       // 新增
  miningLoading: boolean                // 新增
  form: CreateBasicForm
  rules: FormRules
  formRef: FormInstance | undefined
  datasetNo: string
  datasetNoLoading: boolean
  creator: string
  clips: ClipVO[]
  validClips: ClipVO[]
  invalidClips: ClipVO[]
  clipNoText: string
  isClipValid: (clip: ClipVO) => boolean
  usageOptions: Array<{ label: string; value: DatasetUsageType }>
  dataTypeOptions: Array<{ label: string; value: string }>
}

// Events out
{
  cancel: []
  prev: []
  next: []
  'back-to-search': []
  'select-source': [source: 'MINING' | 'MANUAL']    // 新增
  'select-mining-task': [id: number, hitCount: number]  // 新增
}
```

### 2.2 `DatasetCreateStepSource.vue`

```ts
// Props in
{
  source: 'MINING' | 'MANUAL'                        // 新增（受控）
  clips: ClipVO[]
  clipNoText: string
  miningTaskOptions: Array<{ id: number; no: string; name: string }>  // 新增
  miningSelectedId: number | null                    // 新增
  miningHitCount: number | null                      // 新增
  miningLoading: boolean                             // 新增
}

// Events out
{
  'select-source': [source: 'MINING' | 'MANUAL']    // 新增
  'select-mining-task': [id: number]                 // 新增
  'back-to-search': []
}
```

### 2.3 `DatasetCreateStepBasic.vue`（基本不变，样式微调）

```ts
// Props in
{
  form: CreateBasicForm
  rules: FormRules
  formRef: FormInstance | undefined
  datasetNo: string
  datasetNoLoading: boolean
  creator: string
  usageOptions: Array<{ label: string; value: DatasetUsageType }>
  dataTypeOptions: Array<{ label: string; value: string }>
}
```

### 2.4 `DatasetCreateStepValidate.vue`

```ts
// Props in
{
  clips: ClipVO[]
  validClips: ClipVO[]
  invalidClips: ClipVO[]
  isClipValid: (clip: ClipVO) => boolean
}
```

**模板变更点**：
- 顶部 3 张 KPI 卡片：替换原 `<div class="validation-summary">` 为 `<DatasetKpiCard>` 或自定义 class
- 表格 6 列：移除「车辆 ID / 处理状态」，新增「真值标注 / 标注项目」

### 2.5 `DatasetStepper.vue`（新增通用组件）

```ts
// Props in
{
  steps: Array<{ title: string }>   // 长度 = 3
  current: number                    // 0-based index
}

// Events out: 无（纯展示）
```

**视觉规范**（严格按设计稿）：
- 圆 24×24，border 1px
- cur：主色填充 + 白字
- done：success 浅底 + success 边 + success 字（用 ✓ 替换数字）
- pending：白底 + 灰边 + 灰字
- 连接线：flex 1 + 1px 灰底 + 左右 12px margin + 最小 40px

### 2.6 `DatasetAlert.vue`（新增通用组件）

```ts
// Props in
{
  type: 'info' | 'warn' | 'ok' | 'error' | 'success'
  showIcon?: boolean   // 默认 true
  // 透传 el-alert props
}
```

**视觉规范**（严格按设计稿）：
- padding 9px 12px
- 字号 12px / 行高 1.6
- border-radius 6px
- gap 8px (icon ↔ text)
- 4 种配色（与设计稿一致）：
  - info: `#e6f4ff` / `#0958d9` / `#91caff`
  - ok/success: `#f6ffed` / `#389e0d` / `#b7eb8f`
  - warn: `#fff7e6` / `#d46b08` / `#ffd591`
  - error: `#fff1f0` / `#cf1322` / `#ffa39e`

### 2.7 `useMiningTaskList.ts`（新增 composable）

```ts
export const useMiningTaskList = () => {
  // state
  const tasks = ref<MiningTask[]>([])
  const loading = ref(false)

  // actions
  const fetchTasks = async () => { /* ... */ }

  return { tasks, loading, fetchTasks }
}
```

> API：调用 `@/api/data/mining` 中的 `getCompletedTasks()`（如不存在则前端 mock）
> 筛选：仅展示 `status === 'COMPLETED' && !boundDatasetId`

## 3. 状态机契约（`useDatasetCreate` 增强版）

```ts
// 新增 export
{
  // state
  source: ref<'MINING' | 'MANUAL'>,        // 默认 'MINING'
  miningTaskId: ref<number | null>,
  miningHitCount: ref<number | null>,

  // actions
  selectSource: (s: 'MINING' | 'MANUAL') => void,
  selectMiningTask: (id: number) => Promise<void>,
}
```

## 4. props / events 流向图

```
                    index.vue (router shell)
                            │
                ┌───────────┼─────────────┐
                ▼           ▼             ▼
         ListView     CreateView       DetailView
                            │
            useDatasetCreate() (composable)
                            │
        ┌───────────────────┼──────────────────┐
        ▼                   ▼                  ▼
  StepSource           StepBasic         StepValidate
        │                   │                  │
        └─ props down ──────┴─ events up ──────┘
```

## 5. 样式复用策略

| 设计稿类名 | 在项目里的实现 | 复用范围 |
|---|---|---|
| `.kpi-card` | 已有，复用 | 列表页 KPI、Step 3 KPI |
| `.alert.info / .warn / .ok / .error` | 抽为 `<DatasetAlert>` 通用组件 | Step 1 圈选提示、命中提示、Step 3 校验规则、v1 提示 |
| `.src-card` | 抽为 `<DatasetSourceCard>` 或局部 | Step 1 三张卡 |
| `.steps / .step / .step-line` | 抽为 `<DatasetStepper>` | 未来其他 wizard |
| `.seg / .radio-chip` | 局部写，可考虑抽 `<DatasetSegment>` `<DatasetChip>` | Step 2 |

## 6. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| el-steps 替换为自定义 stepper 影响其他视图 | 抽成独立组件，**不**改其他页面用 el-steps |
| MINING 流程需要新接口 | 现有 API 存在则接，不存在则前端 mock + 注释 |
| ClipVO 缺少「真值标注 / 标注项目」字段 | 现有 ClipVO 若无，新增 `hasGT: boolean` / `projects: string[]` 临时字段，从其它 VO 字段推断或 mock |
| 样式与项目 EP 主题冲突 | 优先用 EP token；自定义部分用 deep selector 而非 `!important` |

## 7. 实施计划（建议时长参考）

| 阶段 | 任务 | 备注 |
|---|---|---|
| Phase 1 | T1 + T2 + T9 | 来源反转 + MINING 流程 + datasetNo 联动 |
| Phase 2 | T4 + T5 | Step 3 表格 + KPI 卡 |
| Phase 3 | T6 + T7 + T8 | stepper + seg/chip + alert 组件 |
| Phase 4 | T3 | MANUAL 重新圈选链接 |
| Phase 5 | 联调 + type-check + 视觉回归 |
