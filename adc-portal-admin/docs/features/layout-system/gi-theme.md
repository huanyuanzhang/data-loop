# ADC Portal 视觉与开发约束

本文件是门户 Vue 3 / Element Plus 页面的完整设计契约。开发、审查和静态检查只依赖本仓库；不需要访问其他项目、安装 React/Ant Design 或读取外部模板。2026-10-20 已按视觉基准的主题源码、公共组件及浏览器计算样式复核。具体路由验收范围见 [覆盖审计](gi-theme-audit.md)，规范存在不代表全部路由已验收。

## 唯一实现入口

| 职责 | 文件 |
| --- | --- |
| 品牌、状态色阶和宿主默认主题 | `src/config/theme.ts` |
| 明暗颜色、Element 适配、公共表格/表单外观 | `src/styles/theme.scss` |
| 应用语义接口、字号、行高、间距和形状 | `src/styles/semantic.scss` |
| 外壳尺寸、响应式内容留白 | `src/styles/var.css` |
| 运行时主题与外观缓存 | `src/store/modules/app.ts` |
| 实际宿主外壳 | `src/layout/MicroLayout.vue` |
| 页面、列表、分页 | `ContentWrap`、`DataTablePage`、`Pagination` |
| 表单、弹窗 | Element 表单 / 公共 `Form`、`Dialog`、`AppDialog` |

颜色字面量只允许在主题入口。页面消费 `--app-*`，不能再定义 `--primary`、`--tagger-*`、`--ds-filter-*` 等主题。Element 的 `--el-*` 到应用语义的桥接集中维护；业务页需要适配组件时可以设置组件专用变量，但值仍来自 `--app-*`。主题别名定义在根作用域，传送到 body 的弹窗也能继承。

## 确定取值

### 颜色

| 语义变量后缀（前缀 `--app-color-`） | 浅色 | 暗色 |
| --- | --- | --- |
| primary | `#165dff` | `#366edc` |
| primary-bg | `#e6f1ff` | `#20345b` |
| primary-border | `#91bdff` | `#20345b` |
| primary-light-3（悬停） | `#4080ff` | `#5e90e8` |
| primary-active | `#0940d9` | `#2e59ad` |
| success / success-bg | `#00b42a` / `#dcf5de` | `#49aa19` / `#162312` |
| warning / warning-bg | `#ff7d00` / `#fff6e6` | `#d89614` / `#2b2111` |
| error / error-bg | `#f53f3f` / `#fff2f0` | `#dc4446` / `#2c1618` |
| link | `#1677ff` | `#1668dc` |
| text | `#1d2129` | `rgba(255,255,255,.85)` |
| text-secondary | `#4e5969` | `rgba(255,255,255,.65)` |
| text-tertiary | `#86909c` | `rgba(255,255,255,.45)` |
| text-quaternary（禁用/占位） | `#c9cdd4` | `rgba(255,255,255,.25)` |
| border / border-secondary | `#e5e6eb` / `#f2f3f5` | `#424242` / `#303030` |
| bg-container | `#ffffff` | `#141414` |
| bg-elevated | `#ffffff` | `#1f1f1f` |
| bg-layout | `#f5f7fa` | `#000000` |
| fill-alter（表头） | `#f7f8fa` | `rgba(255,255,255,.04)` |
| fill-tertiary | `rgba(0,0,0,.04)` | `rgba(255,255,255,.08)` |
| fill-quaternary（内部卡片） | `rgba(0,0,0,.02)` | `rgba(255,255,255,.04)` |

浅色菜单选中 `--app-menu-selected-bg: #e8f3ff`、悬停 `--app-menu-hover-bg: #f2f3f5`；暗色分别使用主色浅底和填充色。`info` 是中性说明色，不等于蓝色链接。所有状态的边框、悬停、按下值保存在 `GI_STATE_PALETTES`。默认 GI 使用确定色阶；用户自定义主色保留运行时派生，不在页面另写一套。

