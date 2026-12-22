# knowledge-base-generator

## Purpose

扫描目标项目源码，生成一份完整的知识库：以 `docs/INDEX.md` 为唯一入口，每个 feature 按 `README.md` + `design.md` + `impl.md` 结构组织，记录原理、实现位置和细节。默认不修改业务源码；如果用户明确要求，可以额外执行源码注释中文化。

## Triggers

- 项目初始化完成后
- 新 feature 落地后需要更新知识库
- 手动触发：将 README 中的知识库生成指令交给 AI

## Inputs

- 目标项目路径
- 已有 `docs/` 骨架

## Steps

1. **判断项目类型**
   - 扫描根目录文件：`pom.xml` → Java/Maven，`package.json` → Node/前端，`pyproject.toml` → Python，`go.mod` → Go 等
   - 混合项目（如 monorepo）识别所有子类型
   - 根据类型确定后续分析重点

2. **扫描项目结构**
   - 按项目类型理解其组织结构
   - 识别代码存放位置、配置、资源、测试目录

3. **识别 feature**
   - 以**最小文件夹**为粒度划分 feature 单元
   - 同级别存在相同目录结构模式的多个文件，合并为一个 feature
   - 每个 feature 确定名称和简介

4. **分析每个 feature**
   - 根据项目类型关注不同的核心流程
   - 记录实现原理、决策因素、实现位置（精确到文件路径和关键方法/组件）
   - 确定 `source_paths`：该 feature 对应的源码文件路径列表

5. **生成 feature 文档**
   - 文件位置：`docs/features/<任务名称>/`
   - 必须包含三个文件：

   **README.md**：
   ```yaml
   ---
   status: completed
   owner: <负责人>
   source_paths:
     - src/xxx.ts
     - src/yyy.ts
   related_tasks:
     - docs/90-tasks/<task-name>/plan.md
   last_updated: 2026-06-12
   ---
   ```
   正文包含架构图、设计决策表和子文档路由

   **design.md**：产品思考 — 解决了什么问题、为什么这样设计、局限与方向

   **impl.md**：实现细节 — 关键数据流、接口约定、已知坑、后续维护要点。超过 200 行则拆成 `impl-<subtopic>.md`

6. **任务关联**
   - 如果本次工作属于一个已跟踪任务，更新 `docs/90-tasks/<task-name>/process.md`
   - 确保对应 feature 文档回写 `related_tasks`

7. **生成 `docs/INDEX.md`（树形索引）**
   - 项目本身由层层 feature 堆积而成，INDEX 表达这种层级关系
   - 表格列出所有 feature：名称、status、简介、文档路径
   - 每个 feature 节点可定位到其父项和子项
   - 确保可上下导航

8. **生成 `docs/00-overview/repository-tree.md`**
   - 项目完整的文件目录树
   - 标注每个目录的职责
   - 树的粒度不用与 feature 保持一致，放完整的、大的结构

9. **可选：源代码注释中文化**
   - 仅在用户明确要求时执行
   - 默认作为独立子任务处理，不与知识库生成强绑定

## Outputs

- `docs/INDEX.md` — 知识库唯一入口，树形索引
- `docs/features/<name>/README.md` — 每个 feature 的 frontmatter + 路由
- `docs/features/<name>/design.md` — 产品思考
- `docs/features/<name>/impl.md` — 实现细节
- `docs/00-overview/repository-tree.md` — 完整文件目录树
- 可选：源码注释中文化结果

## Loaded Rules

- `documentation-rules`

## Verification

- [ ] `docs/INDEX.md` 可导航，覆盖所有 feature，含父/子链接
- [ ] 每个 feature 的 README.md 包含 frontmatter（source_paths 不为空）
- [ ] design.md 和 impl.md 内容完整
- [ ] repository-tree.md 反映了实际项目结构
- [ ] 如果存在对应任务，feature 文档与 task 文档已建立关联
- [ ] 如果用户明确要求，源码注释已按要求处理
