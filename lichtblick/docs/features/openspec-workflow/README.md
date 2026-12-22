---
status: done
owner: AI
source_paths:
  - openspec/config.yaml
  - openspec/schemas/lichtblick-docs/
  - .agents/skills/openspec-*/SKILL.md
  - scripts/check-feature-docs.sh
  - AGENTS.md
  - CLAUDE.md
  - .gitignore
last_updated: 2026-08-31
---

# OpenSpec Feature 工作流

OpenSpec 为每项改动保留“为什么改、改什么、如何实现、如何验收”的可审计过程；`docs/features/<feature>/` 继续是功能的长期事实来源。完成归档前，二者必须同步。

```text
需求
  │
  ├─► openspec/changes/<change>/
  │      proposal + specs + design + tasks
  │                     │
  │                     ▼
  │                 实现与验证
  │                     │
  └─► docs/features/<feature>/ ◄── archive 前同步并运行 check-feature-docs
         README / design / impl
                    │
                    ▼
               docs/INDEX.md
```

| 决策 | 选择 | 原因 |
| --- | --- | --- |
| 长期文档位置 | 保留 `docs/features/` | 已有功能索引、源码映射和阅读路径不变 |
| OpenSpec 角色 | `openspec/changes/` 管理变更过程，`openspec/specs/` 管理可验证行为规格 | 让需求、任务和验收可追溯，不把一次性任务清单混入长期说明 |
| 完整性门禁 | 归档前运行 `scripts/check-feature-docs.sh <feature>` | 检查三个长期文档、frontmatter、反向链接和 INDEX 条目 |
| 工作流模板 | 项目本地 `lichtblick-docs` schema | 固化现有文档目录及同步规则，不依赖上游默认模板 |

日常流程：先使用 `$openspec-propose` 形成变更，再完成 specs/design/tasks 和实现；归档前把最终结论同步到该 feature 的长期文档并执行检查。

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)
