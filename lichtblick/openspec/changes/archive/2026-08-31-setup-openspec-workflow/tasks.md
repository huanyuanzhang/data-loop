## 1. OpenSpec 基础设施

- [x] 1.1 初始化 OpenSpec 与 Codex skills，并验证 `openspec doctor` 报告 repo-local root 正常。
- [x] 1.2 Fork 并配置 `lichtblick-docs` schema，验证 `openspec schema validate lichtblick-docs` 成功。
- [x] 1.3 移除 `openspec/*` ignore 规则，验证 `git check-ignore openspec/config.yaml` 无匹配结果。

## 2. 长期文档同步

- [x] 2.1 在 AGENTS.md 和 CLAUDE.md 写入新 Feature 的 OpenSpec 前置与归档要求，并在 config.yaml 写入 artifact 与 archive 指令。
- [x] 2.2 创建 `scripts/check-feature-docs.sh`，验证它能检查 required 文件、frontmatter、链接与 INDEX 条目。
- [x] 2.3 创建 `docs/features/openspec-workflow/{README,design,impl}.md` 并更新 docs/INDEX.md，运行 `bash scripts/check-feature-docs.sh openspec-workflow` 成功。

## 3. 验证与归档

- [x] 3.1 验证 `openspec instructions proposal --change setup-openspec-workflow --json` 包含项目 context、规则和 Documentation Target 模板。
- [x] 3.2 验证 `openspec validate setup-openspec-workflow --strict --no-interactive` 成功，再同步 spec 并归档 change。
