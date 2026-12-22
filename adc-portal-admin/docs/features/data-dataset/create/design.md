# 数据集 - 新建数据集 设计文档

> 基于 `/Users/deepway/workshop/gitcode/design/dataset_v1.html` 第 1386-1506 行
> 颜色、间距、字号以原设计稿为准（CSS 变量见文件 `:root`）

## 1. 视图入口

- 路由：`/dataset?view=create`
- 入口：列表页「新建数据集」按钮 / 数据搜索圈选后「新建数据集」按钮（携带草稿）

## 2. 整体结构

```
┌─────────────────────────────────────────────────────┐
│  ← 新建数据集                                       │  ← 头部卡片
├─────────────────────────────────────────────────────┤
│  [① 选择来源] ── [② 基本信息] ── [③ Clip 确认校验] │  ← stepper
├─────────────────────────────────────────────────────┤
│                                                     │
│   <当前步骤的内容>                                  │
│                                                     │
├─────────────────────────────────────────────────────┤
│  [上一步]                       [取消] [下一步]     │  ← footer
└─────────────────────────────────────────────────────┘
```

外层最大宽度 1440px，水平内边距 24px。

## 3. 头部（`#pg-ds .detail-header`）

- 高度自适应，左对齐
- 「←」返回按钮：26×26 圆角 4 边框按钮，hover 时主色描边
- 标题：`新建数据集`，字号 17px / 600

## 4. 步骤条（`#pg-ds .steps`）

| 状态 | 圆圈 | 文字 |
|---|---|---|
| `pending` | 24×24 圆，白底 + 灰边 + 灰字 | 13px 灰 |
| `cur` | 24×24 圆，**主色填充** + 白字 | 13px 主黑，500 |
| `done` | 24×24 圆，成功色浅底 + 成功色边 + 成功色字（数字替换为 ✓） | 13px 主黑 |

- 连接线：`flex: 1`，高度 1px，灰底，左右 12px 边距，最小宽度 40px
- 三步标题：
  1. 选择来源
  2. 基本信息
  3. Clip确认与校验

## 5. Step 1：选择来源

### 5.1 来源卡片栅格

- 2 列网格，gap 12px
- 每张卡：
  - 高度自适应，最小约 96px
  - 内边距 16px
  - 1px 边框 + 6px 圆角
  - 默认白底灰边；hover 主色描边
  - **sel**：主色描边 + 主色浅底 + 2px 外阴影（`0 0 0 2px rgba(22,119,255,0.12)`）
  - **dis**：opacity 0.55，cursor not-allowed
  - 右上角 ✓ 圆形勾（16×16）：sel 时显示对勾（`::after` 4×8 边框旋转 45°）

### 5.2 三张卡内容

| 卡 | 标题 | 副文 | 状态 |
|---|---|---|---|
| MINING | ⛏ 从挖掘任务导入 `推荐` (blue tag) | 选择已完成的数据挖掘/筛选任务，将命中 Clip 一键固化为数据集。 | **可选**（默认 sel） |
| MANUAL | ☝ 人工圈选 | 从数据搜索引擎的检索结果中手工勾选 Clip，或粘贴 clip_no 清单批量入集。 | 可选 |
| DERIVED | ⚙ 系统衍生 `无需手工创建` (gray tag) | GT 数据集由系统自动衍生创建，来源固定为「系统衍生」；其他用途数据集可由挖掘任务 / 人工圈选创建。 | **dis** |

### 5.3 选中后的子配置区

**MINING 子配置**（margin-top 16px）
- 必填项「选择挖掘任务」下拉：
  - placeholder: `请选择已完成的挖掘任务`
  - hint: `仅展示「已完成」且尚未绑定数据集的挖掘任务（一个任务只能建一个通用数据集，新增命中通过追加版本入集）`
- 命中提示 alert（ok 类型，命中后才显示）：`该任务命中 586 个 Clip，全部满足入集条件（STANDARDIZED + ACTIVE）。`

**MANUAL 子配置**（margin-top 16px）
- 圈选结果 alert（ok 类型，从数据搜索带入时显示）：`已从数据搜索圈选 N 个 Clip，清单已自动填入。` + 「重新圈选」蓝色链接（点击回数据搜索）
- 「clip_no 清单」textarea（5 行）：`clip_E2520_0038_20260812_110002\n...`
- hint：`也支持：打开数据搜索引擎 → 检索 → 勾选结果 → 「创建数据集」`

## 6. Step 2：基本信息

2 列网格（gap 16 20），6 个字段。

| 字段 | 必填 | 控件 | 备注 |
|---|---|---|---|
| 数据集名称 | ✅ | input，placeholder `如：cutin_rainy_mining_0821` | 输入时实时触发 `previewNo()` |
| 数据类型（创建后不可变） | ✅ | 自定义 seg（见 6.1） | 2 个选项：Clip / SLICE_DATA |
| 用途 | ✅ | 自定义 radio-chip（见 6.2） | 5 个选项：通用/送标/训练/评测/仿真 |
| 创建人 | — | input，禁用 | 默认填充当前用户昵称 |
| dataset_no（自动生成） | — | input，readonly，灰底等宽字体 | oninput 时联动 |
| 描述（数据集卡片展示） | — | textarea，3 行 | 数据构成/挖掘口径/适用任务/注意事项… |

