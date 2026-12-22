# three-dee-info-overlay Specification

## Purpose
确保 3D 面板的信息覆盖层在常见桌面视口保持可读的文字尺寸，并让已保存的字号偏好持续生效。

## Requirements

### Requirement: 配置字号在常见桌面视口可读

系统 SHALL 将信息覆盖层的 `fontSize` 配置值作为 1920px 宽桌面视口的显示基准；标签、字段值、legacy 多行文本和缺失 Topic 提示 MUST 使用同一响应式基准派生字号。

#### Scenario: 任意视口的最小字号

- **WHEN** 小视口或短面板自适应缩小覆盖层字号
- **THEN** 标签、字段值、legacy 多行文本和缺失 Topic 提示的实际 CSS 字号均不得小于 8px

#### Scenario: 默认字号显示在 1920px 宽视口

- **WHEN** 信息覆盖层使用默认 13px 字号并渲染在 1920px 宽视口
- **THEN** 字段值的显示字号为 13px，且辅助文字仅按既有层级差缩小

#### Scenario: 宽屏保持响应式放大

- **WHEN** 信息覆盖层在宽于 1920px 的视口渲染
- **THEN** 文字按视口宽度相对 1920px 基准等比例放大，不低于既有最小可见字号

### Requirement: 覆盖层组在短面板中不重叠

当上方信息卡与右下 Safety 卡的渲染边界在 3D 面板内相交时，系统 SHALL 自动降低仅用于本次渲染的有效字号，直到两组卡片不再占用相同的可视区域或达到 8px 下限；系统 MUST 保留已保存的 `fontSize` 配置值不变。

#### Scenario: 长内容与 Safety 覆盖层共存

- **WHEN** 一个较短的 3D 面板同时显示长的 Chassis、Planning 或 Control 文本和右下 Safety 卡
- **THEN** 所有覆盖层文字保持在面板边界内，且上方卡与右下卡不发生视觉重叠

#### Scenario: 面板恢复足够高度

- **WHEN** 3D 面板尺寸变化到上方卡与右下卡在配置字号下不再相交
- **THEN** 系统恢复使用用户配置的字号，而不修改保存的 layout

### Requirement: 右下 Safety 卡片顺序、右对齐与报警筛选

系统 SHALL 将右下 Safety 区作为整体贴靠 3D 面板右侧，并排为两列：左列只显示 Safety Control；右列从上到下依次显示 Safety Guardian 报警、Safety Guardian 控制和 Safety Monitor。Safety Guardian 报警 MUST 仅列出值为 `1` 的激活报警项；当没有激活报警项时，系统 MUST 保留报警卡片并显示“没有激活项”。Safety Guardian 控制和 Safety Monitor MUST 保持显示其全部既有字段。

#### Scenario: 存在激活的 Guardian 报警

- **WHEN** Safety Guardian 的一个或多个报警字段值为 `1`
- **THEN** 第二列顶部仅显示这些值为 `1` 的报警字段，随后依次显示完整的 Guardian 控制和 Safety Monitor 内容

#### Scenario: 没有激活的 Guardian 报警

- **WHEN** Safety Guardian 的全部报警字段都不为 `1`
- **THEN** 系统在右列顶部渲染 Guardian 报警卡片，其内容为“没有激活项”，并继续显示完整的 Guardian 控制和 Safety Monitor 内容

#### Scenario: Safety Control 位于第一列

- **WHEN** 右下 Safety 区同时存在 Safety Control 和其他 Safety 信息
- **THEN** 双列组贴靠 3D 面板右侧，Safety Control 位于其中左列，且 Guardian 报警、Guardian 控制、Safety Monitor 不与其并列到左列

### Requirement: 已保存字号配置兼容

系统 MUST 保持 `scene.infoOverlay.fontSize` 的现有数据格式和 10–24px 可调范围，使用户已保存的 layout 无需迁移即可按新可读性基准显示。

#### Scenario: 加载已有 layout

- **WHEN** 用户加载含有效 `scene.infoOverlay.fontSize` 值的既有 layout
- **THEN** 系统保留该数值并以新的响应式基准渲染覆盖层文字
