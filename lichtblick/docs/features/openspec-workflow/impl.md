# OpenSpec Feature 工作流：实现细节

> 功能入口见 [README.md](./README.md)

## 目录职责

```text
openspec/
├── config.yaml                     # 项目上下文、artifact 规则、apply/archive 规则
├── schemas/lichtblick-docs/        # 本地 schema 与模板
├── specs/<capability>/spec.md      # 归档后保留的行为规格
└── changes/<change>/               # 活跃改动；归档后移动到 archive/

docs/features/<feature>/            # 长期 README / design / impl
scripts/check-feature-docs.sh        # 长期文档门禁
.agents/skills/openspec-*/          # Codex 可发现的 OpenSpec 工作流
AGENTS.md / CLAUDE.md                # 新 Feature 的 OpenSpec 前置与归档规则
```

## 使用约定

1. 新功能或明显改变行为的功能：运行 `$openspec-propose`，在 proposal 的 Documentation Target 明确目标 feature slug。
2. 写 tasks 时必须包含同步任务；实现中更新长期文档，避免最后集中补写丢失决策上下文。
3. 归档前运行 `bash scripts/check-feature-docs.sh <feature>`。新 Feature 必须存在 README、design、impl，并登记到 `docs/INDEX.md`。
4. 使用 `$openspec-archive-change` 前先完成上述同步；它会保留 change 历史并将 delta spec 合并到 `openspec/specs/`。

## 校验范围

`check-feature-docs.sh` 检查：

- `README.md`、`design.md`、`impl.md` 是否存在；
- README 是否含有效 YAML frontmatter、`status`、`owner`、非空 `source_paths` 和 `YYYY-MM-DD` 格式的 `last_updated`；
- README 是否链接 design/impl，design 和 impl 是否反向链接 README；
- `docs/INDEX.md` 是否登记该 feature。

## 已知维护点

- OpenSpec CLI 升级后运行 `openspec init --tools codex` 刷新 `.agents/skills/`；不要删除 `openspec/config.yaml` 或 `openspec/schemas/lichtblick-docs/` 的项目定制。
- 所有 `openspec/` 内容现在都应提交版本控制；`.gitignore` 不再排除该目录。
- `check-feature-docs.sh` 使用 `rg`，这是本仓库开发环境的既有工具。若在精简 CI 镜像中执行，应先确保 ripgrep 可用。