**字段要求标记**：label 前的 `*` 用 `--danger` 红色

**用途 hint**（label 下方）：`训练和评测只能选择有GT值的Clip数据`

**数据类型 hint**：`Clip=30s 标准化段（主链路）；SLICE_DATA=2min 事件切片（问题回查）`

### 6.1 自定义 seg（数据类型）

- 外层圆角 6 边框，内部 2 个分段
- 未选：白底灰字 12px，右边 1px 灰边
- 已选（on）：主色填充白字
- padding: 5px 14px
- 当前实现：原设计硬编码 `on` 状态；本项目应保留可点击切换

### 6.2 自定义 radio-chip（用途）

- padding: 5px 12px
- 1px 灰边 + 4 圆角 + 12px 字号 + 白底
- hover：主色边 + 主色字
- on：主色边 + 主色字 + 主色浅底
- 排布：flex-wrap gap 8px

## 7. Step 3：Clip 确认与校验

### 7.1 info alert

> 入集校验规则：Clip 须满足 process_status=STANDARDIZED 且 lifecycle_status=ACTIVE；同一版本内 Clip 去重。

- 类型 `info`：主色浅底 + 主色字 + `#91caff` 边
- padding 9px 12px，gap 8px
- 字号 12px，行高 1.6

### 7.2 KPI 卡片（3 张）

- 用 `.kpi-card`（与列表页同款）
- grid 改为 3 列（与原 ov-kpis 的 4 列不同）
- 3 个 label：待入集 Clip / 校验通过 / 跳过（状态不满足）
- value：默认主黑；「校验通过」success 色（`#52c41a`）；「跳过」warning 色（`#fa8c16`）

### 7.3 校验结果表（6 列）

| 列 | 宽度 | 内容 |
|---|---|---|
| Clip 编号 | auto | 等宽字体 inline code 样式 |
| 生命周期 | auto | tag: ACTIVE=green / 其他=gray |
| 质量状态 | auto | tag: PASS=green / WARNING=orange / FAIL=red / UNKNOWN=gray |
| 真值标注 | auto | tag: 有=green / 无=gray |
| 标注项目 | auto | 多个 outline tag 横向排列，无则「-」 |
| 校验结果 | auto | status-dot: green=可入集 / orange=跳过（状态不满足） |

- 行高 10px 12px（紧凑型列表）
- 表格底部可加一行省略提示行（如 `… 其余 576 条校验通过，略`，居中灰字 12px）

### 7.4 warn alert（底部）

> 创建后将生成 v1（BUILDING），不再增加数据时可以修改为 RELEASED 状态。

- 类型 `warn`：warning 浅底 + 橙字 + `#ffd591` 边
- margin-top 12px

## 8. Footer（`.create-foot`）

```
┌──────────────────────────────────────────────┐
│  [上一步]                  [取消]  [下一步]   │
└──────────────────────────────────────────────┘
```

- padding 12px 16px
- 上边 1px 浅边
- flex space-between，垂直居中
- 右侧 8px 间距
- 步骤 1 时「上一步」隐藏（`visibility: hidden` 占位，避免下一步时按钮位移）
- 最后一步「下一步」文案改为「完成创建」

## 9. 颜色变量（直接复用项目 design tokens）

| 用途 | 变量 | 值 |
|---|---|---|
| 主色 | `--primary` | `#1677ff` |
| 主色悬停 | `--primary-hover` | `#4096ff` |
| 主色浅底 | `--primary-bg` | `#e6f4ff` |
| 成功 | `--success` / `--success-bg` | `#52c41a` / `#f6ffed` |
| 警告 | `--warning` / `--warning-bg` | `#fa8c16` / `#fff7e6` |
| 危险 | `--danger` / `--danger-bg` | `#f5222d` / `#fff1f0` |
| 文字主/次/三 | `--text-primary/secondary/tertiary` | `#1f2329` / `#5f6368` / `#8a8f99` |
| 边框 | `--border` / `--border-light` | `#e5e6eb` / `#f0f1f3` |
| 卡片背景 | `--bg-card` | `#ffffff` |
| 页面背景 | `--bg-page` | `#f5f6f7` |
| 圆角 | `--radius` | `6px` |

> 本项目用 Element Plus，主题色和变量名一致，可直接复用 `:root` 变量或 EP token。

## 10. 与原实现的差异汇总（需调整）

1. ⚠️ **来源选择反转**：当前 MANUAL 是默认选，MINING 禁用；应改为 MINING 默认选且可选
2. ❌ **缺失 MINING 流程**：需新增「选择挖掘任务」下拉 + 命中提示
3. ❌ **Step 3 表格列错位**：原实现用了「车辆 ID / 处理状态」，设计稿是「真值标注 / 标注项目」
4. 🟡 **样式细节**：stepper 应换成自定义 stepper；KPI 卡应该用 `.kpi-card` 样式；alert 样式需对照
