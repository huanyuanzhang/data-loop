# 08 — 术语表（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。每个术语附代码锚点，可跳转验证。

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **clip / clipNo** | 一段自动驾驶采集数据片段；clipNo 为业务键（与数仓 clip_id 同值），clipId 为检索游标键 | `A/data/slice/index.ts` ClipVO；`V/data/mining/search/components/DataSearchPage.vue` clipSelectionKey |
| **切片 slice / 原始数据 raw** | 采集落盘的原始包/切片文件，切 clip 后进入检索域；clip_failed 可人工重试 | `A/data/slice/index.ts` SliceDataRespVO/retrySliceClip；`A/data/raw/index.ts` |
| **标签树 tag tree** | 目录(category)+标签(tagDefinition) 的树形体系，版本化发布 | `S/types/label/catalog.d.ts`；`A/label/catalog.ts` |
| **scope（查询作用域）** | CURRENT_CHANGE=草稿净变更 / ACTIVE=当前发布 / VERSION=指定历史版本 | `S/types/label/catalog.d.ts` TagTreeScope；`V/label/catalog/index.vue` scope 单选 |
| **published/progress** | 发布全量树接口；progress 变体附带每个标签值的打标进度（valueProgress），失败可静默回退 published | `A/label/catalog.ts` getPublishedTagTreeProgress；useCatalogData loadActiveCatalog 三级回退 |
| **current-change** | 草稿整树接口（editable/versionStatus），前端用裸 axios 绕开统一 401 处理 | `A/label/catalog.ts` getCurrentChangeTagTree(L81) |
| **valueType / valueConfig** | 标签值类型 ENUM(枚举数组)/NUMBER({min,max})/STRING/BOOL；提交时 JSON 串 | `S/types/label/catalog.d.ts`；`A/label/catalog.ts` saveTag |
| **标签树版本** | DRAFT(0)→PENDING(1)→PUBLISHED(2,isActive=1)/REJECTED(3)/DEPRECATED(4)；发布/回滚由后端事务执行 | `S/types/label/version.d.ts` VersionStatus；`V/label/version/index.vue` |
| **publishedDiff** | 版本详情返回的相对基线差异（added/modified/removed 的 categories/tags） | `S/types/label/version.d.ts` VersionPublishedDiff；getVersionDetail |
| **打标结果 tag result** | (entity,tagCode,tagValue,targetId,时间区间,source) 多维行；游标分页查询 | `A/label/labeling-result/index.ts`；`S/types/label/labeling-result.d.ts` |
| **resultSource / tag_source_type** | 标签来源（字典），检索条件与 metadataFilter/tagFilter 同级多选 | `S/utils/dict.ts` TAG_SOURCE_TYPE(L223)；`A/data/slice/index.ts` resultSources |
| **tagger** | 自动打标器（如 weather），绑定 pipeline 流水线；主档+版本+适用来源+标签关联 | `A/data/tagger/index.ts` TaggerVO；`V/data/tagger/` |
| **taggerVersion / activate** | 打标器版本，ACTIVE 唯一（后端保证）；register 登记→activate 激活 | `A/data/tagger/index.ts` registerTaggerVersion/activateTaggerVersion |
| **taggerScope（适用来源）** | tagger 生效的 sourceType+时间窗（effectiveFrom/To） | TaggerScopeVO；saveTaggerScope |
| **taggerTag（值粒度关联）** | tagger×tagCode×tagValue 关联行；批量保存幂等（跳过已存在/复活已删除） | TaggerTagSaveReqVO；saveTaggerTag/deleteTaggerTagByTag |
| **gap（缺口）/ failedGap** | clip 应打未打/版本落后/失败的待办索引；失败缺口可人工重试（并入 MANUAL RETRY 任务）或删除滞留行 | getTaggerFailedGapPage/retryTaggerFailedGap；mining 知识库流 4-6 |
| **backfill（补扫作业）** | BACKFILL/RETAG/RETRY 作业行；target_version 创建时冻结；pause/resume/close（缺口可移交 receiveTaskId） | TaggerBackfillTaskVO；`V/data/tagger-backfill/` |
| **pendingEvent / QUARANTINED** | 隔离待处理事件，研判后授权 replay 重放 | getQuarantinedPendingEvents/replayPendingEvent；`V/data/tagger-pending-event/` |
| **gapReconcile（对账导入）** | 按清单或 dm_clip 条件圈选补入缺口并扇出 BACKFILL；条件导入 120s 超时 | importGapReconcileByCondition(timeout 120_000) |
| **挖掘任务 miningTask / round** | 条件快照驱动的周期挖掘；轮次增量命中（incrementCount），dailyRerun 每日重跑 | `A/data/mining/task/index.ts` MiningTaskVO/MiningTaskRoundVO |
| **quickCondition（快捷条件）** | 检索条件收藏，USER 私有/SHARED 共享；snapshot 兼容双重 JSON 编码 | `A/data/mining/quickCondition.ts`；`S/components/CommonQueryFavorites/index.vue` |
| **检索引擎游标分页** | page.startClipId/endClipId+direction(NEXT/PREV)，pageInfo.hasMore/hasPrev；非 offset | `A/data/slice/index.ts` ClipPageRequest/ClipPageInfo；DataSearchPage handleNextPage |
| **tagFilter / ClipConditionGroup** | 标签条件协议：组内 logic、组间 joiner、conditions(field/operator/value)、children 递归 | `A/data/slice/index.ts`；`S/components/TagFilter/tag-filter.ts` serializeTagGroups |
| **sourceExecutions / tagQuerySql** | 检索响应附带的源级执行信息（耗时/超时/错误）与标签 SQL（调试展示） | ClipQueryResponse；DataSearchPage applyQueryResult |
| **标签汇总 tagSummary** | 单 clip 标签×时间区间段（FRAME/CLIP 级别、首尾帧）；质量汇总/目标物/帧明细/条件命中首尾帧 | getClipTagSummary/getClipQualityTagSummary/getClipTargetList/getClipTagFrameDetail/getClipTagHitFrameRange；ClipTagSummaryDialog.vue |
| **数据集 dataset / 版本** | 圈选 clip 的集合，版本化（create/release/deprecate）；加入即发布或加入草稿 | `A/data/dataset/index.ts`；`V/data/dataset/` |
| **圈选草稿 datasetClipDraft** | 检索页/版本面板圈选 clipNo→新建数据集的跨路由草稿；sessionStorage、租户+账号 key、TTL 30min、只存 clipNo | `S/store/modules/datasetClipDraft.ts`；`V/data/dataset/draft-transfer.ts` |
| **preset（跨页预设）** | 大条件不走 URL 走 Pinia persist：clipSearchPreset(任务→检索)、miningTaskPreset(任务→新建数据集锁定) | `S/store/modules/clipSearchPreset.ts`/`miningTaskPreset.ts` |
| **标注项目 taskType** | 标注项目编码（data-label project.code），检索筛选/labelStatus/gtPreheatStatus 的 key；no_label=未标注兜底 | `A/data/label/index.ts` NO_LABEL_PROJECT_CODE/FZ_QUICK_LABEL_PROJECT |
| **GT / 预热 preheat** | GT=标注产物（gtPath）；预热=clip/GT 数据就绪状态（preheatStatus/gtPreheatStatus） | ClipVO；`S/components/PreheatErrorIcon/index.vue` |
| **PingCode** | 问题跟踪平台；sourceType=PINGCODE 的 clip 带 pingCodeUrl 跳转；支持批量编号查询 | ClipVO.pingCodeUrl；DataSearchPage confirmPingcodeBatch |
| **数据标注 V1(/dl/) / V2(/data-label/)** | 两套标注后端接口；V2 Result 包装前端不解包；可经 VITE_LABEL_API_URL 直连 | `A/label/*.ts` vs `A/data-label/*/index.ts`；`A/data-label/request.ts` |
| **采集打标 collect-tag** | 采集车打标计划/访问码/记录/Clip（/collection/tagging/**），计划详情静态路由 | `A/label/collect-tag.ts`；`V/label/collect_tag/` |
| **Trigger 控制台** | 车端触发规则 defs/configs/版本灰度发布/releases/事件/上传任务（/collection/trigger/**） | `A/trigger/config/index.ts`；`V/trigger/` |
| **测试平台 tc** | 用例库/测试计划/数采计划/出车记录（/tc/**） | `A/tc/`；`V/vehicle-test/` |
| **开放平台 open** | 应用/API/服务组/授权（/open/**），旧路径 /open/open-platform-admin 重定向 /system/… | `A/open/`；`V/openPlatformAdmin/`；remaining.ts redirect |
| **wujie / MicroAppHost** | 无界微前端沙箱；宿主 catch-all 路由渲染容器，props 注入会话；重复导航销毁重建 | `S/micro-apps.ts`；`V/micro/MicroAppHost.vue`；`S/utils/microAppReset.ts` |
| **standalone / iframe 型子应用** | data-labeling 为本地全屏页；可视化/BI 看板为真实 iframe | `S/micro-apps.ts` type 字段 |
| **统一菜单树 integratedRouters** | 宿主权限路由树为唯一真相源融合主/子应用菜单；/data-collection /data-management 前缀隐藏 | `S/store/modules/permission.ts` buildIntegratedRouters/HIDDEN_MENU_PREFIXES |
| **micro:navigate** | 子应用→宿主导航 bus 事件，白名单 ['/dataset','/data-mining/search'] | `S/main.ts`(L74) |
| **租户 tenant-id / visit-tenant-id** | 多租户请求头；visit 为跨租户拜访；父域 Cookie 共享；getTenantId 裸值自愈 | `S/utils/auth.ts`；service.ts 请求拦截器 |
| **统一登录（socialType=50）** | 钉钉/ihome OAuth → /open-login-callback 携 dw-open-token → socialLogin 换门户 token → 选租户 | `V/Login/OpenLoginCallback.vue` unifiedSocialType='50' |
| **wsCache** | web-storage-cache 封装 localStorage/sessionStorage，`{c,e,v}` 包装带过期 | `S/hooks/web/useCache.ts` |
| **isRelogin / silent / _authRetried** | 重登弹窗全局一次 / 静默请求不弹全局错误 / 401 重试至多一次 | `S/config/axios/service.ts` |
| **refreshTokenPromise / failedRefreshToken** | 刷新单飞共用 Promise；失败令牌熔断防反复刷新 | service.ts(L39-40) |
| **X-Api-Encrypt / isEncrypt / isEncrypted** | API AES 加密标识头 / 请求加密开关 / 已加密防重试重复加密 | `S/utils/encrypt.ts`；service.ts(L109/338) |
| **DataTablePage / ContentWrap / AppDialog** | UI 契约组件：标准列表同框 / 普通页容器 / 弹窗（正文内滚页脚可见） | `S/components/DataTablePage/index.vue` 等；AGENTS.md |
| **AppSelectResolver** | 构建期把 ElSelect 全局替换为增强 Select（多选复选框+全选/反选） | `B/index.ts`(L25)；`S/components/Select/index.vue` |
| **--app-* 语义变量** | 主题唯一色彩/尺寸来源，禁固定色；GI 主题预设版本迁移 | `S/config/theme.ts`；`S/styles/semantic.scss`；appStore THEME_PRESET_VERSION |
| **useUrlTableState** | 列表筛选/分页写 URL query，恢复/前进后退触发查询；编辑表单不写 | `S/hooks/web/useUrlTableState.ts` |
| **DICT_TYPE / DictTag** | 字典类型枚举与标签渲染；dictStore sessionStorage 60s 缓存 | `S/utils/dict.ts`；`S/store/modules/dict.ts`；`S/components/DictTag/` |
| **v-hasPermi / v-hasRole** | 按钮级权限指令（无权限移除 DOM）；超管 *:*:* / super_admin | `S/directives/permission/hasPermi.ts`/`hasRole.ts` |
| **roleRouters / EXCLUDED_ROUTE_PATHS** | 后端菜单树缓存键；前端屏蔽 yudao 残留模块前缀（/member /mall /ai 等 12 个） | `S/hooks/web/useCache.ts` CACHE_KEY；permission.ts(L17) |
| **Mock 边界** | 版本 create/update/diff、工作台操作日志仍为前端 Mock，接后端时替换 | `A/label/version/index.ts`(L30-101)；`A/label/workbench.ts`(L19-35) |