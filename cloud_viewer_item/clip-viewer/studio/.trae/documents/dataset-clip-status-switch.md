# Dataset 入口 Clip 状态开关设计：四模块 header 右侧 AVA/UNAVA switch

> 状态：设计稿（待确认，未动代码）
> 前置：`dataset-clip-filter-status-addedonly.md`（状态筛选 + 增/全 switch，已落地）

## 1. 需求拆解与确认

| # | 需求 | 设计落点 |
|---|------|----------|
| 1 | 主区域四个模块（快速标注/九宫格/主画面/点云）的 header 右侧各加一个 switch，切换当前 clip 的 AVAILABLE/UNAVAILABLE | 新增共用组件 `ClipStatusSwitch`，由 ViewerPage 统一构建、经 `statusSwitch` 插槽注入四个 header |
| 2 | 仅 `src=dataset` 时显示 | 显示条件 = dataset 入口 + 队列当前项携带 itemId/itemStatus + datasetId 有效（见 §4.2） |
| 3 | switch 显示值 AVA / UNAVA | 双段迷你开关，段文案固定 `AVA` / `UNAVA` |
| 4 | 默认值 = 当前 clip 的 itemStatus（dataset/clips 列表返回） | `DatasetClipItem` 增加 `itemStatus` 字段 → 随队列项传递 → 受控渲染 |
| 5 | 切换时调接口修改状态 | `POST /admin-api/data/dataset/items/update-status`，入参 `{datasetId, clipId, status}` |
| 注意 | 样式保持当前风格，不要乱 | 完全复用现有 `.clipbar-switch` 视觉原语（增/全 switch 同款），不引入新视觉语言 |

**接口约定**

```
POST /admin-api/data/dataset/items/update-status
Body: { "datasetId": 1, "clipId": 32558, "status": "UNAVAILABLE" }
Resp: { "code": 0, "msg": "", "data": 6 }   // data = 受影响行数
```

- 走现有 `fetchCommon` 解包（code!==0 抛错）；`tenant-id`/`Authorization` 由 main.tsx 全局 fetch 补丁自动注入，无需额外处理。
- **契约已确认**：dataset/clips 列表同时返回 `itemId`（dm_dataset_item 主键）与 `clipId`（dm_clip 主键）；update-status 的 `clipId` 入参取列表的 `clipId` 字段，`itemId` 仅作状态补丁匹配键（队列项 / 页缓存）。显示闸要求当前项 itemId/clipId/itemStatus 三者齐全（旧后端未返回 clipId 时开关优雅隐藏）。

## 2. 现状分析（关键链路）

### 2.1 四个模块的 header 实体

四个模块是 viewMode 的四个取值（`ViewTabs.tsx`），header 各自独立，但**都共用 `ClipSourceMeta`**（clipNo/BOS/PingCode 元信息），元信息统一由 ViewerPage 从 `clipQueue.current` 派生（index.tsx L1192-1197）：

| 模块 | header 实体 | 现有右侧内容 | switch 落位 |
|------|------------|--------------|-------------|
| 快速标注 quick | `QuickAnnotateView/index.tsx` L358 `.panel-title.qa-title` | `.qa-title-controls`（margin-left:auto：添加相机/网格/3D-2D 分段） | controls 之后（最右） |
| 九宫格 grid | `CameraStage.tsx` L304 `.cam-stage-title.panel-title` | `.status-tag`（margin-left:auto：「标定 · 畸变投影」） | status-tag 之后（最右） |
| 主画面 main | `CameraStage.tsx` L159 HeroTile `.cam-hero-head`（仅 isMain 分支） | 无右对齐元素（justify-content:flex-start） | 末尾 + margin-left:auto |
| 点云 point | `PointCloudPanel.tsx` L188 `PointCloudHeader`（PointView 顶部横贯） | `.color-legend`（margin-left:auto）+ 标注 Toggle | 标注 Toggle 之后（最右） |

结构要点：

- CameraStage **常驻挂载**：grid/main 共用 tile，切视图仅切 CSS。grid 模式显示 `.cam-stage-title`（main 模式 CSS 隐藏）；main 模式显示 HeroTile 的 `.cam-hero-head`（grid 模式该 head 渲染代号/模型/点数，**不含 ClipSourceMeta，也不放 switch**）。→ 任意时刻只有一个 switch 可见。
- 点云 header 有 `hasData` 分支：无数据时仅「三维点云 + meta + 等待加载」。switch 与点云加载无关，**必须放在 hasData 三元之外**恒渲染。
- `.panel-title` 是容器查询容器（container-type:inline-size），宽度 <700px 时整块隐藏 `.clip-source-meta` 减震；其余子项 flex-shrink:0 + nowrap。switch 作为新子项自动继承该保护。

