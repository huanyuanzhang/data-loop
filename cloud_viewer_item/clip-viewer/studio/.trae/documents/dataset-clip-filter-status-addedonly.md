# Dataset 入口 Clip 筛选设计：状态（status）+ 增/全（addedOnly）

> 范围：仅 `src=dataset` 跳转入口。本文档为设计稿，不含代码实现。
> 结论速览：头部改「双行」布局容纳新控件；两个新控件均为**提交制查询过滤器**，复用现有版本切换的草稿确认 / 竞态防护 / 分页重置机制；`addedOnly` 现状确认为固定 `true`（增）。

---

## 1. 需求拆解与确认

| # | 需求 | 设计结论 |
|---|------|----------|
| 1 | `src=dataset` 时，clip 下拉头部增加「状态」下拉，位于版本下拉左侧 | 头部第二行（筛选行）：`[增/全] [状态 ▾] [版本 ▾]`，顺序满足要求 |
| 2 | 状态值 `AVAILABLE` / `UNAVAILABLE`，默认不选 = 查全部 | 三态：未选（不传 `status`）/ AVAILABLE / UNAVAILABLE；菜单含「全部」项用于清除 |
| 3 | `GET /admin-api/data/dataset/clips` 增加入参 `status` | 前端仅在选中时追加 `status`；后端契约见 §4.3（后端在 adc-data-management，非本仓库） |
| 4 | 状态下拉左侧增加 switch，显示「增/全」 | 20px 高双段迷你开关（segmented），左段「增」右段「全」，高亮当前态 |
| 5 | 当前默认是否 `true`？true=增 / false=全 | **确认属实**：`fetchDatasetClips` 默认 `addedOnly=true`（api.ts L266），pager 两处调用（L216/L252）均未覆盖，注释明示"前端当前固定传 true"。switch 初始 = 增 |
| 6 | switch 对应入参 `addedOnly` | 始终显式传 `addedOnly=true|false`（与现状一致，仅由固定值变为受控值） |

---

## 2. 现状分析（关键链路）

```
?src=dataset&dataset_no&dataset_version[&dataset_id]
  → App.tsx 解析 entrySource(kind='dataset')
  → ViewerPage index.tsx L966 useDatasetClipPager(datasetNo, versionNo, datasetId, isActive, applyExternal)
  → L1053 clipBar = <ClipSwitchBar pager={...}>（仅 clipQueue.sourceType==='dataset' 时传 pager）
  → DataSourceSection.clipBar → 左栏输入框下方 .clipbar
  → 点开 clip 下拉 .clipbar-menu，头部 .clipbar-menu-head：
      [本次获取 N 个 Clip] …… [版本 pill ▾] [← 页码 →]
```

- 版本下拉 / 翻页均为**提交制**：请求第 0 页 → `applyExternal`（有编辑中草稿先弹确认）→ 确认后才更新 `selectedVersion` 并重置 `cursorStack` / `pageCache`；取消则停留原状态（useDatasetClipPager L176-L272）。
- 竞态防护：请求序号 `seqRef` + `AbortController` + `isActive` 守卫 + `pendingPageRef` 哨兵（-1 = 在途，阻断翻页/再切换）。
- 游标分页：`cursor = 上一批最后一条 itemId`，`nextCursor=null` 表示取完；**游标与页缓存只在「同一查询条件」内有效**。
- 入队过滤：`buildQueueItems` 丢弃 `bosUrl` 为空的条目（L58-L74）——**已确认保留**（产品决策：bosUrl 为空的数据必须过滤），见 §5 风险①。

### 宽度预算（为什么单行放不下）

左栏初始宽 358px（ViewerLayout `LEFT_INIT`，可拖拽）。下拉菜单内容可用宽 ≈
`358 − 28(section padding) − 14(clipbar padding+border) − 24(head padding) ≈ 292px`。

| 控件 | 估算宽 |
|------|--------|
| 「本次获取 15 个 Clip」文案 | ~110px |
| 增/全 switch | ~44px |
| 状态 pill（UNAVAILABLE 最长） | ~100px |
| 版本 pill（value max-width 96px） | ~125px |
| 翻页 ← 1 → | ~64px |

