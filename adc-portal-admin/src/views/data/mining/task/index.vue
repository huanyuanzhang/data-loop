<template>
  <div class="mining-task-page">
    <template v-if="!isDetailView">
      <DataTablePage title="挖掘任务" description="用于快速创建和变更通用未经标注的数据集">
        <template #toolbar><div class="filter-bar">
          <el-select v-model="queryParams.status" clearable placeholder="全部状态" class="status-filter" @change="handleQuery"><el-option v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" /></el-select>
          <el-input v-model="queryParams.keyword" clearable placeholder="任务名称 / 编号" class="keyword-filter" @input="handleKeywordInput" @clear="handleQuery" />
          <span class="filter-count">共 {{ total.toLocaleString() }} 个任务</span>
        </div></template>
        <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border row-key="id" class="task-table">
          <el-table-column label="任务" min-width="220" fixed="left">
            <template #default="{ row }">
              <div class="task-name">{{ row.taskName || '-' }}</div>
              <div class="task-no">{{ row.taskNo || '-' }}</div>
            </template>
          </el-table-column>
          <el-table-column label="条件摘要" min-width="320">
            <template #default="{ row }">
              <div v-if="chipsOfRow(row).length" class="condition-chips">
                <span v-for="(chip, index) in chipsOfRow(row).slice(0, MAX_VISIBLE_CHIPS)" :key="`${chip.label}-${index}`" class="condition-chip" :class="{ 'condition-chip--full': chip.values.length === 1 }">{{ chip.label }}：{{ chip.text }}</span>
                <span v-if="chipsOfRow(row).length > MAX_VISIBLE_CHIPS" class="condition-chip condition-chip-more">+{{ chipsOfRow(row).length - MAX_VISIBLE_CHIPS }}</span>
              </div>
              <span v-else class="unavailable-text">-</span>
            </template>
          </el-table-column>
          <el-table-column label="状态" prop="status" width="115" align="center">
            <template #default="{ row }"><el-tag class="portal-status-chip" :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag></template>
          </el-table-column>
          <el-table-column label="运行策略" prop="dailyRerun" width="120" align="center">
            <template #default="{ row }"><el-tag class="portal-status-chip" :type="runStrategyTagType(row.dailyRerun)">{{ runStrategyLabel(row.dailyRerun) }}</el-tag></template>
          </el-table-column>
          <el-table-column label="命中数" prop="totalHitCount" width="120" align="right">
            <template #default="{ row }"><el-button v-if="row.status === 'SUCCESS'" link type="primary" class="hits-link" @click="openRounds(row)">{{ formatCount(row.totalHitCount) }}</el-button><span v-else>—</span></template>
          </el-table-column>
          <el-table-column label="创建人" prop="creator" width="120"><template #default="{ row }">{{ row.creator || '-' }}</template></el-table-column>
          <el-table-column label="创建时间" prop="createTime" min-width="170"><template #default="{ row }">{{ formatTime(row.createTime) }}</template></el-table-column>
          <el-table-column label="操作" fixed="right" width="340" align="left">
            <template #default="{ row }">
              <el-button link type="primary" @click="openDetail(row)">详情</el-button>
              <el-button link type="primary" @click="goRetrieve(row)">查看命中</el-button>
              <el-button v-if="latestDatasetOfTask(row.id)" link type="primary" @click="goDatasetDetail(latestDatasetOfTask(row.id)?.datasetId)">查看数据集</el-button>
              <span v-if="row.status === 'RUNNING'" class="executing-text">执行中…</span>
              <template v-else>
                <el-button link type="primary" :loading="rerunningId === row.id" @click="handleRerun(row)">重跑</el-button>
                <el-button v-if="row.status === 'SUCCESS' && !latestDatasetOfTask(row.id)" link type="primary" @click="createDatasetFromTask(row)">新建数据集</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table></template>
        <template #pagination><Pagination :total="total" v-model:page="queryParams.pageNum" v-model:limit="queryParams.pageSize" @pagination="loadTasks" /></template>
      </DataTablePage>

    </template>

    <template v-else>
      <div v-loading="detailLoading" class="task-detail">
        <div class="detail-header">
          <div class="detail-title-row">
            <el-button class="back-button" plain title="返回列表" aria-label="返回列表" @click="backToList"><Icon icon="ep:arrow-left" /></el-button>
            <h2>{{ detail?.taskName || '挖掘任务详情' }}</h2>
            <span class="task-no">{{ detail?.taskNo || '-' }}</span>
            <el-tag class="portal-status-chip" :type="statusTagType(detail?.status)">{{ statusLabel(detail?.status) }}</el-tag>
            <el-tag class="portal-status-chip" :type="runStrategyTagType(detail?.dailyRerun)" effect="light">{{ runStrategyLabel(detail?.dailyRerun) }}</el-tag>
          </div>
          <div class="detail-meta">
            <span>创建人<b>{{ detail?.creator || '-' }}</b></span><span>创建时间<b>{{ formatTime(detail?.createTime) }}</b></span><span>更新时间<b>{{ formatTime(detail?.updateTime) }}</b></span>
          </div>
        </div>

        <div class="detail-kpis">
          <ContentWrap><span>累计命中</span><strong>{{ formatCount(detail?.totalHitCount) }}</strong></ContentWrap>
          <ContentWrap><span>运行轮次</span><strong>{{ formatCount(detail?.totalRounds) }}</strong></ContentWrap>
          <ContentWrap><span>最近增量</span><strong class="increment-positive">{{ formatIncrement(detail?.latestIncrementCount) }}</strong></ContentWrap>
        </div>

        <ContentWrap title="任务信息">
          <el-descriptions :column="2" border>
            <el-descriptions-item label="任务名称">{{ detail?.taskName || '-' }}</el-descriptions-item><el-descriptions-item label="任务编号">{{ detail?.taskNo || '-' }}</el-descriptions-item>
            <el-descriptions-item label="运行策略">{{ runStrategyLabel(detail?.dailyRerun) }}</el-descriptions-item><el-descriptions-item label="状态">{{ statusLabel(detail?.status) }}</el-descriptions-item>
            <el-descriptions-item label="备注" :span="2">{{ detail?.remark || '-' }}</el-descriptions-item><el-descriptions-item v-if="detail?.lastError" label="最近错误" :span="2"><span class="error-text">{{ detail.lastError }}</span></el-descriptions-item>
          </el-descriptions>
        </ContentWrap>

        <ContentWrap title="挖掘条件"><pre class="condition-snapshot">{{ conditionSnapshotText }}</pre></ContentWrap>
        <ContentWrap title="运行轮次">
          <el-table :data="detail?.rounds || []" border row-key="roundNo">
            <el-table-column label="轮次" prop="roundNo" width="80" align="center"><template #default="{ row }">#{{ row.roundNo }}</template></el-table-column>
            <el-table-column label="状态" prop="status" width="110" align="center"><template #default="{ row }"><el-tag class="portal-status-chip" :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag></template></el-table-column>
            <el-table-column label="命中数" prop="hitCount" width="110" align="right"><template #default="{ row }">{{ formatCount(row.hitCount) }}</template></el-table-column>
            <el-table-column label="增量" prop="incrementCount" width="110" align="right"><template #default="{ row }"><span :class="{ 'increment-positive': Number(row.incrementCount) > 0 }">{{ formatIncrement(row.incrementCount) }}</span></template></el-table-column>
            <el-table-column label="页数" prop="pageCount" width="90" align="right"><template #default="{ row }">{{ formatCount(row.pageCount) }}</template></el-table-column>
            <el-table-column label="增量预览" min-width="190" show-overflow-tooltip><template #default="{ row }">{{ row.incrementPreview?.join('、') || '-' }}</template></el-table-column>
            <el-table-column label="开始时间" prop="startTime" min-width="170"><template #default="{ row }">{{ formatTime(row.startTime) }}</template></el-table-column>
            <el-table-column label="结束时间" prop="endTime" min-width="170"><template #default="{ row }">{{ formatTime(row.endTime) }}</template></el-table-column>
            <el-table-column label="错误信息" prop="errorMsg" min-width="180" show-overflow-tooltip><template #default="{ row }"><span :class="{ 'error-text': row.errorMsg }">{{ row.errorMsg || '-' }}</span></template></el-table-column>
          </el-table>
          <el-empty v-if="!detail?.rounds?.length" description="暂无运行轮次" />
          <div class="clips-expander" @click="toggleClips">
            <Icon :size="16" icon="ep:arrow-right" class="clips-expander-icon" :class="{ 'is-open': clipsExpanded }" />
            <span>命中 Clip</span>
            <span v-if="clipsExpanded" class="clip-total">共 <b>{{ formatCount(clipTotal) }}</b> 条</span>
          </div>
          <div v-show="clipsExpanded" class="clips-panel">
            <div class="clip-filter-row">
              <span class="clip-filter-label">轮次</span>
              <el-select v-model="clipRoundNo" clearable placeholder="全部轮次" class="clip-round-select" @change="handleClipRoundChange">
                <el-option v-for="round in detail?.rounds || []" :key="round.roundNo" :label="`#${round.roundNo}`" :value="round.roundNo" />
              </el-select>
            </div>
            <el-table v-loading="clipLoading" :data="clipList" border size="small" height="420">
              <el-table-column label="Clip 编号" min-width="240" show-overflow-tooltip><template #default="{ row }">{{ row }}</template></el-table-column>
            </el-table>
            <Pagination :total="clipTotal" v-model:page="clipPage.pageNum" v-model:limit="clipPage.pageSize" @pagination="loadClips" />
          </div>
        </ContentWrap>
      </div>
    </template>

    <AppDialog v-model="roundsVisible" :title="`运行轮次 - ${roundsRow?.taskName || ''}`" width="960px" append-to-body>
      <div class="rounds-dialog-head">
        <span>共 <b>{{ formatCount(roundsRow?.totalRounds) }}</b> 轮</span>
        <span>累计命中 <b>{{ formatCount(roundsRow?.totalHitCount) }}</b></span>
        <span>最近增量 <b :class="{ 'increment-positive': Number(roundsRow?.latestIncrementCount) > 0 }">{{ formatIncrement(roundsRow?.latestIncrementCount) }}</b></span>
      </div>
      <el-table v-if="roundsRow?.rounds?.length" :data="roundsDialogRows" border size="small" row-key="roundNo">
        <el-table-column label="轮次" prop="roundNo" width="80" align="center"><template #default="{ row: round }">#{{ round.roundNo }}</template></el-table-column>
        <el-table-column label="命中数" prop="hitCount" width="110" align="right"><template #default="{ row: round }">{{ formatCount(round.hitCount) }}</template></el-table-column>
        <el-table-column label="增量" prop="incrementCount" width="110" align="right"><template #default="{ row: round }"><span :class="{ 'increment-positive': Number(round.incrementCount) > 0 }">{{ formatIncrement(round.incrementCount) }}</span></template></el-table-column>
        <el-table-column label="入集状态" min-width="210">
          <template #default="{ row: round }">
            <template v-if="round.dataset">
              <el-link type="primary" :underline="false" class="dataset-link" @click="goDatasetDetail(round.dataset.datasetId)">
                {{ round.dataset.datasetName || round.dataset.datasetNo }}
              </el-link>
              <el-tag :type="datasetRoundStatusTagType(round.datasetRoundStatus)" size="small" class="dataset-status-tag portal-status-chip">
                {{ round.datasetRoundStatus || '-' }}{{ round.datasetRoundVersion ? ` · ${round.datasetRoundVersion}` : '' }}
              </el-tag>
            </template>
            <div v-else class="unassigned-cell">
              <el-tag class="portal-status-chip" type="info" size="small">未入集</el-tag>
              <el-button
                v-if="latestDatasetOfTask(roundsRow?.id) && !!round.endTime && Number(round.incrementCount || 0) > 0"
                link
                type="primary"
                size="small"
                :loading="syncImportingRound === round.roundNo"
                @click="handleSyncImport(round)"
              >同步数据导入</el-button>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="开始时间" prop="startTime" min-width="170"><template #default="{ row: round }">{{ formatTime(round.startTime) }}</template></el-table-column>
        <el-table-column label="结束时间" prop="endTime" min-width="170"><template #default="{ row: round }">{{ formatTime(round.endTime) }}</template></el-table-column>
      </el-table>
      <el-empty v-else description="暂无运行轮次" :image-size="60" />
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import * as MiningTaskApi from '@/api/data/mining/task'
import { getDatasetsByMiningTasks, syncDataset, type MiningTaskDatasetVO } from '@/api/data/dataset'
import { TAG_FIELDS, TAG_OPERATORS } from '@/views/data/mining/search/config/tag-fields'
import { useDebounceFn } from '@vueuse/core'
import { useMiningTaskPresetStore } from '@/store/modules/miningTaskPreset'
import { useClipSearchPresetStore } from '@/store/modules/clipSearchPreset'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'

