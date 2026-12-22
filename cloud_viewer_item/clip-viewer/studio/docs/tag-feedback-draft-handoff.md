# 已打标签反馈「草稿化」— 实施交接文档

| 项 | 内容 |
|---|---|
| 日期 | 2026-11-20 |
| 状态 | **后端 + 前端实现全部完成**；后端 mvn 编译通过（未提交），前端 `tsc --noEmit` 通过；**端到端人工验证未做** |
| 后端工程 | adc-data-mining（`/Users/deepway/workshop/gitcode/adc-data-mining`），分支 `zhy/clipstudio_main`，4 个文件未提交 |
| 前端工程 | cloud_viewer（`studio/cloud_viewer`） |
| 基准文档 | `docs/tag-modify-backend-design.md`（v5.1）、`docs/tag-modify-latest-wins-plan.md`（上一期 CREATE 最新优先） |

---

## 一、需求与已确认决策（用户逐项拍板）

1. 「已打标签」反馈**仅两个操作**：删除标签 / 修改标签值（无新增）。
2. 反馈**不即时生效** → 产生草稿 → 进「打标记录」面板 → 点「保存草稿」才批量入 **modify 表**（`tag_modify_record`）。
3. 后端修改**全部针对 modify 表**；结果表不动（确认写回结果表、撤销接口为后续阶段，本期不实现）。
4. 标签树**只有点击「已打标签」下的刷新按钮才会重新拉取**（会话内首次进入标签 Tab 自动拉一次作为初始值）。
5. UPDATE/DELETE 的废弃规则 = **按区间精确匹配**（用户原话：「认可，按区间精确匹配定问题2的废弃规则」）：
   废弃键 = `clipNo + tagCode + targetId + startTime + endTime` **全等**（不含旧值）；
   **CREATE 与 UPDATE/DELETE 的在途裁决互不互通**（CREATE 只废在途 CREATE；op2/3 只废在途 op2/3，跨操作类型互废，只认提交先后）。
6. **无待确认审核流程**：原前端演示的 pending/confirmed/FeedbackCard/处理反馈 全部移除。

---

## 二、后端实现细节（adc-data-mining，未提交）

改动文件（`adc-data-mining-server/src/main/java/com/deepway/adc/datamini/`）：

### 1. `controller/vo/tag/TagModifySubmitItemVO.java`
- `startTime`/`endTime` 改为**三种操作均必填**（DELETE 传被删除目标的**原区间**），仅 Schema 描述变化。

### 2. `dal/dataobject/tag/TagModifyRecordDO.java`
- `startTime`/`endTime` 注释更新：CREATE/UPDATE 为新区间，**DELETE 为被删除目标的原区间（不再 NULL）**。

### 3. `repository/tag/TagModifyRecordRepository.java`
- 新增 `selectInflightModifyDeleteBySupersedeKey(clipNo, tagCode, targetId, startTime, endTime)`：
  查 `record_status=1`（SUBMITTED）且 `operation_type IN (2,3)` 且**区间全等**的在途记录；
  targetId 口径：null → 匹配 NULL 或空串；非 null → 精确等值。
- 原 `selectInflightByTargetKey` 保持 `operation_type=1` 不变（CREATE 专用，注释措辞更新）。

### 4. `service/impl/TagModifyRecordServiceImpl.java`（核心）
- **校验构建**（validateAndBuild 段）：DELETE 仅置空 `tagValue/tagValueNum`，**不再清空区间**；
  三种操作统一 `parseNormalizedTime`（纳秒归一）+ 起 ≤ 止校验；`identityHash` 含区间（指纹兜底查重防同批重复撞唯一索引）。
- **批内裁决**：`resolveCreatesInBatch`（CREATE，不变）之后串 `resolveModifyDeletesInBatch`：
  从后往前扫描，同废弃键只留**数组最后一条**（CREATE 原样放行），再 `Collections.reverse` 恢复顺序；被覆盖项不落库。
