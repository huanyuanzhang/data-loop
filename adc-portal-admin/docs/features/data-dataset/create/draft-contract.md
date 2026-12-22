# 数据集新建 · 圈选草稿契约

> 基线：`beb538b93`（`fix(dataset): 圈选草稿只存 clipNo 并按账号隔离`）。
> 本文行号以该基线为准；后续改动合入后行号会平移，定位时优先按文件 + 符号名。
> 适用链路：数据搜索「创建数据集」/ 数据集版本详情「新建数据集」→ `/dataset?view=create`。

## 1. 数据结构与「只存 clipNo」

草稿只有一份持久化结构，定义在 `src/store/modules/datasetClipDraft.ts:33-38`：

```ts
export interface PersistedClipDraft {
  version: number
  source: DatasetClipDraftSource
  clipNos: string[]
  createdAt: number
}
```

| 字段 | 写入值 | 约束 |
|---|---|---|
| `version` | `DATASET_CLIP_DRAFT_VERSION`，当前 `1` | 结构版本，读取时严格相等，见第 3 节 |
| `source` | `'SEARCH' \| 'VERSION_PANEL'` | 只表示入口来源；读取时白名单归一化，未知值回落 `SEARCH`（`datasetClipDraft.ts:143`） |
| `clipNos` | `string[]` | 逐项 `trim`、剔除空串、按首次出现去重（`normalizeClipNos`，`datasetClipDraft.ts:193-203`） |
| `createdAt` | `Date.now()` | 写入时刻，TTL 起算点 |

内存态与持久化态字段一致（`DatasetClipDraftState`，`datasetClipDraft.ts:40-46`），Pinia store id 为 `datasetClipDraft`。写入前 `save()` 会再次 `normalizeClipNos`，清洗后为空直接返回 `false`，不覆盖旧草稿（`datasetClipDraft.ts:149-151`）。

**为什么只存 `clipNo`。** 消费端在 `src/views/data/dataset/draft-transfer.ts:27-34` 把 `ClipVO[]` 映射为 `clipNo` 列表；新建页只用它做两件事：拼 Step 1 的 textarea（`useDatasetCreate.ts:213`）和作为 `previewOverview` / `previewPage` 的 `clipNoList` 入参（`useDatasetCreate.ts` 的 `fetchOverview` / `fetchPage`）。`processStatus` / `lifecycleStatus` 的入集资格判定已经交给后端 `passCount`，前端注释明确「本地 clips 仅含 clipNo，不能用 validClips 判定」（`useDatasetCreate.ts:437-446`）。因此完整 `ClipVO` 的其余字段过河即弃，没有落盘价值。

**量化对比（3000 条同批圈选）。**

| 存储内容 | 字节数 | 每条均值 | 相对草稿 |
|---|---:|---:|---:|
| 草稿 payload（`version + source + clipNos + createdAt`） | **82.1KB** | 27.4B | 1× |
| 同批完整 `ClipVO[]` | **0.74MB** | 246.7B | **9.0×** |

测量方式：Node `Buffer.byteLength(JSON.stringify(value), 'utf8')`，KB/MB 按十进制（1KB = 1000B，1MB = 1,000,000B）；两行取同一批 3000 条检索结果，完整对象是映射前的 `ClipVO` 数组，草稿是只抽 `clipNo` 后的实际写入 payload。82.1KB 对应约 27.4B/条（`clipNo` 约 24-25 字符 + JSON 引号/逗号），0.74MB 对应约 246.7B/条（列表 VO 的稀疏字段集）。store 顶部注释的「约 1.5KB/条」是含全部可选字段的保守上界，本次同批列表 VO 实际为 0.74MB；即便按上界增长，只存 `clipNo` 仍把量级从 MB 降到几十 KB。按 9 倍差，3000 条时全量对象已接近 1MB；浏览器 `sessionStorage` 的常见配额约 5MB，只存 `clipNo` 才能给其他 key 和更大圈选量留出余量。