### 2.2 现有 switch 视觉原语（复用对象）

`global.css` L3701-3730 `.clipbar-switch`（增/全 switch）：

- 容器：inline-flex，高 20px，padding 1px，1px border（--border），圆角 5px，--card 底
- 段按钮：高 16px，padding 0 6px，圆角 4px，字体 600 10.5px var(--font-mono)，默认 --muted-foreground
- 激活段 `.on`：--primary-soft 底 + --primary 字
- 禁用：opacity .5 + not-allowed

另有 `Toggle.tsx`（36×20 圆点开关，点云「标注」用）——**不选它**：需求明确显示 AVA/UNAVA 两个值，双段 segmented 才是正确形态，且与刚落地的增/全 switch 同族。

### 2.3 数据缺口

- `types/index.ts` `DatasetClipItem`（L174-180）：有 itemId/itemNo/bosUrl/pingCode，**无 itemStatus**（后端列表将返回，需补类型）。
- `ClipQueueItem`：无 itemId/itemStatus。`useDatasetClipPager.buildQueueItems`（L75-92）映射时丢弃了 itemId。
- `useClipQueue`：队列项不可变更新能力缺失（无 patch 方法）。
- pager `pageCacheRef`：缓存页结果含 itemStatus，状态修改后若不同步，回退页会显示旧状态。

## 3. 总体方案

```
dataset/clips 响应（含 itemStatus）
        │ buildQueueItems：携带 itemId + itemStatus
        ▼
useClipQueue.queue ── current ──► ViewerPage
        │                            │ ① 构建 statusSwitch 节点（受控 value=current.itemStatus）
        │                            │ ② 注入 QuickAnnotateView / CameraStage / PointView
        │                            ▼
        │                   四个 header 右侧插槽渲染 ClipStatusSwitch
        │                            │ 点击非当前段
        │                            ▼
        │                   useDatasetItemStatus.toggle(next)
        │                            │ POST items/update-status {datasetId, clipId:itemId, status:next}
        │                            │ 成功（code=0 且 data>0）
        │        ┌───────────────────┴───────────────────┐
        │        ▼                                       ▼
        └─ patchItemStatus(itemId,next)      pager.patchCachedItemStatus(itemId,next)
           （队列项原地更新 → switch 翻转）      （pageCache 同步 → 回退页状态一致）
```

核心原则：

1. **单一事实源**：状态挂在队列项上（ClipQueueItem.itemStatus），四个 header 的 switch 都是它的受控视图，天然同步，无需各自维护状态。
2. **提交制翻转**（与 pager 条件切换同哲学）：请求在途时 switch 禁用、仍显示旧值；成功才翻转；失败 toast、值不变。**不做乐观更新**，杜绝"界面翻转了但后端没改"的谎言态。
3. **按 itemId 补丁，绝不重查**：状态修改不是查询条件变化，不触发 re-fetch、不重置游标/页码（遵守既定约束：只有条件切换才恒回第 0 页）。响应回来时用户可能已切走 clip，按 itemId 补丁依然精确命中，无竞态污染。

## 4. 详细设计

### 4.1 控件规格：ClipStatusSwitch（新组件）

位置：`src/components/ClipStatusSwitch.tsx`（与 ClipSourceMeta 同级，同属"四 header 共用"层）。

```tsx
interface ClipStatusSwitchProps {
  value: DatasetClipStatus          // 当前生效状态（受控）
  disabled?: boolean                // 在途/ busy 时禁用
  onChange: (next: DatasetClipStatus) => void
}
```

渲染（镜像增/全 switch 结构）：

```tsx
<span className="clipbar-switch" role="group" aria-label="clip 状态"
      title="切换当前 clip 状态：AVAILABLE / UNAVAILABLE">
  <button className={value==='AVAILABLE' ? 'on' : ''} aria-pressed={value==='AVAILABLE'}
          disabled={disabled} onClick={() => value!=='AVAILABLE' && onChange('AVAILABLE')}>AVA</button>
  <button className={value==='UNAVAILABLE' ? 'on' : ''} aria-pressed={value==='UNAVAILABLE'}
          disabled={disabled} onClick={() => value!=='UNAVAILABLE' && onChange('UNAVAILABLE')}>UNAVA</button>
</span>
```

