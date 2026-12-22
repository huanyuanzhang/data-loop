# 数据集 - 新建数据集 开发文档

> 范围：`src/views/data/dataset/components/DatasetCreate*.vue` + `composables/useDatasetCreate.ts`
> 目标：实现 `dataset_v1.html` 第 1386-1506 行的「视图三：新建数据集页」

## 1. 任务清单

| # | 任务 | 涉及文件 | 优先级 |
|---|---|---|---|
| T1 | 修复来源选择默认状态：MINING 改为可选且默认选中 | [DatasetCreateStepSource.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepSource.vue) + [useDatasetCreate.ts](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/composables/useDatasetCreate.ts) | P0 |
| T2 | 新增 MINING 来源子配置（挖掘任务下拉 + 命中提示） | 同 T1 + 新建 `useMiningTaskList.ts` | P0 |
| T3 | Step 1 MANUAL 子配置补全「重新圈选」链接 | [DatasetCreateStepSource.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepSource.vue) | P1 |
| T4 | Step 3 表格列改造为设计稿 6 列（去车辆ID/处理状态，加真值标注/标注项目） | [DatasetCreateStepValidate.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepValidate.vue) | P0 |
| T5 | Step 3 KPI 卡片从 generic box 改为 `.kpi-card` 样式 | [DatasetCreateStepValidate.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepValidate.vue) | P1 |
| T6 | 把 el-steps 换成自定义 stepper（cur / done / pending 三态 + 连接线） | [DatasetCreateView.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateView.vue) | P2 |
| T7 | Step 2 seg / radio-chip 用 Element Plus 组件对齐设计稿样式 | [DatasetCreateStepBasic.vue](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/components/DatasetCreateStepBasic.vue) | P2 |
| T8 | 把 alert 4 种类型（info / warn / ok / error）抽象为 `<DatasetAlert>` 通用组件 | 新建 `components/DatasetAlert.vue` | P2 |
| T9 | 把「数据集名称 / 数据类型 / 用途」变更同步触发 `previewDatasetNo` 重新生成 | [useDatasetCreate.ts](file:///Users/deepway/workshop/gitcode/adc-portal-admin/src/views/data/dataset/composables/useDatasetCreate.ts) | P1 |

## 2. 实施顺序

```
T1 (来源反转) ──┐
                ├── T2 (新增 MINING 子配置) ── T9 (联动预览) ── T7 (样式)
T3 (MANUAL 链接)┘                                                              │
                                                                              ▼
                                          T6 (自定义 stepper) ◄── T5 (KPI 卡片) ◄── T4 (表格列) ── 完成
                                                                          │
                                                                          ▼
                                                                T8 (通用 alert 组件，可选)
```

## 3. 数据流与状态机

### 3.1 状态机

```
         ┌──────────┐  user click  ┌──────────┐  validate ok  ┌──────────┐  submit ok  ┌──────────┐
START ──►│  Step 1  │ ──────────► │  Step 2  │ ────────────► │  Step 3  │ ──────────► │ SUCCESS  │
         │  来源    │   next()     │  基本信息│   goToValid   │  Clip 校验│   submit() │ 跳回列表 │
         └──────────┘              └──────────┘               └──────────┘             └──────────┘
              ▲                          │                          │
              │                          └──────── prev() ──────────┘
              └────────────────────── prev() ────────────────────────┘
```

### 3.2 状态字段

```ts
// useDatasetCreate.ts
{
  currentStep: 1 | 2 | 3,         // 当前步骤
  source: 'MINING' | 'MANUAL',    // 来源（Step 1 选择）
  miningTaskId: number | null,    // MINING 模式下选中的挖掘任务
  miningHitCount: number | null,  // MINING 任务命中 Clip 数
  clips: ClipVO[],                // MANUAL 模式下从草稿恢复的 Clip
  form: {
    datasetName: string,
    dataType: 'CLIP' | 'SLICE_DATA',
    usage: 'GENERAL' | 'ANNOTATION' | 'TRAINING' | 'EVALUATION' | 'SIMULATION',
    description: string,
  },
  formRef: FormInstance,
  rules: FormRules,
  datasetNo: string,              // 后端预览生成
  datasetNoLoading: boolean,
  submitting: boolean,
  creator: string,                // 当前用户
  // derived
  validClips: ClipVO[],           // 满足 STANDARDIZED + ACTIVE
  invalidClips: ClipVO[],
  clipNoText: string,             // 拼接的 textarea 内容
}
```

### 3.3 关键交互

| 操作 | 行为 |
|---|---|
| Step 1 切换来源 | 切换子配置区显示；如果切到 MINING 但已选过 MANUAL，clips 清空（提示用户） |
| Step 1 选挖掘任务 | onchange 触发后端 `getMiningTask(id)`，拿到命中数后显示 alert |
| Step 2 name / dataType / usage 变更 | 防抖后调用 `previewDatasetNo()`（已有，加 dataType 监听） |
| Step 2 「下一步」 | `formRef.validate()` → `previewDatasetNo()` → `currentStep = 3` |
| Step 3 「完成创建」 | `submit()` → 成功后 emit → 父路由 `router.replace('/dataset')` |
| 「上一步」 | `currentStep -= 1` |
| 「取消 / ←」 | 二次确认（如有未保存改动） → `router.push('/dataset')` |

## 4. 关键代码约束

### 4.1 与 design system 对齐
- 所有颜色通过 EP CSS 变量引用：`var(--el-color-primary)` 等，不写死 hex
- 间距使用 4 倍数：4 / 8 / 12 / 16 / 20 / 24 / 32
- 字号按 12 / 13 / 14 / 17 / 20 / 24 阶梯

### 4.2 与原代码兼容
- composable 现有 `next / prev / enter / submit` 行为不能破坏
- props 向下、events 向上契约保持
- `index.vue` 已有的 `handleNext` 防误跳逻辑保留

### 4.3 新增 composable
- `useMiningTaskList.ts` 仅负责拉取「已完成 + 未绑定数据集」的挖掘任务列表
- 返回 `tasks: MiningTask[]` + `loading: boolean` + `fetchTasks()`
- 复用项目 EP `select-v2` 风格

### 4.4 样式策略
- Stepper 走自定义（参考 `.steps / .step / .step-line`）
- 其它交互控件（el-select / el-radio-group / el-alert）走 EP，但要通过 deep selector 调细节

## 5. 验证清单

- [ ] Step 1 默认选 MINING，子配置显示「选择挖掘任务」下拉
- [ ] Step 1 切到 MANUAL，子配置显示圈选 alert + clip_no 列表
- [ ] Step 1 DERIVED 始终禁用
- [ ] Step 2 输入名称时实时（防抖 300ms）调用 previewDatasetNo
- [ ] Step 2 切换数据类型 / 用途也触发 previewDatasetNo
- [ ] Step 2 校验失败时停留在 step 2 并显示红色提示
- [ ] Step 3 表格 6 列与设计稿一致
- [ ] Step 3 校验通过 / 跳过的颜色与数字正确
- [ ] Stepper 三态视觉清晰，cur/done/pending 区分明显
- [ ] Footer 步骤 1 时「上一步」隐藏（占位）但布局不抖动
- [ ] 取消 / 返回时如有改动二次确认
- [ ] 提交成功后跳回列表并刷新
- [ ] `vue-tsc --noEmit` 通过
- [ ] 响应式：在 < 900px 时 form-grid 折叠为单列

## 6. 不在本次范围

- 列表页 / 详情页 UI 调整（除非 T6 涉及 stepper 样式复用）
- Step 3 表格里的分页（设计稿无）
- Step 3 表格「省略行」（可后续作为性能优化项）
- 真实挖掘任务接口对接（接口存在则接，不存在则前端 mock）