**取舍与边界。** 草稿不携带车辆、时间、标签、质量状态等展示字段，Step 1 只能显示条数，Step 3 的 Clip 明细和 valid/invalid 必须由后端按 `clipNoList` 回查；这是「体积换一次回查」的明确选择。重复 `clipNo` 会被静默去重，不报错；非字符串项被丢弃；`save([])` 返回 `false` 而不是写入空草稿。

## 2. 存储载体与 key 规则

**载体是 `sessionStorage`，同步读写。** 实际 key 为：

```text
dataset:create:draft:<tenantId>:<userId>
```

前缀常量 `DATASET_CLIP_DRAFT_KEY = 'dataset:create:draft'` 在 `datasetClipDraft.ts:31`；`resolveDraftOwner()` 从 `wsCache` 的 `localStorage` 值里取租户与用户（`datasetClipDraft.ts:55-86`），`resolveDraftStorageKey()` 拼出最终 key（`:89`）。`CACHE_KEY.TenantId` 为空时租户段回落 `na`，`CACHE_KEY.USER` 取不到或 `id` 为空时用户段回落 `anon`；`USER` 同时兼容 `{ user: { id } }` 与扁平 `{ id }` 两种缓存形状（`:77-85`）。示例：

| 场景 | key |
|---|---|
| 租户 12、用户 10086 | `dataset:create:draft:12:10086` |
| 身份缓存未就绪 | `dataset:create:draft:na:anon` |

历史版本用过不带维度的裸 key `dataset:create:draft`；`hydrate()` 与 `clear()` 都会调 `dropLegacyDraft()` 直接删除，不做迁移（`datasetClipDraft.ts:108-111`、`:206-213`）。旧结构是完整 `ClipVO` 且没有 `version`，迁移收益低于重新圈选。

**为什么不用 `localStorage`。**

1. 草稿是「当前标签页的一次交接」，不是跨会话配置。`localStorage` 跨标签页、跨浏览器重启存活，第二个标签页会读到第一个人未完成的清单，且旧清单在关页后仍残留。
2. 草稿含用户圈选行为数据，生命周期应随标签页结束；`sessionStorage` 天然满足，`localStorage` 需要额外过期清理。
3. 现有登录态/租户缓存走 `wsCache` 的 `localStorage` 封装（值形态 `{c,e,v}`，`readCachedValue` 只取 `v`）；草稿是明文 UI 交接数据，不应混入认证缓存，也不应为了复用 `wsCache.delete()` 引入整条 auth 依赖。
4. 配额上 `sessionStorage` 每个标签页约 5MB，只存 `clipNo` 的 82.1KB/3000 条远低于上限；没有跨标签共享需求，换成 `localStorage` 只会扩大泄漏面。

**为什么不用 `pinia-plugin-persistedstate`。**

1. 该插件通过 `store.$subscribe` 落盘，Pinia 的 `$subscribe` 默认 `pre` flush，回调在变更后的下一个微任务/刷新周期执行，不是同步写。`save()` 无法在返回前知道写盘成功，调用方也就无法在跳转前拦截失败。
2. 插件内部 `persistState` 对存储异常做 try/catch 吞掉，配额满、隐私模式、`sessionStorage` 不可用时页面不会收到失败信号。本实现把 `setItem` 放在 action 内同步执行并 `return false`（`datasetClipDraft.ts:159-165`），两个写入方都能提示「勾选数据暂存失败，请减少勾选数量或清理浏览器存储后重试」并中止跳转（`DataSearchPage.vue:1631-1634`、`DatasetVersionDetailPanel.vue:417-420`）。
3. 插件会在 store 创建时自动 hydrate，时序早于 `enter()` 里的「URL/preset 先对齐、再决定是否接受草稿」（`useDatasetCreate.ts:154-220`）；自动恢复会让「preset 锁定时忽略草稿」的规则失效。当前 `hydrate()` 是显式调用，顺序可控。