- **零新增 CSS**：直接复用 `.clipbar-switch` 类（含 :disabled 态）。该类名虽源于 clipbar，但视觉上是通用双段迷你开关原语，跨场景复用正是"保持风格不乱"的最短路径。
- 点击当前段 = 无操作（与增/全一致）。
- 尺寸约 80×20px，与 header 现有 20px 控件（qa 图标按钮、Toggle）同高。
- **配色决策**：两段激活态统一用现有 `.on`（primary-soft/primary），与增/全 switch 完全一致；UNAVA 不做橙色警告化（避免引入第二套色彩语义）。如希望 UNAVAILABLE 更醒目，可选 `.status-tag.warn` 同款橙色变体，但默认不采用。

### 4.2 显示条件与插槽注入

ViewerPage 统一构建一个 ReactNode，经**单一 `statusSwitch?: ReactNode` prop** 注入三个视图组件（CameraStage 内部再传 HeroTile / PointView 内部再传 PointCloudHeader），避免 3 个状态 prop × 4 处的重复钻孔：

```tsx
const statusSwitch = showClipStatusSwitch ? (
  <ClipStatusSwitch value={current.itemStatus} disabled={statusDisabled} onChange={itemStatus.toggle} />
) : null
```

显示条件（全部满足才渲染）：

| 条件 | 理由 |
|------|------|
| `entrySource?.kind === 'dataset'` | 需求 #2：src=dataset |
| `datasetId` 非空且可转为正整数 | update-status 必传 datasetId；旧跳转链接无 dataset_id 时无法调接口 → 不显示 |
| `clipQueue.current?.itemId != null` | 队列被 pingcode/path 接管后当前项无 itemId → 自动隐藏 |
| `clipQueue.current?.itemStatus != null` | 后端未上线 itemStatus 字段时优雅降级（不显示，不猜默认值） |

禁用条件（显示但置灰）：`statusUpdating || scanning || loading || datasetPager.loading`（与 clipbar busy 口径一致）。

各 header 落位（均最右）：

```
quick  .qa-title:        [Topic 展示][meta]……[qa-title-controls(auto)][switch]
grid   .cam-stage-title: [多路相机][meta]……[status-tag(auto)][switch]
main   .cam-hero-head:   [投影大图][meta][相机名]……[switch(auto)]
point  .point-cloud-header（hasData）:
                         [三维点云][meta][着色][雷达]……[color-legend(auto)][标注 Toggle][switch]
point  .point-cloud-header（无数据）:
                         [三维点云][meta][等待加载]……[switch(auto)]
```

- main hero head 与 point 无数据态：switch 外包 `.clip-status-slot.push-right`（margin-left:auto）。
- point hasData 态：legend 已带 auto，switch **不再加 auto**（两个 auto margin 会平分剩余空间，把 legend 挤离右缘）；仅以普通 flex 子项追加在标注 Toggle 后。
- 新增 CSS 仅一条插槽类：`.clip-status-slot { display:inline-flex; align-items:center; flex-shrink:0 } .clip-status-slot.push-right { margin-left:auto }`。
- grid 模式 HeroTile head（暗色代号行）**不渲染** switch（isMain 守卫），九宫格的 switch 只在 `.cam-stage-title`。

### 4.3 状态模型与数据流

**类型扩展（types/index.ts）**

```ts
// DatasetClipItem 追加：
/** 条目状态（AVAILABLE/UNAVAILABLE）；后端未返回时缺省，前端不显示状态开关 */
itemStatus?: DatasetClipStatus | null

// ClipQueueItem 追加（dataset 来源专属）：
/** 数据集条目 ID（dm_dataset_item 主键；update-status 的 clipId 入参） */
itemId?: number
/** 数据集条目状态（header 状态开关受控值） */
itemStatus?: DatasetClipStatus
```

**buildQueueItems（useDatasetClipPager.ts）**：push 时追加 `itemId: it.itemId, itemStatus: it.itemStatus ?? undefined`。过滤/去重逻辑不动。

**useClipQueue 新增 `patchItemStatus(itemId, status)`**：

```ts
setQueue(prev => prev.map(it => it.itemId === itemId ? { ...it, itemStatus: status } : it))
```

