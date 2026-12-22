<!--
  版本数据详情面板（设计稿 dataset_v1.html 1297-1380 行）

  完整结构（与设计稿 1:1 对应）：
    - 版本数据详情 head  ：标题 + select + 总数
    - filter-card         ：采集时间（quick + 日期范围）+
                            filter-grid（7 个 input/select）+
                            smart-search-area（标签查询/AI 语义查询）+
                            filter-actions（查询 / 重置）
    - table-card          ：toolbar + pick-bar + 18 列 clip 表 + 分页

  所有业务状态、过滤、圈选、chips 都封装在 useDatasetVersionDetail 中。
  本组件只负责 UI 渲染 + 事件转发。
-->
<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import CommonQueryFavorites from '@/components/CommonQueryFavorites/index.vue'
import PreheatErrorIcon from '@/components/PreheatErrorIcon/index.vue'
import SimulationTaskCreateDialog from './SimulationTaskCreateDialog.vue'
import ClipEvalConfigDialog from './ClipEvalConfigDialog.vue'
import ClipEvalConfigImportDialog from './ClipEvalConfigImportDialog.vue'
import { computed, h, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useMessage } from '@/hooks/web/useMessage'
import {
  batchAddClips,
  batchRemoveClips,
  getJoinCandidates,
  updateDatasetItemStatus,
  type DatasetJoinCandidateVO,
  type DatasetVersionRespVO,
  type DatasetVersionUseType
} from '@/api/data/dataset'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  getDataLabelProjectPage,
  NO_LABEL_PROJECT_CODE,
  NO_LABEL_PROJECT_NAME,
  withFzQuickLabel,
  type DataLabelProjectVO
} from '@/api/data/label'
import { saveManualDatasetDraft } from '@/views/data/dataset/draft-transfer'
import { formatDateTime, formatDuration } from '../formatters'
import { createJsonExportTarget, type JsonTarget } from '@/views/data/mining/search/components/clipJson'
import { formatToDateTime } from '@/utils/dateUtil'
import { CLIP_QUALITY_STATUS_TEXT, USAGE_LABELS } from '../constants'
import {
  useDatasetVersionDetail,
  type TimeRangeQuick,
  type VersionDataScope
} from '../composables/useDatasetVersionDetail'
import type { QuickConditionSnapshot } from '@/api/data/mining/quickCondition'
import TagFilterDialog from '@/components/TagFilter/TagFilterDialog.vue'
import type { ClipVO } from '@/api/data/slice'
import * as ClipApi from '@/api/data/clip'
import { formatFileSize } from '@/utils/file'
import { DICT_TYPE, getDictLabel, getDictTagType, getStrDictOptions } from '@/utils/dict'
import { formatNsTimestamp } from '@/utils/formatTime'

const props = defineProps<{
  versions: DatasetVersionRespVO[]
  /** 是否处于版本 tab 激活态（激活时才拉取 clip） */
  active?: boolean
  /** 源数据集用途（「新建数据集」时继承并锁定用途） */
  usageType?: string
  /** 当前数据集名称和编号（仿真任务创建时锁定回填） */
  datasetName?: string
  datasetNo?: string
}>()

const emit = defineEmits<{
  'select-version': [versionId: number]
  'clips-removed': []
}>()

const message = useMessage()
const vd = useDatasetVersionDetail(() => props.versions, () => props.active !== false)

/** 常用查询组件引用：「重置」时需要清掉它的选中态，避免按钮仍高亮 */
const commonQueryRef = ref<InstanceType<typeof CommonQueryFavorites>>()
const handleResetFilter = () => {
  vd.resetFilter()
  commonQueryRef.value?.resetActive()
}
const removingClips = ref(false)
const canRemoveClips = computed(
  () => (vd.selectedVersion.value?.status || '').toUpperCase() === 'BUILDING'
)
const removeClipsDisabledReason = computed(() => {
  if (!canRemoveClips.value) return '仅草稿版本支持将 Clip 移出数据集'
  if (removingClips.value) return '正在移出所选 Clip，请稍候'
  if (!vd.pickedCount.value) return '请先选择要移出的 Clip'
  return ''
})
const isSimulation = computed(
  () => (props.usageType || '').toUpperCase() === 'SIMULATION'
)
/** 仅送标数据集在操作列展示「可送标」开关 */
const isAnnotationDataset = computed(
  () => (props.usageType || '').toUpperCase() === 'ANNOTATION'
)
/** clipId → 是否正在提交状态变更（防重复点击） */
const itemStatusUpdating = ref<Record<string, boolean>>({})

const itemStatusKey = (c: ClipVO) => String(c.clipId ?? '')
const isItemAvailable = (c: ClipVO) => c.itemStatus === 'AVAILABLE'

/** 仅「可用 / 不可用」两种状态允许切换；提交中禁用 */
const isItemStatusEditable = (c: ClipVO) => {
  const key = itemStatusKey(c)
  return (
    !itemStatusUpdating.value[key] &&
    (c.itemStatus === 'AVAILABLE' || c.itemStatus === 'UNAVAILABLE')
  )
}

const itemStatusTitle = (c: ClipVO) => {
  if (c.itemStatus === 'AVAILABLE') return '可送标'
  if (c.itemStatus === 'UNAVAILABLE') return '不可送标（不可用）'
  if (c.itemStatus === 'EXPIRED') return '已过期'
  return '状态未知'
}

/** 操作列内展示的短文案 */
const itemStatusShortLabel = (c: ClipVO) => {
  if (c.itemStatus === 'AVAILABLE') return '可送标'
  if (c.itemStatus === 'UNAVAILABLE') return '不可送标'
  if (c.itemStatus === 'EXPIRED') return '已过期'
  return '状态未知'
}

/** 提交条目状态并同步到当前行；返回是否成功 */
const applyItemStatus = async (
  c: ClipVO,
  datasetId: number,
  clipId: number,
  status: 'AVAILABLE' | 'UNAVAILABLE'
) => {
  const key = String(clipId)
  itemStatusUpdating.value = { ...itemStatusUpdating.value, [key]: true }
  try {
    await updateDatasetItemStatus({ datasetId, clipId, status })
    c.itemStatus = status
    return true
  } catch {
    return false
  } finally {
    const next = { ...itemStatusUpdating.value }
    delete next[key]
    itemStatusUpdating.value = next
  }
}

/** 状态变更成功提示：附「撤销」按钮，点击回退到变更前状态 */
const showItemStatusNotification = (
  c: ClipVO,
  datasetId: number,
  clipId: number,
  appliedStatus: 'AVAILABLE' | 'UNAVAILABLE'
) => {
  const isUnavailable = appliedStatus === 'UNAVAILABLE'
  const revertStatus: 'AVAILABLE' | 'UNAVAILABLE' = isUnavailable ? 'AVAILABLE' : 'UNAVAILABLE'
  const appliedText = isUnavailable ? '已设为不可送标' : '已恢复为可送标'
  const revertText = isUnavailable ? '已恢复为可送标' : '已设为不可送标'
  let instance: ReturnType<typeof ElMessage> | undefined
  const undo = async () => {
    instance?.close()
    const ok = await applyItemStatus(c, datasetId, clipId, revertStatus)
    if (ok) {
      message.success(`${c.clipNo || ''} ${revertText}`)
    } else {
      message.error('操作失败，请重试')
    }
  }
  instance = ElMessage({
    type: 'success',
    message: h('span', null, [
      h('span', null, `${c.clipNo || ''} ${appliedText}`),
      h(
        'button',
        {
          type: 'button',
          style:
            'margin-left:8px;padding:0;border:none;background:none;color:var(--el-color-primary);cursor:pointer;font-size:12px;',
          onClick: () => {
            void undo()
          }
        },
        '撤销'
      )
    ])
  })
}

/** 勾选 = 可送标（AVAILABLE），取消勾选 = 不可送标（UNAVAILABLE） */
const onToggleItemStatus = async (c: ClipVO, event: Event) => {
  const input = event.target as HTMLInputElement
  const version = vd.selectedVersion.value
  const clipId = Number(c.clipId)
  if (!version || !Number.isFinite(clipId) || clipId <= 0) {
    input.checked = !input.checked
    return
  }
  const nextStatus: 'AVAILABLE' | 'UNAVAILABLE' = input.checked ? 'AVAILABLE' : 'UNAVAILABLE'
  const ok = await applyItemStatus(c, version.datasetId, clipId, nextStatus)
  if (!ok) {
    // 失败回滚勾选态，状态以服务端为准
    input.checked = !input.checked
    return
  }
  showItemStatusNotification(c, version.datasetId, clipId, nextStatus)
}