defineOptions({ name: 'DataMiningTask' })

const loading = ref(false)
const router = useRouter()
const route = useRoute()
const list = ref<MiningTaskApi.MiningTaskVO[]>([])
const total = ref(0)
const message = useMessage()
const detailLoading = ref(false)
const detail = ref<MiningTaskApi.MiningTaskDetailVO>()
const isDetailView = computed(() => route.query.view === 'detail')
const conditionSnapshotText = computed(() => detail.value?.conditionSnapshot == null ? '-' : typeof detail.value.conditionSnapshot === 'string' ? detail.value.conditionSnapshot : JSON.stringify(detail.value.conditionSnapshot, null, 2))
const queryParams = reactive<MiningTaskApi.MiningTaskPageReqVO>({
  status: '',
  keyword: '',
  creator: '',
  pageNum: 1,
  pageSize: 10
})

const statusOptions = [
  { label: '运行中', value: 'RUNNING' },
  { label: '已完成', value: 'SUCCESS' },
  { label: '失败', value: 'FAILED' }
]
const statusLabel = (value?: string) => statusOptions.find((item) => item.value === value)?.label || value || '-'
const statusTagType = (value?: string) => {
  if (value === 'RUNNING') return 'success'
  if (value === 'SUCCESS') return 'success'
  if (value === 'FAILED') return 'danger'
  return 'info'
}
/** 运行策略：每日自动重跑 / 单次运行 */
const runStrategyLabel = (value?: boolean) => (value ? '每日自动重跑' : '单次运行')
const runStrategyTagType = (value?: boolean) => (value ? 'primary' : 'info')
const formatCount = (value?: number) => Number(value || 0).toLocaleString()
const formatIncrement = (value?: number) => `${Number(value || 0) > 0 ? '+' : ''}${formatCount(value)}`
const formatTime = (value?: string | number) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'
const formatDateTime = (value?: string | number) => {
  if (value === undefined || value === null || value === '') return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

const SOURCE_TYPE_TEXT: Record<string, string> = {
  COLLECTION: '日常采集',
  TRIGGER: 'Trigger 触发',
  PINGCODE: 'PingCode',
  MANUAL: '人工创建',
  MINING: '数据挖掘'
}
const QUALITY_STATUS_TEXT: Record<string, string> = {
  UNKNOWN: '未知',
  PASS: '通过',
  WARNING: '警告',
  FAIL: '失败'
}
/** JsonNode 在不同网关版本中可能被双重 JSON 编码（字符串套字符串），循环 parse 兼容（同 quickCondition） */
const parseSnapshot = (snapshot: unknown): Record<string, any> | null => {
  let parsed: unknown = snapshot
  for (let i = 0; i < 2 && typeof parsed === 'string'; i += 1) {
    try { parsed = JSON.parse(parsed) } catch { return null }
  }
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null
}

const findTagField = (fieldCode?: string) => TAG_FIELDS.find((f) => f.field === fieldCode)
const formatTagValue = (field: ReturnType<typeof findTagField>, value: unknown): string => {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (field?.valueType === 'ENUM') {
    const opt = field.options?.find((o) => o.value === value)
    if (opt) return opt.label
  }
  return `${value}${field?.unit || ''}`
}
/** 单个标签条件 → `字段:值`（EQ）或 `字段:符号值`，IN/IS_NULL 等特殊处理 */
const formatTagCondition = (cond: any): string => {
  const field = findTagField(cond?.field)
  const label = field?.label || cond?.field || '未知字段'
  const op = TAG_OPERATORS.find((o) => o.value === cond?.operator)
  if (op && !op.needsValue) return `${label}：${op.label}`
  if (Array.isArray(cond?.value)) {
    const values = cond.value.map((v: unknown) => formatTagValue(field, v)).filter(Boolean).join('/')
    return `${label}：${op?.symbol || ''}${values}`
  }
  const valueText = formatTagValue(field, cond?.value)
  if (cond?.operator === 'EQ') return `${label}：${valueText}`
  return `${label}：${op?.symbol || ''}${valueText}`
}
/** 一组标签条件 → 条件间用 且/或 连接 */
const formatTagGroup = (group: any): string => {
  const texts: string[] = (group?.conditions || []).map((cond: any) => formatTagCondition(cond)).filter(Boolean)
  if (!texts.length) return ''
  return texts.join(group?.logic === 'OR' ? ' 或 ' : ' 且 ')
}

/** 列表行条件标签：字段名 + 值（值过多只内联前 2 条） */
interface ConditionChip {
  /** 字段名 */
  label: string
  /** 字段的全部值 */
  values: string[]
  /** 列表内展示文本：值超过 2 条时截断并加省略号 */
  text: string
}
/** 列表内最多展示的条件字段数，超出部分折叠为「+N」，完整条件见任务详情页的挖掘条件 JSON */
const MAX_VISIBLE_CHIPS = 4
/** 单个字段最多内联展示的值数量，超出用省略号表示 */
const MAX_INLINE_VALUES = 2

/** 归一化可能为数组/逗号分隔字符串/单值的字段值为字符串数组 */
const toValueList = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean)
  if (value === undefined || value === null || value === '') return []
  return String(value).split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean)
}

