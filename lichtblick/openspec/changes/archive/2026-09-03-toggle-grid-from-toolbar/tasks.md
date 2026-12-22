## 1. 网格工具栏状态与配置更新

- [x] 1.1 在 3D 面板容器中从当前 `layers` 配置派生自定义 `foxglove.Grid` 实例集合、是否存在网格以及“任一可见”的工具栏激活态；验证无 Grid、全部隐藏、至少一个可见三种状态均得到预期结果。
- [x] 1.2 实现网格工具栏回调，向当前面板所有自定义 Grid 实例分发与设置面板相同的 `visible` 更新动作；验证非 Grid 图层以及 Grid 的尺寸、颜色、位姿和距离辅助设置不被改写，并立即刷新已有 Grid renderable。
- [x] 1.3 将网格状态和切换回调传入 `RendererOverlay`，并在 3D 工具栏以与信息覆盖层一致的图标、选中色和测试标识渲染；验证按钮仅在存在自定义 Grid 时显示。

## 2. 文案与定向验证

- [x] 2.1 在 `threeDee` 英文和中文命名空间增加显示/隐藏网格 tooltip 文案；验证 i18n 类型检查可解析两个键。
- [x] 2.2 为工具栏组件和/或纯状态辅助逻辑增加定向测试，覆盖按钮的显示条件、激活态、批量隐藏、批量显示、旧布局 `visible` 兼容及其他图层/字段不变；验证测试断言覆盖全部规格场景。
- [x] 2.3 运行 `yarn tsc --noEmit -p packages/suite-base/tsconfig.json`（或项目等价的受影响包 TypeScript 检查），并执行不依赖浏览器 CDP 的轻量定向验证；验证命令未出现本功能路径新增错误；仓库既有测试 mock 缺失和 Plot 隐式 `any` 错误仍使完整包检查退出失败。

## 3. 长期文档同步

- [x] 3.1 更新 `docs/features/grid/README.md`、新建并更新 `docs/features/grid/design.md`、更新 `docs/features/grid/impl.md` 以及 `docs/INDEX.md`，记录工具栏入口、Grid 集合切换语义、无 Grid 状态、旧布局兼容、数据网格排除范围和验证结论；已运行 `bash scripts/check-feature-docs.sh grid` 并确认成功。