### 字体与形状

系统字体栈为 `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif`。正文、表格、表单、弹窗和消息共用；编号和代码用 `--app-font-mono`。

文字栅格化沿用浏览器默认 `auto`。不要设置 `-webkit-font-smoothing: antialiased` 或 `-moz-osx-font-smoothing: grayscale`：macOS 上会改变相同字体的视觉粗细，使表格正文显得细淡。对比字体时除了 family/size/weight/line-height，还要检查渲染设置；必要时用浏览器实际字体信息确认中文落到 PingFang SC，不能仅凭 font-family 字符串判断一致。不要靠增加全表字重补偿渲染设置差异。

| 用途 | 变量 | 字号 / 行高 / 字重 |
| --- | --- | --- |
| 正文、表格、表单 | `--app-font-size` / `--app-line-height-body` | 14px / 22px / 400 |
| 页面标题 | `--app-font-size-xl` / `--app-line-height-title` | 20px / 28px / 600 |
| 页面说明 | `--app-font-size-description` / `--app-line-height-description` | 13px / 1.5 / 400，secondary 色 |
| 卡片标题 | `--app-font-size-card` | 15px / 常规行高 / 600 |
| 弹窗标题 | `--app-font-size-lg` | 16px / 1.5 / 600 |
| 辅助文字、状态胶囊 | `--app-font-size-sm` | 12px；胶囊行高 1、字重 500 |
| 表头 | 正文字号与行高 | 14px / 22px / 600，secondary 色 |
| 按钮、菜单选中 | `--app-font-weight-medium` | 500 |

基础圆角 `--app-radius` 和 `--app-radius-lg` 均为 4px；页面面板 `--app-radius-surface`（兼容 `--app-surface-radius`）为 12px；胶囊为 `--app-radius-pill: 999px`；头像用 `--app-radius-circle: 50%`。边框宽 `--app-border-width: 1px`。内部卡片不使用阴影。

间距使用 `--app-space-{2,4,6,8,10,12,16,20,24,32,40,48,64}`；默认间距 `--app-space: 16px`，大间距 `--app-space-lg: 24px`。普通/小号/大号控件高分别为 32/24/40px。优先使用公共容器，不为每页重写这些取值。宽高、图表坐标、媒体比例属于业务几何尺寸，不机械替换成间距 token。

## 外壳

侧栏宽 240px，折叠为 72px；品牌区 56px；顶栏 48px，`line-height: normal`；页签区 45px；内容留白 16px，≤768px 为 12px。无页脚，菜单区内部滚动，品牌、顶栏和页签固定。

菜单行高 40px、全宽、零行间隙、零圆角，选中项字重 500、右侧 3px 主色线。不要恢复旧的 4px 外边距圆角菜单。菜单图标继续使用权限菜单配置，不复制模板导航或替换业务品牌。窄屏导航为抽屉，点击遮罩或导航关闭。窄屏顶栏保留租户、搜索、主题、配置和用户入口，收起次要全屏/密度/语言/消息按钮，避免主入口被挤出视口。

Wujie/iframe 入口由宿主提供确定的剩余高度：ElScrollbar 微应用专用 view、AppView、MicroAppHost、WujieView 逐层传递 100%，wujie-app 使用块级显示；子应用负责内部内容滚动。普通本地页面继续自然高度滚动，不统一锁定所有 Scrollbar view。

## 页面、表格与筛选

普通页使用 `ContentWrap`；内边距 20px 24px 24px；标题与内容同框。列表使用一个 `DataTablePage`；16px 内边距、12px 圆角、1px border 色边框。标题下留 12px 并用 secondary 边框分隔；筛选上下 12px；工具栏 12px 0 4px；分页顶部 margin 8px、padding 12px 和分隔线。组合子组件不重复包卡片；分页不独立成卡。