按 itemId 匹配（不用 index，防切换漂移）；不可变更新 → current 派生值刷新 → 四个 switch 同步翻转。

**useDatasetClipPager 新增 `patchCachedItemStatus(itemId, status)`**：遍历 `pageCacheRef` 各页 result.list，命中 itemId 的条目不可变替换 itemStatus（连同 committed  state 一并补丁）。保证回退页零请求命中时状态也是新的；**不触碰 cursorStack/page/committed.nextCursor**，分页进度完全保留。

**新 hook `useDatasetItemStatus.ts`**（编排层，保持 ViewerPage 精简）：

```ts
options: {
  datasetId: string                       // '' = 禁用
  current: ClipQueueItem | null
  patchQueueItemStatus: (itemId, status) => void
  patchCachedItemStatus: (itemId, status) => void
}
result: {
  canToggle: boolean                      // §4.2 后三个条件（入口 kind 由 ViewerPage 判）
  updating: boolean
  toggle: (next: DatasetClipStatus) => void
}
```

toggle 流程：

1. 守卫：canToggle && !updating && next !== current.itemStatus && itemId 存在。
2. `setUpdating(true)`；捕获本次 `itemId`（响应补丁用，与"当前项"解耦）。
3. `updateDatasetItemStatus({ datasetId: Number(datasetId), clipId: itemId, status: next })`。
4. 成功（code=0）：
   - `data === 0` → 视为未命中：toast「状态未更新：条目不存在或已删除」，不翻转；
   - `data > 0` → patchQueueItemStatus + patchCachedItemStatus（switch 翻转，无成功 toast——开关本身即反馈）。
5. 失败：`showToast('状态更新失败：' + msg, 6000)`，值不变（提交制，无需回滚）。
6. finally `setUpdating(false)`。

**与状态筛选的关系（决策）**：筛选 status=AVAILABLE 时把某 clip 改为 UNAVAILABLE，**不自动重查**——该 clip 留在当前队列快照中，switch 如实显示 UNAVAILABLE；筛选只在下一次查询（翻页/切条件）时生效。理由：自动重查会重置到第 0 页并可能触发草稿确认弹窗、把用户正在看的 clip 换走，代价远大于收益。

### 4.4 API 变更（services/api.ts）