单行全量 ≈ 450px ≫ 292px，必然溢出；即使删掉冗余计数文案（触发器已显示 `i / N`），最坏仍 ≈ 350px。**必须重构头部布局。**

---

## 3. 布局方案（注意事项的解法）

### 推荐：头部双行 —— 计数行 + 筛选行

```
┌────────────────────────────────────────┐
│ 本次获取 15 个 Clip          [←] 1 [→] │ ← 行1：计数 + 翻页（现状保留）
├────────────────────────────────────────┤ ← 细分割线
│ [增|全]  [状态 ▾]  [V1 ▾]              │ ← 行2：筛选行（仅 dataset 渲染）
├────────────────────────────────────────┤
│ 1  clip_xxx   L4-19106   …             │ ← clip 列表（不变）
│ 2  …                                   │
└────────────────────────────────────────┘
```

- **行2 左起顺序固定：增/全 switch → 状态下拉 → 版本下拉**，严格满足需求 1/4 的相对位置。
- 版本 pill 从行1 移入行2（`margin-left:auto` 取消）；翻页留行1 右侧，语义清晰：行1 = 「结果导航」，行2 = 「查询条件」。
- 行2 预算：44 + 100 + 125 + gap 12 ≈ 281px ≤ 292px，最坏情况可容纳；另加 `flex-wrap: wrap` 兜底（极窄拖拽时换行而非溢出），pill 文本 `ellipsis + title` 防长版本号/长状态值。
- 非 dataset 来源：不渲染行2，头部与现状完全一致（零回归面）。
- 视觉：行2 用浅底（`hsl(var(--secondary))` 低透明）+ 上边框 1px，控件高度统一 20px、圆角 5px、mono 10.5px，与现有版本 pill 同族，观感为一条「筛选工具栏」，高级且不拥挤。

### 备选（不推荐）

| 方案 | 问题 |
|------|------|
| B 单行 + 删计数文案 | 最坏宽度仍超预算；长版本号场景溢出 |
| C 收纳进「筛选」漏斗弹层 | 控件被隐藏，违背"头部可见、固定左右顺序"的需求 |
| D 加宽左栏 | 侵占主视图，且拖拽窄化后问题复现 |

---

## 4. 详细设计

### 4.1 控件规格

**增/全 switch（addedOnly）**
- 形态：双段迷你 segmented（非圆形 knob switch），两段文字「增」「全」，当前段高亮（primary 文字 + primary-soft 底），另一段 muted。
- 初始：`增`（true）。点击另一段即发起切换；当前段点击无效。
- tooltip：`增：仅本版本相对上一版本新增；全：截至本版本全部数据（去重）`。
- 禁用：`busy || pager.loading || 切换在途`（与版本 pill 同规则）。

**状态下拉（status）**
- 形态：与版本 pill 同款紧凑触发器 + 向下浮层菜单（复用 `.clipbar-version-btn / -menu / -item` 样式族）。
- 触发器文案：未选 → `状态`（muted，表示全部）；选中 → `AVAILABLE` / `UNAVAILABLE`（primary，mono，max-width ~92px ellipsis + title 全值）。
- 菜单三项：`全部`（清除选择）/ `AVAILABLE` / `UNAVAILABLE`，选中项带 CheckCircle2，与版本菜单一致。
- 初始：未选（不传 `status`，查全部）。选「全部」或再次点击当前值 → 清除。
- 关闭行为：并入 ClipSwitchBar 现有单一全局 mousedown/Esc 监听（新增 `statusOpen`，Esc 优先级：status > version > clip 菜单）。

### 4.2 状态模型与数据流（核心）

两个新控件与版本切换**同构**：都是「改变查询条件 → 重拉第 0 页 → 确认后重置分页」。在 `useDatasetClipPager` 内统一建模，避免三套重复逻辑。