- **废弃键**：`buildSupersedeKey = buildTargetKey + "\u0001" + startTime + "\u0001" + endTime`（批内与在途共用）。
- **咨询锁**：`pg_advisory_xact_lock` 改为**三种操作共同持锁**（去掉 CREATE filter），目标键升序加锁防死锁。
- **在途分发**：CREATE → `dispatchCreateRecord`（不变：区间重叠含共端点整条废弃）；
  op2/3 → 新增 `dispatchModifyDeleteRecord`：查废弃键全等的在途 op2/3 → **全部**置 `record_status=4`（SUPERSEDED），
  **显式** `setUpdater(operatorId)` + `setUpdateTime(now)`（框架自动填充不覆盖非空值，必须手动 set）。
- **先废弃、再插入**（顺序不可反，否则撞部分唯一索引）；`checkIdentityHashDuplicate` 兜底。
- `checkExistingTagResult` 留有 TODO（confirm 阶段扩展修改/删除定位与快照）。

验证：`mvn` 编译通过。

---

## 三、前端实现细节（cloud_viewer/src）

### 1. `services/tagTreeApi.ts`（新建）
- `GET /admin-api/mining/tag-tree/published`，**必传请求头 `{'tenant-id':'1'}`**（@PermitAll 网关白名单约定，同 `services/api.ts` L208 注释）。
- `fetchPublishedTagTree(signal?)` → `TagTreeResponse{versionCode?, tree?}`（CommonResult 解包，code!==0 抛错）。
- `flattenTagTree(tree?)` → `Map<tagCode, TagMeta{valueType, values[]}>`：
  ENUM = `valueConfig` 字符串数组；BOOL = `['true','false']`；NUMBER = `[]`（仅可删除）。
- 导出 `EMPTY_TAG_META`、`TagMeta`、`TagTreeNode`、`TagTreeTag`、`TagTreeResponse`。

### 2. `services/tagModifyApi.ts`
- `TagModifySubmitItem` 与 `TagModifyRecord` 均加 `targetId?: string`。
- `MOCK=false`（真实接口）；`POST /mining/tag-modify/submit`（批量单事务）；
  `GET /mining/tag-modify/page`（支持 `recordStatus`/`operationType` 过滤）。
- `RecordStatus`：1 待确认 / 2 已生效 / 3 已撤销 / 4 已废弃；`OperationType`：1 新增 / 2 修改 / 3 删除。

### 3. `services/clipTagSummaryApi.ts`
- 新增 `summaryGroupKey(group) = `${tagCode}|${level}|${targetId ?? ''}``（跨刷新稳定组键，不依赖行序号）。
- `GET /mining/clips/tagSummary/byFullGroupKey?clipNo=`；
  `ClipTagSummaryGroup`：`level:'CLIP'|'FRAME'`、`targetId?`、`segments[{firstFrameNo,lastFrameNo,firstFrameTs,lastFrameTs}]`。

### 4. `hooks/useTagDrafts.ts`
- `TagDraft` 扩展：`operationType`（**必填**）、`targetId?`、`oldValue?`、`groupKey?`、`remark?`。
- 新增 `removeDraftGroup(groupKey)`（空键不处理；过滤 `d.groupKey !== groupKey`）。
- `saveAll` 按 `d.operationType / d.targetId / d.remark` 提交；成功仅移除本次已保存草稿。
- 草稿仅存前端内存、按 clip 隔离；切 clip 由守卫确认后 `clearAll`。