```vue
<DataTablePage title="任务列表" description="查看任务及其运行状态">
  <template #filter>
    <el-form :model="query" inline label-width="80px" @submit.prevent>
      <el-form-item label="名称"><el-input v-model="query.name" clearable /></el-form-item>
      <!-- 筛选操作行只放查询与重置 -->
      <el-form-item class="portal-filter-actions">
        <el-button @click="resetQuery">重置</el-button>
        <el-button type="primary" @click="getList">查询</el-button>
      </el-form-item>
    </el-form>
  </template>
  <!-- 表格相关操作：放在表格右上方，贴近表格 -->
  <template #toolbar>
    <div class="table-actions">
      <el-button type="primary" @click="openCreate">新建</el-button>
      <el-button :disabled="checkedIds.length === 0" @click="handleDeleteBatch">批量删除</el-button>
      <el-button :loading="loading" @click="getList">刷新</el-button>
    </div>
  </template>
  <template #default="{ tableHeight }">
    <el-table border :height="tableHeight" :data="list" @selection-change="handleSelectionChange">
      <el-table-column type="selection" width="55" />
      <el-table-column prop="name" label="名称" min-width="180" show-overflow-tooltip />
      <el-table-column label="操作" fixed="right" width="120" />
    </el-table>
  </template>
  <template #pagination>
    <Pagination v-model:page="query.pageNo" v-model:limit="query.pageSize"
      :total="total" @pagination="getList" />
  </template>
</DataTablePage>
```

按钮归属按“离谁近放谁旁边”划分，三类操作不能混放：

| 区域 | 放什么 | 位置 |
| --- | --- | --- |
| 筛选操作行 `.portal-filter-actions` | 只放「查询/搜索/确认」和「重置」 | 贴最后一个栅格列：末行有空位时与字段同行，行满时另起一行落行尾 |
| `#toolbar` | 与表格数据相关的操作：新建行、导入、导出、上传、批量删除、批量配置、展开/折叠、刷新、每页条数 | 表格右上方，整行右对齐；内容用 `<div class="table-actions">` 包裹 |
| `#actions` | 与表格数据无关的页面级入口（如「新建发布」这类独立向导、返回列表） | 面板头部右侧，与标题同一行 |

- 查询/搜索/确认按钮使用 `type="primary"`；重置使用默认按钮。二者顺序不强制，但同一项目内保持一种（推荐左重置、右查询）。
- 筛选操作行必须用 `<el-form-item class="portal-filter-actions">`，由公共样式负责贴末列、右对齐与 8px 间距；禁止在 `el-form` 上写内联 `display:flex; justify-content: space-between`，也禁止把按钮塞进自建 `div` 里靠 `justify-content` 摆放（内层 div 收缩宽度后按钮会停在左侧）。
- `DataTablePage` 未显式传 `title` 时，会用当前路由的菜单标题补位（弹窗内嵌列表与 `embedded` 不补），避免只有右上角按钮、左侧空白的头。页面有自己的业务名称时仍显式传 `title`。
- 新增/导出/批量删除等按钮**不得**留在筛选操作行，也**不要**默认放页面头部：它们操作的是表格数据，统一放表格右上方 `#toolbar`，用 `<div class="table-actions">` 包裹以获得整行右对齐。只有不针对表格数据的页面级入口才用 `#actions`。

