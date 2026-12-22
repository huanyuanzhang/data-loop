---
status: in_progress
owner: Codex
source_paths:
  - src/api/data/dataset/index.ts
  - src/api/logsim/scenario.ts
  - src/views/data/dataset/index.vue
  - src/views/data/dataset/components/DatasetVersionDetailPanel.vue
  - src/views/data/dataset/components/ClipEvalConfigDialog.vue
  - src/views/data/dataset/components/scene-eval.ts
related_tasks:
  - docs/90-tasks/dataset-clip-eval-config/plan.md
last_updated: 2026-11-11
---

# 数据集

数据集模块覆盖数据集列表、新建、详情、版本及版本内 Clip 管理。仿真用途数据集可从版本 Clip 列表创建仿真任务，并为单个 Clip 配置功能级评价项。

```text
/dataset
├── 列表
├── 新建
└── 详情
    ├── 概览
    └── 版本
        └── Clip 列表 → 功能级评价配置
```

## 设计决策

| 决策 | 说明 |
|---|---|
| 入口按用途隔离 | 仅 `usageType=SIMULATION` 的数据集展示评价配置入口 |
| 复用仿真平台契约 | 使用场景 bag 已有的 `/scenarios/{id}/eval-config` 查询与保存接口 |
| 门户原生实现 | 交互使用 Vue 3、Element Plus 与 `AppDialog`，不复制 React/Ant Design 代码 |
| 行级配置 | 每个 Clip 独立加载与保存评价项，不影响数据集版本内容 |

> 产品思考见 [design.md](design.md)。实现细节见 [impl.md](impl.md)。新建流程的细节见 [create/](create/)。
