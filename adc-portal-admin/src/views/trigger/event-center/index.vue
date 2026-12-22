<template>
  <div class="event-center-page">
    <!-- 搜索区域 -->
    <DataTablePage title="事件中心" description="查看 Trigger 触发事件及其上传、重试状态。">
      <template #filter>
        <el-form
          class="trigger-query-form"
          :model="queryParams"
          ref="queryFormRef"
          :inline="true"
        >
          <el-form-item label="Event ID" prop="eventId">
            <el-input
              v-model="queryParams.eventId"
              placeholder="请输入 Event ID"
              clearable
              @keyup.enter="handleQuery"
              class="!w-220px"
            />
          </el-form-item>
          <el-form-item label="Trigger规则" prop="triggerIds">
            <el-select
              ref="triggerSelectRef"
              v-model="queryParams.triggerIds"
              placeholder="请输入 Trigger ID 或名称搜索"
              clearable
              filterable
              remote
              multiple
              collapse-tags
              collapse-tags-tooltip
              :max-collapse-tags="1"
              :remote-method="handleTriggerRemoteSearch"
              :loading="triggerOptionLoading"
              class="!w-220px"
              @popup-scroll="handleTriggerPopupScroll"
              @visible-change="handleTriggerSelectVisible"
            >
              <el-option
                v-for="item in triggerOptions"
                :key="item.triggerId"
                :label="`${item.name || '-'}（${item.triggerId}）`"
                :value="item.triggerId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="VIN码">
            <el-select
              v-model="selectedVehicleIds"
              placeholder="输入 VIN 模糊搜索"
              clearable
              filterable
              remote
              multiple
              collapse-tags
              collapse-tags-tooltip
              :max-collapse-tags="1"
              :remote-method="handleVehicleRemoteSearch"
              :loading="vehicleOptionLoading"
              class="!w-240px"
              @visible-change="handleVehicleSelectVisible"
            >
              <el-option
                v-for="item in vehicleOptions"
                :key="item.vin || item.vehicleId"
                :label="item.vehicleType ? `${item.vin || item.vehicleId}（${item.vehicleType}）` : item.vin || item.vehicleId"
                :value="item.vin || item.vehicleId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="车型" prop="vehicleType">
            <el-input
              v-model="queryParams.vehicleType"
              placeholder="请输入事件触发时的车型"
              clearable
              @keyup.enter="handleQuery"
              class="!w-200px"
            />
          </el-form-item>
          <el-form-item label="软件版本" prop="softwareVersion">
            <el-input
              v-model="queryParams.softwareVersion"
              placeholder="请输入事件触发时的软件版本"
              clearable
              @keyup.enter="handleQuery"
              class="!w-220px"
            />
          </el-form-item>
          <el-form-item label="事件状态" prop="eventStatus">
            <el-select
              v-model="queryParams.eventStatus"
              placeholder="全部状态"
              clearable
              multiple
              collapse-tags
              :max-collapse-tags="1"
              class="!w-220px"
            >
              <el-option
                v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_EVENT_STATUS)"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item
            label="创建时间"
            prop="createTime"
            class="trigger-query-form__item--wide"
          >
            <el-radio-group v-model="timePreset" @change="handleTimePresetChange">
              <el-radio-button label="7d">近7天</el-radio-button>
              <el-radio-button label="30d">近30天</el-radio-button>
              <el-radio-button label="3m">近3个月</el-radio-button>
              <el-radio-button label="6m">近6个月</el-radio-button>
              <el-radio-button label="custom">自定义</el-radio-button>
            </el-radio-group>
            <el-date-picker
              v-if="timePreset === 'custom'"
              v-model="createTimeRange"
              type="datetimerange"
              :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
              value-format="YYYY-MM-DD HH:mm:ss"
              start-placeholder="开始时间"
              end-placeholder="结束时间"
              @change="handleTimeChange"
            />
          </el-form-item>
          <el-form-item class="trigger-query-form__actions portal-filter-actions">
            <el-button type="primary" @click="handleQuery">查询</el-button>
            <el-button @click="resetQuery">重置</el-button>
          </el-form-item>
        </el-form>
      </template>
      <template #toolbar><div class="table-toolbar">
        <el-popover placement="bottom-end" :width="260" trigger="click">
          <template #reference>
            <el-button>列设置</el-button>
          </template>
          <div class="column-setting">
            <div class="column-setting__header">
              <span>显示列</span>
              <el-checkbox
                :model-value="allColumnsChecked"
                :indeterminate="someColumnsChecked"
                @change="handleAllColumnsChange"
              >
                全选
              </el-checkbox>
            </div>
            <el-checkbox-group v-model="visibleColumnKeys" class="column-setting__list">
              <el-checkbox
                v-for="item in eventColumnOptions"
                :key="item.key"
                :value="item.key"
              >
                {{ item.label }}
              </el-checkbox>
            </el-checkbox-group>
          </div>
        </el-popover>
      </div></template>
      <template #default="{ tableHeight }"><el-table
        :height="tableHeight"
        v-loading="loading"
        :data="list"
        border
        highlight-current-row
        @row-click="handleRowClick"
        @sort-change="handleSortChange"
      >
        <el-table-column
          v-if="isColumnVisible('event')"
          align="left"
          header-align="center"
          prop="eventId"
          min-width="600"
        >
          <template #header>
            <div class="event-id-header">
              <el-tag class="portal-status-chip" type="primary" effect="light" size="small">Trigger ID</el-tag>
              <el-tag class="portal-status-chip" type="info" effect="light" size="small">Trigger 名称</el-tag>
              <span class="event-id-header__title">Event ID</span>
            </div>
          </template>
          <template #default="scope">
            <div class="event-id-cell">
              <el-tag
                v-if="scope.row.triggerId"
                type="primary"
                effect="light"
                size="small"
                class="trigger-context-tag portal-status-chip"
              >
                {{ scope.row.triggerId }}
              </el-tag>
              <el-tag
                v-if="scope.row.triggerName"
                type="info"
                effect="light"
                size="small"
                class="trigger-context-tag portal-status-chip"
              >
                {{ scope.row.triggerName }}
              </el-tag>
              <el-tooltip
                v-if="scope.row.eventId"
                :content="scope.row.eventId"
                placement="top"
                :show-after="300"
              >
                <a
                  class="event-id-link"
                  :class="{ 'event-id-link--active': activeEventId === scope.row.eventId }"
                  @click.stop="handleDetailOpen(scope.row)"
                >
                  {{ scope.row.eventId }}
                </a>
              </el-tooltip>
              <span v-else>-</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('triggerTime')"
          label="触发时间"
          align="center"
          prop="triggerTime"
          min-width="160"
          show-overflow-tooltip
        >
          <template #default="scope">
            {{ formatDate(scope.row.triggerTime) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('vehicleId')"
          label="VIN码"
          align="center"
          header-align="center"
          prop="vehicleId"
          min-width="120"
          show-overflow-tooltip
          class-name="tail-ellipsis-column"
        >
          <template #default="scope">
            {{ scope.row.vehicleId || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('vehicleType')"
          label="车型"
          align="center"
          prop="vehicleType"
          min-width="110"
          show-overflow-tooltip
        >
          <template #default="scope">
            {{ scope.row.vehicleType || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('softwareVersion')"
          label="软件版本"
          align="center"
          min-width="220"
        >
          <template #default="scope">
            <div
              v-if="getSoftwareVersionItems(scope.row.softwareVersion).length > 0"
              class="software-version-cell"
            >
              <el-tag
                class="portal-status-chip"
                v-for="item in getSoftwareVersionItems(scope.row.softwareVersion)"
                :key="item.key"
                size="small"
                type="primary"
                effect="light"
              >
                {{ item.key }}：{{ item.value }}
              </el-tag>
            </div>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('priority')"
          label="优先级"
          align="center"
          prop="priority"
          min-width="100"
        >
          <template #default="scope">
            <el-tag class="portal-status-chip" :type="getPriorityTagType(scope.row.priority)" size="small">
              {{
                getDictLabel(DICT_TYPE.TRIGGER_PRIORITY, scope.row.priority) ||
                  scope.row.priority ||
                  '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('eventStatus')"
          label="状态"
          align="center"
          prop="eventStatus"
          min-width="110"
        >
          <template #default="scope">
            <el-tag class="portal-status-chip" :type="getStatusTagType(scope.row.eventStatus)" size="small">
              {{
                getDictLabel(DICT_TYPE.TRIGGER_EVENT_STATUS, scope.row.eventStatus) ||
                  scope.row.eventStatus ||
                  '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('pingcodeNo')"
          label="关联 PingCode"
          align="center"
          header-align="center"
          prop="pingcodeNo"
          min-width="150"
          show-overflow-tooltip
          class-name="tail-ellipsis-column tail-ellipsis-column--center"
        >
          <template #default="scope">
            <a
              v-if="scope.row.pingcodeUrl"
              :href="scope.row.pingcodeUrl"
              target="_blank"
              class="link"
            >
              {{ scope.row.pingcodeNo || '-' }}
            </a>
            <span v-else>{{ scope.row.pingcodeNo || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('fileCount')"
          label="文件数"
          align="center"
          width="80"
        >
          <template #default="scope">
            {{ scope.row.fileListJson ? scope.row.fileListJson.length : 0 }}
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('audioRecords')"
          label="语音文件"
          align="left"
          min-width="180"
        >
          <template #default="scope">
            <div v-if="scope.row.audioRecordsJson?.length" class="audio-record-links">
              <a
                v-for="(item, index) in scope.row.audioRecordsJson"
                :key="`${item.destObjectKey || item.fileName || 'audio'}-${index}`"
                class="link"
                @click.stop="openAudio(item)"
              >
                {{ item.fileName || `语音文件${index + 1}` }}
              </a>
            </div>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="isColumnVisible('createTime')"
          label="创建时间"
          align="center"
          prop="createTime"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            {{ formatDate(scope.row.createTime) || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="操作" align="center" min-width="120" fixed="right">
          <template #default="scope">
            <el-button size="small" type="primary" link @click.stop="handleDetailOpen(scope.row)">
              详情
            </el-button>
            <el-button
              v-if="isUploadTimeout(scope.row.eventStatus)"
              size="small"
              type="warning"
              link
              :loading="refreshingTokenEventId === scope.row.eventId"
              @click.stop="handleRefreshToken(scope.row)"
            >
              重发 Token
            </el-button>
            <el-button
              v-if="isFailed(scope.row.eventStatus)"
              size="small"
              type="warning"
              link
              :loading="retryingEventId === scope.row.eventId"
              @click.stop="handleRetry(scope.row)"
            >
              重试
            </el-button>
          </template>
        </el-table-column>
      </el-table></template>
      <template #pagination><Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      /></template>
    </DataTablePage>

    <!-- 详情抽屉 -->
    <el-drawer v-model="drawerVisible" direction="rtl" size="80%" destroy-on-close>
      <template #header>
        <div class="event-drawer-header">
          <span class="event-drawer-title">事件详情 - {{ drawerEventId || '-' }}</span>
          <el-tag class="portal-status-chip" v-if="selectedRow?.triggerId" type="primary" effect="light" size="small">
            {{ selectedRow.triggerId }}
          </el-tag>
          <el-tag class="portal-status-chip" v-if="selectedRow?.triggerName" type="info" effect="light" size="small">
            {{ selectedRow.triggerName }}
          </el-tag>
        </div>
      </template>
      <EventDetailPanel :event-id="drawerEventId" />
    </el-drawer>
    <AudioRecordDialog v-model="audioDialogVisible" :record="selectedAudio" />
  </div>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import DataTablePage from '@/components/DataTablePage/index.vue'
import * as EventApi from '@/api/trigger/event'
import type { DriverAudioRecordVO, TriggerEventRespVO, EventPageParam } from '@/api/trigger/event'
import * as ConfigApi from '@/api/trigger/config'
import type { TriggerDefVO, TriggerVehicleVO } from '@/api/trigger/config'
import { useCache } from '@/hooks/web/useCache'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel, getStrDictOptions, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'
import dayjs from 'dayjs'
import { throttle } from 'lodash-es'
import EventDetailPanel from './components/EventDetailPanel.vue'
import AudioRecordDialog from './components/AudioRecordDialog.vue'

defineOptions({ name: 'TriggerEventCenter' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref<TriggerEventRespVO[]>([])
const eventColumnOptions = [
  { key: 'event', label: 'Trigger / Event ID' },
  { key: 'triggerTime', label: '触发时间' },
  { key: 'vehicleId', label: 'VIN码' },
  { key: 'vehicleType', label: '车型' },
  { key: 'softwareVersion', label: '软件版本' },
  { key: 'priority', label: '优先级' },
  { key: 'eventStatus', label: '状态' },
  { key: 'pingcodeNo', label: '关联 PingCode' },
  { key: 'fileCount', label: '文件数' },
  { key: 'audioRecords', label: '语音文件' },
  { key: 'createTime', label: '创建时间' }
] as const
type EventColumnKey = (typeof eventColumnOptions)[number]['key']
interface EventColumnStorageValue {
  visible: string[]
  known: string[]
}
const EVENT_COLUMN_STORAGE_KEY = 'trigger:event-center:visible-columns'
const { wsCache } = useCache()
const allEventColumnKeys = eventColumnOptions.map((item) => item.key)
const loadVisibleColumnKeys = (): EventColumnKey[] => {
  const cached = wsCache.get(EVENT_COLUMN_STORAGE_KEY) as EventColumnStorageValue | string[] | null
  if (!cached) return [...allEventColumnKeys]

  // 兼容曾经直接存储数组的格式；新格式额外记录已知列，未来新增列可默认显示。
  const cachedVisible = Array.isArray(cached) ? cached : cached.visible
  const cachedKnown = new Set(Array.isArray(cached) ? cached : cached.known)
  if (!Array.isArray(cachedVisible)) return [...allEventColumnKeys]
  const visibleSet = new Set(cachedVisible)
  return allEventColumnKeys.filter((key) => visibleSet.has(key) || !cachedKnown.has(key))
}
const visibleColumnKeys = ref<EventColumnKey[]>(loadVisibleColumnKeys())
const audioDialogVisible = ref(false)
const selectedAudio = ref<DriverAudioRecordVO>()
const openAudio = (record: DriverAudioRecordVO) => {
  selectedAudio.value = record
  audioDialogVisible.value = true
}
const allColumnsChecked = computed(
  () => visibleColumnKeys.value.length === eventColumnOptions.length
)
const someColumnsChecked = computed(
  () => visibleColumnKeys.value.length > 0 && !allColumnsChecked.value
)
const isColumnVisible = (key: EventColumnKey) => visibleColumnKeys.value.includes(key)
const handleAllColumnsChange = (checked: boolean | string | number) => {
  visibleColumnKeys.value = checked ? eventColumnOptions.map((item) => item.key) : []
}
watch(
  visibleColumnKeys,
  (keys) => {
    wsCache.set(EVENT_COLUMN_STORAGE_KEY, {
      visible: [...keys],
      known: [...allEventColumnKeys]
    } satisfies EventColumnStorageValue)
  },
  { deep: true }
)
const selectedRow = ref<TriggerEventRespVO | null>(null)
// 当前激活(选中)的 Event ID,用于链接高亮
const activeEventId = ref<string>('')
// 抽屉
const drawerVisible = ref(false)
const drawerEventId = ref<string | undefined>(undefined)
const retryingEventId = ref('')
const refreshingTokenEventId = ref('')

const queryParams = reactive<EventPageParam>({
  pageNo: 1,
  pageSize: 10,
  eventId: '',
  triggerIds: [],
  vehicleIds: '',
  vehicleType: '',
  softwareVersion: '',
  eventStatus: [],
  createTimeStart: '',
  createTimeEnd: ''
})
const selectedVehicleIds = ref<string[]>([])
const vehicleOptions = ref<TriggerVehicleVO[]>([])
const vehicleOptionLoading = ref(false)
let vehicleSearchSequence = 0

const loadVehicleOptions = async (keyword = '') => {
  const sequence = ++vehicleSearchSequence
  vehicleOptionLoading.value = true
  try {
    const data = await ConfigApi.getVehiclePage({
      pageNo: 1,
      pageSize: 200,
      vin: keyword.trim()
    })
    if (sequence !== vehicleSearchSequence) return
    vehicleOptions.value = data.list || []
  } finally {
    if (sequence === vehicleSearchSequence) vehicleOptionLoading.value = false
  }
}

const handleVehicleRemoteSearch = throttle(
  (keyword: string) => void loadVehicleOptions(keyword),
  300,
  { leading: false, trailing: true }
)

const handleVehicleSelectVisible = (visible: boolean) => {
  if (visible && vehicleOptions.value.length === 0) void loadVehicleOptions()
}
const queryFormRef = ref()
const triggerSelectRef = ref()
const triggerOptions = ref<TriggerDefVO[]>([])
const triggerOptionLoading = ref(false)
let triggerSearchSequence = 0
type TriggerSearchField = 'all' | 'triggerId' | 'name'
interface TriggerSearchSource {
  field: TriggerSearchField
  pageNo: number
  loaded: number
  total: number
}
const triggerSearchKeyword = ref('')
const triggerSearchSources = ref<TriggerSearchSource[]>([])
const triggerOptionHasMore = computed(() =>
  triggerSearchSources.value.some((source) => source.loaded < source.total)
)

/**
 * 规则分页接口分别支持按 ID、名称检索；输入关键字时并行查询并按 Trigger ID 去重。
 * 每个查询源分别记录 total 与已加载条数，滚动到底部后只加载仍有剩余数据的查询源。
 */
const loadTriggerOptions = async (keyword = '', reset = true) => {
  if (!reset && triggerOptionLoading.value) return
  let preservedSelectedOptions: TriggerDefVO[] = []
  if (reset) {
    triggerSearchSequence += 1
    triggerSearchKeyword.value = keyword.trim()
    const selectedIds = new Set(queryParams.triggerIds || [])
    preservedSelectedOptions = triggerOptions.value.filter((item) =>
      selectedIds.has(item.triggerId)
    )
    triggerOptions.value = []
    triggerSearchSources.value = (triggerSearchKeyword.value
      ? ['triggerId', 'name']
      : ['all']
    ).map((field) => ({
      field: field as TriggerSearchField,
      pageNo: 1,
      loaded: 0,
      total: Number.POSITIVE_INFINITY
    }))
  }

  const sequence = triggerSearchSequence
  const activeSources = triggerSearchSources.value.filter(
    (source) => source.loaded < source.total
  )
  if (activeSources.length === 0) return

  triggerOptionLoading.value = true
  try {
    const responses = await Promise.all(
      activeSources.map((source) => {
        const params = {
          pageNo: source.pageNo,
          pageSize: 200,
          status: [] as string[],
          ...(source.field === 'triggerId' && { triggerId: triggerSearchKeyword.value }),
          ...(source.field === 'name' && { name: triggerSearchKeyword.value })
        }
        return ConfigApi.getTriggerDefPage(params)
      })
    )

    if (sequence !== triggerSearchSequence) return
    const newOptions: TriggerDefVO[] = []
    responses.forEach((response, index) => {
      const source = activeSources[index]
      const pageList = response.list || []
      source.loaded += pageList.length
      source.total = Number(response.total || 0)
      source.pageNo += 1
      // 防止后端 total 与实际列表不一致时持续触发空页请求
      if (pageList.length === 0) source.loaded = source.total
      newOptions.push(...pageList)
    })
    const mergedOptions = [...triggerOptions.value, ...newOptions]
    const mergedIds = new Set(mergedOptions.map((item) => item.triggerId))
    mergedOptions.push(
      ...preservedSelectedOptions.filter((item) => !mergedIds.has(item.triggerId))
    )
    triggerOptions.value = Array.from(
      new Map(mergedOptions.map((item) => [item.triggerId, item])).values()
    )
  } finally {
    if (sequence === triggerSearchSequence) triggerOptionLoading.value = false
  }
}

const handleTriggerRemoteSearch = throttle(
  (keyword: string) => {
    if (
      keyword.trim() === triggerSearchKeyword.value &&
      triggerSearchSources.value.length > 0
    ) {
      return
    }
    void loadTriggerOptions(keyword, true)
  },
  300,
  { leading: false, trailing: true }
)

const handleTriggerSelectVisible = (visible: boolean) => {
  if (visible && triggerSearchSources.value.length === 0) void loadTriggerOptions('', true)
}

const handleTriggerPopupScroll = ({ scrollTop }: { scrollTop: number }) => {
  const scrollWrap = triggerSelectRef.value?.scrollbarRef?.wrapRef as HTMLElement | undefined
  if (!scrollWrap || !triggerOptionHasMore.value) return
  const reachedBottom = scrollTop + scrollWrap.clientHeight >= scrollWrap.scrollHeight - 8
  if (reachedBottom) void loadTriggerOptions(triggerSearchKeyword.value, false)
}

type TimePreset = '7d' | '30d' | '3m' | '6m' | 'custom'
const timePreset = ref<TimePreset>('6m')
const getTimeRangeByDays = (days: number): [string, string] => {
  const end = new Date()
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000)
  return [formatDate(start), formatDate(end)]
}
const getTimeRangeByMonths = (months: number): [string, string] => {
  const end = new Date()
  const start = dayjs(end).subtract(months, 'month').toDate()
  return [formatDate(start), formatDate(end)]
}
const getTimeRangeByPreset = (preset: Exclude<TimePreset, 'custom'>): [string, string] => {
  if (preset === '7d') return getTimeRangeByDays(7)
  if (preset === '30d') return getTimeRangeByDays(30)
  return getTimeRangeByMonths(preset === '3m' ? 3 : 6)
}
const createTimeRange = ref<[string, string] | null>(getTimeRangeByPreset('6m'))

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

const getStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_EVENT_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

const getPriorityTagType = (priority: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_PRIORITY)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(priority))
  return (option?.colorType as TagType) || 'info'
}

const getSoftwareVersionItems = (versions?: Record<string, string>) =>
  Object.entries(versions || {})
    .filter(([, value]) => value != null && String(value).trim() !== '')
    .map(([key, value]) => ({ key, value: String(value) }))

/** 处理时间范围变更 */
const handleTimeChange = (val: [string, string] | null) => {
  if (val && val.length === 2) {
    queryParams.createTimeStart = val[0]
    queryParams.createTimeEnd = val[1]
  } else {
    queryParams.createTimeStart = ''
    queryParams.createTimeEnd = ''
  }
  handleQuery()
}

/** 切换快捷时间范围，并立即刷新查询参数与列表 */
const handleTimePresetChange = (preset: string | number | boolean | undefined) => {
  timePreset.value = preset as TimePreset
  if (timePreset.value === 'custom') {
    createTimeRange.value = null
    queryParams.createTimeStart = ''
    queryParams.createTimeEnd = ''
  } else {
    createTimeRange.value = getTimeRangeByPreset(timePreset.value)
    queryParams.createTimeStart = createTimeRange.value[0]
    queryParams.createTimeEnd = createTimeRange.value[1]
  }
  handleQuery()
}

const restoreFilterControls = () => {
  selectedVehicleIds.value = (queryParams.vehicleIds || '').split(',').filter(Boolean)
  if (queryParams.createTimeStart && queryParams.createTimeEnd) {
    createTimeRange.value = [queryParams.createTimeStart, queryParams.createTimeEnd]
    timePreset.value = 'custom'
  }
}
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, {
  onRestore: () => { restoreFilterControls(); void getList() }
})
restoreFilterControls()

/** 查询列表 */
const getList = async () => {
  queryParams.vehicleIds = Array.from(new Set(selectedVehicleIds.value)).join(',')
  syncTableToUrl()
  loading.value = true
  try {
    const data = await EventApi.getEventPage({
      ...queryParams,
      vehicleIds: Array.from(new Set(selectedVehicleIds.value)).join(',')
    })
    list.value = data.list
    total.value = data.total
    // 列表为空时清空选中状态
    if (list.value.length === 0) {
      selectedRow.value = null
    }
  } finally {
    loading.value = false
  }
}

/** 搜索 */
const handleQuery = () => {
  // 快捷时间始终以本次点击查询的时刻为结束时间，避免重复查询复用页面初始化时的旧范围。
  if (timePreset.value !== 'custom') {
    createTimeRange.value = getTimeRangeByPreset(timePreset.value)
    queryParams.createTimeStart = createTimeRange.value[0]
    queryParams.createTimeEnd = createTimeRange.value[1]
  }
  queryParams.pageNo = 1
  getList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  selectedVehicleIds.value = []
  timePreset.value = '6m'
  createTimeRange.value = getTimeRangeByPreset('6m')
  queryParams.createTimeStart = createTimeRange.value[0]
  queryParams.createTimeEnd = createTimeRange.value[1]
  handleQuery()
}

/** 排序 */
const handleSortChange = ({ prop }: { prop: string; order: 'ascending' | 'descending' | null }) => {
  // 目前仅 createTime 支持排序,后端按 createTime 处理
  if (prop === 'createTime') {
    queryParams.pageNo = 1
    getList()
  }
}

/** 行点击:展示详情 */
const handleRowClick = (row: TriggerEventRespVO) => {
  if (row.eventId) {
    selectedRow.value = row
    activeEventId.value = row.eventId
  }
}

/** 打开详情抽屉 */
const handleDetailOpen = (row: TriggerEventRespVO) => {
  if (row.eventId) {
    selectedRow.value = row
    activeEventId.value = row.eventId
    drawerEventId.value = row.eventId
    drawerVisible.value = true
  }
}

const isFailed = (status: string) => String(status).toLowerCase() === 'failed'

const isUploadTimeout = (status: string) => {
  const normalizedStatus = String(status || '').toLowerCase()
  if (normalizedStatus === 'timeout' || normalizedStatus === 'upload_timeout') return true
  return getDictLabel(DICT_TYPE.TRIGGER_EVENT_STATUS, status) === '上传超时'
}

/** 按事件维度重发 Token */
const handleRefreshToken = async (row: TriggerEventRespVO) => {
  try {
    await message.confirm(`确认对事件 ${row.eventId} 重发 Token 吗？`)
    refreshingTokenEventId.value = row.eventId
    await EventApi.refreshTokenByEvents(row.eventId)
    message.success('重发 Token 请求已提交')
    await getList()
  } catch {
    // 用户取消确认或请求错误时，由全局请求拦截器负责提示
  } finally {
    refreshingTokenEventId.value = ''
  }
}

/** 重试失败的上传任务 */
const handleRetry = async (row: TriggerEventRespVO) => {
  try {
    await message.confirm(`确认重试事件 ${row.eventId} 的失败上传任务吗？`)
    retryingEventId.value = row.eventId
    await EventApi.retryEventUploadTask(row.eventId)
    message.success('重试任务已提交')
    await getList()
  } catch {
    // 用户取消确认或请求错误时，由全局请求拦截器负责提示
  } finally {
    retryingEventId.value = ''
  }
}

onMounted(() => {
  // 未恢复时间筛选时，初始化默认近 6 个月
  if (!queryParams.createTimeStart && !queryParams.createTimeEnd && createTimeRange.value) {
    queryParams.createTimeStart = createTimeRange.value[0]
    queryParams.createTimeEnd = createTimeRange.value[1]
  }
  getList()
})

onBeforeUnmount(() => {
  handleTriggerRemoteSearch.cancel()
})
</script>

<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;

.event-center-page {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-12);
}

.table-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: var(--app-space-10);
}

.column-setting__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--app-space-8);
  padding-bottom: var(--app-space-8);
  font-weight: 600;
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.column-setting__list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--app-space-8);
}

.column-setting__list :deep(.el-checkbox) {
  width: 100%;
  margin-right: 0;
}

.software-version-cell {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--app-space-4);
}

.event-center-page :deep(.el-table__body .cell),
.event-center-page :deep(.el-table__body .el-tag) {
  font-size: var(--app-font-size-description);
}

.event-drawer-header {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-width: 0;
}

.event-drawer-title {
  overflow: hidden;
  color: var(--app-color-text, var(--app-color-text));
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-id-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-width: 0;
}

.event-id-header {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-4);
  white-space: nowrap;
}

.event-id-header__title {
  margin-left: var(--app-space-8);
}

.trigger-context-tag {
  flex: none;
}

.event-id-link {
  flex: 1;
  min-width: 120px;
  padding: var(--app-space-4) 0;
  overflow: hidden;
  color: var(--app-color-primary);
  cursor: pointer;
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-description);
  text-align: right;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-id-link:hover {
  text-decoration: underline;
  color: var(--app-color-primary);
}

.event-id-link--active {
  color: var(--app-color-purple);
}

.event-id-link--active:hover {
  color: var(--app-color-purple);
}

.link {
  color: var(--app-color-primary);
  cursor: pointer;
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
  color: var(--app-color-primary);
}

:deep(.el-table__body-wrapper .tail-ellipsis-column .cell) {
  direction: rtl;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.el-table__body-wrapper .tail-ellipsis-column--center .cell) {
  text-align: center;
}

:deep(.el-drawer__header) {
  margin-bottom: 0;
}

:deep(.el-drawer__title) {
  font-weight: 700;
  font-size: var(--app-font-size-lg);
  color: var(--app-color-text);
}
</style>
