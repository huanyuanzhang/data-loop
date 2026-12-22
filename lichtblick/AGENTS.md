

Lichtblick 是机器人可视化与诊断工具，基于 TypeScript + React，支持 Electron 桌面端和 Web 端。

> 架构细节见 [docs/INDEX.md](./docs/INDEX.md)，本文件只包含规则和流程。

## 开发规则

**可视化 Skill 路由：**

- 修改单个数据 topic 自有的 in-tree message converter 或 3D renderable 时，必须使用 `$topic-visualization`，并在改代码前完整读取 `.agents/skills/topic-visualization/SKILL.md`
- 修改 `SceneExtension`、跨多个原始 topic 做数据关联、维护 retained state，或输出 synthetic marker topic 时，必须使用 `$extension-visualization`，并在改代码前完整读取 `.agents/skills/extension-visualization/SKILL.md`
- 边界判断以最终输出所有权为准：单 topic 内独立转换使用 `topic-visualization`；多 topic 关联或 synthetic topic 使用 `extension-visualization`。需求从单 topic 演进为跨 topic 关联时，必须切换到 extension 方案，不得继续在 converter 中维护跨 topic 状态
- 两个 skill 中关于时间对齐、`startFrame()` 帧内发布、seek/清理、图例映射、默认布局显隐和防闪烁的规则属于可视化功能验收项

**新增功能前必须详尽调研：**

- 新增功能前必须充分调研相关技术方案、API 兼容性、社区最佳实践
- 涉及第三方库需确认与现有依赖的兼容性
- 对不确定的技术点先做 POC 验证，不要直接在主代码中试错

**浏览器方面验证必须用 CDP 验证（chrome-devtools MCP）：**

- 默认不要启用 CDP，也不要把 CDP 作为默认验收步骤
- 只有用户明确要求时，才使用 chrome-devtools MCP 打开 `http://localhost:8080` 做浏览器验证
- 如果用户明确要求使用 CDP，验证流程为：打开对应页面 → 截图确认渲染正确 → 检查 console 无报错
- 如果用户明确要求验证交互，再通过 CDP 模拟点击/输入并截图确认
- 如果用户明确要求验证响应式布局，再用 CDP 的 device emulation 分别检查桌面和移动端视口

**测试与验收约定：**

- 默认不要运行 `jest`，也不要把 `jest` 作为默认验收步骤
- 完成修改后优先使用定向 `tsc --noEmit`、轻量脚本级 smoke check 或其他更小范围的验证
- 只有用户明确要求时，才运行 `jest` 或扩展到更重的测试集

**Worktree 隔离规则：**

- 如果任务设置了 Worktree，所有代码改动只能在该 Worktree 内进行
- 严格禁止跨 Worktree 提交（不得在主目录提交 Worktree 的改动，反之亦然）
- 严格禁止 `git push`，除非用户主动提出
- 启动测试服务（`npm run dev` 等）只从当前 Worktree 启动，不得在其他目录启动
- 合并回主分支必须由用户主动发起，不得自动合并
- **端口隔离**：Worktree 启动 dev server 时使用非默认端口（如 `PORT=3001`），避免与主目录冲突
- **禁止跨目录编辑**：属于 Worktree 任务范围的文件，只在该 Worktree 内编辑，不得在主目录修改
- **合并前检查 untracked 文件**：合并回主分支前先 `git status` 确认无调试残留、临时文件等

**Commit 信息规范：**

- 标题行使用 conventional commits 格式（feat/fix/refactor/chore 等）
- body 中按文件或功能分组，说明改了什么、为什么改、影响范围
- 修复 bug 需说明根因；架构决策需简要说明理由

**版本号递增：**