/** 字典优先、其次本地映射、最后原值 */
const enumLabel = (dictType: string, value: unknown, fallback?: Record<string, string>): string => {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  return getDictLabel(dictType, raw) || fallback?.[raw] || raw
}

/** 组装单个条件标签；无值时返回 null */
const buildChip = (label: string, values: string[], connector = ' / '): ConditionChip | null => {
  const list = values.map((item) => String(item ?? '').trim()).filter(Boolean)
  if (!list.length) return null
  const inline = list.slice(0, MAX_INLINE_VALUES).join(connector)
  return {
    label,
    values: list,
    text: list.length > MAX_INLINE_VALUES ? `${inline}…` : inline
  }
}

/** 标签条件组（含嵌套子组）拆成可独立展示的条件片段 */
const collectTagSegments = (group: any): string[] => {
  const segments: string[] = []
  ;(group?.conditions || []).forEach((cond: any) => {
    const text = formatTagCondition(cond)
    if (text) segments.push(text)
  })
  ;(group?.children || []).forEach((child: any) => {
    const text = formatTagGroup(child)
    if (text) segments.push(text)
  })
  return segments
}

/** 标签条件组 → 标签（组内条件按 logic 连接，子组作为独立片段） */
const buildTagChip = (group: any): ConditionChip | null => {
  const segments = collectTagSegments(group)
  if (!segments.length) return null
  return buildChip('标签', segments, group?.logic === 'OR' ? ' 或 ' : ' 且 ')
}