**登出 / 切账号清理。** 仅靠 key 维度不够：`deleteUserCache()` 先删 `user` / `roleRouters` / `visitTenantId`，旧账号的 `<tenant>:<user>` 已无法还原，算不出旧 key。store 的 `clearAllOwners()` 先快照 `sessionStorage` 中所有以 `dataset:create:draft` 开头的 key，再逐个 `removeItem`（避免边读 `length` 边删导致索引前移漏删），同时把 Pinia 内存态重置；`deleteUserCache()` 在身份缓存删除后调用它（`src/hooks/web/useCache.ts` 的 `deleteUserCache`）。这样同一标签页内切换账号不会读到上一个人的 `clipNo`，历史裸 key 也会被前缀覆盖。

## 3. TTL 30 分钟与 version 的作用

两个常量在 `datasetClipDraft.ts:27-29`：

```ts
export const DATASET_CLIP_DRAFT_VERSION = 1
export const DATASET_CLIP_DRAFT_TTL = 30 * 60 * 1000 // 1_800_000 ms
```

| 机制 | 判定位置 | 行为 | 目的 |
|---|---|---|---|
| TTL | `hydrate()` 的 `createdAt` 检查（`datasetClipDraft.ts:137-141`）；getter `isUsable`（`:100-101`）复用同一判定 | `createdAt > 0 && Date.now() - createdAt > TTL` 时 `clear()` 并返回 `expired` | 圈选清单只对一次「搜索 → 新建」交接有意义；超过 30 分钟的清单大概率已过时，继续带入会误导用户 |
| version | `hydrate()` 的严格相等检查（`datasetClipDraft.ts:128-131`） | `parsed.version !== 1` 时 `clear()` 并返回 `stale` | 结构变更后旧 payload 不能被「尽力解析」；宁可丢弃并提示重新圈选，也不带入半份清单 |

**TTL 是懒判定，不是定时器。** 写入时只记 `createdAt`；没有后台任务会到点删除 `sessionStorage`。过期条目会一直留到下一次 `hydrate()` / `clear()` / 登出前缀清理，但在过期后永远不会被当作 `ok`。边界是严格大于：`age === TTL` 仍可用，`age > TTL` 才过期；`createdAt` 缺失或为 `0` 时跳过 TTL（兼容旧 payload / 异常值，此时由 version 与内容校验兜底）。判定依赖浏览器本地时钟，时钟回拨会延长实际寿命，这是前端 TTL 的已知边界。

**version 与 TTL 的分工。** version 管「结构是否兼容」，TTL 管「内容是否新鲜」；两者都在读取时触发 `clear()`，但返回不同状态，调用方可以区分提示语义（当前对 `expired` / `stale` / `invalid` 共用一句提示）。读取顺序是：JSON 解析 → 对象/`clipNos` 数组校验 → version → 去重后非空 → TTL。因此旧版本 payload 即使已过期也会先报 `stale`；空 `clipNos` 报 `none` 而不是 `ok`。升级 `version` 时必须同时决定迁移或丢弃；当前策略是丢弃（`stale`），不做字段级兼容。

## 4. 读取状态机：ok / none / expired / stale / invalid

状态类型在 `datasetClipDraft.ts:25`，唯一读取入口是 `hydrate()`（`:108-147`），门面 `readManualDatasetDraft()` 只在 `ok` 时附带 `draft`（`draft-transfer.ts:36-49`）。调用方是新建页 `enter()`（`useDatasetCreate.ts:206-220`）。

