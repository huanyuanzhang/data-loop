## Why

3D 信息覆盖层将配置字号按 2600px 视口换算为 `vw`，使常见笔记本和 1920px 屏幕上的实际文字远小于用户配置的字号，关键诊断信息难以快速辨认。需要提高默认显示字号，同时保持用户能够在设置中按需调整。

## What Changes

- 将信息覆盖层的响应式字号基准调整为 1920px，使默认字号在常见桌面视口按配置值显示，而在更宽视口继续等比例放大。
- 将所有覆盖层文本的硬性最小显示字号设为 8px，避免小屏或短面板自适应缩小时文字不可读。
- 当上方信息卡与右下 Safety 卡在短 3D 面板中会相交时，自动降低仅用于渲染的有效字号，直到两组卡片不再重叠。
- 将右下 Safety 布局改为右侧两列：Safety Control 独占左列；Safety Guardian 报警、Guardian 控制和 Safety Monitor 在右列从上到下堆叠。报警区只显示值为 `1` 的激活项；没有激活项时保留报警卡并显示“没有激活项”。
- 保持既有 `fontSize` 配置、10–24px 调节范围和已保存布局兼容性不变。
- 更新 3D 信息覆盖层长期文档，说明新的字号换算基准和可调节边界。

## Capabilities

### New Capabilities

- `three-dee-info-overlay`: 规定 3D 信息覆盖层在常见桌面视口的可读字号、短面板的自适应缩放及无重叠布局行为。

### Modified Capabilities

<!-- 无现有 OpenSpec capability；本次为新增的覆盖层文字可读性契约。 -->

## Impact

- `packages/suite-base/src/panels/ThreeDeeRender/InfoOverlayPanel.tsx` 的字体单位换算、渲染边界避让和 Safety 卡片编排。
- `packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts` 的 Safety Guardian 报警内容筛选和空状态。
- 不涉及 API、第三方依赖、i18n 或配置数据结构；既有布局中的 `scene.infoOverlay.fontSize` 继续有效。

## Documentation Target

更新既有 `docs/features/three-dee-info-overlay/`：在 `README.md`、`design.md`、`impl.md` 记录文字可读性决策、1920px 基准、短面板避让策略和配置兼容性；该 feature 已存在于 `docs/INDEX.md`，无需新增条目。归档前运行 `bash scripts/check-feature-docs.sh three-dee-info-overlay`。
