## 1. 响应式字号修复

- [x] 1.1 将信息覆盖层 px 到 vw 的统一参考宽度改为 1920px，并确认字段值在 1920px 宽视口按配置字号渲染。
- [x] 1.2 保持现有最小字号保护和 ≥2560px 宽屏媒体查询，并通过代码审查确认标签、legacy 文本及缺失 Topic 提示仍复用同一换算路径。
- [x] 1.3 为上方和右下覆盖层组增加运行时边界测量与临时有效字号；在短面板中避免相交，面板空间恢复后还原配置字号，并确认不回写持久化 layout。
- [x] 1.4 将右下 Safety 区作为整体右对齐并重排为 Safety Control 左列、Guardian 报警/Guardian 控制/Safety Monitor 右列；只渲染值为 `1` 的 Guardian 报警项，无激活项时保留报警卡并显示“没有激活项”，并确认后两块仍完整显示。
- [x] 1.5 将统一 CSS 字号下限及短面板有效字号下限设为 8px，确保标签、字段值、legacy 文本和缺失 Topic 提示都不低于该值，且不改变持久化 `fontSize` 配置。

## 2. 验证与长期文档

- [x] 2.1 对受影响的 suite-base 包运行定向 TypeScript 无输出检查，并用 CDP 确认所有覆盖层文本的计算 CSS 字号不低于 8px，同时原有 Safety 布局和短面板无重叠行为不回归。
- [x] 2.2 更新 `docs/features/three-dee-info-overlay/README.md`、`design.md` 和 `impl.md`，记录 1920px 基准、8px 物理字号下限、短面板临时缩放、贴右的两列 Safety 布局、报警空状态和设置兼容性；`docs/INDEX.md` 无需更新既有条目后，运行 `bash scripts/check-feature-docs.sh three-dee-info-overlay` 并确认通过。