### 5. `pages/ViewerPage/components/workbench/TagSummaryList.tsx`（重写）
- 新 props：`tagMeta: Map<string,TagMeta>`、`drafts: TagDraft[]`、`inflight: TagModifyRecord[]`（已过滤 status=1 且 op2/3）、`onFeedback:(group,value,remark)=>void`。
- **行状态派生**（rows useMemo 内，无本地状态）：
  1. `groupKey = summaryGroupKey(g)`；先查 `drafts.filter(d => d.groupKey === groupKey)`：
     op3 → deleted；op2 → `overrideValue = drafts[0].tagValue`。
  2. 无草稿再查 inflight：`r.tagCode === g.tagCode && (r.targetId ?? '') === (g.targetId ?? '') && g.segments.some(s => s.firstFrameTs === r.startTime && s.lastFrameTs === r.endTime)`；
     op3 → deleted（break）；op2 → `overrideValue = r.tagValue`。
  3. `status`：deleted → `'deleted'`；overrideValue != null → `'modified'`；否则 `'none'`。
     `displayValue = overrideValue ?? g.tagValue ?? ''`。
- 状态筛选：全部 / 无反馈 / 已修改 / 已删除；头部去掉 pendingCount。
- 操作列**单按钮**：有反馈「修改反馈」否则「反馈」；`segments` 空 → 禁用（title 提示无区间）。
- 展开仅 form：`fbForm {note, value}`，打开时重置 `{note:'', value:''}`；
  **标签下拉在前**（`清空标签（删除）` + `tagMeta.get(tagCode)?.values` 排除当前 displayValue），
  反馈原因 textarea 在后（maxLength 1000）；取消 / 确定；
  提交 = `onFeedback(row.group, fbForm.value, fbForm.note.trim())` 后收起。
- data 变化重置块仅 `setExpanded(null) + setFrameTime(null)`（渲染期间调整 state 模式）。
- 已删除：FeedbackEntry / RowLocalState / localMap / patchLocal / confirmPending / FeedbackCard / history 模式 / pending / confirmed / isAutoSource / auto / pendingCount / ME。

### 6. `pages/ViewerPage/components/workbench/TagModifyList.tsx`
- `ModifyRow` 加 `oldValue?` / `groupKey?`；draftRows 用 `d.operationType / d.oldValue / d.groupKey`（不再硬编码 1）。
- 标签列 chip：op3 → `${oldValue||'—'} → 已删除`；op2 → `${oldValue||'—'} → ${tagValue||'—'}`；op1 → 原样 `tagValue||'—'`。
- 草稿删除按钮 title：有 groupKey → 「反馈草稿组：将一并删除同组全部草稿」，否则「删除该草稿」。

### 7. `pages/ViewerPage/components/workbench/WorkbenchPanel.tsx`（接线）
- state：`tagTreeMap: Map<string,TagMeta>`、`inflightRecords: TagModifyRecord[]`。
- refs：`tagTreeFetchedRef`（会话级 bool）、`tagTreeAbortRef`、`inflightSeqRef`、`inflightAbortRef`。
- `loadTagTree`：abort 旧请求；成功 `setTagTreeMap(flattenTagTree(data.tree))`；
  失败 `setTagTreeMap(new Map())` + toast「标签树拉取失败：…（反馈仅可删除标签）」；AbortError 静默。
- effect：`activeTab==='tag' && !tagTreeFetchedRef.current` → 置 true + `loadTagTree()`（会话首次进标签 Tab 拉一次）。
- `loadInflightRecords`：`fetchTagModifyPage({clipNo, recordStatus:1, pageNo:1, pageSize:100})`，
  seq + abort 防竞态；成功 `setInflightRecords(list.filter(op2/3))`；失败置空静默。