/**
 * 列表行条件摘要：按字段拆成标签
 * 字段：采集时间 / Clip / 车辆 / PingCode / 业务来源(来源类型、业务来源 ID) /
 * 数据来源(数据来源 ID) / 质检 / 处理状态 / 生命周期 / 产物类型 / 标注项目 /
 * 标注状态 / 数据集状态 / 标签来源 / 标签条件
 */
const buildConditionChips = (row: MiningTaskApi.MiningTaskVO): ConditionChip[] => {
  const snapshot = parseSnapshot(row.conditionSnapshot)
  if (!snapshot) return []
  const chips: ConditionChip[] = []
  const push = (chip: ConditionChip | null) => {
    if (chip) chips.push(chip)
  }

  const collectTime = snapshot.collectTime || {}
  const timeText = [formatDateTime(collectTime.start), formatDateTime(collectTime.end)].filter(Boolean).join(' ~ ')
  if (timeText) push(buildChip('采集时间', [timeText]))
  else if (typeof collectTime.days === 'number' && collectTime.days > 0) push(buildChip('采集时间', [`近 ${collectTime.days} 天`]))

  const metadata = snapshot.metadataFilter || {}
  push(buildChip('Clip', toValueList(metadata.clipNos).concat(toValueList(metadata.clipNo))))
  push(buildChip('车辆', toValueList(metadata.vehicleIds)))
  push(buildChip('PingCode', toValueList(metadata.pingcodes)))
  push(buildChip('业务来源', toValueList(metadata.sourceTypes).map((v) => enumLabel(DICT_TYPE.CLIP_SOURCE_TYPE, v, SOURCE_TYPE_TEXT))))
  push(buildChip('业务来源 ID', toValueList(metadata.sourceRefIds)))
  push(buildChip('数据来源', metadata.cutSourceType ? [enumLabel(DICT_TYPE.CLIP_CUT_SOURCE_TYPE, metadata.cutSourceType)] : []))
  push(buildChip('数据来源 ID', toValueList(metadata.cutSourceIds)))
  push(buildChip('质检', metadata.qualityStatus ? [enumLabel(DICT_TYPE.CLIP_QUALITY_STATUS, metadata.qualityStatus, QUALITY_STATUS_TEXT)] : []))
  push(buildChip('处理状态', metadata.standardizationStatus ? [enumLabel(DICT_TYPE.CLIP_PROCESS_STATUS, metadata.standardizationStatus)] : []))
  push(buildChip('生命周期', metadata.lifecycleStatus ? [enumLabel(DICT_TYPE.CLIP_LIFECYCLE_STATUS, metadata.lifecycleStatus)] : []))
  push(buildChip('产物类型', toValueList(metadata.artifactTypes)))
  push(buildChip('标注项目', toValueList(metadata.taskTypeList)))
  push(buildChip('标注状态', typeof metadata.labelingStatus === 'boolean' ? [metadata.labelingStatus ? '已标注' : '未标注'] : []))
  push(buildChip('数据集状态', typeof metadata.datasetStatus === 'boolean' ? [metadata.datasetStatus ? '已进入数据集' : '未进入数据集'] : []))
  push(buildChip('标签来源', toValueList(snapshot.resultSources).map((v) => enumLabel(DICT_TYPE.TAG_SOURCE_TYPE, v))))
  ;(snapshot.tagFilter || []).forEach((group: any) => push(buildTagChip(group)))
  return chips
}