```
新增提交制状态：
  committedStatus: '' | 'AVAILABLE' | 'UNAVAILABLE'   // '' = 全部，初始 ''
  committedAddedOnly: boolean                          // 初始 true

统一切换入口（内部复用现有 switchVersion 骨架）：
  switchQuery(patch: { versionNo?, status?, addedOnly? })
    1 守卫：enabled / pendingPageRef!==null / 与当前提交值相同 → return
    2 abort 在途请求；seq++；pendingPageRef = -1；loading = true
    3 fetchDatasetClips(datasetNo, patch.versionNo ?? selectedVersion, {
        cursor: undefined,               // 恒第 0 页
        addedOnly: patch.addedOnly ?? committedAddedOnly,
        status:   patch.status   ?? committedStatus,
        signal })
    4 响应守卫（seq / isActive）→ commitFilterSwitch：
        - buildQueueItems 为空 → toast「当前筛选条件下暂无可用 clip」，
          pending 清零，停留原条件原页（与版本切换空态一致）
        - applyExternal(items, 'dataset', '<条件摘要> 第 1 页（N 个 clip）', cb)
          确认 → cursorStack=[null]、pageCache 清空并写入第 0 页、
                 page=0、committed=结果、提交 patch 中各字段
          取消 → 全部状态不变（提交制天然回滚，UI 无需额外处理）
```

- 对外 API：`switchVersion` 保持签名不变（内部转调 `switchQuery({versionNo})`）；新增 `switchStatus(target)`、`switchAddedOnly(target)`；result 暴露 `status`、`addedOnly`（均为提交值）。
- **条件正交**：切版本保留当前 status/addedOnly；切 status/addedOnly 保留当前版本。任一条件变化都重置游标栈与页缓存（游标 `itemId > cursor` 依赖结果集，条件变了旧游标/旧缓存全部失效）。
- `gotoPage` 与入口自动拉首页 effect：请求统一携带 `committedStatus / committedAddedOnly`（加入 useCallback deps）；首页默认参数即 `addedOnly=true`、无 `status`，与现状行为完全一致。
- 草稿确认：完全复用 `applyExternal`（编辑中草稿 → ClipSwitchConfirmDialog；确认/取消经 onSettled 回写），不新增弹窗。
- UI 显示提交值（与版本 pill 一致）：在途/待确认期间控件禁用，用户看到的始终是「已生效条件」，取消零闪烁。

### 4.3 API 变更

**前端 `services/api.ts`**（调用点仅 useDatasetClipPager 两处，重构安全）：

```ts
export type DatasetClipStatus = 'AVAILABLE' | 'UNAVAILABLE'

// 位置参数已达 6 个，继续追加不可维护 → 收敛为 options 对象
export async function fetchDatasetClips(
  datasetNo: string,
  versionNo: string,
  opts: {
    cursor?: number
    limit?: number            // 默认 DATASET_CLIPS_PAGE_SIZE = 15
    addedOnly?: boolean       // 默认 true，始终显式发送
    status?: DatasetClipStatus | ''  // 空/缺省 = 不发送该参数（查全部）
    signal?: AbortSignal
  } = {},
): Promise<DatasetClipPage>
```

请求参数表（GET `/admin-api/data/dataset/clips`）：

| 参数 | 必填 | 说明 |
|------|------|------|
| datasetNo | 是 | 现状不变 |
| versionNo | 是 | 现状不变，原样透传 |
| limit | 否 | 默认 15，现状不变 |
| cursor | 否 | 首页不传，现状不变 |
| addedOnly | 是（显式） | `true`=增 / `false`=全；由固定 true 变为受控 |
| **status** | **否（新增）** | `AVAILABLE` / `UNAVAILABLE`；**未选不传** = 全部 |

**后端契约（adc-data-management，非本仓库，需同步后端）**：
- `status` 可选枚举，缺省/null = 不过滤；与 `addedOnly`、版本游标分页正交组合。
- 需后端确认：过滤后 `nextCursor` 仍按「过滤后结果集最后一条 itemId」生成，保证游标分页在筛选条件下自洽。
- 网关白名单 / `tenant-id` 头机制不变。

### 4.4 改动清单