- 完成一个需求后，先向用户询问是否需要递增根目录 `package.json` 中三段式版本号的最后一段（patch）；只有用户明确同意后才递增
- 用户同意递增时，一轮需求包含多个文件修改也只递增一次；纯检查、分析或没有产生文件改动时不递增
- 用户同意递增后，版本号修改必须与本轮需求改动一同提交，不得遗漏
- 用户未确认或明确不需要时，保留当前版本号，并在交付说明中注明未修改版本号

**文档随代码同步更新：**

- 修改代码后，先读 `docs/INDEX.md` 定位相关 feature，再 grep 对应 `README.md` 的 `source_paths` frontmatter 确认覆盖范围
- 如果文档内容因代码改动而过时，必须在同一轮次中更新文档，无需用户显式要求
- 设计决策变更 → 更新 `features/<name>/impl.md`；产品思路/局限变化 → 更新 `features/<name>/design.md`
- 调研笔记、临时设计方案在实现完成后删除或并入正式文档

**功能开发生命周期：**

1. **开始开发前**：先读 `docs/INDEX.md`。已有 feature 必须定位并阅读其 `README.md`、`design.md`、`impl.md`；新增 feature 必须先创建 `docs/features/<feature>/`，将 `status` 设为 `in-progress`，在 `README.md` 登记真实 `source_paths`，并在 `design.md` / `impl.md` 中记录目标、方案、数据流、接口和限制。不得等代码全部完成后才补开发文档。
2. **开发过程中**：代码方案、接口、数据流或限制发生变化时，同步更新 feature 文档，保证文档反映当前实现，不保留已经失效的临时方案。
3. **功能开发完成后**：面向用户的功能必须更新 `docs/user-guide/` 对应使用文档，写清功能用途、入口操作、展示逻辑、“为什么看不到”和技术备注；完成验收后将 feature `status` 更新为 `done`。非用户功能必须在覆盖矩阵登记排除理由。
4. **确定发布版本后**：新增或更新 `docs/user-guide/releases/vX.Y.Z.md`，按“新增 / 优化 / 修复”记录该版本真实的用户可见变化，并填写 `version`、`released_at`、`summary`、`commit`、`order`。版本文件名必须与根 `package.json` 的发布版本一致。
5. **发布记录边界**：如果用户未确认版本号递增，不得虚构新版本页；先完成 feature 和用户文档，待发布版本确定后再维护对应版本记录。纯内部重构、测试和构建噪声默认不写入版本发布页。

**新功能四处同步规则：**

一个新功能或已有功能的大迭代完成并确定发布版本时，必须维护下面四处，不能只改其中一处：

1. **开发指导文档**：更新 `docs/features/<feature>/README.md`、`design.md`、`impl.md` 及必要的 `docs/INDEX.md`，记录架构、设计决策、数据流、接口和已知限制。
2. **代码实现**：更新实际源码、注册表、类型/i18n/布局或测试；文档中的 `source_paths` 必须能指向本轮真正覆盖的源码入口。
3. **用户说明文档**：更新 `docs/user-guide/` 对应业务页面，写清功能用途、入口操作、字段到界面/图元的渲染逻辑、异常时为什么看不到，以及截图或截图占位；3D topic 和 SceneExtension 要分别在各自页面记录，不得只把逻辑集中在总览页。
4. **版本发布内容**：更新 `docs/user-guide/releases/vX.Y.Z.md`，只记录该版本真实交付且用户可感知的新增、优化和修复；执行 `yarn release:notes` 后确保版本列表按 SemVer 倒序且最新版本位于最前面。

交付前按“开发指导 → 代码 → 用户说明 → 版本发布”顺序逐项核对，并在 feature README 与 user-guide 页面之间保留反向链接。纯内部重构可以不新增用户页面，也不写版本发布内容，但必须在 `docs/features/user-help-docs-site/coverage.md` 登记排除原因。

## 改动自查

完成代码修改后，在提交前确认：

