## Tech Stack
- Node.js (uses nvm for version management)
- macOS (uses Homebrew for package management)
- Python (uses Miniconda for version management)
- Vue.js (proficient, uses vue-best-practices skill)
- React 19, TypeScript, Vite 7, Ant Design 6, React Router 7 (proficient)
- Java (JDK 17, Spring Boot — primary backend for clip-viewer project, located at adc-data-management)

## Preferences
- Communication language: Chinese
- Code quality focus: code design, design patterns, modularization, and decoupling
- Frontend development: follows vue-best-practices and related skills, requires strict adherence to design specifications including styles and details, visual effect of font weight and color must match perceived design稿 requirements (not just design稿 CSS definitions), requires one question at a time during communication
- Python scripts: must be directly runnable without installing additional dependencies
- Deployment process: prefers step-by-step guidance with confirmation after each step
- Learning process: prefers step-by-step teaching with confirmation after each step before proceeding to the next
- Explanation style (2026-12-23, xtreme1 学习期间强调): 表达必须简洁明了、逻辑性强，且要能教会用户相关技术栈与知识点（不只描述项目事实，要提炼可迁移的技术概念）
- Explanation style 补充 (2026-12-28, 面试备考期间明确批评): 禁止简单笼统的概括式讲解；面向无经验学习者，每个概念必须落到「具体小例子 + 手算推演 + 真实数字 + 逐步步骤」，术语首次出现必须解释，宁可展开不可略过
- Frontend architecture: prefers using industry-standard practices like react-router for enterprise-level projects
- New features: must be implemented as independent components/interfaces without affecting existing functionality
- Problem-solving: prefers more efficient and fewer code modification solutions (e.g., commenting parent-level annotations instead of multiple child-level annotations to disable scheduled tasks and consumers)
- Requires explicit permission before modifying files or executing commands
- Explicitly requires ensuring code quality and using relevant skills during development, and has emphasized this requirement long ago

## Debugging Methodology (Global — applies to ALL projects)
- 用户明确要求：以后所有项目在定位问题、修改 bug 时，一律采用「探针 + Debug Server 日志取证」的科学调试法（即 TRAE-debugger skill 流程），禁止无运行时证据的猜测式修改。
- 标准步骤：
  1. 先列 3–5 个可证伪假设，每个假设对应明确观测点。
  2. 最小插桩：在现有代码关键路径加探针（用 `// #region debug-point <id>` 包裹），通过 fetch POST 上报本地 Debug Server（`http://127.0.0.1:7777/event`，body 含 sessionId/runId/hypothesisId/location/msg/data/ts）。插桩阶段不改业务逻辑。
  3. 启动 Debug Server（TRAE-debugger/tools/debug-server/python/debug-server.py --session <id> --outdir <项目外临时目录>），证据目录放在项目/watch 根之外（如 /tmp/trae-debug-<id>）。
  4. 请用户复现，读取日志（`curl -s http://127.0.0.1:7777/logs`，返回 list；NDJSON 在证据目录）按证据逐项判定假设 CONFIRMED/REJECTED。
  5. 基于证据落最小修复；必要时离线拉真实数据复现校验逻辑佐证。
  6. post-fix 复现对比验证（runId=post），证据确认解决后再清理所有探针、停 Debug Server、删调试记录与临时证据，并跑 tsc/类型检查。
- 关键教训：探针要精确到失败分支（记录失败原因+索引+字段值），并带上定位上下文（如 clipRoot/cameraId）；一次复现尽量采全。容器几何/网络等环境假象需与用户真实环境区分。
- 沟通：定位过程中如需用户操作（复现/切相机等），给出最简动作；下结论必须引用具体日志/数据证据。