/** 行 → 条件标签列表（按行解析一次，模板直接取用） */
const rowConditionChips = computed(() => {
  const map = new Map<number, ConditionChip[]>()
  list.value.forEach((row) => {
    if (row.id != null) map.set(row.id, buildConditionChips(row))
  })
  return map
})
const chipsOfRow = (row: MiningTaskApi.MiningTaskVO): ConditionChip[] => rowConditionChips.value.get(row.id) ?? []

/** 命中数点击弹出运行轮次 */
const roundsVisible = ref(false)
const roundsRow = ref<MiningTaskApi.MiningTaskVO>()
const openRounds = (row: MiningTaskApi.MiningTaskVO) => {
  roundsRow.value = row
  roundsVisible.value = true
}
/** 轮次弹窗行视图：附加该轮次命中的数据集及其版本状态（未命中即未入集） */
const roundsDialogRows = computed(() =>
  (roundsRow.value?.rounds || []).map((round) => {
    const dataset = datasetOfRound(roundsRow.value?.id, round.roundNo)
    const datasetRound = dataset?.rounds?.find((item) => String(item.round) === String(round.roundNo))
    return {
      ...round,
      dataset,
      datasetRoundStatus: datasetRound?.status,
      datasetRoundVersion: datasetRound?.versionNo
    }
  })
)

