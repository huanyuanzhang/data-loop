# CLAUDE.md

这是当前项目给 Claude Code CLI 的主入口。AI 约束、skills、agents 都放在 `.claude/`；业务架构和功能实现信息都放在 `docs/`。

## Project Facts

- Project: `adc-portal-admin`
- Detected stack: `vue` (Vue 3 + Vite + TypeScript + Element Plus)
- Framework: `vue`
- Language: `typescript`
- Build tool: `pnpm` (Vite)
- State management: `pinia` (8 modules)
- Routing: `vue-router` 5, dynamic routes from backend menu tree
- i18n: `vue-i18n` 11 (zh-CN / en) 当前开发先不需要国际化，直接将字段写死就行
- Micro frontend: `wujie-vue` (3 sub-apps)
- Project type: `frontend-app`
- Primary domain: `frontend`
- Installed asset domains: `common,frontend`
- Template source: `auto-detected project structure`

## Skill Model

- Generic built-in skills: `apifox-cli`, `knowledge-base-generator`
- Source repo installs only the selected domain assets into the tool directory, not every rule/agent in the initializer repo
- All other skills are generated from the current repository scan plus rule routing
- Re-run bootstrap when the repository structure changes materially

## Mandatory Load Protocol

开始任何任务前，必须按下面顺序读取，不能跳过：

1. 先读业务索引：`docs/INDEX.md`
2. 再读架构总览：`docs/00-overview/project-summary.md`、`docs/01-architecture/module-boundaries.md`
3. 命中具体功能后，再读对应的 `docs/features/<name>/README.md`、`design.md`、`impl.md`
4. 读取常驻 AI 规则原文：
- `.claude/rules/documentation-rules.md`
- `.claude/rules/quality-gates-rules.md`
5. 根据任务类型，先读取命中的 `project-*` skill，再读取它要求的场景规则
6. 涉及 Apifox 时，额外读取 `.claude/skills/apifox-cli/SKILL.md`
7. 涉及项目知识库生成或刷新时，优先读取 `.claude/skills/knowledge-base-generator/SKILL.md`
8. 如果还没读到对应的 `.claude/rules/*.md` 或 `.claude/skills/*/SKILL.md`，不要开始实现

## Business Docs Entry

- 业务知识唯一入口：`docs/INDEX.md`
- 架构总览：`docs/00-overview/project-summary.md`
- 模块边界：`docs/01-architecture/module-boundaries.md`
- 具体功能实现：`docs/features/<name>/README.md`、`design.md`、`impl.md`

## Minimal Context Policy

每次任务只允许加载 4 类上下文：

1. 已有业务信息：`docs/INDEX.md`、相关 feature 文档、架构总览
2. 固定流水线：命中的 `.claude/skills/*/SKILL.md`
3. 约束集合：常驻规则 + 被命中 skill 指向的场景规则
4. 当前任务：用户目标、输入、验收标准

如果某个目录、文档、skill、rule 与当前任务无关，就不要加入上下文。

## Task Conveyor

默认流水线顺序：

1. `repo-explorer`：定位 feature、相似实现、最小必要上下文
2. 主代理直接按命中的项目 skill 实现；当前领域未提供专用 implementation agent
3. `doc-curator`：回写 `docs/features/*`、`docs/INDEX.md`
4. 评审由主代理结合命中的 `project-code-review` skill 完成

## Scenario Rule Loading

| 场景 | 必读规则文件 |
|---|---|
| API contract or handler change | `.claude/rules/api-contract-rules.md` + `.claude/rules/apifox-rules.md` |
| Schema / migration / data access change | `.claude/rules/database-rules.md` |
| Queue / job / worker / event flow change | `.claude/rules/async-job-and-mq-rules.md` |
| Upload / file / object storage change | `.claude/rules/security-red-lines.md` + `.claude/rules/autonomous-driving-data-rules.md` |


## Available Rules

### Always-on Rules

- `.claude/rules/documentation-rules.md`
- `.claude/rules/quality-gates-rules.md`

### Scenario Rules

- `.claude/rules/api-contract-rules.md`
- `.claude/rules/apifox-rules.md`
- `.claude/rules/database-rules.md`
- `.claude/rules/async-job-and-mq-rules.md`
- `.claude/rules/autonomous-driving-data-rules.md`

