# theme

## 基本信息

- 目录：`packages/theme`
- 包名：`@lichtblick/theme`
- 源码/脚本文件数：2026
- 文件索引：[查看文件索引](../packages-files/theme/index.md)

## 这个包干什么

`theme` 是 Lichtblick 的共享视觉系统，负责 MUI 主题、色板、字体和组件级覆盖。

## 为什么单独成包

这样 Web、Desktop 和 `suite-base` 都能共享统一的视觉变量与组件行为。

## 对外入口与导出

主要导出：

- `createMuiTheme`
- `palette`
- typography 相关导出

## 数据如何组织

它主要组织的是设计 token 和主题覆盖，而不是运行时业务状态。

## 主要模块与职责分层

- `createMuiTheme`
- `palette`
- `typography`
- `components/Mui*`：组件级主题覆盖

深色主题的全局页面背景由 `palette.dark.background.default` 提供，当前为 `#202a33`；控制面板使用
`background.paper`（`#26343e`），菜单和 Header 使用 `background.menu` / `appBar.main`
（`#2b3945`），保留页面层次和边界。3D 视图未配置独立背景时复用
`background.default`，因此会随明暗主题切换，不应在默认 layout 中写死 `scene.backgroundColor`。

## 关键文件

- `packages/theme/src/index.ts`
- `packages/theme/src/createMuiTheme.ts`
- `packages/theme/src/palette.ts`
- `packages/theme/src/typography.ts`

## 如何使用

由 `suite-base` 的主题 Provider 和平台包的外层样式逻辑统一消费，不建议各业务模块自行拼装主题。

## 依赖与被依赖关系

主要被 `suite-base`、`suite-web` 和 `suite-desktop` 使用。

## 修改建议与风险

修改 palette、typography 或 MUI override 会广泛影响 UI 外观，应优先从设计 token 层收敛变化。
