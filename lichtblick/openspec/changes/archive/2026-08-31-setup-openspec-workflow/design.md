## Context

现有 `docs/features/` 已是长期知识库并通过 `docs/INDEX.md` 建立发现路径。它不应被一次性变更计划替代，但需要由开发前规格和归档检查补齐缺失的可追溯性。

## Goals / Non-Goals

**Goals:**

- 让新 Feature 在编码前明确可验证的行为和任务。
- 继续使用现有 `docs/features/<feature>/README.md`、`design.md`、`impl.md` 作为长期事实来源。
- 在归档前自动发现常见的结构性文档遗漏。

**Non-Goals:**

- 不批量重写或补齐历史 Feature 文档。
- 不自动判断文档内容的业务正确性。

## Decisions

| 决策 | 选择 | 原因 |
| --- | --- | --- |
| 规格层 | OpenSpec 默认流程的项目本地 fork | 复用标准校验，同时锁定本仓库的文档目标和模板 |
| 长期知识位置 | 保持 `docs/features/` | 不打断已有 INDEX、source_paths 和阅读习惯 |
| 完整性检查 | 归档前脚本 | 将最易遗漏的文件、frontmatter、链接和索引变为可执行门槛 |
| Agent 入口 | Codex skills + AGENTS/CLAUDE 规则 | 既可主动发现工作流，也能在所有兼容 agent 中明确强制条件 |

## Risks / Trade-offs

- [OpenSpec 与长期文档内容重复] → 变更目录只保存过程，archive 规则明确同步最终结论。
- [校验脚本造成形式化文档] → 脚本仅检查最低结构，评审仍负责内容质量。
- [上游默认 schema 演进] → 使用本地 `lichtblick-docs` fork，并在升级时显式审查差异。
