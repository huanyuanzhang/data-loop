# Autodrive 默认布局 — 产品设计

> 技术实现见 [README.md](./README.md)

## 解决的问题

自动驾驶团队需要一套开箱即用的默认布局，包含 Drive / Perception / PNC 三个视图，首次进入即可看到完整的数据面板，无需手动从空布局搭建。

## 为什么这样设计

- **可替换的 JSON 文件**：将布局配置放在 `packages/suite-web/public/autodrive-layouts.json`，替换文件即可更新默认布局，不需要改动任何代码。
- **仅新用户自动应用**：首次打开时（无任何已保存布局），自动将该布局设为默认。如果用户已有历史布局或配置，则不覆盖，直接使用用户的选择。
- **Tab 面板组织多视图**：Drive（驾驶总览）、Perception（感知数据）、PNC（规划控制）、NN Monitor（感知诊断）和“诊断面板”（车辆状态汇总）通过 Tab 面板切换，避免单屏信息过载。
- **版本化推送升级**：当默认布局发生较大调整（面板增删、结构变化）时，通过同步 bump `LayoutData.version` 与 `MAX_SUPPORTED_LAYOUT_VERSION`，让旧用户在下次启动时看到"升级到新默认布局"的提示，升级会新建 `Default v{N}` 并切换过去，旧布局保留；拒绝后下次启动仍会再提示一次。
- **双版本可见**：应用顶部 AppBar 显示构建时注入的 `package.json.version`，并在左侧高亮显示
  `/app_version.data` 的智驾发布版本前缀，方便现场同时确认车辆软件和可视化工具版本。

## 局限与方向

- 目前依赖 `fetch` 加载 JSON，在完全离线环境下可能失败（回退到内置 defaultLayout）。
- JSON 文件仅包含面板和 topic 配置，不支持 layout 之外的扩展参数（如数据源选择）。
- 未来可考虑支持 URL 参数指定自定义 JSON 路径，方便不同场景切换。
- 升级拒绝目前不落 profile，每次启动都会提示；如用户频繁拒绝，可考虑加"拒绝到指定版本"的持久化记录。
