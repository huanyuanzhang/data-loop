# openspec-workflow Specification

## Purpose
为 Lichtblick 的新 Feature 与实质行为变更提供可审计的 OpenSpec 流程，并确保最终知识同步到现有的 `docs/features` 长期文档系统。

## Requirements

### Requirement: Feature changes are specified before implementation

新增功能、实质行为变更或大迭代 MUST 在实施前创建 OpenSpec change，并完成 proposal、specs、design 与 tasks；纯机械性维护可跳过 change。

#### Scenario: New feature begins

- **WHEN** 开发者开始一项新 Feature
- **THEN** 系统提供包含 proposal、specs、design、tasks 的 OpenSpec change，并将其作为实施输入

### Requirement: Long-term feature documents remain authoritative

OpenSpec change artifacts MUST 记录一次改动的审计过程；功能的长期范围、设计、实现和维护信息 MUST 同步在 `docs/features/<feature>/`。

#### Scenario: Change reaches archive

- **WHEN** 一项 Feature change 准备归档
- **THEN** 目标 `docs/features/<feature>/README.md`、`design.md`、`impl.md` 已反映最终结论，且 INDEX 已在适用时更新

### Requirement: Documentation completeness is checked before archive

每个新建或实质变更的 Feature MUST 在归档前通过 `bash scripts/check-feature-docs.sh <feature>`。

#### Scenario: Documentation is incomplete

- **WHEN** 缺少 required 文档、frontmatter、交叉链接或 INDEX 条目
- **THEN** 检查命令失败，change 不得归档直到问题修复
