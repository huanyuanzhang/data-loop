# Documentation Rules

## Completion Condition

Documentation write-back is a mandatory completion condition, not optional.

## Docs Structure

```
docs/
  INDEX.md                            ← 唯一入口，表格索引所有 feature
  00-overview/
    project-summary.md
    repository-tree.md
  01-architecture/
    context.md
    module-boundaries.md
  02-modules/
    index.md
  features/                           ← 按任务名称组织的功能文档
    <任务名称>/
      README.md                       ← YAML frontmatter + 架构图 + 设计决策表 + 子文档路由
      design.md                       ← 产品思考
      impl.md                         ← 实现细节（>200 行则拆成 impl-<subtopic>.md）
  90-tasks/
    index.md
    _template/
      plan.md
      process.md
    <task-name>/
      plan.md                         ← 任务计划、范围、约束、子任务
      process.md                      ← 执行过程、关键决策、阶段记录
```

## Task Doc Templates

- Bootstrap must create `docs/90-tasks/_template/plan.md`
- Bootstrap must create `docs/90-tasks/_template/process.md`
- New task folders should start from these templates instead of ad-hoc note files

## Feature Doc Requirements

### README.md Frontmatter

每个 feature 的 `README.md` 必须包含 YAML frontmatter：

```yaml
---
status: draft | in_progress | completed
owner: <负责人>
source_paths:
  - src/controllers/user.ts
  - src/services/user-service.ts
related_tasks:
  - docs/90-tasks/<task-name>/plan.md
last_updated: 2026-06-12
---
```

`source_paths` 是文档与源码的绑定键：当代码改动时，AI 可通过 grep `source_paths` 快速定位受影响的文档。
`related_tasks` 用于把长期 feature 文档和对应执行任务关联起来，避免任务记录和 feature 知识脱节。

### design.md

- 产品思考：解决了什么问题、为什么这样设计、局限与未来方向
- 不需要覆盖实现细节

### impl.md

- 实现细节：关键数据流、接口约定、已知坑、后续维护要点
- 如果超过 200 行，拆成 `impl-<subtopic>.md`，并在 README 路由表中登记

### 反向链接

- README → design：`> 产品思考见 [design.md]`
- design → README：`> 技术实现见 [README.md]`

## INDEX.md（唯一入口）

- 每次任务开始**先读** `docs/INDEX.md`，按需再读对应 feature 目录
- 不要一次扫描所有文档
- INDEX.md 中包含所有 feature 的表格：名称、status、简介、文档路径
- 新增 feature 时在 INDEX.md 表格中新增一行

## 文档随代码同步更新

- 修改代码后，先读 `docs/INDEX.md` 定位相关 feature，再 grep 对应 `README.md` 的 `source_paths` frontmatter 确认覆盖范围
- 如果文档内容因代码改动而过时，**必须在同一轮次中更新文档**，无需用户显式要求
- 设计决策变更 → 更新 `impl.md`
- 产品思路/局限变化 → 更新 `design.md`
- 调研笔记、临时设计方案在实现完成后删除或并入正式文档

## 改动自查

完成代码修改后，在提交前确认：

1. 改动是否涉及 i18n — 是否需要同步 `src/i18n/en/` 和 `src/i18n/zh-CN/`（每个命名空间一个文件）
2. 改动是否涉及类型 — 是否需要更新 `src/types/index.ts`
3. 改动是否涉及已有文档 — 读 `docs/INDEX.md` 找到对应 feature，grep 其 `source_paths` 确认，自动更新过时的 `impl.md` / `design.md`，无需等待用户提醒
4. 改动是否构成新功能或大迭代 — 是否需要写文档

## Task Lifecycle

1. Create `docs/90-tasks/<task-name>/` at start
2. Create `plan.md` from `docs/90-tasks/_template/plan.md`
3. Create `process.md` from `docs/90-tasks/_template/process.md`
4. Execute subtasks one at a time with context summaries
5. On completion: **融合** — 设计决策→`design.md`，实现细节→`impl.md`，文件变更→更新 `README.md` frontmatter 的 `source_paths` 和 `last_updated`
6. Mark the task as completed inside `plan.md` / `process.md`, but keep the task folder for traceability
7. `plan.md` 和 `process.md` 是执行记录，**feature 文档是唯一真相源**

### plan.md Required Fields

- `task_name`
- `status`
- `goal`
- `scope`
- `out_of_scope`
- `related_feature`
- `source_paths`
- `skills`
- `rules`
- `subtasks`
- `owner`
- `created_at`
- `updated_at`

### process.md Required Sections

- `summary`
- `timeline`
- `decisions`
- `blockers`
- `verification`
- `next_steps`

### Task Status Enum

- `draft`
- `in_progress`
- `blocked`
- `review`
- `completed`
- `cancelled`

## Task Index

- `docs/90-tasks/index.md` should contain a task table, not just prose
- Minimum columns: `Task`, `Status`, `Related Feature`, `Updated`, `Docs`
- When a new task folder is created, add or update its row in `docs/90-tasks/index.md`

## Repository Tree

- A `repository-tree.md` snapshot must exist in `docs/00-overview/`
- Must be regenerated when project structure changes significantly
