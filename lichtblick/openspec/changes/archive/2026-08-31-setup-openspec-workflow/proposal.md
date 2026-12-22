## Why

既有 Feature 文档规则要求在实现完成后补充 `README.md`、`design.md` 与 `impl.md`，但缺少开发前的行为规格、可追踪任务和归档前完整性检查，容易造成文档遗漏。

## What Changes

- 引入项目本地 OpenSpec schema 与 Codex 工作流。
- 为功能变更建立 proposal、behavior spec、design、tasks 的审计链。
- 将长期文档同步及其自动检查设为实施和归档前置条件。

## Capabilities

### New Capabilities

- `openspec-workflow`: 为 Feature 提供规格驱动变更流程，以及同步到长期文档的验收门槛。

### Modified Capabilities

- 无。

## Impact

- `AGENTS.md`、`CLAUDE.md`、OpenSpec 配置和 Codex skills。
- `docs/features/` 与 `docs/INDEX.md` 的长期文档维护流程。
- 新增 `scripts/check-feature-docs.sh` 文档结构检查。

## Documentation Target

- 新建 `docs/features/openspec-workflow/`。
- 归档前同步 README.md（范围、验收、源码路径）、design.md（决策与局限）、impl.md（流程与校验），并登记 `docs/INDEX.md`。
