# OpenSpec Feature 工作流：产品思考

> 技术实现见 [README.md](./README.md)

## 解决什么问题

原有规则要求 Feature 完成后创建 README、design、impl，但没有统一的开发前规格、可勾选任务和归档门禁。因此文档容易在实现后遗漏，或只记录“怎么做”而缺少可验收的行为约束。

## 为什么这样设计

### 长期文档与变更记录分层

`docs/features/` 面向后续维护者：它描述当前系统为何存在、如何工作以及维护边界。OpenSpec 的 proposal、delta spec 和 tasks 面向一项正在进行的改动：它记录该改动的决策过程和完成状态。两者用途不同，不能互相替代。

### 同步放在归档门槛

将同步要求放入 OpenSpec 的 apply 与 archive 指令，并用脚本检查文件、frontmatter、交叉链接和 INDEX 条目。这样“任务已完成”不再等同于“代码已改”，而是包含长期知识已落库。

### 使用本地 schema

项目 fork 默认 schema，只增加 Lichtblick 的文档目标和同步要求，仍使用 OpenSpec 的标准 proposal → specs/design → tasks 验证链路。上游更新不会悄然改变本项目的文档约定。

## 局限与方向

- 归档指令和脚本约束的是采用 OpenSpec 的改动；历史 Feature 不会自动补全。
- 脚本验证文档结构与链接，不判断内容质量；评审仍需检查需求、设计和实现是否准确同步。
- 若后续希望将文档同步做成完全自动的生成操作，需要在 CI 中调用该脚本，并为模板和内容合并策略增加专门工具。