| 状态 | `hydrate()` 触发条件 | 副作用 | 调用方反应 |
|---|---|---|---|
| `ok` | JSON 可解析、是对象、`clipNos` 是数组、`version === 1`、去重后非空、`createdAt` 为 0 或未超 TTL | 写入内存态；`source` 白名单归一化（非 `VERSION_PANEL` 一律 `SEARCH`） | 无 preset 锁定：`setManualClipNoText(clipNos.join('\n'))`、`source = 'MANUAL'`，随后写入 `draftInfo`（来源/条数/带入时间）；有 preset 锁定：转入第 5 节的「preset 锁定冲突」清理并 warning，不带入 |
| `none` | ① 无 `sessionStorage`（直接返回，不清内存）；② 当前 key 无值（`clear()` 后返回）；③ `clipNos` 清洗后为空（`clear()` 后返回） | 清空内存态；②③ 会删除当前 key 与历史裸 key | 静默，不弹提示；页面保持默认 `MINING`，`draftInfo = null`，不显示「已带入」 |
| `expired` | `createdAt > 0` 且 `Date.now() - createdAt > TTL` | `clear()`（内存 + 当前 key + 裸 key） | warning「上次圈选的 Clip 清单已失效，请重新圈选」；不带入，`source` 不变 |
| `stale` | `parsed.version !== 1` | `clear()` | 同 `expired` 的 warning；不带入 |
| `invalid` | JSON 解析抛错；或解析结果非对象；或 `clipNos` 不是数组 | `clear()` | 同 `expired` 的 warning；不带入 |

**状态优先级。** `invalid` 先于 `stale`（解析失败/结构不对时无法看 version）；`stale` 先于 `none`（空数组）与 `expired`；`none`（空数组）先于 `expired`。`hydrate()` 一次只返回第一个失败原因，不做错误聚合。

**状态是一次性的。** `expired` / `stale` / `invalid` 都会立刻 `clear()`，所以同一份坏草稿只会提示一次；用户刷新后读到的是 `none`，不会再重复弹窗。`ok` 读取不删除，这是 F5 / 路由往返能恢复清单的前提；只有显式 `clear()`、三个清理时机或登出前缀清理才会删除。

**save 失败不是读取状态。** `save()` 返回 `false` 表示 `setItem` 抛错（配额/隐私模式）或清洗后为空，和上面的五种状态无关；两个写入方在跳转前检查 `false` 并提示，见第 5 节。

## 5. 两个写入方的 source 枚举与三个清理时机

来源枚举在 `datasetClipDraft.ts:22`，只有两个值，同一 key 只保留一份草稿：

```ts
export type DatasetClipDraftSource = 'SEARCH' | 'VERSION_PANEL'
```

| source | 写入方（基线行号） | 触发 | 写入后动作 |
|---|---|---|---|
| `SEARCH` | `src/views/data/mining/search/components/DataSearchPage.vue:1626-1637` `createDatasetFromSelection` | 数据搜索结果勾选（跨页选择保存在 `selectedClipMap`）后点「创建数据集」 | `saveManualDatasetDraft(selectedClips.value, 'SEARCH')` 成功 → `router.push('/dataset?view=create')`；失败 → `message.error`，不跳转 |
| `VERSION_PANEL` | `src/views/data/dataset/components/DatasetVersionDetailPanel.vue:412-424` `onCreateDataset` | 数据集版本详情勾选 Clip 后点「新建数据集」 | `saveManualDatasetDraft(vd.pickedClips.value, 'VERSION_PANEL')` 成功 → `router.push('/dataset?view=create' + usageType)`；失败 → `message.error`，不跳转 |

两个入口都经过 `draft-transfer.ts:27-34`：把 `ClipVO[]` 映射成 `clipNo`（非字符串/空值丢弃），再调 `store.save()`。`source` 只用于 Step 1 说明行（映射为「数据搜索」/「数据集版本详情」），不参与解析、校验或提交参数；`useDatasetCreate` 的 `source` 仍是业务来源 `MINING/MANUAL`，两者不是同一个字段。后写覆盖先写：同一标签页里先从搜索带入、再去版本面板带入，第二次 `save()` 会整体替换 `clipNos`、`source`、`createdAt`，不做合并。

**三个清理时机。**