## Skill File Routing

命中某个 skill 时，必须直接读取对应文件原文，而不是只看名字：

| Trigger | Skill File |
|---|---|
| Apifox CLI execution or verification | `.claude/skills/apifox-cli/SKILL.md` |
| Bootstrap or refresh docs knowledge base | `.claude/skills/knowledge-base-generator/SKILL.md` |
| API surface, contract, or API module change | `.claude/skills/project-api-change/SKILL.md` |
| Queue, scheduler, worker, consumer, or event change | `.claude/skills/project-async-integration/SKILL.md` |
| Review changed code before handoff | `.claude/skills/project-code-review/SKILL.md` |
| General feature work, CRUD page, form dialog, new component | `.claude/skills/project-feature-implementation/SKILL.md` |
| Menu creation, update, deletion, or micro app menu access | `.claude/skills/menu-management/SKILL.md` |
| Dictionary type or dictionary data CRUD (数据字典管理) | `.claude/skills/dict-management/SKILL.md` |
| General backend API discovery and invocation (adc-gateway) | `.claude/skills/adc-gateway/SKILL.md` |

## Available Skills

- `.claude/skills/apifox-cli/SKILL.md` — Apifox CLI automation (generic built-in)
- `.claude/skills/knowledge-base-generator/SKILL.md` — Project knowledge base generation (generic built-in)
- `.claude/skills/project-api-change/SKILL.md` — API contract and handler change (contains project-specific API module pattern)
- `.claude/skills/project-async-integration/SKILL.md` — Async job, queue, or event flow change
- `.claude/skills/project-code-review/SKILL.md` — Project code review (contains project-specific module boundary and pattern checks)
- `.claude/skills/project-feature-implementation/SKILL.md` — Project feature implementation (contains project-specific CRUD page, form dialog, component, and route patterns)
- `.claude/skills/menu-management/SKILL.md` — Backend menu CRUD via CLI (supports --token, Playwright browser login, or manual token/curl input)
- `.claude/skills/dict-management/SKILL.md` — Dictionary type and dictionary data CRUD via curl with helper shell scripts (dict-type.sh / dict-data.sh), API reference, and AI interaction guidance
- `.claude/skills/adc-gateway/SKILL.md` — ADC API Gateway — backend API discovery and invocation via OpenAPI spec search and generic curl wrapper

## Agent Routing

| Scenario | Agent |
|---|---|
| Explore minimal necessary context | `.claude/agents/repo-explorer.md` |
| Maintain docs | `.claude/agents/doc-curator.md` |
| Implement code in assigned files | Main agent executes directly with the generated `project-*` skills |
| Perform final task review | Main agent executes directly with `project-code-review` |
| Check module boundaries, API contracts, tests, or initialization results | Main agent executes directly; add domain agents later if needed |

## Available Agents

- \`.claude/agents/repo-explorer.md\`
- \`.claude/agents/doc-curator.md\`
- backend-only agents are not installed for this project domain

## Documentation Update Rule

- 如果代码变更影响已有 feature，必须同步更新对应 `docs/features/<name>/README.md`、`design.md`、`impl.md`
- 如果任务新增了可长期复用的业务知识，也要同步更新 `docs/INDEX.md` 或相关架构文档
- 如果没有完成文档回写，任务不算完成

## Execution Guardrails

- 不要只根据仓库名或经验猜规则，必须读取对应规则文件
- 不要只根据 skill 名称脑补步骤，必须读取对应 `SKILL.md`
- 除 `apifox-cli` 与 `knowledge-base-generator` 外，不要假设存在固定内置 skill，优先使用当前项目已生成的 `project-*` skill
- 不要为“以防万一”扩大上下文，只加载当前任务真正需要的内容
- 如果任务涉及模块归属不明确，先使用 `repo-explorer`；若当前项目未安装专用 review agent，则由主代理结合 `project-code-review` 收口边界风险
- 如果没有完成文档回写，任务不算完成

## MCP

- 根目录 `mcp.json` 是 Claude Code CLI 使用的 MCP 配置入口
- 不要在 `CLAUDE.md` 中复制 MCP 配置正文