```ts
/** 修改数据集条目状态（POST /admin-api/data/dataset/items/update-status）
 *  @returns 受影响行数（0 = 未命中） */
export async function updateDatasetItemStatus(params: {
  datasetId: number
  clipId: number
  status: DatasetClipStatus
}): Promise<number> {
  return fetchCommon<number>(`${DATASET_API_BASE}/items/update-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
}
```

复用 DATASET_API_BASE 与 fetchCommon；鉴权头由全局 fetch 补丁注入。

### 4.5 改动清单

| # | 文件 | 改动 |
|---|------|------|
| 1 | `types/index.ts` | DatasetClipItem.itemStatus；ClipQueueItem.itemId/itemStatus |
| 2 | `services/api.ts` | 新增 updateDatasetItemStatus |
| 3 | `hooks/useDatasetClipPager.ts` | buildQueueItems 携带 itemId/itemStatus；新增 patchCachedItemStatus |
| 4 | `hooks/useClipQueue.ts` | 新增 patchItemStatus（按 itemId 不可变补丁） |
| 5 | `hooks/useDatasetItemStatus.ts`（新） | 编排：守卫/在途/调接口/双补丁/失败 toast |
| 6 | `components/ClipStatusSwitch.tsx`（新） | 双段开关，复用 .clipbar-switch |
| 7 | `pages/ViewerPage/index.tsx` | 接 hook；构建 statusSwitch 节点；注入三视图；header 元信息区旁注释更新 |
| 8 | `views/QuickAnnotateView/index.tsx` | statusSwitch prop → qa-title 末尾渲染 |
| 9 | `views/CameraStage.tsx` | statusSwitch prop → cam-stage-title 末尾 + HeroTile（仅 isMain，push-right） |
| 10 | `views/PointView.tsx` | statusSwitch prop → 透传 PointCloudHeader |
| 11 | `pointcloud/PointCloudPanel.tsx` | PointCloudHeader statusSwitch prop → hasData 三元之外末尾渲染（无数据态 push-right） |
| 12 | `styles/global.css` | .clip-status-slot / .push-right（2 条规则） |

## 5. 边界与风险

| 场景 | 行为 |
|------|------|
| 请求在途连点 | 双段禁用（:disabled 现成样式），物理隔绝 |
| 在途切走 clip（Q/E/下拉/翻页） | 响应按捕获的 itemId 补丁旧项，不污染新当前项；新 clip 的 switch 读自己的 itemStatus |
| 在途翻页/切条件 | pager loading 期间 switch 禁用；即便竞态漏过，itemId 补丁仍精确 |
| 回退到已缓存页 | pageCache 已同步补丁，状态一致，零请求 |
| 切走 clip 再切回 | 队列项已按 itemId 补丁，切 clip 仅移动 currentIndex，切回即读新值，状态保持 |
| 后端未返回 itemStatus | switch 不显示（优雅降级），其余功能不受影响 |
| 旧跳转链接无 dataset_id | switch 不显示（无法调接口） |
| data=0 / code!=0 / 网络错误 | toast 提示，switch 保持旧值 |
| header 宽度紧张 | .panel-title 子项 nowrap+不收缩继承；<700px 容器查询隐藏 meta 减震；main hero head 允许 wrap 兜底 |
| 沉浸模式 | header 随 workspace 照常显示，switch 不受影响（FocusToolbar 仅替换帧工具栏） |
| 标注草稿守卫 | 状态修改不切 clip、不动队列结构，**不触发**草稿确认弹窗 |

## 6. 验收清单

1. src=dataset 进入：四个模块 header 右侧均出现 AVA/UNAVA 双段开关，当前段高亮 = 列表 itemStatus；切视图开关状态一致。
2. src=standard / label / pingcode / path：任何 header 均不出现该开关。
3. 点击 UNAVA（当前 AVA）：请求体 `{datasetId, clipId:itemId, status:"UNAVAILABLE"}`；在途双段置灰；成功后四个 header 同步翻到 UNAVA；失败 toast 且保持 AVA。
4. **修改后切到上一个 clip 再切回：状态保持为修改后的值**（状态挂在队列项上，切 clip 仅移动下标、不重建队列）；翻页/回退同样一致（已缓存页经补丁同步；新查询页后端天然返回新值），页码/游标不重置。
5. 状态筛选=AVAILABLE 时改某 clip 为 UNAVAILABLE：不触发重查、不跳页、不弹草稿确认；switch 显示 UNAVA。
6. 视觉：开关与增/全 switch 同高同圆角同字体同激活配色；header 原有元素布局无位移（点云 legend 仍贴右）。
7. tsc / vite build / eslint 通过。

## 7. 明确不做

- 不做乐观更新、不做切换确认弹窗（提交制 + 禁用已足够安全）。
- 不在 ClipSwitchBar 下拉行内展示/修改状态（需求仅 header）。
- 不因状态修改自动重查/重置分页。
- 不改 Toggle 圆点开关、不引入新配色体系。
- 不支持批量改状态。

## 8. 待确认问题

1. **clipId 语义**：确认 = clips 列表的 itemId（本设计假设）？还是 dm_clip 主键（需后端补字段）？
2. **UNAVA 激活配色**：默认与增/全一致（primary 蓝）；是否需要橙色警告 variant？
3. **筛选态下改状态不重查**（§4.3 决策）：是否认可？
4. **itemStatus 缺失时隐藏开关**（后端字段上线前优雅降级）：是否认可？

## 9. 修改点：usageType=ANNOTATION 显示约束（设计稿，未动代码）

> 需求：switch 显示条件由 `src=dataset` 收紧为 `src=dataset 且 usageType=ANNOTATION`（大小写不敏感）。
> 数据来源（已确认）：**URL 跳转参数**，与 src/dataset_no 同批解析，入口即得、零接口依赖。

### 9.1 数据流

```
跳转 URL ?src=dataset&…&usage_type=annotation
        │ App.parseEntrySource：dataset 分支读取参数（trim，原样保留大小写）
        ▼
DatasetEntrySource.usageType?: string
        │ ViewerPage statusSwitch 构建处：单一归一化比较
        ▼