| 时机 | 代码位置 | 触发条件 | 清理内容 |
|---|---|---|---|
| 用户取消 | `src/views/data/dataset/index.vue:130-135` `cancelCreate` | 新建页点「取消」/头部返回（`@cancel="cancelCreate"`） | `create.clearPreset()` + `clearManualDatasetDraft()`，然后按 `returnPath` 回来源或列表 |
| 提交成功 | `src/views/data/dataset/index.vue:138-149` `handleNext` | 仅当 `currentStep === 4` 且 `create.next()` 返回 `true` | `create.clearPreset()` + `clearManualDatasetDraft()`，再 `router.replace(resolveReturnTarget())`；中间步骤推进不清理 |
| preset 锁定冲突 | `src/views/data/dataset/composables/useDatasetCreate.ts:206-211` `enter()` | 草稿状态 `ok`，但 `presetStore.isPresetLocked`（URL `miningTaskId` 或持久化 preset）为真 | `clearManualDatasetDraft()` + warning「当前来源已锁定为挖掘任务，已忽略上次圈选的 Clip」；`source` 保持 `MINING`，不覆盖 preset |

**提交成功的边界。** `submit()` 在「数据集已创建但自动发布失败」时也返回 `true`（`useDatasetCreate.ts:486-490`，后端不回滚），因此草稿同样会被清理——草稿的使命是「把清单交给创建请求」，请求成功即完成。真正失败（抛错或校验不通过）时 `handleNext` 不进入清理分支，草稿保留供重试。

**其他清理路径。** `hydrate()` / `clear()` 每次都会删除历史裸 key `dataset:create:draft`；登出/切账号由 `clearAllOwners()` 按前缀清理所有 `<tenant>:<user>` key（不在上述三个交互时机内，属于会话生命周期收尾）。

## 6. 已知取舍：enter() 全量重置，textarea 手工编辑在 F5 后会被草稿覆盖

`enter()` 每次进入新建页都会重置步骤、表单、preset、KPI/分页和草稿元信息（`useDatasetCreate.ts:154-204`），然后重新读草稿；草稿命中时执行 `setManualClipNoText(draft.clipNos.join('\n'))`（`:213`）。textarea 的编辑只更新内存里的 `manualClipNoText`（`setManualClipNoText`，`:542-549`），**不会回写 `sessionStorage`**；写入草稿只有第 5 节的两个入口按钮。

因此存在确定的行为：

1. 用户从搜索/版本面板带入 3000 条，草稿快照是这 3000 条；
2. 用户在 Step 1 手工增删几行，页面内计数和后续 `previewOverview` 会按新文本走（`parsedManualClipNos` 实时解析），但持久化草稿仍是原 3000 条；
3. 用户按 F5，或路由离开后再次进入（页面 keep-alive，`syncRouteView` 会再次调 `enter()`），`enter()` 重新 hydrate 原草稿并用它覆盖 textarea，手工编辑全部丢失。

**为什么接受。** 草稿定位是「入口到新建页的一次交接快照」，不是 textarea 的自动保存：每次输入都写盘会反复重置 `createdAt`（把 30 分钟 TTL 变成滑动过期）、放大配额失败面，还会让「带入时间」失去意义。Step 1 的 `draftInfo` 在用户第一次改动 textarea 时即置空（`setManualClipNoText` 内），所以界面不会继续声称当前清单来自草稿；但「不显示来源」不等于「编辑已持久化」。

**规避方式。** 需要保留手工清单时，应在最后一次 F5/路由往返之后再编辑，并直接走完提交流程；或重新从搜索/版本面板带入以刷新快照。当前没有「编辑后自动保存」或「草稿与手工编辑合并」的逻辑，也不做冲突提示。若未来要支持，需要新增 dirty 标记、在 blur/防抖时写回并保留原 `createdAt`（或明确改成滑动 TTL），同时升级 `version` 并更新本文与对应测试。