- 筛选沿用左侧标签。公共 inline 表单使用统一栅格：默认 4 列，视口 ≥1920px 时 5 列，≤1280px 时 3 列，≤1024px 时 2 列；字段间距横向 24px、纵向 12px。控件统一撑满单元格，业务页的 `!w-240px` 等固定宽度会被覆盖，保证各行列起点一致。
- 左侧标签的 `label-width` 必须容纳最长标签：Element 标签右侧固定 12px 内边距，14px 汉字在当前字体栈实测约 14.28px/字，`68px` 只够 3 个汉字，4 个汉字（「用户名称」「创建时间」）会折行并把最后一个字挤到第二行。筛选表单不小于 `88px`，更长标签按 `字数 × 14.3 + 12` 估算加大（例：「切片数据(CLIP)」用 `120px`）；不要用 `white-space: nowrap` 隐藏溢出，也不要为此改成顶部标签。
- 日期范围类控件（`daterange` / `datetimerange` / `monthrange`）占两列；需要额外宽度的字段可加业务类 `grid-column: span 2`。
- 小屏筛选折叠由公共 `DataTablePage` / `useResponsiveFilters.ts` 默认提供：宽度 ≤1536px 或高度 ≤900px 且标准筛选超过两行时，按实际栅格列数和字段跨度收起后续字段，预留末两列给操作区，使收起后的字段与操作区合计不超过两行。两行以内和大屏不显示折叠按钮。单个 inline 表单及其直接表单项（含组合子组件）自动接入，末项必须是 `.portal-filter-actions`；多表单和自定义结构保留原布局，可用 `:responsive-filters="false"` 明确关闭。
- 公共「展开筛选 / 收起筛选」属于结构控制，自动放在 `.portal-filter-actions` 的查询按钮前，视觉和键盘顺序一致，不放表格工具栏；业务页仍只写查询/重置。折叠不卸载表单项、不清空值、不请求数据，保留原查询、重置和 URL 行为。可选 `active-filter-count` 由业务模型提供已选字段数，范围/多选各算一项，不计分页和排序。窗口尺寸、异步字段和页签激活后重新计算，业务页不要重复实现。
- 筛选操作行 `.portal-filter-actions` 固定贴最后一个栅格列：末行有空位时与字段同行，行满时自动另起一行并落在行尾。不要再用 `flex: 1 0 100%` 或内联 flex 布局排布筛选按钮。不要负 margin 抵消容器 padding；内容区需 `min-width: 0`。
- 普通表格 `height="100%"`，中间包装层要有确定高度；虚拟表格使用插槽的数字 `tablePixelHeight`，随容器/激活重测。不能用默认 280px、一次性窗口测量或强制刷新修复高度。页面级列表按页头、筛选、工具栏、分页实测高度加至少 5 行表体（`getTableContentHeight(5)`，可用 `min-rows` 调整）计算面板高度；窗口不足时面板增高并由外层滚动，不能把表体压到一行以下。视口高度 ≤560px 时公共组件收紧面板、筛选、工具栏和分页的纵向留白，优先保证首屏可见 5 行；更矮的窗口仍由外层滚动兜底。`auto-height` / `content-height` 工作台模式不受此限制。
- 表格只作为页面一部分的工作台/检索页（如 `data-mining/search`）不强制整屏列表：`DataTablePage` 传 `auto-height` 和 `content-height`（用 `getTableContentHeight(rows)` 按行数换算）固定表体区域，表格用 `height="100%"`。不要用 `max-height`，否则表格会随结果条数收缩；弹窗、抽屉内表格仍按自身约束使用 `max-height`。
- 紧凑表格单元格 padding 为纵向 8px、横向 8px；单行表头 39px。表头保留 1px `--app-color-border` 竖向分隔线，作为调整列宽的可见边界；表体仅保留横向分隔线。不要用覆盖全部 `.el-table__cell` 的方式一起隐藏表头边线。
- 普通 Element 表格开启 `border`，并保留列默认 `resizable` 行为；Element 的原生列宽拖动依赖 `border`，不能只画一条没有拖动行为的装饰线。公共 `Table` 默认开启；虚拟表格或确有固定尺寸要求的特殊工作区按其组件能力单独处理。
- 表格正文 text 色、表头 secondary 色和 fill-alter 底；操作列固定右侧，长编号省略并提供全文提示；状态用 `DictTag` 或 `portal-status-chip`（22px 高、0 10px 留白、柔和底、不带圆点）。
- 分页总数在左，24px 无实底页码及每页条数在右；保留服务端分页、总数、已有 URL/游标行为。禁止二次客户端切片。
- 筛选分页状态沿用 `useUrlQuery` 或 `useUrlTableState`；新增样式任务不能重写字典、请求、菜单或枚举来源。