1. 改动是否涉及 i18n — 是否需要同步 `src/i18n/en/` 和 `src/i18n/zh-CN/`（每个命名空间一个文件）
2. 改动是否涉及类型 — 是否需要更新 `src/types/index.ts`
3. 改动是否涉及已有文档 — 读 `docs/INDEX.md` 找到对应 feature，grep 其 `source_paths` 确认，自动更新过时的 `impl.md`/`design.md`，无需等待用户提醒
4. 改动是否构成新功能或大迭代 — 是否需要写文档（见下方"功能文档"）
5. 面向用户的功能是否已更新 `docs/user-guide/`，并通过 `node scripts/check-user-guide-links.mjs`
6. 发布版本是否已经确定 — 若已确定，是否更新 `docs/user-guide/releases/vX.Y.Z.md` 并通过 `yarn release:notes`、`yarn release:notes:check`

## 功能文档

**新功能或大迭代开始开发前必须建立文档，开发完成后同步更新，按以下结构组织：**

```
docs/features/<任务名称>/
├── README.md          ← YAML frontmatter（status/owner/source_paths/last_updated）+ 架构图 + 设计决策表 + 子文档路由
├── design.md          ← 产品思考：解决了什么问题、为什么这样设计、局限与方向
└── impl.md            ← 实现细节：关键数据流、接口约定、已知坑、后续维护要点
```

同时在 `docs/INDEX.md` 的表格里新增一行。

开发开始时 `status` 使用 `in-progress`；代码、用户文档和验收完成后再改为 `done`。

**面向用户的功能必须同步用户帮助文档：**

- 新功能或大迭代交付时，必须同步提供 `docs/user-guide/` 下的用户业务说明条目（四段结构：功能是什么 / 入口与按钮位置 / 展示逻辑与"为什么看不到"排查 / 技术备注），frontmatter 遵循 `feature_id` + `source_paths` + `ai.*` 契约（见 `docs/features/user-help-docs-site/README.md`）
- 条目按分区归置（getting-started / panels / 3d-visualization / playback-and-timeline / layouts / data-connectivity / extensions / reference），并在对应 `docs/features/<name>/README.md` 加一行 user-guide 反链
- 非用户功能（内部优化、流程工具、deprecated、未实现计划）不写独立页面，但必须在 `docs/features/user-help-docs-site/coverage.md` 覆盖矩阵中登记排除理由
- `scripts/check-feature-docs.sh <feature>` 会校验该反链与条目存在性；文档站内容改动通过 `yarn docs:build` 验证（站点壳 `docs-site/` 独立安装，不进 yarn workspaces）

**版本发布文档：**

- 每个正式版本对应 `docs/user-guide/releases/vX.Y.Z.md`，一个版本一个页面；不得把多个版本混写在同一页
- frontmatter 必须包含 `title`、`version`、`released_at`、`summary`、`commit`、`order`，文件名与 `version` 必须一致
- 正文按实际情况使用“新增 / 优化 / 修复”等章节，描述用户可观察到的变化，不直接堆叠 commit message
- 新版本完成后执行 `yarn release:notes` 生成版本列表，再执行 `yarn release:notes:check` 和 `yarn docs:build` 验证
- 版本列表和左侧版本导航必须按 SemVer 从新到旧排列，最新版本显示在最前面
- 维护方式和模板见 `docs/releases/README.md`

**文档规则：**

1. **README.md frontmatter**：必须包含 `status`、`owner`、`source_paths`（对应源码路径列表）、`last_updated`，供 AI 和工具自动定位
2. **INDEX.md 是唯一入口**：每次任务开始先读 `docs/INDEX.md`，按需再读对应 feature 目录，不要一次扫描所有文档
3. **impl.md 按 feature 拆分**：如果实现细节超过 200 行，拆成 `impl-<subtopic>.md` 并在 README 路由表中登记
4. **生命周期管理**：调研笔记、临时设计方案在实现完成后删除，精华并入 `impl.md`
5. **互相反向链接**：README → design（`> 产品思考见 [design.md]`），design → README（`> 技术实现见 [README.md]`）