entrySource.usageType?.toUpperCase() === 'ANNOTATION'  ── 不满足 → statusSwitch=null → 四 header 不渲染
```

### 9.2 改动清单（3 文件，约 6 行）

| # | 文件 | 改动 |
|---|------|------|
| 1 | `types/index.ts` | `DatasetEntrySource` 追加 `usageType?: string`（跳转参数原值，trim 后；缺省 = 旧链接无该参数） |
| 2 | `App.tsx` | `parseEntrySource` dataset 分支：`const usageType = params.get('usage_type')?.trim() || undefined`，随返回对象携带；**解析期不做大小写归一**（与 datasetId 等原样携带一致，归一化只在显示闸一处） |
| 3 | `pages/ViewerPage/index.tsx` | statusSwitch 条件链追加一项：`entrySource.usageType?.toUpperCase() === 'ANNOTATION'`（kind 判别后 TS 自动窄化，可直接读 usageType） |

参数名（已确认）：`usage_type`，与现有 snake_case 惯例（dataset_no / dataset_version / dataset_id）一致；仅解析该 key，无双 key 容忍。EntrySource 字段名仍用 camelCase `usageType`（前端类型惯例），URL key 为 snake_case。

### 9.3 关键决策

1. **闸放在 ViewerPage 显示层，不进 `useDatasetItemStatus.canToggle`**：canToggle 语义 = 「接口可调」（datasetId/itemId/itemStatus 齐全）；usageType 是入口级业务显示约束，与接口能力正交。进 hook 需扩 options 传参，无收益。隐藏时 `statusSwitch=null`，四 header 现有插槽逻辑天然不渲染，**下游零改动**。
2. **大小写不敏感单点归一**：`toUpperCase()` 比较只在显示闸一处；`annotation` / `Annotation` / `ANNOTATION` 均命中。解析期保留原值，便于排查跳转链接。
3. **优雅降级**：参数缺失 / 空串 / 非 ANNOTATION（如 TRAINING）→ 开关隐藏；旧跳转链接行为 = 隐藏，分页/筛选/队列/翻页链路不读 usageType，完全不受影响。
4. **已显示后的行为不变**：翻转提交制、切走切回保持、翻页/回退一致、不重查不重置——全部复用 §4/§6 既定机制，本约束只决定「显不显示」。

### 9.4 验收补充

| 场景 | 预期 |
|------|------|
| src=dataset + usage_type=ANNOTATION / annotation / Annotation（其余条件齐全） | 四模块开关显示，行为同 §6 |
| src=dataset + usage_type=TRAINING / 空 / 缺失 | 四模块均不显示开关；分页/筛选/队列正常 |
| src=standard / label / 手动流程 | 不显示（kind 短路，与 usageType 无关） |
| 显示后翻转 / 切走切回 / 翻页回退 | 与 §6 第 3/4 条一致 |

### 9.5 明确不做

- 不在解析期归一大小写写回 URL / EntrySource。
- 不给 clips / versions 接口类型加 usageType（来源已确认为 URL）。
- 不动 canToggle / toggle / 双补丁 / 四视图 / CSS。

## 10. 修改点：checkbox 化（四模块统一）+ 状态下拉文案（设计稿，未动代码）

> 修改1：AVA/UNAVA 双段开关 → checkbox；checked 显示「可送标」，unchecked 显示「不可送标」。**范围已确认：四模块统一**（quick/grid/main/point），双段开关整体退场。
> 修改2：clip 下拉的状态筛选菜单 全部/AVAILABLE/UNAVAILABLE → 全部/可送标/不可送标。

### 10.1 修改边界（核心）

**只换「形态与文案」，不动「状态机与数据流」**：

- 不变：显示闸（dataset + usage_type=ANNOTATION + itemId/itemStatus）、`useDatasetItemStatus`（canToggle/updating/toggle 提交制）、双补丁（队列项 + 页缓存）、api、pager、queue、四视图插槽 prop（`statusSwitch?: ReactNode`，语义 = 状态控件插槽，与形态无关）、`.clip-status-slot` 插槽 CSS、增/全 switch、版本下拉、翻页/筛选机制。
- 变：控件组件形态（segmented → checkbox）、状态文案（AVA/UNAVA → 可送标/不可送标；下拉菜单/触发值同步）、一处共享文案常量。

### 10.2 文案单源

`types/index.ts`（DatasetClipStatus 旁）新增：

```ts
/** 数据集条目状态文案（产品口径：AVAILABLE=可送标 / UNAVAILABLE=不可送标） */
export const DATASET_STATUS_LABEL: Record<DatasetClipStatus, string> = {
  AVAILABLE: '可送标',
  UNAVAILABLE: '不可送标',
}
```

checkbox 标签与下拉菜单/触发值共用，杜绝两处文案漂移。

### 10.3 修改1：ClipStatusCheckbox（替换 ClipStatusSwitch）

- 新建 `components/ClipStatusCheckbox.tsx`，**删除** `ClipStatusSwitch.tsx`；props 签名不变 `{value, disabled?, onChange}` → ViewerPage 仅换 import 与 JSX 标签名，构建闸/disabled 口径原样。
- 形态：原生 `<input type="checkbox">`（复用项目既有 checkbox 视觉：`accent-color: hsl(var(--primary))`、13px、disabled opacity .45，同 annotation.css / TagPanel 族）+ 状态文本标签：

```tsx
<label className={`clip-status-check${value === 'AVAILABLE' ? ' on' : ''}`}>
  <input type="checkbox" checked={value === 'AVAILABLE'} disabled={disabled}
         onChange={() => onChange(value === 'AVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE')} />
  <span>{DATASET_STATUS_LABEL[value]}</span>