const clipSearchPresetStore = useClipSearchPresetStore()
/** 查看命中：将任务条件带入数据检索页（条件较大走 Pinia preset，不走 URL） */
const goRetrieve = (row: MiningTaskApi.MiningTaskVO) => {
  roundsVisible.value = false
  const snapshot = parseSnapshot(row.conditionSnapshot)
  clipSearchPresetStore.set({
    miningTaskId: row.id,
    miningTaskName: row.taskName ?? '',
    collectTime: snapshot?.collectTime,
    metadataFilter: snapshot?.metadataFilter,
    tagFilter: snapshot?.tagFilter,
    resultSources: snapshot?.resultSources
  })
  router.push('/data-mining/search')
}

const { syncToUrl: syncTableToUrl } = useUrlTableState(queryParams, { onRestore: () => { void loadTasks() } })

const loadTasks = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await MiningTaskApi.getMiningTaskPage(queryParams)
    list.value = data?.list || []
    total.value = Number(data?.total || 0)
    loadTaskDatasets()
  } finally {
    loading.value = false
  }
}

/** 任务 → 已入集数据集列表（用于轮次入集状态与「查看数据集」） */
const taskDatasets = ref<Map<number, MiningTaskDatasetVO[]>>(new Map())
const loadTaskDatasets = async () => {
  const ids = list.value.map((item) => item.id).filter((id) => id != null)
  if (!ids.length) {
    taskDatasets.value = new Map()
    return
  }
  try {
    const datasets = (await getDatasetsByMiningTasks(ids)) || []
    const map = new Map<number, MiningTaskDatasetVO[]>()
    datasets.forEach((item) => {
      const arr = map.get(item.miningTaskId) || []
      arr.push(item)
      map.set(item.miningTaskId, arr)
    })
    taskDatasets.value = map
  } catch {
    taskDatasets.value = new Map()
  }
}
const latestDatasetOfTask = (taskId?: number): MiningTaskDatasetVO | undefined => {
  const arr = taskId != null ? taskDatasets.value.get(taskId) || [] : []
  if (!arr.length) return undefined
  return [...arr].sort((a, b) => (b.latestVersionTime || 0) - (a.latestVersionTime || 0))[0]
}
/** 轮次对应的数据集（接口 round 为字符串，按字符串匹配）；不在返回中的轮次即未入集 */
const datasetOfRound = (taskId: number | undefined, roundNo?: number): MiningTaskDatasetVO | undefined =>
  taskId == null
    ? undefined
    : (taskDatasets.value.get(taskId) || []).find((item) =>
        (item.rounds || []).some((round) => String(round.round) === String(roundNo))
      )
const goDatasetDetail = (datasetId?: number) => {
  if (!datasetId) return
  // 先关弹窗再跳转：keep-alive + append-to-body 场景下弹窗不会随路由自动卸载
  roundsVisible.value = false
  router.push({ path: '/dataset', query: { view: 'detail', id: datasetId } })
}

/** 未入集轮次同步导入：入到该任务最新的数据集 */
const syncImportingRound = ref<number | null>(null)
const handleSyncImport = async (round: MiningTaskApi.MiningTaskRoundVO) => {
  const dataset = latestDatasetOfTask(roundsRow.value?.id)
  if (!dataset || round.roundNo == null) return
  syncImportingRound.value = round.roundNo
  try {
    await syncDataset({ datasetId: dataset.datasetId, roundNo: round.roundNo })
    message.success(`轮次 #${round.roundNo} 已同步导入「${dataset.datasetName}」`)
    loadTaskDatasets()
  } finally {
    syncImportingRound.value = null
  }
}

/** 重跑任务（非执行中状态可用），成功后刷新列表 */
const rerunningId = ref<number | null>(null)
const handleRerun = async (row: MiningTaskApi.MiningTaskVO) => {
  if (row.id == null) return
  rerunningId.value = row.id
  try {
    await MiningTaskApi.rerunMiningTask(row.id)
    message.success(`任务「${row.taskName || row.id}」已发起重跑`)
    loadTasks()
  } finally {
    rerunningId.value = null
  }
}
const handleQuery = () => { queryParams.pageNum = 1; loadTasks() }
const handleKeywordInput = useDebounceFn(handleQuery, 300)
const openDetail = (row: MiningTaskApi.MiningTaskVO) => {
  // 详情与列表同路径（仅 query 变化），弹窗不会随组件切换卸载，需主动关闭
  roundsVisible.value = false
  router.push({ path: '/data-mining/task', query: { view: 'detail', id: row.id } })
}
const backToList = () => router.push('/data-mining/task')
const presetStore = useMiningTaskPresetStore()
/** 从挖掘任务跳转到「新建数据集」，带 4 字段：id + taskName + taskNo + totalHitCount */
const createDatasetFromTask = (row: MiningTaskApi.MiningTaskVO) => {
  presetStore.set({
    miningTaskId: row.id,
    miningTaskName: row.taskName ?? '',
    miningTaskNo: row.taskNo ?? '',
    hitCount: row.totalHitCount ?? null
  })
  router.push({
    path: '/dataset',
    query: {
      view: 'create',
      miningTaskId: row.id,
      miningTaskName: row.taskName ?? '',
      miningTaskNo: row.taskNo ?? '',
      hitCount: row.totalHitCount ?? null
    }
  })
}
const loadDetail = async () => {
  const id = Number(route.query.id)
  if (!Number.isFinite(id) || id <= 0) { message.warning('缺少有效的任务 ID'); return backToList() }
  detailLoading.value = true
  try { detail.value = await MiningTaskApi.getMiningTaskDetail(id) } finally { detailLoading.value = false }
}