| 文件 | 改动 |
|------|------|
| `cloud_viewer/src/services/api.ts` | `fetchDatasetClips` 签名收敛为 options；新增 `DatasetClipStatus` 类型；`status` 非空才 set |
| `cloud_viewer/src/types/index.ts` | （可选）`DatasetClipStatus` 若放 types 则此处导出；`DatasetClipItem` 无需改 |
| `cloud_viewer/src/hooks/useDatasetClipPager.ts` | 新增 committedStatus/committedAddedOnly；`switchVersion` 泛化为 `switchQuery` + `commitFilterSwitch`；新增 `switchStatus/switchAddedOnly`；`gotoPage`/首页 effect 携带筛选；result 扩展 |
| `cloud_viewer/src/pages/ViewerPage/index.tsx` | `pager` 对象追加 `filters: { status, addedOnly, onStatusChange, onAddedOnlyChange }`（仅 dataset 分支） |
| `cloud_viewer/src/pages/ViewerPage/components/clipbar/ClipSwitchBar.tsx` | `ClipPagerControls` 增加 `filters?`；头部拆双行；新增增/全 switch 与状态 pill（含 statusOpen 及外点/Esc 并入现有监听）；版本 pill 移入行2 |
| `cloud_viewer/src/styles/global.css` | 新增 `.clipbar-menu-filters`（行2）、`.clipbar-switch`（增/全双段）；状态 pill 复用版本 pill 样式族；`.clipbar-version` 去 `margin-left:auto`（移入行2后） |

不改动：App.tsx 入口解析、useClipQueue、DataSourceSection、DataSidebar、确认弹窗、后端本仓库代码。

---

## 5. 边界与风险

| # | 风险 | 处理 |
|---|------|------|
| ① | **UNAVAILABLE × bosUrl 过滤（已确认）**：`buildQueueItems` 丢弃 `bosUrl` 为空条目；UNAVAILABLE 结果中无 bosUrl 的条目会被过滤，极端情况下选 UNAVAILABLE 可能整页为空 | **产品已确认：bosUrl 为空的数据必须过滤，守卫保留不动**。整页过滤后为空时走既有空态：toast「当前筛选条件下暂无可用 clip」+ 停留原条件原队列，不白屏、不清空 |
| ② | 筛选后空结果 | 与版本切换空态一致：toast + 停留原条件原页，不清空队列 |
| ③ | 快速连点 switch/状态/版本 | 复用 seq + abort + pending 哨兵：在途/待确认期间全部禁用，旧响应作废 |
| ④ | 草稿确认取消 | 提交制：committed 值未变 → UI 自动停留原条件，分页状态不受影响 |
| ⑤ | 长版本号 / UNAVAILABLE 长文本 | pill max-width + ellipsis + title；行2 flex-wrap 兜底 |
| ⑥ | 用户切走数据源（PingCode/BOS） | `isActive` 守卫丢弃旧响应；pager 不传 → 行2 不渲染；切回 dataset 入口条件仍为上次提交值 |
| ⑦ | StrictMode 双挂载 | 沿用现有 abort 补发模式，不新增一次性标志 |
| ⑧ | 无 datasetId 的旧跳转 | 版本 pill 不渲染（现状），但行2 的 switch + 状态 pill 仍渲染（二者不依赖 datasetId） |

---

## 6. 验收清单

1. `src=dataset` 进入：clip 下拉头部出现双行；行2 左起为 `[增|全] [状态 ▾] [版本 ▾]`；增段高亮、状态显示「状态」（未选）。
2. 首屏请求 `addedOnly=true`、无 `status` 参数（与现状一致）。
3. 切「全」→ 请求 `addedOnly=false` 第 0 页；确认后队列替换、页码归 1、游标重置；取消（有草稿时）停留原条件。
4. 选 AVAILABLE / UNAVAILABLE → 请求携带对应 `status`；选「全部」→ 请求不带 `status`。
5. 切版本保留当前 status/addedOnly；切 status/addedOnly 保留当前版本；任一变化后翻页游标正确（无串页/重复）。
6. 有编辑中草稿时切换任一条件 → 弹既有确认框；确认生效、取消回滚。
7. 筛选在途/待确认期间：switch、状态、版本、翻页全部禁用。
8. 空结果 → toast 提示，原队列与原条件保留。
9. 非 dataset 来源（PingCode/BOS/standard/label）：头部无行2，行为与现状逐像素一致。
10. 左栏拖窄至极限：行2 换行不溢出；长版本号/UNAVAILABLE 省略号 + title 完整值。

---

## 7. 明确不做

- 不改跳转 URL 协议（不新增 status/addedOnly 入口参数，初始值固定：未选 / 增）。
- 不做筛选条件持久化（刷新/重进恢复默认）。
- 不改 clip 列表行样式、不做状态徽标列。
- 不在本仓库实现后端 `status` 过滤（仅输出契约，后端另行排期）。