const simulationTaskDialogRef = ref<InstanceType<typeof SimulationTaskCreateDialog>>()
const clipEvalConfigDialogRef = ref<InstanceType<typeof ClipEvalConfigDialog>>()
const clipEvalConfigImportDialogRef = ref<InstanceType<typeof ClipEvalConfigImportDialog>>()
const openClipEvalConfigImport = () => clipEvalConfigImportDialogRef.value?.open()
const quickConditionChips = computed(() => {
  const chips: string[] = []
  if (vd.timeStart.value && vd.timeEnd.value) chips.push(`时间：${vd.timeStart.value} ~ ${vd.timeEnd.value}`)
  if (vd.clipNos.value.length || vd.clipNo.value) chips.push(`Clip：${vd.clipNos.value.join('/') || vd.clipNo.value}`)
  if (vd.vehicleId.value) chips.push(`车辆：${vd.vehicleId.value}`)
  if (vd.pingcodes.value.length || vd.pingcode.value) chips.push(`PingCode：${vd.pingcodes.value.join('/') || vd.pingcode.value}`)
  if (vd.businessSource.value.length) chips.push(`业务来源：${vd.businessSource.value.join('/')}`)
  if (vd.sourceRefIdList.value.length || vd.sourceRefIds.value)
    chips.push(`业务来源 ID：${vd.sourceRefIdList.value.join('/') || vd.sourceRefIds.value}`)
  if (vd.cutSourceType.value) chips.push(`数据来源：${vd.cutSourceType.value}`)
  if (vd.cutSourceIdList.value.length || vd.cutSourceIds.value)
    chips.push(`数据来源 ID：${vd.cutSourceIdList.value.join('/') || vd.cutSourceIds.value}`)
  if (vd.lifecycleStatus.value) chips.push(`生命周期：${vd.lifecycleStatus.value}`)
  if (isAnnotationDataset.value && vd.itemStatus.value) {
    chips.push(`送标标记：${vd.itemStatus.value === 'AVAILABLE' ? '可送标' : '不可送标'}`)
  }
  if (isSimulation.value && vd.clipPreheatStatusList.value.length) chips.push(`Clip 预热：${vd.clipPreheatStatusList.value.join('/')}`)
  if (isSimulation.value && vd.gtPreheatStatusList.value.length) chips.push(`GT 预热：${vd.gtPreheatStatusList.value.map((item) => `${item.labelType}(${item.statuses.join('/')})`).join('、')}`)
  if (vd.taskType.value.length) chips.push(`标注项目：${vd.taskType.value.join('/')}`)
  if (vd.resultSources.value.length) chips.push(`标签来源：${vd.resultSources.value.join('/')}`)
  return [...chips, ...vd.tagChips.value.map((chip) => chip.label)]
})

/**
 * 应用快捷查询条件。
 * 「送标标记」仅送标数据集支持，其他用途数据集应用历史快照时忽略该字段，
 * 避免把不支持的筛选带入查询。
 */
const handleApplyQuickCondition = (snapshot: QuickConditionSnapshot, done?: () => void) => {
  const next: QuickConditionSnapshot = {
    ...snapshot,
    dataset:
      isAnnotationDataset.value || !snapshot.dataset
        ? snapshot.dataset
        : { ...snapshot.dataset, itemStatus: undefined }
  }
  return vd.applyQuickCondition(next, done)
}

/** 按当前勾选的 Clip 创建仿真任务 */
const openSimulationTaskDialogForPickedClips = () => {
  const version = vd.selectedVersion.value
  if (!props.datasetNo || !version?.id || !version.versionNo) {
    message.warning('当前数据集版本信息不完整，无法创建任务')
    return
  }
  if (!vd.pickedCount.value) return

  const pickedClips = vd.pickedClips.value.map((clip) => ({
    clipId: clip.clipId,
    clipNo: clip.clipNo,
    vehicleId: clip.vehicleId
  }))
  if (
    pickedClips.some((clip) => !Number.isSafeInteger(Number(clip.clipId)) || Number(clip.clipId) <= 0)
  ) {
    message.warning('所选 Clip 中存在无效的 clipId，请刷新列表后重新选择')
    return
  }

  simulationTaskDialogRef.value?.open({
    datasetName: props.datasetName,
    datasetNo: props.datasetNo,
    versionId: version.id,
    versionNo: version.versionNo,
    clips: pickedClips
  })
}
// ── 事件处理 ────────────────────────────────────────────
const onVersionChange = (e: Event) => {
  const id = Number((e.target as HTMLSelectElement).value)
  if (Number.isFinite(id) && id > 0) {
    vd.selectVersion(id)
    emit('select-version', id)
  }
}

/** 切换版本数据范围：整版 / 仅本版新增（仅本版新增时按版本发布时间过滤增量） */
const onVersionScopeClick = (scope: VersionDataScope) => {
  vd.setVersionDataScope(scope)
}

/** 在 Clip Viewer 中打开当前选中版本：与数据集列表 ClipView 同入口，按整版/仅本版新增追加 added_only */
const openVersionInClipViewer = () => {
  const version = vd.selectedVersion.value
  if (!props.datasetNo || !version?.versionNo) {
    message.warning('数据集编号或版本号缺失，无法跳转 ClipView')
    return
  }
  const base = import.meta.env.DEV
    ? 'http://localhost:5182/'
    : import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  const usageParam = props.usageType ? `&usage_type=${encodeURIComponent(props.usageType)}` : ''
  const addedOnly = vd.versionDataScope.value === 'ALL' ? 'false' : 'true'
  window.open(
    `${base}?src=dataset&dataset_no=${encodeURIComponent(props.datasetNo)}&dataset_version=${encodeURIComponent(version.versionNo)}&dataset_id=${version.datasetId}${usageParam}&added_only=${addedOnly}`
  )
}
const onTimeRangeClick = (quick: TimeRangeQuick) => vd.setTimeRange(quick)

// ── filter-grid 字段 change 事件 ──────────────────────
const onClipNoInput = (e: Event) => {
  vd.onClipNoInput((e.target as HTMLInputElement).value)
}
const onVehicleIdInput = (e: Event) => {
  vd.vehicleId.value = (e.target as HTMLInputElement).value
}
const onPingcodeInput = (e: Event) => {
  vd.onPingcodeInput((e.target as HTMLInputElement).value)
}