/** 数据集版本轮次状态 PENDING/QUEUED/RUNNING/SUCCESS/FAILED → tag 颜色 */
const datasetRoundStatusTagType = (value?: string) => {
  if (value === 'SUCCESS') return 'success'
  if (value === 'FAILED') return 'danger'
  if (value === 'RUNNING') return 'primary'
  return 'info'
}
/** 详情页命中 clip 展开区（roundNo 不传查全部轮次） */
const clipsExpanded = ref(false)
const clipLoading = ref(false)
const clipRoundNo = ref<number | undefined>()
const clipList = ref<string[]>([])
const clipPage = reactive({ pageNum: 1, pageSize: 20 })
const clipTotal = ref(0)
const toggleClips = () => {
  clipsExpanded.value = !clipsExpanded.value
  if (clipsExpanded.value) {
    clipPage.pageNum = 1
    clipRoundNo.value = undefined
    loadClips()
  }
}
const loadClips = async () => {
  const id = Number(route.query.id)
  if (!Number.isFinite(id) || id <= 0) return
  clipLoading.value = true
  try {
    const resp = await MiningTaskApi.getMiningTaskClips({
      id,
      roundNo: clipRoundNo.value || undefined,
      pageNum: clipPage.pageNum,
      pageSize: clipPage.pageSize
    })
    clipList.value = resp?.clipNos || []
    clipTotal.value = Number(resp?.total || 0)
  } finally {
    clipLoading.value = false
  }
}
const handleClipRoundChange = () => {
  clipPage.pageNum = 1
  loadClips()
}

const syncRouteView = () => {
  // 本页被 keep-alive 缓存，watch 对任意路由的 query 变化都会触发（如跳转数据集详情
  // /dataset?view=detail&id=x），若不按 path 过滤会用数据集 id 误调挖掘任务详情接口
  if (route.path !== '/data-mining/task') return
  isDetailView.value ? loadDetail() : loadTasks()
}
onMounted(syncRouteView)
// 分开监听 view/id：单个 getter 返回数组时 Vue 只按引用比较，而 route.query 每次导航
// （包括 loadTasks 里同步筛选到 URL 的 replace）都会换新对象，会让同一次查询再触发一遍。
watch([() => route.query.view, () => route.query.id], syncRouteView)
// 页面被 keep-alive 缓存，跳转到其他页面时 append-to-body 的弹窗会残留在 body 上，需主动关闭
watch(() => route.path, () => {
  roundsVisible.value = false
})
</script>