</label>
```

- 受控 + 提交制不变：在途 disabled 显旧值；成功才翻转（checked 与标签同步变化）；失败 toast 值不变。点击 = 提交相反状态，语义与原 switch 点非当前段一致。
- 新增 CSS（global.css，约 15 行，镜像既有 checkbox 原语 + header 字体族）：

```css
.clip-status-check { display: inline-flex; align-items: center; gap: 5px;
  font: 600 10.5px var(--font-mono); color: var(--muted-foreground); cursor: pointer; flex-shrink: 0; }
.clip-status-check input { accent-color: hsl(var(--primary)); width: 13px; height: 13px; margin: 0; cursor: pointer; }
.clip-status-check input:disabled { cursor: not-allowed; opacity: 0.45; }
.clip-status-check.on { color: var(--primary); }
```

- 四 header 落位零改动：插槽节点换成 checkbox 后，quick（controls 后）/grid（status-tag 后）/main（push-right）/point（legend+Toggle 后 / 无数据 push-right）原样生效。

### 10.4 修改2：ClipSwitchBar 状态文案

仅 [ClipSwitchBar.tsx](../../cloud_viewer/src/pages/ViewerPage/components/clipbar/ClipSwitchBar.tsx) 三处渲染换文案，**值与请求参数不变**（''/AVAILABLE/UNAVAILABLE）：

| 位置 | 现状 | 改后 |
|------|------|------|
| 菜单项（L286） | `{s \|\| '全部'}` | `{s ? DATASET_STATUS_LABEL[s] : '全部'}` |
| 触发值（L257） | `{filters.status \|\| '状态'}` | `{filters.status ? DATASET_STATUS_LABEL[filters.status] : '状态'}` |
| title（L254） | `filters.status \|\| '按状态筛选（默认全部）'` | 选中时用文案，未选不变 |

决策：触发值同步换中文（否则菜单选「可送标」、触发显 AVAILABLE，口径分裂）。筛选提交制/重置第 0 页/草稿确认等行为零改动。

### 10.5 改动清单（5 文件）

| # | 文件 | 改动 |
|---|------|------|
| 1 | `types/index.ts` | +DATASET_STATUS_LABEL |
| 2 | `components/ClipStatusCheckbox.tsx` | 新建（约 40 行） |
| 3 | `components/ClipStatusSwitch.tsx` | 删除 |
| 4 | `pages/ViewerPage/index.tsx` | import + JSX 标签名换（2 行） |
| 5 | `components/clipbar/ClipSwitchBar.tsx` | 文案三处 + import |
| 6 | `styles/global.css` | +.clip-status-check 族（约 15 行） |

### 10.6 验收

1. 四模块 header 均为 checkbox：AVAILABLE→checked+「可送标」；UNAVAILABLE→unchecked+「不可送标」。
2. 点击提交：在途禁用显旧值；成功翻转；失败 toast 不翻转；data=0 toast 不翻转。
3. 切走 clip 再切回 / 翻页回退：状态保持（机制不变）。
4. 显示闸不变：非 dataset / usage_type 非 ANNOTATION / 缺 itemId/itemStatus → 不显示。
5. 状态下拉：菜单 全部/可送标/不可送标；选中后触发显中文；network 请求 status 参数仍为 AVAILABLE/UNAVAILABLE/缺省。
6. 增/全 switch、版本下拉、翻页、草稿确认：零变化。