// ── PingCode 批量查询弹窗（设计稿 1155-1173 行） ──────
const pcBatchVisible = ref(false)
const pcBatchText = ref('')
const pcBatchStat = computed(() => {
  const { count, dup } = vd.countCodes(pcBatchText.value)
  return count ? `已识别 ${count} 个编号${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
const openPingcodeBatch = () => {
  pcBatchText.value = vd.pingcodes.value.length
    ? vd.pingcodes.value.join('\n')
    : vd.pingcode.value
  pcBatchVisible.value = true
}
const clearPingcodeBatch = () => {
  pcBatchText.value = ''
}
const confirmPingcodeBatch = () => {
  const ids = vd.parseCodes(pcBatchText.value)
  if (!ids.length) {
    message.warning('请输入至少一个 PingCode 编号')
    return
  }
  vd.applyPingcodeBatch(ids)
  pcBatchVisible.value = false
  message.success(`已按 ${ids.length} 个 PingCode 编号查询`)
}
// ── Clip 编码批量查询弹窗 ────────────────────────────
const clipBatchVisible = ref(false)
const clipBatchText = ref('')
const clipBatchStat = computed(() => {
  const { count, dup } = vd.countCodes(clipBatchText.value)
  return count ? `已识别 ${count} 个编码${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
const openClipNoBatch = () => {
  clipBatchText.value = vd.clipNos.value.length
    ? vd.clipNos.value.join('\n')
    : vd.clipNo.value
  clipBatchVisible.value = true
}
const confirmClipNoBatch = () => {
  const codes = vd.parseCodes(clipBatchText.value)
  if (!codes.length) {
    message.warning('请输入至少一个 Clip 编码')
    return
  }
  vd.applyClipNoBatch(codes)
  clipBatchVisible.value = false
  message.success(`已按 ${codes.length} 个 Clip 编码查询`)
}
// ── 业务来源 ID 批量查询弹窗 ─────────────────────────
const sourceRefBatchVisible = ref(false)
const sourceRefBatchText = ref('')
const sourceRefBatchStat = computed(() => {
  const { count, dup } = vd.countCodes(sourceRefBatchText.value)
  return count ? `已识别 ${count} 个 ID${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
const openSourceRefIdBatch = () => {
  sourceRefBatchText.value = vd.sourceRefIdList.value.length
    ? vd.sourceRefIdList.value.join('\n')
    : vd.sourceRefIds.value
  sourceRefBatchVisible.value = true
}
const confirmSourceRefIdBatch = () => {
  const ids = vd.parseCodes(sourceRefBatchText.value)
  if (!ids.length) {
    message.warning('请输入至少一个业务来源 ID')
    return
  }
  vd.applySourceRefIdBatch(ids)
  sourceRefBatchVisible.value = false
  message.success(`已按 ${ids.length} 个业务来源 ID 查询`)
}
// ── 数据来源 ID 批量查询弹窗 ─────────────────────────
const cutSourceBatchVisible = ref(false)
const cutSourceBatchText = ref('')
const cutSourceBatchStat = computed(() => {
  const { count, dup } = vd.countCodes(cutSourceBatchText.value)
  return count ? `已识别 ${count} 个 ID${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
const openCutSourceIdBatch = () => {
  cutSourceBatchText.value = vd.cutSourceIdList.value.length
    ? vd.cutSourceIdList.value.join('\n')
    : vd.cutSourceIds.value
  cutSourceBatchVisible.value = true
}
const confirmCutSourceIdBatch = () => {
  const ids = vd.parseCodes(cutSourceBatchText.value)
  if (!ids.length) {
    message.warning('请输入至少一个数据来源 ID')
    return
  }
  vd.applyCutSourceIdBatch(ids)
  cutSourceBatchVisible.value = false
  message.success(`已按 ${ids.length} 个数据来源 ID 查询`)
}
// ── 业务来源多选下拉 ─────────────────────────────────
// ── 新增字段（业务来源 ID / 数据来源类型 / 数据来源 ID）change 事件 ──────
const onSourceRefIdsInput = (e: Event) => {
  vd.onSourceRefIdInput((e.target as HTMLInputElement).value)
}
const onCutSourceIdsInput = (e: Event) => {
  vd.onCutSourceIdInput((e.target as HTMLInputElement).value)
}

// ── 标注项目下拉：与数据集列表一致（getDataLabelProjectPage，值 = code） ──
const annotationProjectOptions = ref<DataLabelProjectVO[]>([])

/** 下拉选项：固定首项「未标注」+ 接口项目，接口失败或返回空时首项仍可选 */
const taskTypeOptions = computed(() => [
  { code: NO_LABEL_PROJECT_CODE, label: NO_LABEL_PROJECT_NAME },
  ...annotationProjectOptions.value.map((p) => ({ code: p.code, label: `${p.name}（${p.code}）` }))
])

/** GT 预热筛选：第一级选择项目，第二级选择该项目的预热状态 */
const gtPreheatCascaderProps = {
  multiple: true,
  emitPath: true
}
const gtPreheatCascaderOptions = computed(() =>
  annotationProjectOptions.value.map((project) => ({
    value: project.code,
    label: `${project.name}（${project.code}）`,
    children: getStrDictOptions(DICT_TYPE.CLIP_PREHEAT_STATUS).map((status) => ({
      value: status.value,
      label: status.label
    }))
  }))
)
const gtPreheatSelectionPaths = computed<[string, string][]>({
  get: () =>
    vd.gtPreheatStatusList.value.flatMap((item) =>
      item.statuses.map((status) => [item.labelType, status] as [string, string])
    ),
  set: (paths) => {
    const grouped = new Map<string, string[]>()
    paths.forEach(([labelType, status]) => {
      if (!labelType || !status) return
      grouped.set(labelType, [...(grouped.get(labelType) || []), status])
    })
    vd.gtPreheatStatusList.value = Array.from(grouped, ([labelType, statuses]) => ({
      labelType,
      statuses: [...new Set(statuses)]
    }))
  }
})

const loadAnnotationProjects = async () => {
  try {
    const data = await getDataLabelProjectPage({
      pageNo: 1,
      pageSize: 100,
      status: ''
    })
    annotationProjectOptions.value = withFzQuickLabel(data?.list)
  } catch {
    annotationProjectOptions.value = []
  }
}

// ── 标注项目多选下拉 ──
const taskTypeDdOpen = ref(false)
const taskTypeDdRef = ref<HTMLElement | null>(null)
const toggleTaskTypeDd = () => {
  taskTypeDdOpen.value = !taskTypeDdOpen.value
}
const closeTaskTypeDd = () => {
  taskTypeDdOpen.value = false
}
const toggleTaskType = (code: string) => {
  const list = vd.taskType.value
  vd.taskType.value = list.includes(code) ? list.filter((c) => c !== code) : [...list, code]
}
const taskTypeDdText = computed(() => {
  const list = vd.taskType.value
  if (!list.length) return '全部'
  const names = list.map((code) => taskTypeOptions.value.find((o) => o.code === code)?.label || code)
  if (names.length <= 2) return names.join('、')
  return `已选 ${names.length} 个项目`
})
const taskTypeDdTextClass = computed(() => ({
  'has-val': vd.taskType.value.length > 0
}))

// 点外部关闭标注项目 dd
const onDocClick = (e: MouseEvent) => {
  if (taskTypeDdRef.value && !taskTypeDdRef.value.contains(e.target as Node)) closeTaskTypeDd()
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  void loadAnnotationProjects()
})
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

// ── 标签筛选弹框 ──────────────────────────────────────
const tagFilterVisible = ref(false)

// ── 圈选相关 ──────────────────────────────────────────
const onPickAll = (e: Event) => {
  const checked = (e.target as HTMLInputElement).checked
  vd.togglePickAllOnPage(checked)
}
const onPickOne = (clip: ClipVO, e: Event) => {
  const checked = (e.target as HTMLInputElement).checked
  vd.togglePick(clip, checked)
}
const onClearPicks = () => vd.clearPicks()

const onRemoveFromDataset = async () => {
  const version = vd.selectedVersion.value
  if (!version || !canRemoveClips.value) {
    message.warning('仅草稿版本支持移出 Clip')
    return
  }
  const clipNoList = vd.pickedClips.value
    .map((clip) => clip.clipNo)
    .filter((clipNo): clipNo is string => !!clipNo)
  if (!clipNoList.length) {
    message.warning('请先选择要移出的 Clip')
    return
  }
  try {
    await message.confirm('请确认将所选数据移出数据集。')
    removingClips.value = true
    const removedCount = await batchRemoveClips({ versionId: version.id, clipNoList })
    vd.clearPicks()
    await vd.fetchClips()
    emit('clips-removed')
    message.success(`已将 ${removedCount} 个 Clip 移出数据集`)
  } catch {
    // 用户取消或接口异常均由公共消息机制处理。
  } finally {
    removingClips.value = false
  }
}

// ── 加入数据集（复刻数据搜索：候选数据集弹窗 → batchAddClips） ──
const router = useRouter()
const usageTypeLabel = (value?: string) => USAGE_LABELS[value || ''] || value || '-'
const joinVisible = ref(false)
const joinLoading = ref(false)
const joinCandidates = ref<DatasetJoinCandidateVO[]>([])
const selectedJoinCandidate = ref<DatasetJoinCandidateVO>()
/** 加入方式：默认加入即发布 */
const joinPublish = ref(true)
/** 发布使用类型：仅仿真数据集选择发布时必填 */
const joinPublishUseType = ref<'' | DatasetVersionUseType>('')
/** 加入方式说明（与弹窗内固定文案一致） */
const joinModeTip = computed(() => {
  const count = vd.pickedClips.value.length
  return joinPublish.value
    ? `加入即发布：目标有草稿版本则加入该草稿并直接发布；目标均已发布则自动创建新版本（含本次 ${count} 个 Clip）并发布。`
    : `加入草稿：目标有草稿版本则加入该草稿；目标均已发布则自动创建新草稿版本（含本次 ${count} 个 Clip）。`
})
const joinSubmitting = ref(false)

const onJoinDataset = async () => {
  if (!vd.pickedCount.value) {
    message.warning('请先圈选 clip')
    return
  }
  selectedJoinCandidate.value = undefined
  joinPublish.value = true
  joinPublishUseType.value = ''
  joinVisible.value = true
  joinLoading.value = true
  try {
    joinCandidates.value = (await getJoinCandidates('CLIP')) || []
  } catch {
    joinCandidates.value = []
  } finally {
    joinLoading.value = false
  }
}

const confirmJoinDataset = async () => {
  const candidate = selectedJoinCandidate.value
  if (!candidate) return
  const clipNoList = vd.pickedClips.value
    .map((clip) => clip.clipNo)
    .filter((v): v is string => Boolean(v))
  if (!clipNoList.length) return
  if (joinPublish.value && candidate.usageType === 'SIMULATION' && !joinPublishUseType.value) {
    message.warning('仿真数据集加入即发布时请选择版本使用类型')
    return
  }
  joinSubmitting.value = true
  try {
    const resp = await batchAddClips({
      datasetId: candidate.id,
      clipNoList,
      ...(joinPublish.value ? { publish: true } : {}),
      ...(joinPublish.value && candidate.usageType === 'SIMULATION' && joinPublishUseType.value
        ? { publishUseType: joinPublishUseType.value }
        : {})
    })
    let tip = `已向「${candidate.name}」${candidate.buildingExists ? '加入' : '创建'} ${candidate.targetVersionNo}，共 ${clipNoList.length} 个 Clip`
    // 提示下移到页面中部并延长展示，避免长文案贴顶一闪而过
    const joinTip = (type: 'success' | 'warning', text: string) =>
      ElMessage({ type, message: text, offset: 120 })
    if (joinPublish.value && resp?.published === false) {
      joinTip('warning', `${tip}；发布失败：${resp.publishFailedReason || '未知原因'}，可稍后手动发布`)
    } else {
      if (joinPublish.value) tip += '，并已发布'
      joinTip('success', tip)
    }
    joinVisible.value = false
    vd.clearPicks()
  } finally {
    joinSubmitting.value = false
  }
}

// ── 新建数据集：存草稿 → 跳转新建页 ──
const onCreateDataset = () => {
  if (!vd.pickedCount.value) {
    message.warning('请先圈选 clip')
    return
  }
  if (!saveManualDatasetDraft(vd.pickedClips.value, 'VERSION_PANEL')) {
    message.error('勾选数据暂存失败，请减少勾选数量或清理浏览器存储后重试')
    return
  }
  router.push({
    path: '/dataset',
    query: { view: 'create', ...(props.usageType ? { usageType: props.usageType } : {}) }
  })
}

// ── 仿真导出（JSON）：复刻数据搜索实现，游标分批拉取 /data/clip/export-search，
// 条件为当前版本 clip 列表的非标签筛选（buildExportSearchRequest），
// 流式/分块写入单个 JSON 文件，全程内存只持有当前批次，避免大数据量 OOM ──
const SIM_EXPORT_BATCH_SIZE = 5000
/** 进度弹窗最短停留时间：小数据量导出可能在百毫秒级完成，保证弹窗可被感知 */
const SIM_EXPORT_MIN_DIALOG_MS = 800
/** 千分位格式化（与数据搜索页同款），进度弹窗文案使用 */
const formatNumber = (value: number) => Number(value || 0).toLocaleString('zh-CN')
const simExporting = ref(false)
const simExportProgressVisible = ref(false)
const simExportDoneCount = ref(0)
/** 可导出总数：仅首批响应返回（后端已剔除 db3 Clip，与导出行同口径） */
const simExportTotalCount = ref<number | undefined>(undefined)
const simExportPercentage = computed(() =>
  simExportTotalCount.value
    ? Math.min(100, Math.round((simExportDoneCount.value / simExportTotalCount.value) * 100))
    : 0
)
/** 取消标记：循环每批边界检查，优雅终止并丢弃半成品文件 */
const simExportCancelRequested = ref(false)
const cancelSimExport = () => {
  simExportCancelRequested.value = true
}
// 进度弹窗被右上角 X 关闭时同样视为取消
watch(simExportProgressVisible, (visible) => {
  if (!visible && simExporting.value) simExportCancelRequested.value = true
})

const handleExportSearchJson = async () => {
  // 勾选导出：圈选了 Clip 时只导出勾选集合（后端按 clipNos 精确匹配，其余筛选条件仍然生效）
  const pickedClipNos = vd.pickedClips.value
    .map((c) => c.clipNo)
    .filter((no): no is string => !!no)
  const scopeTip = pickedClipNos.length
    ? `已勾选 ${pickedClipNos.length} 个 Clip，仅导出勾选集合；`
    : ''
  try {
    await ElMessageBox.confirm(
      `注意：${scopeTip}标签查询条件不参与导出，仅按当前版本的非标签筛选条件命中；`
        + '导出内容为 ebag 形态 Clip 的编号、PingCode 编号、PingCode 链接、ebag 路径、GT 路径及任务类型，分批合并写入一份 JSON 文件。',
      '仿真导出',
      { confirmButtonText: '开始导出', cancelButtonText: '取消', type: 'info' }
    )
  } catch {
    return
  }
  simExporting.value = true
  simExportCancelRequested.value = false
  simExportDoneCount.value = 0
  simExportTotalCount.value = undefined
  simExportProgressVisible.value = true
  const simExportStartedAt = Date.now()
  let target: JsonTarget | null = null
  try {
    const fileName = `simulation_export_clip_${formatToDateTime(new Date()).replace(/[^0-9]/g, '-')}.json`
    target = await createJsonExportTarget(fileName)
    let cancelled = false
    let lastClipId = 0
    let first = true
    let exported = 0
    let hasMore = true
    while (hasMore) {
      if (simExportCancelRequested.value) {
        cancelled = true
        break
      }
      const queryRequest = vd.buildQueryRequest()
      if (!queryRequest) {
        message.error('当前无选中版本，无法导出')
        return
      }
      const resp = await ClipApi.exportSearchClips({
        ...queryRequest,
        // 勾选导出：圈选集合覆盖到 metadataFilter.clipNos；未勾选时保留批量编码筛选
        metadataFilter: {
          ...queryRequest.metadataFilter,
          ...(pickedClipNos.length ? { clipNos: pickedClipNos } : {})
        },
        cursor: { lastClipId, limit: SIM_EXPORT_BATCH_SIZE }
      })
      const batch = resp.clips ?? []
      const fragment = JSON.stringify(batch).slice(1, -1)
      if (fragment) {
        await target.append(fragment, first)
        first = false
      }
      exported += batch.length
      simExportDoneCount.value = exported
      if (simExportTotalCount.value == null && resp.total != null) {
        simExportTotalCount.value = resp.total
      }
      // 游标以服务端返回的最后扫描 id 推进；游标未前进（异常响应）时终止，防死循环
      const nextClipId = resp.lastClipId
      hasMore = !!resp.hasMore && nextClipId != null && nextClipId > lastClipId
      lastClipId = nextClipId ?? lastClipId
    }
    if (cancelled) {
      await target.cancel()
      message.info(`仿真导出已取消，已处理 ${exported} 条`)
    } else {
      await target.finish()
      message.success(`已导出 ${exported} 条仿真清单：${fileName}`)
    }
  } catch (error) {
    // 带出真实错误信息，便于排查（接口报错 / 参数问题）
    console.error('[sim-export] 导出异常:', error)
    await target?.cancel()
    message.error(`仿真导出失败：${(error as Error)?.message || '请稍后重试'}`)
  } finally {
    // 小数据量（如单批即完成）时弹窗瞬开瞬关不可感知，补足最短停留时间
    const elapsed = Date.now() - simExportStartedAt
    if (elapsed < SIM_EXPORT_MIN_DIALOG_MS) {
      await new Promise((resolve) => setTimeout(resolve, SIM_EXPORT_MIN_DIALOG_MS - elapsed))
    }
    simExporting.value = false
    simExportProgressVisible.value = false
  }
}

// ── 分页（游标分页：上一页 / 下一页） ───────────────────
const onPrevPage = () => vd.changePrevPage()
const onNextPage = () => vd.changeNextPage()
const onPageSize = (e: Event) => {
  const size = Number((e.target as HTMLSelectElement).value)
  if (Number.isFinite(size) && size > 0) vd.changePageSize(size)
}

// ── 产物清单 / BagFile 弹窗 ──────────────────────────
const artifactVisible = ref(false)
const artifactLoading = ref(false)
const artifactGroups = ref<ClipApi.ClipArtifactGroupRespVO[]>([])
const artifactTotal = ref(0)
const openArtifacts = async (row: ClipVO) => {
  if (!row.clipId) return
  artifactVisible.value = true
  artifactGroups.value = []
  artifactTotal.value = 0
  artifactLoading.value = true
  try {
    const data = await ClipApi.getClipArtifacts(row.clipId)
    artifactGroups.value = data
    artifactTotal.value = data.reduce((sum, g) => sum + (g.items?.length || 0), 0)
  } catch {
    message.error('产物清单加载失败')
  } finally {
    artifactLoading.value = false
  }
}
const artifactStatusType = (status: string) => {
  const map: Record<string, string> = {
    AVAILABLE: 'success',
    EXPIRED: 'info',
    CORRUPTED: 'danger',
    DEPRECATED: 'warning'
  }
  return (map[status] || 'info') as
    | 'success'
    | 'info'
    | 'warning'
    | 'danger'
    | 'primary'
    | undefined
}

const bagFileVisible = ref(false)
const bagFileLoading = ref(false)
const bagFileList = ref<ClipApi.ClipBagFileRefRespVO[]>([])
const bagFileRow = ref<ClipVO | null>(null)
const openBagFile = async (row: ClipVO) => {
  if (!row.clipId) return
  bagFileVisible.value = true
  bagFileRow.value = row
  bagFileList.value = []
  bagFileLoading.value = true
  try {
    bagFileList.value = await ClipApi.getClipBagFileRefs(row.clipId)
  } catch {
    message.error('BagFile 关联加载失败')
  } finally {
    bagFileLoading.value = false
  }
}

/** 打开 Clip Viewer：跳转到查看器，raw 为 Clip 路径 */
const openClipViewer = (row: ClipVO) => {
  if (!row.clipPath) return
  const base = import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  window.open(`${base}?src=standard&raw=${encodeURIComponent(row.clipPath)}`)
}

const handleMoreAction = (command: string, row: ClipVO) => {
  if (command !== 'eval-config' || !row.clipId) return
  if ((row.preheatStatus || '').toUpperCase() !== 'READY') {
    message.warning('数据未预热到仿真平台')
    return
  }
  clipEvalConfigDialogRef.value?.open({ clipId: row.clipId, clipNo: row.clipNo })
}

/** 将 labelStatus 对象转为 [{ key, status, gtPath, deliveryDate }] 列表 */
const getLabelProjectItems = (row: ClipVO) => {
  const ls = row.labelStatus
  if (!ls || typeof ls !== 'object') return []
  return Object.entries(ls).map(([key, value]) => ({
    key,
    status: value?.status,
    gtPath: value?.gtPath,
    deliveryDate: value?.deliveryDate
  }))
}

const handleCopy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

/** 判断业务来源是否为 PINGCODE（大小写不敏感） */
const isPingcode = (sourceType?: string) =>
  !!sourceType && sourceType.toLowerCase() === 'pingcode'
</script>

<template>
  <div class="ds-pgs-embed">
    <!-- 标题行：版本数据详情 + select + 范围切换 + 总数（设计稿 1297-1301 行） -->
    <div class="ds-version-detail-head">
      <span class="ds-version-detail-title">版本数据详情</span>
      <select
        class="ds-version-detail-select"
        :value="vd.selectedVersionId.value"
        @change="onVersionChange"
      >
        <option v-for="v in versions" :key="v.id" :value="v.id">
          {{ v.versionNo || `v${v.id}` }}
        </option>
      </select>
      <div class="ds-version-scope-toggle">
        <button
          type="button"
          class="ds-version-scope-btn"
          :class="{ 'is-active': vd.versionDataScope.value === 'ALL' }"
          @click="onVersionScopeClick('ALL')"
        >整版</button>
        <button
          type="button"
          class="ds-version-scope-btn"
          :class="{ 'is-active': vd.versionDataScope.value === 'INCREMENT' }"
          @click="onVersionScopeClick('INCREMENT')"
        >仅本版新增</button>
      </div>
      <button
        type="button"
        class="ds-version-clipview-btn"
        @click="openVersionInClipViewer"
      >ClipView<Icon icon="ep:top-right" :size="12" /></button>
      <span class="ds-version-detail-count">共 {{ vd.total.value }} 条</span>
    </div>

    <!-- filter-card（设计稿 1303-1351 行） -->
    <div class="ds-filter-card">
      <!-- Row 1：采集时间 quick + 日期范围 -->
      <div class="ds-filter-row">
        <span class="ds-filter-row-label">采集时间</span>
        <div class="ds-filter-row-content">
          <button
            v-for="opt in [
              { key: 'today', label: '今日' },
              { key: 'yesterday', label: '昨日' },
              { key: '7days', label: '近 7 日' },
              { key: '30days', label: '近 30 天' },
              { key: '3months', label: '近 3 个月' },
              { key: '6months', label: '近 6 个月' }
            ]"
            :key="opt.key"
            type="button"
            class="ds-quick-btn"
            :class="{ active: vd.timeRange.value === opt.key }"
            @click="onTimeRangeClick(opt.key as TimeRangeQuick)"
          >{{ opt.label }}</button>
          <svg
            class="ds-clock-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 6v6l4 2" />
          </svg>
          <div class="ds-date-range-wrap">
            <input
              type="date"
              :value="vd.timeStart.value"
              @change="(e) => vd.setTimeStart((e.target as HTMLInputElement).value)"
            />
            <span class="ds-sep">-</span>
            <input
              type="date"
              :value="vd.timeEnd.value"
              @change="(e) => vd.setTimeEnd((e.target as HTMLInputElement).value)"
            />
          </div>
        </div>
      </div>

      <!-- Row 2：filter-grid 字段（设计稿 1319-1337 行） -->
      <div class="ds-filter-grid">
        <div class="ds-filter-item">
          <label>Clip 编码</label>
          <div class="ds-pc-wrap">
            <input
              class="ds-input"
              :class="{ 'pc-applied': vd.clipNoApplied.value }"
              placeholder="请输入 Clip 编码"
              :value="vd.clipNoInput.value"
              @input="onClipNoInput"
            />
            <button
              type="button"
              class="ds-pc-batch-btn"
              :class="{ active: vd.clipNoApplied.value }"
              @click="openClipNoBatch"
            >
              {{ vd.clipNoApplied.value ? vd.clipNos.value.length + ' 个' : '批量' }}
            </button>
          </div>
        </div>
        <div class="ds-filter-item">
          <label>车辆 ID</label>
          <input
            class="ds-input"
            placeholder="请输入车辆 ID"
            :value="vd.vehicleId.value"
            @input="onVehicleIdInput"
          />
        </div>
        <div class="ds-filter-item">
          <label>PingCode</label>
          <div class="ds-pc-wrap">
            <input
              class="ds-input"
              :class="{ 'pc-applied': vd.pingcodeApplied.value }"
              placeholder="请输入 PingCode 编号"
              :value="vd.pingcodeInput.value"
              @input="onPingcodeInput"
            />
            <button
              type="button"
              class="ds-pc-batch-btn"
              :class="{ active: vd.pingcodeApplied.value }"
              @click="openPingcodeBatch"
            >
              {{ vd.pingcodeApplied.value ? vd.pingcodes.value.length + ' 个' : '批量' }}
            </button>
          </div>
        </div>
        <div class="ds-filter-item">
          <label>业务来源</label>
          <el-select
            v-model="vd.businessSource.value"
            class="ds-filter-control"
            multiple
            collapse-tags
            collapse-tags-tooltip
            clearable
            placeholder="全部来源"
          >
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_SOURCE_TYPE)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="ds-filter-item">
          <label>业务来源 ID</label>
          <div class="ds-pc-wrap">
            <input
              class="ds-input"
              :class="{ 'pc-applied': vd.sourceRefIdApplied.value }"
              placeholder="多个用逗号分隔"
              :value="vd.sourceRefIdInput.value"
              @input="onSourceRefIdsInput"
            />
            <button
              type="button"
              class="ds-pc-batch-btn"
              :class="{ active: vd.sourceRefIdApplied.value }"
              @click="openSourceRefIdBatch"
            >
              {{ vd.sourceRefIdApplied.value ? vd.sourceRefIdList.value.length + ' 个' : '批量' }}
            </button>
          </div>
        </div>
        <div class="ds-filter-item">
          <label>数据来源</label>
          <el-select v-model="vd.cutSourceType.value" class="ds-filter-control" clearable placeholder="全部">
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_CUT_SOURCE_TYPE)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="ds-filter-item">
          <label>数据来源 ID</label>
          <div class="ds-pc-wrap">
            <input
              class="ds-input"
              :class="{ 'pc-applied': vd.cutSourceIdApplied.value }"
              placeholder="多个用逗号分隔"
              :value="vd.cutSourceIdInput.value"
              @input="onCutSourceIdsInput"
            />
            <button
              type="button"
              class="ds-pc-batch-btn"
              :class="{ active: vd.cutSourceIdApplied.value }"
              @click="openCutSourceIdBatch"
            >
              {{ vd.cutSourceIdApplied.value ? vd.cutSourceIdList.value.length + ' 个' : '批量' }}
            </button>
          </div>
        </div>
        <div class="ds-filter-item">
          <label>处理状态</label>
          <select class="ds-select" :value="vd.processStatus.value">
            <option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_PROCESS_STATUS)"
              :key="item.value"
              :value="item.value"
              :disabled="item.value !== 'STANDARDIZED'"
            >
              {{ item.label }}
            </option>
          </select>
        </div>
        <div class="ds-filter-item">
          <label>生命周期</label>
          <el-select v-model="vd.lifecycleStatus.value" class="ds-filter-control" clearable placeholder="全部">
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_LIFECYCLE_STATUS)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div v-if="isAnnotationDataset" class="ds-filter-item">
          <label>送标标记</label>
          <el-select v-model="vd.itemStatus.value" class="ds-filter-control" clearable placeholder="全部">
            <el-option label="可送标" value="AVAILABLE" />
            <el-option label="不可送标" value="UNAVAILABLE" />
          </el-select>
        </div>
        <div v-if="isSimulation" class="ds-filter-item">
          <label>Clip</label>
          <el-select
            v-model="vd.clipPreheatStatusList.value"
            multiple
            collapse-tags
            clearable
            placeholder="全部预热状态"
          >
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_PREHEAT_STATUS)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div v-if="isSimulation" class="ds-filter-item">
          <label>GT</label>
          <el-cascader
            v-model="gtPreheatSelectionPaths"
            class="ds-filter-control"
            :options="gtPreheatCascaderOptions"
            :props="gtPreheatCascaderProps"
            filterable
            collapse-tags
            collapse-tags-tooltip
            clearable
            placeholder="全部预热状态"
          />
        </div>
        <!-- 标注项目：多选下拉，固定首项「未标注」+ 接口项目（数据源与数据集列表一致） -->
        <div ref="taskTypeDdRef" class="ds-filter-item">
          <label>标注项目</label>
          <div class="ds-proj-dd" :class="{ open: taskTypeDdOpen }">
            <div class="ds-proj-dd-box" @click.stop="toggleTaskTypeDd">
              <span class="ds-proj-dd-text" :class="taskTypeDdTextClass">{{ taskTypeDdText }}</span>
              <span class="ds-proj-dd-caret">▼</span>
            </div>
            <div class="ds-proj-dd-panel" @click.stop>
              <label v-for="p in taskTypeOptions" :key="p.code" class="ds-proj-opt">
                <input
                  type="checkbox"
                  :checked="vd.taskType.value.includes(p.code)"
                  @change="toggleTaskType(p.code)"
                />
                {{ p.label }}
              </label>
            </div>
          </div>
        </div>
        <div class="ds-filter-item">
          <label>标签来源</label>
          <el-select
            v-model="vd.resultSources.value"
            class="ds-filter-control"
            multiple
            filterable
            collapse-tags
            clearable
            placeholder="请选择标签来源"
          >
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.TAG_SOURCE_TYPE)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
      </div>

      <!-- Row 3：smart-search-area（设计稿 1338-1347 行） -->
      <div class="ds-smart-search-area">
        <div class="ds-smart-tabs">
          <button type="button" class="ds-smart-tab active" @click="tagFilterVisible = true">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
              <line x1="7" y1="7" x2="7.01" y2="7" />
            </svg>
            标签查询
            <span class="ds-tab-badge">{{ vd.tagChips.value.length }}</span>
          </button>
          <button type="button" class="ds-smart-tab disabled" title="即将上线">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M12 2a7 7 0 017 7c0 3-2 5.5-4 7.5L13 19h-2l-2-2.5C7 14.5 5 12 5 9a7 7 0 017-7z" />
              <circle cx="12" cy="9" r="2.5" />
            </svg>
            AI 语义查询
            <span style="margin-left: var(--app-space-2); font-size: var(--app-font-size-sm); color: var(--app-color-text-quaternary)">即将上线</span>
          </button>
        </div>
        <div class="ds-smart-search-bar" @click="tagFilterVisible = true">
          <button type="button" class="ds-ssb-plus" title="添加标签条件">+</button>
          <div class="ds-ssb-chips">
            <template v-if="vd.tagChips.value.length">
              <span
                v-for="chip in vd.tagChips.value"
                :key="chip.id"
                class="ds-ssb-chip"
              >
                <span class="ds-chip-label">{{ chip.label }}</span>
                <button
                  type="button"
                  class="ds-chip-remove"
                  title="删除"
                  @click.stop="vd.removeTagChip(chip.id)"
                >×</button>
              </span>
            </template>
            <span v-else class="ds-ssb-placeholder">点击添加标签筛选条件</span>
          </div>
        </div>
      </div>

      <CommonQueryFavorites
        ref="commonQueryRef"
        :snapshot="vd.quickConditionSnapshot.value"
        :snapshot-chips="quickConditionChips"
        @apply="handleApplyQuickCondition"
      />

      <!-- filter-actions：查询 + 重置（设计稿 1348-1351 行） -->
      <div class="ds-filter-actions">
        <button type="button" class="ds-btn primary" @click="vd.changeField">查询</button>
        <button type="button" class="ds-btn default" @click="handleResetFilter">重置</button>
      </div>
    </div>

    <!-- table-card（设计稿 1353-1380 行） -->
    <div class="ds-table-card">
      <div class="ds-table-toolbar">
        <span class="ds-toolbar-title">Clip 列表</span>
        <div v-if="isSimulation" class="ds-toolbar-actions">
          <button
            type="button"
            class="ds-btn default"
            @click="openClipEvalConfigImport"
          >
            <Icon icon="ep:upload" />导入评价配置
          </button>
          <!-- 仿真相关操作作为同一操作区整体右置 -->
          <button
            type="button"
            class="ds-btn default"
            :disabled="simExporting"
            @click="handleExportSearchJson"
          >
            <Icon icon="ep:download" />仿真导出
          </button>
        </div>
      </div>

      <!-- pick-bar（设计稿 1355-1362 行） -->
      <div class="ds-pick-bar">
        <span class="ds-pick-summary">
          <template v-if="vd.pickedCount.value > 0">已圈选 <b>{{ vd.pickedCount.value }}</b> 个 Clip，可新建数据集</template>
          <template v-else>圈选 Clip 后，可新建数据集</template>
        </span>
        <span class="ds-pick-actions">
          <button type="button" class="ds-btn small" :disabled="!vd.pickedCount.value" @click="onClearPicks">清空</button>
          <el-tooltip
            :disabled="!removeClipsDisabledReason"
            :content="removeClipsDisabledReason"
            placement="top"
          >
            <span class="ds-disabled-action-wrap">
              <button
                type="button"
                class="ds-btn danger-text small"
                :disabled="!!removeClipsDisabledReason"
                @click="onRemoveFromDataset"
              >{{ removingClips ? '移出中…' : '移出数据集' }}</button>
            </span>
          </el-tooltip>
          <button type="button" class="ds-btn small" :disabled="!vd.pickedCount.value" @click="onJoinDataset">加入数据集</button>
          <button type="button" class="ds-btn primary small" :disabled="!vd.pickedCount.value" @click="onCreateDataset">新建数据集</button>
          <button
            v-if="isSimulation"
            type="button"
            class="ds-btn primary small"
            :disabled="!vd.pickedCount.value"
            @click="openSimulationTaskDialogForPickedClips"
          >创建仿真任务</button>
        </span>
      </div>

      <!-- 18 列 clip 表（设计稿 1363-1368 行） -->
      <div v-loading="vd.loading.value" class="ds-table-wrap">
        <table class="ds-clip-tbl">
          <thead>
            <tr>
              <th style="width: 32px">
                <input
                  type="checkbox"
                  class="ds-clip-checkbox"
                  :checked="vd.pickStateOnPage.value === 'all'"
                  :indeterminate.prop="vd.pickStateOnPage.value === 'partial'"
                  @change="onPickAll"
                />
              </th>
              <th style="width: 180px">Clip 编号</th>
              <th>车辆 ID</th>
              <th>业务来源</th>
              <th>业务来源ID</th>
              <th>数据来源</th>
              <th style="width: 100px">数据来源ID</th>
              <th style="width: 440px">标注项目</th>
              <th>时长</th>
              <th>处理状态</th>
              <th v-if="isSimulation">Clip 预热状态</th>
              <th v-if="isSimulation">GT 预热状态</th>
              <th>质量状态</th>
              <th>产物数</th>
              <th>Clip 路径</th>
              <th>生命周期</th>
              <th>开始时间</th>
              <th>结束时间</th>
              <th>创建时间</th>
              <th class="ds-col-action" :style="{ width: isAnnotationDataset ? '280px' : '200px' }">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in vd.pagedClips.value" :key="c.clipId ?? c.clipNo">
              <td>
                <input
                  type="checkbox"
                  class="ds-clip-checkbox"
                  :checked="vd.pickedIds.value.has(c.clipId ?? c.clipNo ?? '')"
                  @change="onPickOne(c, $event)"
                />
              </td>
              <td class="ds-td-mono ds-td-clipno">
                <el-tooltip :content="c.clipNo || ''" placement="top">
                  <span class="ds-td-clipno-text">{{ c.clipNo }}</span>
                </el-tooltip>
              </td>
              <td>{{ c.vehicleId }}</td>
              <td>{{ getDictLabel(DICT_TYPE.CLIP_SOURCE_TYPE, c.sourceType) || c.sourceType }}</td>
              <td class="ds-td-mono">
                <a
                  v-if="isPingcode(c.sourceType) && c.pingCodeUrl"
                  class="ds-clip-path-link"
                  :href="c.pingCodeUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ c.sourceRefId || '-' }}</a>
                <span v-else>{{ c.sourceRefId || '-' }}</span>
              </td>
              <td>{{ getDictLabel(DICT_TYPE.CLIP_CUT_SOURCE_TYPE, c.cutSourceType) || c.cutSourceType }}</td>
              <td class="ds-td-mono">{{ c.cutSourceId }}</td>
              <td>
                <template v-if="getLabelProjectItems(c).length">
                  <div v-for="item in getLabelProjectItems(c)" :key="item.key" class="ds-proj-uri-row">
                    <span class="ds-tag-chip" :class="item.gtPath ? '' : 'yellow'">{{ item.key }}</span>
                    <span v-if="item.deliveryDate" class="ds-label-project-date">{{ item.deliveryDate }}</span>
                    <a
                      v-if="item.gtPath"
                      class="ds-clip-path-link ds-label-project-path"
                      :title="item.gtPath"
                      @click="handleCopy(item.gtPath)"
                    >{{ item.gtPath }}</a>
                    <span
                      v-else-if="getDictLabel(DICT_TYPE.CLIP_LABEL_STATUS, String(item.status))"
                      class="ds-label-project-labeling"
                    >{{ getDictLabel(DICT_TYPE.CLIP_LABEL_STATUS, String(item.status)) }}</span>
                    <span v-else class="ds-tag-chip gray">未经标注</span>
                  </div>
                </template>
                <span v-else class="ds-tag-chip gray">未经标注</span>
              </td>
              <td>{{ formatDuration(c.durationSec) }}</td>
              <td>{{ getDictLabel(DICT_TYPE.CLIP_PROCESS_STATUS, c.processStatus) || c.processStatus || '-' }}</td>
              <td v-if="isSimulation">
                <el-tag
                  v-if="c.preheatStatus"
                  class="portal-status-chip"
                  :type="getDictTagType(DICT_TYPE.CLIP_PREHEAT_STATUS, c.preheatStatus)"
                  size="small"
                  effect="light"
                >{{ getDictLabel(DICT_TYPE.CLIP_PREHEAT_STATUS, c.preheatStatus) || c.preheatStatus }}</el-tag>
                <span v-else>-</span>
              </td>
              <td v-if="isSimulation">
                <template v-if="c.gtPreheatStatus && Object.keys(c.gtPreheatStatus).length">
                  <div
                    v-for="(item, project) in c.gtPreheatStatus"
                    :key="project"
                    class="ds-proj-uri-row"
                  >
                    <span class="ds-tag-chip">{{ project }}</span>
                    <el-tag
                      v-if="item.status"
                      class="portal-status-chip"
                      :type="getDictTagType(DICT_TYPE.CLIP_PREHEAT_STATUS, item.status)"
                      size="small"
                      effect="light"
                    >{{ getDictLabel(DICT_TYPE.CLIP_PREHEAT_STATUS, item.status) || item.status }}</el-tag>
                    <span v-else>-</span>
                    <PreheatErrorIcon v-if="item.error" :error="item.error" />
                  </div>
                </template>
                <span v-else>-</span>
              </td>
              <td>
                <span
                  class="ds-tag-chip"
                  :class="{
                    green: c.qualityStatus === 'PASS',
                    yellow: c.qualityStatus === 'WARNING',
                    red: c.qualityStatus === 'FAIL',
                    gray: !c.qualityStatus || c.qualityStatus === 'UNKNOWN'
                  }"
                >
                  {{ CLIP_QUALITY_STATUS_TEXT[c.qualityStatus ?? ''] || c.qualityStatus }}
                </span>
              </td>
              <td>{{ c.artifactCount }}</td>
              <td class="ds-td-mono">
                <a v-if="c.clipPath" class="ds-clip-path-link" @click="handleCopy(c.clipPath)">{{ c.clipPath }}</a>
                <span v-else>-</span>
              </td>
              <td>
                <span
                  class="ds-tag-chip"
                  :class="{
                    green: c.lifecycleStatus === 'ACTIVE',
                    gray: c.lifecycleStatus !== 'ACTIVE'
                  }"
                >
                  {{ getDictLabel(DICT_TYPE.CLIP_LIFECYCLE_STATUS, c.lifecycleStatus) || c.lifecycleStatus }}
                </span>
              </td>
              <td>{{ formatDateTime(c.startTime) }}</td>
              <td>{{ formatDateTime(c.endTime) }}</td>
              <td>{{ formatDateTime(c.createTime) }}</td>
              <td class="ds-col-action">
                <div class="ds-table-action">
                  <label
                    v-if="isAnnotationDataset"
                    class="ds-item-status-toggle"
                    :title="itemStatusTitle(c)"
                  >
                    <input
                      type="checkbox"
                      class="ds-clip-checkbox"
                      :checked="isItemAvailable(c)"
                      :disabled="!isItemStatusEditable(c)"
                      @change="onToggleItemStatus(c, $event)"
                    />
                    <span :class="{ 'is-off': !isItemAvailable(c) }">{{ itemStatusShortLabel(c) }}</span>
                  </label>
                  <button type="button" class="ds-table-link" @click="openArtifacts(c)">产物清单</button>
                  <button
                    v-if="c.cutSourceType === 'raw'"
                    type="button"
                    class="ds-table-link"
                    @click="openBagFile(c)"
                  >BagFile</button>
                  <button
                    v-if="c.clipPath && c.processStatus === 'STANDARDIZED'"
                    type="button"
                    class="ds-table-link"
                    @click="openClipViewer(c)"
                  >ClipView</button>
                  <el-dropdown
                    v-if="isSimulation"
                    trigger="click"
                    @command="handleMoreAction($event, c)"
                  >
                    <button type="button" class="ds-table-link ds-more-action">
                      更多<Icon icon="ep:arrow-down" />
                    </button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item command="eval-config">功能级评价配置</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
              </td>
            </tr>
            <tr v-if="!vd.pagedClips.value.length">
              <td :colspan="isSimulation ? 20 : 18" class="ds-clip-empty">当前筛选下无数据</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- pagination（游标分页：上一页 / 下一页） -->
      <div class="ds-pagination">
        <span class="ds-pg-total">共 {{ vd.total.value }} 条</span>
        <select class="ds-pg-size" :value="vd.page.pageSize" @change="onPageSize">
          <option :value="10">10 条/页</option>
          <option :value="20">20 条/页</option>
          <option :value="50">50 条/页</option>
          <option :value="100">100 条/页</option>
          <option :value="200">200 条/页</option>
        </select>
        <button
          type="button"
          class="ds-pg-btn"
          :disabled="!vd.hasPrev.value"
          @click="onPrevPage"
        >‹</button>
        <button
          type="button"
          class="ds-pg-btn"
          :disabled="!vd.hasMore.value"
          @click="onNextPage"
        >›</button>
      </div>
    </div>

    <!-- PingCode 批量查询弹窗（设计稿 1155-1173 行） -->
    <div v-if="pcBatchVisible" class="ds-pc-modal-mask" @click.self="pcBatchVisible = false">
      <div class="ds-pc-modal">
        <div class="ds-pc-modal-header">
          <h3>批量查询 PingCode 编号</h3>
          <button type="button" class="ds-pc-modal-close" @click="pcBatchVisible = false">✕</button>
        </div>
        <div class="ds-pc-modal-body">
          <div class="ds-pc-modal-hint">粘贴多个 PingCode 编号，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
          <textarea
            v-model="pcBatchText"
            rows="8"
            class="ds-pc-textarea"
            placeholder="PC-1024&#10;PC-1028&#10;PC-1032"
          ></textarea>
          <div class="ds-pc-modal-stat">{{ pcBatchStat }}</div>
        </div>
        <div class="ds-pc-modal-footer">
          <button type="button" class="ds-btn default ds-pc-btn-clear" @click="clearPingcodeBatch">清空</button>
          <button type="button" class="ds-btn default" @click="pcBatchVisible = false">取消</button>
          <button type="button" class="ds-btn primary" @click="confirmPingcodeBatch">确定并查询</button>
        </div>
      </div>
    </div>
  </div>

  <TagFilterDialog v-model="tagFilterVisible" :groups="vd.tagGroups.value" @apply="vd.applyTagGroups" />
  <AppDialog
    v-model="clipBatchVisible"
    title="批量查询 Clip 编码"
    width="560px"
    destroy-on-close
  >
    <div class="ds-batch-hint">粘贴多个 Clip 编码，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
    <el-input
      v-model="clipBatchText"
      type="textarea"
      :rows="8"
      placeholder="clip_E2520_0038_20260812_110002&#10;clip_E2520_0039_20260812_110210"
    />
    <div class="ds-batch-stat">{{ clipBatchStat }}</div>
    <template #footer>
      <div class="ds-batch-footer">
        <el-button @click="clipBatchText = ''">清空</el-button>
        <span class="ds-batch-footer-right">
          <el-button @click="clipBatchVisible = false">取消</el-button>
          <el-button type="primary" @click="confirmClipNoBatch">确定并查询</el-button>
        </span>
      </div>
    </template>
  </AppDialog>
  <AppDialog
    v-model="sourceRefBatchVisible"
    title="批量查询业务来源 ID"
    width="560px"
    destroy-on-close
  >
    <div class="ds-batch-hint">粘贴多个业务来源 ID，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
    <el-input
      v-model="sourceRefBatchText"
      type="textarea"
      :rows="8"
      placeholder="10086&#10;10087&#10;10088"
    />
    <div class="ds-batch-stat">{{ sourceRefBatchStat }}</div>
    <template #footer>
      <div class="ds-batch-footer">
        <el-button @click="sourceRefBatchText = ''">清空</el-button>
        <span class="ds-batch-footer-right">
          <el-button @click="sourceRefBatchVisible = false">取消</el-button>
          <el-button type="primary" @click="confirmSourceRefIdBatch">确定并查询</el-button>
        </span>
      </div>
    </template>
  </AppDialog>
  <AppDialog
    v-model="cutSourceBatchVisible"
    title="批量查询数据来源 ID"
    width="560px"
    destroy-on-close
  >
    <div class="ds-batch-hint">粘贴多个数据来源 ID，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
    <el-input
      v-model="cutSourceBatchText"
      type="textarea"
      :rows="8"
      placeholder="20001&#10;20002&#10;20003"
    />
    <div class="ds-batch-stat">{{ cutSourceBatchStat }}</div>
    <template #footer>
      <div class="ds-batch-footer">
        <el-button @click="cutSourceBatchText = ''">清空</el-button>
        <span class="ds-batch-footer-right">
          <el-button @click="cutSourceBatchVisible = false">取消</el-button>
          <el-button type="primary" @click="confirmCutSourceIdBatch">确定并查询</el-button>
        </span>
      </div>
    </template>
  </AppDialog>
  <SimulationTaskCreateDialog ref="simulationTaskDialogRef" />
  <ClipEvalConfigDialog ref="clipEvalConfigDialogRef" />
  <ClipEvalConfigImportDialog ref="clipEvalConfigImportDialogRef" />
  <!-- 加入数据集弹窗（复刻数据搜索） -->
  <AppDialog
    v-model="joinVisible"
    title="加入数据集"
    width="640px"
    destroy-on-close
    class="join-dataset-dialog"
    :loading="joinSubmitting"
  >
    <div v-loading="joinLoading" class="ds-join-dialog-body">
      <div class="ds-join-mode-label">加入方式</div>
      <div class="ds-join-mode-toggle">
        <button type="button" class="ds-join-mode-btn" :class="{ 'is-active': joinPublish }" @click="joinPublish = true">
          加入即发布
        </button>
        <button type="button" class="ds-join-mode-btn" :class="{ 'is-active': !joinPublish }" @click="joinPublish = false">
          加入草稿
        </button>
      </div>
      <div class="ds-join-mode-tip">{{ joinModeTip }}</div>
      <div
        v-if="joinPublish && selectedJoinCandidate?.usageType === 'SIMULATION'"
        class="ds-join-use-type-row"
      >
        <span class="ds-join-use-type-label">版本使用类型</span>
        <el-radio-group v-model="joinPublishUseType" size="small">
          <el-radio
            v-for="item in getStrDictOptions(DICT_TYPE.DATASET_VERSION_USAGE_TYPE)"
            :key="item.value"
            :value="item.value"
          >
            {{ item.label }}
          </el-radio>
        </el-radio-group>
        <div v-if="joinPublishUseType === 'SIMULATION'" class="ds-join-use-type-hint">仿真测试可预热数据</div>
      </div>
      <div class="ds-join-candidate-list">
        <div
          v-for="candidate in joinCandidates"
          :key="candidate.id"
          class="ds-join-candidate-item"
          :class="{ 'is-selected': selectedJoinCandidate?.id === candidate.id }"
          @click="selectedJoinCandidate = candidate"
        >
          <div class="ds-join-candidate-main">
            <span class="ds-join-candidate-name">{{ candidate.name }}</span>
            <span class="ds-join-candidate-no">{{ candidate.datasetNo }}</span>
          </div>
          <div class="ds-join-candidate-meta">
            <el-tag class="portal-status-chip" size="small" effect="light">{{ usageTypeLabel(candidate.usageType) }}</el-tag>
            <span class="ds-join-candidate-count">{{ candidate.itemCount || 0 }} 条</span>
            <el-tag class="portal-status-chip" size="small" :type="candidate.buildingExists ? 'success' : 'warning'">
              {{ candidate.buildingExists ? '加入' : '创建' }} {{ candidate.targetVersionNo }}
            </el-tag>
          </div>
        </div>
        <el-empty v-if="!joinLoading && !joinCandidates.length" description="暂无可加入的数据集" :image-size="60" />
      </div>
    </div>
    <template #footer>
      <el-button :disabled="joinSubmitting" @click="joinVisible = false">取消</el-button>
      <el-button
        type="primary"
        :disabled="joinSubmitting || !selectedJoinCandidate"
        :loading="joinSubmitting"
        @click="confirmJoinDataset"
      >确定加入</el-button>
    </template>
  </AppDialog>

  <!-- Clip 产物清单弹窗 -->
  <AppDialog v-model="artifactVisible" title="Clip 产物清单" width="820px" destroy-on-close>
    <div class="ds-artifact-scroll">
      <div class="ds-artifact-summary">共 <strong>{{ artifactTotal }}</strong> 个可用产物</div>
      <div v-loading="artifactLoading">
        <div v-for="group in artifactGroups" :key="group.groupKey" class="ds-artifact-group">
          <div class="ds-artifact-group-header">
            {{ group.groupName }}
            <span class="ds-artifact-group-count">{{ group.items.length }} 个</span>
          </div>
          <el-table :data="group.items" border size="small">
            <el-table-column label="产物类型" align="center" prop="type" min-width="140" show-overflow-tooltip />
            <el-table-column label="名称" align="center" prop="name" min-width="150" show-overflow-tooltip />
            <template v-if="group.items.some((item) => item.topic)">
              <el-table-column label="帧数" align="center" width="90" show-overflow-tooltip>
                <template #default="scope">
                  <span>{{ scope.row.frameCount ?? '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column label="帧率(Hz)" align="center" width="100" show-overflow-tooltip>
                <template #default="scope">
                  <span>{{ scope.row.frequencyHz ?? '-' }}</span>
                </template>
              </el-table-column>
            </template>
            <el-table-column label="格式" align="center" width="120" show-overflow-tooltip>
              <template #default="scope">
                <el-tag class="portal-status-chip" size="small" type="info">{{ scope.row.format || '-' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="大小" align="center" width="110" show-overflow-tooltip>
              <template #default="scope">
                <span>{{ formatFileSize(scope.row.size) || '-' }}</span>
              </template>
            </el-table-column>
            <el-table-column label="状态" align="center" width="100" show-overflow-tooltip>
              <template #default="scope">
                <el-tag class="portal-status-chip" size="small" :type="artifactStatusType(scope.row.status)">
                  {{ scope.row.status || '-' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="存储路径" align="center" min-width="200" show-overflow-tooltip>
              <template #default="scope">
                <a
                  v-if="scope.row.storageUri"
                  class="ds-artifact-link"
                  @click="handleCopy(scope.row.storageUri)"
                >{{ scope.row.storageUri }}</a>
                <span v-else>-</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <el-empty v-if="!artifactLoading && artifactGroups.length === 0" description="暂无可用产物" />
      </div>
    </div>
    <template #footer>
      <el-button @click="artifactVisible = false">关闭</el-button>
    </template>
  </AppDialog>

  <!-- Clip BagFile 关联弹窗 -->
  <AppDialog v-model="bagFileVisible" title="Clip BagFile 关联" width="960px" destroy-on-close>
    <div class="ds-artifact-scroll">
      <div v-if="bagFileRow" class="ds-artifact-summary">
        Clip <strong>{{ bagFileRow.clipNo }}</strong> 关联 <strong>{{ bagFileList.length }}</strong> 个 BagFile
      </div>
      <el-table v-loading="bagFileLoading" :data="bagFileList" border>
        <el-table-column label="分片序号" align="center" prop="seqIndex" width="90" />
        <el-table-column label="文件路径" align="center" min-width="240" show-overflow-tooltip>
          <template #default="scope">
            <a v-if="scope.row.fileUri" class="ds-artifact-link" @click="handleCopy(scope.row.fileUri)">{{
              scope.row.fileUri
            }}</a>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="开始时间" align="center" min-width="190" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ formatNsTimestamp(scope.row.startNs) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="结束时间" align="center" min-width="190" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ formatNsTimestamp(scope.row.endNs) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="起始时间戳 (ns)" align="center" prop="startNs" min-width="180" show-overflow-tooltip />
        <el-table-column label="结束时间戳 (ns)" align="center" prop="endNs" min-width="180" show-overflow-tooltip />
      </el-table>
      <el-empty v-if="!bagFileLoading && bagFileList.length === 0" description="暂无关联 BagFile" />
    </div>
    <template #footer>
      <el-button @click="bagFileVisible = false">关闭</el-button>
    </template>
  </AppDialog>

  <AppDialog
    v-model="simExportProgressVisible"
    title="正在仿真导出"
    width="480px"
    class="export-dialog"
    :close-on-click-modal="false"
  >
    <div class="export-progress-body">
      <el-progress
        v-if="simExportTotalCount"
        :percentage="simExportPercentage"
        :stroke-width="8"
      />
      <div class="export-progress-text">
        已处理 {{ formatNumber(simExportDoneCount) }} 条<template v-if="simExportTotalCount"> / {{ formatNumber(simExportTotalCount) }} 条</template>
      </div>
    </div>
    <template #footer>
      <el-button @click="cancelSimExport">取消导出</el-button>
    </template>
  </AppDialog>
</template>

<style lang="scss" scoped>
.ds-disabled-action-wrap {
  display: inline-flex;
}

/* 操作列：文本链接按钮（在 .ds-detail 作用域内，复用 --primary 变量）*/
.ds-table-action {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  white-space: nowrap;
}
.ds-table-link {
  padding: 0;
  border: none;
  background: none;
  color: var(--app-color-primary);
  font-size: var(--app-font-size-description);
  line-height: 1;
  cursor: pointer;
  font-family: var(--app-font-family);

  &:hover {
    color: var(--app-color-primary-active);
    text-decoration: underline;
  }
}
.ds-more-action {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-2);
}
/* 操作列内的条目可送标状态开关：勾选=可送标，取消=不可送标 */
.ds-item-status-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-4);
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  cursor: pointer;
  user-select: none;

  span.is-off {
    color: var(--app-color-text-tertiary);
  }
}
.ds-clip-path-link {
  color: var(--app-color-primary);
  cursor: pointer;
  text-decoration: none;

  &:hover {
    color: var(--app-color-primary-active);
    text-decoration: underline;
  }
}

.ds-label-project-path {
  display: inline-block;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ds-label-project-labeling {
  color: var(--app-color-warning);
}

.ds-label-project-date {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-success);
  white-space: nowrap;
}

/* 产物清单 / BagFile 弹窗（teleport 到 body，硬编码色值）*/
.ds-artifact-scroll {
  max-height: 60vh;
  overflow-y: auto;
  padding-right: var(--app-space-4);
}
.ds-artifact-summary {
  margin-bottom: var(--app-space-12);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);

  strong {
    color: var(--app-color-primary);
    font-weight: 600;
  }
}
.ds-artifact-group {
  margin-bottom: var(--app-space-12);
}
.ds-artifact-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius) var(--app-radius) 0 0;
  font-size: var(--app-font-size-description);
  font-weight: 500;
  color: var(--app-color-text);
}
.ds-artifact-group-count {
  font-size: var(--app-font-size-sm);
  font-weight: 400;
  color: var(--app-color-text-tertiary);
}
.ds-artifact-link {
  color: var(--app-color-primary);
  cursor: pointer;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
}