<style scoped>
.mining-task-page{min-width:0}.page-header{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--app-space-20);margin-bottom:var(--app-space-16)}.page-header h2{margin:0;font-size:var(--app-font-size-xl)}.page-header p{margin:var(--app-space-4) 0 0;color:var(--app-color-text-tertiary);font-size:var(--app-font-size-description)}.header-action{display:flex;align-items:center;gap:var(--app-space-8)}.filter-grid{display:grid;grid-template-columns:repeat(3,minmax(200px,1fr));gap:0 var(--app-space-20)}.query-form :deep(.el-form-item){margin-bottom:var(--app-space-16)}.query-form :deep(.el-select),.query-form :deep(.el-input){width:100%}.query-actions{display:flex;justify-content:flex-end;gap:var(--app-space-8)}.table-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:var(--app-space-12)}.table-head>div{display:flex;align-items:baseline;gap:var(--app-space-10)}.table-head h3{margin:0;font-size:var(--app-font-size-lg)}.table-head span{color:var(--app-color-text-tertiary);font-size:var(--app-font-size-sm)}.task-name{font-weight:600;color:var(--app-color-text)}.task-no{margin-top:var(--app-space-4);color:var(--app-color-text-tertiary);font-family:var(--app-font-mono);font-size:var(--app-font-size-sm)}.task-remark{max-width:260px;margin-top:var(--app-space-4);overflow:hidden;color:var(--app-color-text-tertiary);font-size:var(--app-font-size-sm);text-overflow:ellipsis;white-space:nowrap}.increment-positive{color:var(--app-color-success);font-weight:600}.error-text{color:var(--app-color-error)}.create-section-title{margin:var(--app-space-4) 0 var(--app-space-16);padding-left:var(--app-space-10);border-left:3px solid var(--app-color-primary);font-weight:600}.create-section-title:not(:first-child){margin-top:var(--app-space-10)}.create-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 var(--app-space-20)}.create-form :deep(.el-select),.create-form :deep(.el-date-editor){width:100%}.full-field{grid-column:1/-1}.tag-condition-field{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:40px;padding:var(--app-space-6) var(--app-space-10);border:1px solid var(--app-color-border);border-radius:var(--app-radius);gap:var(--app-space-12)}.tag-chip-list{display:flex;flex:1;gap:var(--app-space-6);flex-wrap:wrap}.empty-condition{color:var(--app-color-text-tertiary)}.detail-header{padding:var(--app-space-4) 0 var(--app-space-16)}.detail-title-row{display:flex;align-items:center;gap:var(--app-space-10);flex-wrap:wrap}.detail-title-row h2{margin:0;font-size:var(--app-font-size-xl)}.back-button{width:32px;height:32px;padding:0;background:var(--app-color-bg-container)}.detail-meta{display:flex;gap:var(--app-space-24);margin:var(--app-space-12) 0 0 42px;color:var(--app-color-text-tertiary);font-size:var(--app-font-size-description);flex-wrap:wrap}.detail-meta span{display:flex;gap:var(--app-space-8)}.detail-meta b{color:var(--app-color-text)}.detail-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--app-space-16)}.detail-kpis span{display:block;color:var(--app-color-text-tertiary);font-size:var(--app-font-size-description)}.detail-kpis strong{display:block;margin-top:var(--app-space-10);font-size:var(--app-font-size-heading-2)}.condition-snapshot{max-height:360px;margin:0;overflow:auto;white-space:pre-wrap;word-break:break-all}@media(max-width:900px){.page-header{flex-direction:column}.filter-grid,.create-grid,.detail-kpis{grid-template-columns:1fr}.header-action{align-self:flex-end}.full-field{grid-column:auto}.detail-meta{margin-left:0}}
.unavailable-text,.executing-text{color:var(--app-color-text-tertiary);font-size:var(--app-font-size-sm)}.hits-link{font-weight:600}.task-table :deep(.el-button+.el-button){margin-left:var(--app-space-8)}.filter-bar{display:flex;align-items:center;flex-wrap:wrap;gap:var(--app-space-10);width:100%;min-width:0}.status-filter{width:130px}.keyword-filter{width:220px}.filter-count{margin-left:auto;color:var(--app-color-text-tertiary);font-size:var(--app-font-size-sm)}
.rounds-dialog-head{display:flex;gap:var(--app-space-24);margin-bottom:var(--app-space-12);color:var(--app-color-text-tertiary);font-size:var(--app-font-size-description)}.rounds-dialog-head b{color:var(--app-color-text);font-weight:600}.rounds-dialog-head .increment-positive{color:var(--app-color-success)}.condition-chips{display:flex;flex-wrap:wrap;gap:var(--app-space-6)}.condition-chip{max-width:280px;padding:var(--app-space-2) var(--app-space-8);overflow:hidden;background:var(--app-color-fill-secondary);color:var(--app-color-text-secondary);border-radius:var(--app-radius);font-size:var(--app-font-size-sm);line-height:18px;text-overflow:ellipsis;white-space:nowrap}.condition-chip-more{color:var(--app-color-text-tertiary)}.condition-chip--full{max-width:100%}
.clip-filter-row{display:flex;align-items:center;gap:var(--app-space-10);margin-bottom:var(--app-space-12)}.clip-filter-label{color:var(--app-color-text-tertiary);font-size:var(--app-font-size-description)}.clip-round-select{width:160px}.clip-total{margin-left:auto;color:var(--app-color-text-tertiary);font-size:var(--app-font-size-description)}.clip-total b{color:var(--app-color-text);font-weight:600}
.dataset-link :deep(.el-link__inner){max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dataset-status-tag{margin-left:var(--app-space-8)}.unassigned-cell{display:flex;align-items:center;gap:var(--app-space-8)}
.clips-expander{display:flex;align-items:center;gap:var(--app-space-6);margin-top:var(--app-space-12);font-size:var(--app-font-size-lg);font-weight:700;color:var(--app-color-text);cursor:pointer;user-select:none}.clips-expander:hover{color:var(--app-color-primary)}.clips-expander-icon{transition:transform .2s}.clips-expander-icon.is-open{transform:rotate(90deg)}.clips-panel{margin-top:var(--app-space-12)}
</style>