- `handleRefreshTags`：**开头 `void loadTagTree()`**（刷新按钮重拉标签树）；`setTagSummary(data)` 成功后 `void loadInflightRecords()`。
- `handleSaveDrafts` 成功后：`handleRecordsRefresh()` + `loadInflightRecords()`（保存后视觉状态保留，无需刷新摘要）。
- clipNo 切换 effect：`setInflightRecords([])`（与 savedRecords/savedError 同处）。
- `handleChipClick` 的 addDraft 加 `operationType: 1`。
- `handleDeleteDraft(draftId)`：查 `draftsApi.drafts`，有 groupKey → `removeDraftGroup` + toast「已删除反馈草稿组」；否则 `removeDraft`。
- `handleSummaryFeedback(group, value, remark)` **顺序**：
  1. 无 clipNo → return；
  2. `groupKey = summaryGroupKey(group)`；先 `removeDraftGroup(groupKey)`（整组覆盖）；
  3. `value !== '' && value === (group.tagValue ?? '')` → **撤销**，直接 return；
  4. `segments` 空 → toast「该标签无区间信息，无法反馈」return；
  5. 逐 segment `addDraft({clipNo, tagCode, tagName, tagValue:value, valueType:group.valueType, startTime:seg.firstFrameTs, endTime:seg.lastFrameTs, startFrame:seg.firstFrameNo, endFrame:seg.lastFrameNo, operationType: value===''?3:2, targetId:group.targetId, oldValue:group.tagValue??'', groupKey, remark:remark||undefined})`；
  6. toast「已加入反馈草稿：tagName → 删除/新值」。
- JSX：TagSummaryList 传 `tagMeta/drafts/inflight/onFeedback`；TagModifyList `onDeleteDraft={handleDeleteDraft}`。

---

## 四、关键约定与易错点

- **纳秒时间戳一律字符串**（超 JS Number 安全整数；比较用全等字符串，换算用 BigInt）。
- 帧号 **1-based 显示**；`onSeek` 传 1-based，WorkbenchPanel `seekDisplayFrame` 转 0-based。
- 摘要行 `rowId = `${tagCode}-${idx}`` **仅渲染用**；跨刷新稳定标识用 `summaryGroupKey`。
- 网关白名单端点必传 `tenant-id: 1` 请求头（后端应用层忽略）。
- **`services/api.ts` L592+ 的 data/viz tag-tree 是另一套接口，勿动**（本次用的是新建 tagTreeApi.ts）。
- NUMBER 标签无可枚举值 → 反馈仅可删除；标签树拉取失败 → 降级仅可删除 + toast。
- 反馈选择「当前值」= 撤销反馈（仅清草稿组，不产新草稿）。
- inflight 视觉重建只认 `recordStatus=1`；记录被确认(2)/撤销(3)/废弃(4)后不再匹配（需刷新摘要看结果表新状态）。
- 草稿仅内存：切 clip 丢弃（守卫确认）；刷新页面丢失。
- 后端废弃留痕：`updater/updateTime` 必须显式 set（框架自动填充不覆盖非空值）。

---

## 五、验证状态与剩余工作

已完成：
- 后端 mvn 编译通过（4 文件改动**未提交**，用户未要求 commit，勿主动提交）。
- 前端 `npx tsc --noEmit` 零错误（cwd = `studio/cloud_viewer`）。

**待做：端到端人工验证清单**
1. 反馈修改 → 每区间一条 op2 草稿，打标记录显示「旧 → 新」。
2. 反馈删除 → op3 草稿，显示「旧 → 已删除」。
3. 「修改反馈」→ 整组覆盖；选当前值 → 撤销（草稿组清空）。
4. 打标记录删除反馈草稿 → 整组删除 + toast。
5. 保存草稿 → 入库成功；已打标签视觉状态保留（inflight 重建，无需刷新摘要）；打标记录出现待确认行。
6. 「已打标签」刷新按钮 → 重拉摘要 + 标签树 + inflight；状态按最新数据重建。
7. 切 clip → 摘要/inflight/已保存记录清空；草稿走守卫确认。
8. 标签树接口失败 → 下拉仅「清空标签（删除）」+ toast 降级提示。
9. 后端：同废弃键 UPDATE⇄DELETE 互废（status=4 + updater 留痕）；CREATE 与 op2/3 互不干扰；先废后插不撞唯一索引；DELETE 缺区间被校验拒绝。

启动方式：前端 `npm run dev`（cloud_viewer，vite proxy 转发 admin-api）；后端 adc-data-mining-server 本地启动。
