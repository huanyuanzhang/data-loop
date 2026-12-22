# Task Plan: trigger-console-menus

## Metadata

- task_name: `trigger-console-menus`
- status: `completed`
- owner: `frontend`
- related_feature: `docs/features/trigger-console/README.md`
- source_paths:
  - `src/api/trigger/event/index.ts`
  - `src/api/trigger/uploadTask/index.ts`
  - `src/views/trigger/event-center/index.vue`
  - `src/views/trigger/event-center/components/EventDetailPanel.vue`
  - `src/views/trigger/upload-task/index.vue`
  - `src/utils/dict.ts`
- created_at: `2026-07-14`
- updated_at: `2026-07-14`

## Goal

新增一级菜单《trigger 控制台》及二级菜单《事件中心》、《上传任务》,业务参考 `.claude/skills/trigger/trigger-cloud-ui-complete.html` 中的事件中心、上传任务部分,代码规范遵循项目 skills 约束。

## Scope

- 新增 `src/api/trigger/event/index.ts`、`src/api/trigger/uploadTask/index.ts` 两个 API 模块
- 新增 `src/views/trigger/event-center/index.vue` 事件中心列表页(split 布局:列表+右侧详情面板)
- 新增 `src/views/trigger/event-center/components/EventDetailPanel.vue` 事件详情面板
- 新增 `src/views/trigger/upload-task/index.vue` 上传任务列表页(列表+下方文件状态/STS 摘要)
- 新增 `src/views/trigger/upload-task/components/TaskDetailPanel.vue` 任务详情面板
- 新增 `DICT_TYPE` 枚举项:TRIGGER_EVENT_PRIORITY、TRIGGER_EVENT_STATUS、TRIGGER_UPLOAD_TASK_STATUS、TRIGGER_FILE_TYPE
- 新增 feature 文档:`docs/features/trigger-console/` 三件套
- 提供菜单创建命令清单(不直接调用 menu-cli)

## Out of Scope

- 不接入外部微应用(本仓库原生页面)
- 不创建后端菜单(只提供命令清单)
- 不创建字典数据(只提供命令清单)
- 不涉及 i18n(暂用中文硬编码,与 data-slice 模块一致)

## Skills

- `project-feature-implementation`
- `project-api-change`
- `menu-management`(仅参考模式,不执行)

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 创建 API 层:`src/api/trigger/event/index.ts`、`src/api/trigger/uploadTask/index.ts`
2. 扩展 `src/utils/dict.ts` 的 DICT_TYPE 枚举
3. 创建事件中心页面:`src/views/trigger/event-center/index.vue` + `EventDetailPanel.vue`
4. 创建上传任务页面:`src/views/trigger/upload-task/index.vue` + `TaskDetailPanel.vue`
5. 创建 feature 文档三件套
6. 更新 `docs/INDEX.md`、`docs/90-tasks/index.md`
7. 生成菜单/字典创建命令清单
8. 运行 `pnpm build:dev` 验证编译

## Completion Criteria

- [ ] `pnpm build:dev` 编译通过
- [ ] 4 个源码文件遵循 project-feature-implementation 模式
- [ ] DICT_TYPE 新增 4 个枚举项
- [ ] feature 文档三件套齐全,frontmatter 完整
- [ ] docs/INDEX.md 新增 trigger-console 行
- [ ] docs/90-tasks/index.md 新增本任务行
- [ ] 提供菜单/字典创建命令清单

## Write-back

- 更新 `docs/features/trigger-console/README.md` 的 `related_tasks`
- 更新 `docs/features/trigger-console/impl.md` 记录关键实现决策
