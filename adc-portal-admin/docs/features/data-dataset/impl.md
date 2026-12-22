# 数据集实现

## 路由与组件链路

```text
/dataset?view=detail&id={datasetId}
└── src/views/data/dataset/index.vue
    └── DatasetDetailView.vue
        └── DatasetDetailVersion.vue
            └── DatasetVersionDetailPanel.vue
                └── ClipEvalConfigDialog.vue
```

`DatasetVersionDetailPanel` 从详情透传的 `usageType` 计算 `isSimulation`。只有仿真用途时，Clip 行操作渲染“更多 → 功能级评价配置”。点击时将 `clipId` 和 `clipNo` 传给弹窗。

## 接口

`src/api/logsim/scenario.ts` 使用与现有仿真任务相同的 `/logsim` 代理、Bearer Token、租户头和 120 秒超时：

| 操作 | 方法 | 路径 | Body |
|---|---|---|---|
| 查询配置 | GET | `/scenarios/{clipId}/eval-config` | - |
| 保存配置 | POST | `/scenarios/{clipId}/eval-config` | `{ rows }` |

响应沿用 LogSim `{ success, message, data }` 包装。`catalog` 驱动评价项下拉，`rows` 用于表单回显。

## 表单状态

弹窗每次打开会清空上一个 Clip 的 catalog 和 rows，再加载新配置。服务端行与 `createEmptySceneEvalRow()` 合并，以兼容历史记录缺少新增字段。保存期间 `AppDialog.loading` 会阻止遮罩、Esc、关闭按钮和 v-model 关闭，取消按钮同步禁用。

`scene-eval.ts` 保存纯业务规则：默认行、是否要求自定义、命令预览、时间解析和整行校验。UI 组件只负责状态与反馈。

## 维护要点

- 若 LogSim 修改 `SceneEvalRow` 字段或命令格式，需要同时更新 `src/api/logsim/scenario.ts` 和 `scene-eval.ts`。
- catalog 为空时仍允许打开弹窗查看空态，但不能选择评价项。
- 不要把入口扩展到非 `SIMULATION` 数据集，除非产品与后端同时明确支持。
