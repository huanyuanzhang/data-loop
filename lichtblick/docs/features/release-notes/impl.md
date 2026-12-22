# 实现

> 功能概览见 [README.md](./README.md) · 产品思考见 [design.md](./design.md)

## 版本页面契约

每个正式版本对应 `docs/user-guide/releases/vX.Y.Z.md`，frontmatter 必须包含：

- `version`：三段式版本号，且必须与文件名一致。
- `released_at`：`YYYY-MM-DD` 发布日期。
- `summary`：版本列表中显示的一句话摘要。
- `commit`：该版本对应的 Git commit。
- `order`：版本号换算的负数，供 Rspress 侧边栏降序展示。

正文按实际情况使用“新增、优化、修复”等章节，不展示纯内部重构和测试噪声。

## 版本列表

`scripts/release-notes.mjs` 扫描所有 `vX.Y.Z.md`，校验必填字段与文件名，然后按 SemVer 倒序生成 `releases/index.md`。第一条会标记为“最新版本”。

- `yarn release:notes`：重建版本列表。
- `yarn release:notes:check`：只读检查列表是否最新。
- `yarn docs:build`：先重建列表，再同步和构建帮助中心。

## 新版本维护

发布时复制上一版本页或使用 `docs/releases/README.md` 中的模板，填写本次真实变化并运行检查。脚本不修改 `package.json`、不创建 tag，也不执行提交或推送。

## 已知坑

- Git 仓库当前没有可用 tag，首批历史版本根据 `package.json` 的修改历史和对应 commit 回填。
- 列表顺序由 SemVer 决定；发布日期只用于展示，不参与排序。
- 新增版本页后如果没有运行生成脚本，`release:notes:check` 会报索引陈旧。