/* Clip 编码批量查询弹窗（AppDialog 传送到 body） */
.ds-batch-hint {
  margin: 0 0 var(--app-space-10);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}
.ds-batch-stat {
  margin-top: var(--app-space-8);
  min-height: 16px;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
}
.ds-batch-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ds-batch-footer-right {
  display: inline-flex;
  gap: var(--app-space-8);
}

/* 加入数据集弹窗（teleport 到 body）*/
.ds-join-dialog-body {
  min-height: 200px;
}
.ds-join-mode-label {
  margin-bottom: var(--app-space-8);
  font-weight: 600;
  color: var(--app-color-text);
}
.ds-join-mode-label::before {
  content: '*';
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}
.ds-join-mode-toggle {
  display: flex;
  gap: var(--app-space-10);
  margin-bottom: var(--app-space-12);
}
.ds-join-mode-btn {
  padding: 2px var(--app-space-10);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  transition: all 0.15s;
}
.ds-join-mode-btn:hover {
  border-color: var(--app-color-primary-light-5);
}
.ds-join-mode-btn.is-active {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
}
.ds-join-mode-tip {
  padding: var(--app-space-6) var(--app-space-10);
  margin-bottom: var(--app-space-12);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
}
.ds-join-use-type-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-10);
  margin-bottom: var(--app-space-20);
}
.ds-join-use-type-hint {
  width: 100%;
  padding: var(--app-space-6) var(--app-space-10);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
}
.ds-join-use-type-label {
  font-weight: 600;
  color: var(--app-color-text);
}
.ds-join-use-type-label::before {
  content: '*';
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}
.ds-join-candidate-list {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  min-height: 120px;
  max-height: 420px;
  overflow: auto;
}
.ds-join-candidate-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
  padding: var(--app-space-10) var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  cursor: pointer;

  &:hover {
    border-color: var(--app-color-primary-light-5);
  }
  &.is-selected {
    border-color: var(--app-color-primary);
    background: var(--app-color-primary-bg);
  }
}
.ds-join-candidate-main {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  min-width: 0;
}
.ds-join-candidate-name {
  font-weight: 600;
  color: var(--app-color-text);
}
.ds-join-candidate-no {
  color: var(--app-color-text-tertiary);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
}
.ds-join-candidate-meta {
  display: flex;
  align-items: center;
  gap: var(--app-space-10);
  flex-shrink: 0;
}
.ds-join-candidate-count {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}
.export-progress-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-10);
}

.export-progress-text {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-secondary);
}
</style>