## 表单与弹窗

普通表单沿用 Element 表单/公共 `Form` 的模型、校验、插槽和接口。控件默认 32px、圆角 4px、14px 字体，标签 text 色。布局差异由公共组件维护；不要在单页将正文、控件或标签改成另一套字号。

所有弹窗使用 `Dialog` / `AppDialog`；正文默认最大高 `calc(100dvh - 220px)` 并内部滚动，页脚始终可见、右对齐。正文 20px 留白；页脚 12px 20px；标题 16px/600。保留已有 `width`、`maxHeight`、`scroll`、全屏、插槽和 `before-close`。表格/表单主题必须覆盖传送到 body 的弹窗。

表单/表格类业务弹窗默认不响应遮罩点击关闭，避免误点空白丢失填写内容（`AppDialog` 已内置该默认值）；确需点击遮罩关闭时显式传 `:close-on-click-modal="true"`。Esc、关闭按钮和 `before-close` 仍按现有 loading 保护生效。

```vue
<Dialog v-model="visible" title="编辑任务" :loading="saving">
  <el-form :model="form" :rules="rules" ref="formRef"><!-- 原有字段 --></el-form>
  <template #footer>
    <el-button :disabled="saving" @click="visible = false">取消</el-button>
    <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
  </template>
</Dialog>
```

请求中禁止关闭、遮罩、Esc、全屏切换，取消按钮也禁用。只读详情无需虚构提交状态。ECharts 图表内部配置（配色、坐标、系列及交互）保留业务原值，页面 UI 改造只处理外层容器，不机械替换为门户主题变量。Canvas 不识别 CSS 变量；原有图表配色按文件与值登记静态检查例外。 图表渐变不得把不同端点替换成同一色值；圆心、遮挡层需要不透明底色。表示当前阶段的脉冲等功能动画不能按装饰阴影清空。JSON/代码正文使用公共 `--app-code-*` 色板，不使用禁用文字色；差异行背景也保留代码阅读色板。业务配色如真实像素、装修器导出色板保留业务含义。

## 静态检查与验收

```sh
pnpm check:ui                 # 同 pnpm check；不自动修改文件
node scripts/check-ui.mjs --json
pnpm ts:check
pnpm build:test
```

`check:ui` 扫描 views/components/layout/styles 的 Vue、CSS、SCSS、TS、TSX：检查 CSS/内联硬编码颜色、圆角、字体、阴影、旧变量；检查数字字号和固定色 UnoCSS 工具类、脚本样式颜色、未定义的 app 变量、页面自建 app 主题和原生 el-dialog。主题入口允许定义 token。业务例外必须在 `scripts/ui-exceptions.json` 列出精确文件、规则、取值和理由；不能整目录忽略装修器 UI。

`font-rendering-override` 同时检查主题入口，禁止强制灰阶字体平滑，避免再次出现相同字号和字体却显得细淡的偏差。`table-resize-border` 检查直接位于 DataTablePage 内的普通 el-table 是否开启原生列宽拖动所需的 border；组合组件中的表格仍需继续追踪源码检查。

检查不能证明布局、数据、全部动态字符串、图表回调配色或浏览器视觉正确；间距仍需按上文审查。检查通过不等于全部路由验收。类型检查、构建和浏览器检查分别报告，历史结果不能当作当前验证。

浏览器至少核对本次实际路由：正常/长数据、筛选换行、内外滚动、分页、切页签再返回、窗口尺寸变化、明暗切换；弹窗核对长正文和提交中关闭保护。记录路由 → 实际组合组件 → 检查方式/结果 → 未覆盖项。外部 Wujie/iframe 只检查宿主容器；本地 `dataset`、`label`、`data-label` 不按名称排除。
