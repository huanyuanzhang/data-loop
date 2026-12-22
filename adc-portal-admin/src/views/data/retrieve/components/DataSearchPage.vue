<template>
  <div class="data-search-page">
    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-icon is-blue"><Icon icon="ep:files" /></div>
        <div>
          <div class="stat-label">Clip 总量</div>
          <div class="stat-value">
            {{ total > 0 ? formatNumber(total) : '-' }} <small>段</small>
          </div>
          <div class="stat-note">当前检索条件</div>
        </div>
      </div>
      <!-- 后续后端上线后启用 -->
      <div v-if="false" class="stat-card">
        <div class="stat-icon is-green"><Icon icon="ep:timer" /></div>
        <div>
          <div class="stat-label">当前页 Clip 时长</div>
          <div class="stat-value">{{ currentPageDuration }} <small>小时</small></div>
          <div class="stat-note">由当前页 {{ list.length }} 条数据汇总</div>
        </div>
      </div>
      <!-- 后续后端上线后启用 -->
      <div v-if="false" class="stat-card">
        <div class="stat-icon is-orange"><Icon icon="ep:circle-check-filled" /></div>
        <div>
          <div class="stat-label">质检通过率</div>
          <div class="stat-value">{{ qualityPassRate }} <small>%</small></div>
          <div class="stat-note">
            PASS {{ qualityDistribution.passCount || 0 }} / WARNING
            {{ qualityDistribution.warningCount || 0 }} / FAIL
            {{ qualityDistribution.failCount || 0 }}
          </div>
        </div>
      </div>
    </div>

    <ContentWrap class="filter-card">
      <div class="time-filter-row">
        <span class="filter-label">采集时间</span>
        <el-button-group>
          <el-button
            v-for="preset in datePresets"
            :key="preset.value"
            :type="datePreset === preset.value ? 'primary' : 'default'"
            @click="setDatePreset(preset.value)"
          >{{ preset.label }}</el-button
          >
        </el-button-group>
        <el-date-picker
          v-model="dateRange"
          type="datetimerange"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          :default-time="defaultTimes"
          class="date-range-picker"
          @change="datePreset = 'custom'"
        />
      </div>

      <div class="metadata-filter-grid">
        <div class="filter-item">
          <span class="filter-label">车辆 ID</span>
          <el-input
            v-model="filters.vehicleIds"
            clearable
            placeholder="请输入车辆 ID，多个用逗号分隔"
            @keyup.enter="handleQuery"
          />
        </div>
        <div class="filter-item">
          <span class="filter-label">业务来源</span>
          <el-select
            v-model="filters.sourceTypes"
            multiple
            collapse-tags
            collapse-tags-tooltip
            clearable
            placeholder="请选择业务来源"
          >
            <el-option
              v-for="item in sourceTypeOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">处理状态</span>
          <el-select v-model="filters.processStatus" placeholder="请选择处理状态">
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_PROCESS_STATUS)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
              :disabled="item.value !== 'STANDARDIZED'"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">生命周期</span>
          <el-select v-model="filters.lifecycleStatus" clearable placeholder="请选择生命周期">
            <el-option
              v-for="item in lifecycleOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">产物类型</span>
          <el-select
            v-model="filters.artifactTypes"
            multiple
            filterable
            allow-create
            default-first-option
            collapse-tags
            clearable
            placeholder="输入并选择产物类型"
          />
        </div>
        <!-- 后续后端上线后启用 -->
        <div v-if="false" class="filter-item">
          <span class="filter-label">标注状态</span>
          <el-select v-model="filters.labelingStatus" clearable placeholder="全部">
            <el-option label="已标注" :value="true" />
            <el-option label="未标注" :value="false" />
          </el-select>
        </div>
        <!-- 后续后端上线后启用 -->
        <div v-if="false" class="filter-item">
          <span class="filter-label">数据集状态</span>
          <el-select v-model="filters.datasetStatus" clearable placeholder="全部">
            <el-option label="已进入数据集" :value="true" />
            <el-option label="未进入数据集" :value="false" />
          </el-select>
        </div>
      </div>

      <div class="smart-search-area">
        <div class="smart-tabs">
          <button class="smart-tab is-active" type="button" @click="tagFilterVisible = true">
            <Icon icon="ep:collection-tag" />标签查询
            <span v-if="tagChips.length" class="tab-badge">{{ tagChips.length }}</span>
          </button>
          <el-tooltip content="接口暂未提供，后续开放" placement="top">
            <button class="smart-tab is-disabled" type="button">
              <Icon icon="ep:magic-stick" />AI 语义查询 <small>即将上线</small>
            </button>
          </el-tooltip>
        </div>
        <div class="smart-search-bar" @click="tagFilterVisible = true">
          <button class="add-tag-button" type="button" title="添加标签条件">
            <Icon icon="ep:plus" />
          </button>
          <div v-if="tagChips.length" class="tag-chip-list">
            <el-tag
              class="portal-status-chip"
              v-for="chip in tagChips"
              :key="chip.id"
              closable
              effect="light"
              @close.stop="removeChip(chip.id)"
            >{{ chip.label }}</el-tag
            >
          </div>
          <span v-else class="smart-placeholder">点击添加标签筛选条件</span>
        </div>
      </div>

      <div class="filter-actions">
        <el-button type="primary" :loading="loading" @click="handleQuery">查询</el-button>
        <el-button @click="resetQuery">重置</el-button>
      </div>
    </ContentWrap>

    <el-alert
      v-if="queryMessages.length"
      :type="hasQueryErrors ? 'error' : 'warning'"
      :closable="false"
      show-icon
      class="query-alert"
    >
      <template #title>{{ queryMessages.join('；') }}</template>
    </el-alert>

    <div class="result-layout">
      <ContentWrap class="distribution-panel">
        <div class="panel-header">
          <div>
            <div class="panel-title">数据分布</div>
            <div class="panel-subtitle">基于全量检索结果聚合统计</div>
          </div>
        </div>

        <section class="distribution-card">
          <div class="distribution-title"
          ><Icon icon="ep:collection-tag" />标签分布（Top20）</div
          >
          <div v-if="tagDistribution.length" class="bar-list">
            <div v-for="item in tagDistribution" :key="item.name" class="bar-row">
              <el-tooltip :content="item.name" placement="top">
                <span class="bar-name">{{ item.name }}</span>
              </el-tooltip>
              <span class="bar-track"><span :style="{ width: `${item.percent}%` }"></span></span>
              <span class="bar-percent">{{ item.percent }}%</span>
              <strong>{{ item.count }}</strong>
            </div>
          </div>
          <el-empty v-else :image-size="42" description="暂无标签数据" />
        </section>

        <section class="distribution-card">
          <div class="distribution-title"><Icon icon="ep:calendar" />采集时间分布</div>
          <div v-if="timeDistribution.length" class="compact-list">
            <div v-for="item in timeDistribution" :key="item.name" class="compact-row">
              <span>{{ item.name }}</span>
              <el-progress :percentage="item.percent" :show-text="false" />
              <strong>{{ item.count }}</strong>
            </div>
          </div>
          <el-empty v-else :image-size="42" description="暂无时间数据" />
        </section>

        <section class="distribution-card">
          <div class="distribution-title"><Icon icon="ep:data-analysis" />质量状态分布</div>
          <div class="quality-distribution">
            <div class="quality-donut" :style="qualityDonutStyle">
              <span>{{ formatNumber(qualityDistribution.total || 0) }}</span>
              <small>总量</small>
            </div>
            <div class="quality-list">
              <div v-for="item in qualityRows" :key="item.key" class="quality-row">
                <span><i :style="{ background: item.color }"></i>{{ item.label }}</span>
                <strong>{{ item.count }}</strong>
                <em>{{ item.percent }}%</em>
              </div>
            </div>
          </div>
        </section>
      </ContentWrap>

      <DataTablePage class="clip-list-panel" auto-height>
        <template #toolbar><div class="panel-header">
          <div>
            <div class="panel-title">Clip 列表</div>
            <div class="panel-subtitle">
              <span v-if="queryId">查询 ID：{{ queryId }}</span>
            </div>
          </div>
          <el-popover
            v-if="sourceExecutions.length"
            placement="bottom-end"
            width="340"
            trigger="click"
          >
            <template #reference>
              <el-button size="small" plain
              ><Icon icon="ep:operation" class="mr-4px" />查询执行信息</el-button
              >
            </template>
            <div v-for="item in sourceExecutions" :key="item.sourceName" class="execution-item">
              <div
              ><strong>{{ item.sourceName || '未知数据源' }}</strong
              ><span>{{ item.hitCount || 0 }} 条</span></div
              >
              <div
              >{{ item.costMs || 0 }} ms<span v-if="item.isTimeout" class="timeout-text">
                · 超时</span
              ></div
              >
              <div v-if="item.errorMsg" class="error-text">{{ item.errorMsg }}</div>
            </div>
          </el-popover>
        </div></template>
        <template #default><el-table
          v-loading="loading"
          :data="list"
          border
          row-key="clipId"
          class="clip-table"
          @sort-change="handleSortChange"
        >
          <el-table-column
            label="Clip 编号"
            prop="clipNo"
            min-width="180"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <span>{{ row.clipNo || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="车辆 ID" prop="vehicleId" min-width="145" show-overflow-tooltip />
          <el-table-column label="业务来源" prop="sourceType" width="120" align="center">
            <template #default="{ row }"
            ><el-tag class="portal-status-chip" size="small" effect="light">{{
              sourceTypeLabel(row.sourceType)
            }}</el-tag></template
            >
          </el-table-column>
          <el-table-column
            label="业务来源 ID"
            prop="sourceRefId"
            min-width="145"
            show-overflow-tooltip
          />
          <el-table-column label="数据来源" prop="cutSourceType" width="120" align="center">
            <template #default="{ row }">{{ row.cutSourceType || '-' }}</template>
          </el-table-column>
          <el-table-column
            label="数据来源 ID"
            prop="cutSourceId"
            min-width="145"
            show-overflow-tooltip
          />
          <el-table-column
            label="时长"
            prop="durationSec"
            width="100"
            align="center"
            sortable="custom"
          >
            <template #default="{ row }">{{ formatDuration(row.durationSec) }}</template>
          </el-table-column>
          <el-table-column label="处理状态" prop="processStatus" width="120" align="center">
            <template #default="{ row }">
              <el-tag class="portal-status-chip" :type="processStatusType(row.processStatus)" size="small">{{
                processStatusLabel(row.processStatus)
              }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="Clip 预热状态" prop="preheatStatus" width="130" align="center">
            <template #default="{ row }">
              <el-tag
                v-if="row.preheatStatus"
                class="portal-status-chip"
                :type="getDictTagType(DICT_TYPE.CLIP_PREHEAT_STATUS, row.preheatStatus)"
                size="small"
                effect="light"
              >{{ getDictLabel(DICT_TYPE.CLIP_PREHEAT_STATUS, row.preheatStatus) || row.preheatStatus }}</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="GT 预热状态" prop="gtPreheatStatus" min-width="260" align="left">
            <template #default="{ row }">
              <template v-if="row.gtPreheatStatus && Object.keys(row.gtPreheatStatus).length">
                <div v-for="(item, project) in row.gtPreheatStatus" :key="project">
                  <el-tag class="portal-status-chip" size="small" effect="light">{{ project }}</el-tag>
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
            </template>
          </el-table-column>
          <el-table-column label="质量状态" prop="qualityStatus" width="110" align="center">
            <template #default="{ row }">
              <el-tag class="portal-status-chip" :type="qualityStatusType(row.qualityStatus)" size="small">{{
                qualityStatusLabel(row.qualityStatus)
              }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="标签" min-width="180" align="center">
            <template #default="{ row }">
              <div v-if="getTagDisplayItems(row).length" class="tag-cell" @click="openTagDetail(row)">
                <el-tag
                  class="portal-status-chip"
                  v-for="(tag, tagIndex) in getTagDisplayItems(row).slice(0, 2)"
                  :key="`${tag}-${tagIndex}`"
                  size="small"
                  effect="light"
                >{{ tag }}</el-tag>
                <el-tooltip
                  :content="getTagDisplayItems(row).slice(2).join('、')"
                  :disabled="getTagDisplayItems(row).length <= 2"
                  placement="top"
                >
                  <span v-if="getTagDisplayItems(row).length > 2" class="tag-more">
                    <Icon icon="ep:collection-tag" />
                    +{{ getTagDisplayItems(row).length - 2 }}
                  </span>
                </el-tooltip>
              </div>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="产物个数" width="100" align="center">
            <template #default="{ row }">
              <span>{{ row.artifactCount || row.artifacts?.length ? `${row.artifactCount || row.artifacts?.length}个` : '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="生命周期" prop="lifecycleStatus" width="105" align="center">
            <template #default="{ row }">{{ lifecycleLabel(row.lifecycleStatus) }}</template>
          </el-table-column>
          <el-table-column label="创建时间" prop="createTime" width="170">
            <template #default="{ row }">{{ formatTimestamp(row.createTime) }}</template>
          </el-table-column>
          <el-table-column label="开始时间" prop="startTime" width="170" sortable="custom">
            <template #default="{ row }">{{ formatTimestamp(row.startTime) }}</template>
          </el-table-column>
          <el-table-column label="完成时间" prop="endTime" width="170" sortable="custom">
            <template #default="{ row }">{{ formatTimestamp(row.endTime) }}</template>
          </el-table-column>
        </el-table></template>
        <template #pagination><div class="clip-pagination">
          <span class="pagination-total">共 {{ formatNumber(total) }} 条</span>
          <div class="pagination-buttons">
            <el-button
              :disabled="!hasPrev || loading"
              @click="handlePrevPage"
            >上一页</el-button>
            <span class="current-page">第 {{ page.pageNum }} 页</span>
            <el-button
              :disabled="!hasMore || loading"
              @click="handleNextPage"
            >下一页</el-button>
          </div>
          <el-select
            v-model="page.pageSize"
            class="page-size-select"
            @change="handlePageSizeChange"
          >
            <el-option
              v-for="size in [10, 20, 30, 50, 100]"
              :key="size"
              :label="`${size} 条/页`"
              :value="size"
            />
          </el-select>
        </div></template>
      </DataTablePage>
    </div>

    <TagFilterDialog v-model="tagFilterVisible" :groups="tagGroups" @apply="applyTagGroups" />
    <ClipDetailDialog v-model="detailVisible" :clip-no="currentClipNo" />
    <AppDialog v-model="tagDetailVisible" title="Clip 标签详情" width="720px">
      <div class="tag-detail-summary">
        Clip <span>{{ tagDetailRow?.clipNo || '-' }}</span> 共
        <span>{{ tagDetailRows.length }}</span> 个标签
      </div>
      <el-table
        v-if="tagDetailRows.length"
        :data="tagDetailRows"
        border
        max-height="480"
        class="tag-detail-table"
      >
        <el-table-column
          label="所属目录"
          prop="categoryNamePath"
          min-width="230"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.categoryNamePath || '-' }}</template>
        </el-table-column>
        <el-table-column label="标签名称" prop="tagName" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.tagName || '-' }}</template>
        </el-table-column>
        <el-table-column label="标签值" prop="tagValue" min-width="150">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" v-if="row.tagValue" effect="light">{{ row.tagValue }}</el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="暂无标签" />
      <template #footer><el-button @click="tagDetailVisible = false">关闭</el-button></template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import PreheatErrorIcon from '@/components/PreheatErrorIcon/index.vue'
import * as SliceApi from '@/api/data/slice'
import type {
  AllDistributionResponse,
  ClipLifecycleStatus,
  ClipMetadataFilter,
  ClipProcessStatus,
  ClipQualityDistributionResponse,
  ClipQualityStatus,
  ClipQueryMessage,
  ClipSourceExecution,
  ClipSourceType,
  ClipTagDetail,
  ClipVO,
  TagBucket,
  TimeBucket
} from '@/api/data/slice'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel, getDictTagType, getStrDictOptions } from '@/utils/dict'
import ClipDetailDialog from './ClipDetailDialog.vue'
import TagFilterDialog from './TagFilterDialog.vue'
import {
  buildTagChips,
  removeTagCondition,
  serializeTagGroups,
  type TagGroupDraft
} from '../tag-filter'

const loading = ref(false)
const list = ref<ClipVO[]>([])
const total = ref(0)
const queryId = ref('')
const sourceExecutions = ref<ClipSourceExecution[]>([])
const queryErrors = ref<ClipQueryMessage[]>([])
const queryWarnings = ref<ClipQueryMessage[]>([])
const qualityDistribution = ref<ClipQualityDistributionResponse>({})
const allTagBuckets = ref<TagBucket[]>([])
const allTimeBuckets = ref<TimeBucket[]>([])
const hasMore = ref(false)
const hasPrev = ref(false)
const firstClipId = ref('')
const lastClipId = ref('')
const detailVisible = ref(false)
const currentClipNo = ref('')
const tagDetailVisible = ref(false)
const tagDetailRow = ref<ClipVO>()
const tagFilterVisible = ref(false)
const tagGroups = ref<TagGroupDraft[]>([])
const datePreset = ref('6months')
const dateRange = ref<[Date, Date]>()
const defaultTimes: [Date, Date] = [new Date(2000, 0, 1, 0, 0, 0), new Date(2000, 0, 1, 23, 59, 59)]

const page = reactive({ pageNum: 1, pageSize: 10 })
const sort = reactive<{ field: string; direction?: 'ASC' | 'DESC' }>({ field: '' })
const filters = reactive<{
  vehicleIds: string
  sourceTypes: ClipSourceType[]
  qualityStatus?: ClipQualityStatus
  processStatus?: ClipProcessStatus
  artifactTypes: string[]
  lifecycleStatus?: ClipLifecycleStatus
  labelingStatus?: boolean
  datasetStatus?: boolean
}>({
  vehicleIds: '',
  sourceTypes: [],
  qualityStatus: undefined,
  processStatus: 'STANDARDIZED',
  artifactTypes: [],
  lifecycleStatus: undefined,
  labelingStatus: undefined,
  datasetStatus: undefined
})

const datePresets = [
  { label: '今日', value: 'today' },
  { label: '昨日', value: 'yesterday' },
  { label: '近 7 日', value: '7days' },
  { label: '近 30 天', value: '30days' },
  { label: '近 3 个月', value: '3months' },
  { label: '近 6 个月', value: '6months' }
]
const sourceTypeOptions: Array<{ label: string; value: ClipSourceType }> = [
  { label: '日常采集', value: 'COLLECTION' },
  { label: 'Trigger 触发', value: 'TRIGGER' },
  { label: 'PingCode', value: 'PINGCODE' },
  { label: '人工创建', value: 'MANUAL' },
  { label: '数据挖掘', value: 'MINING' }
]
const qualityStatusOptions: Array<{ label: string; value: ClipQualityStatus }> = [
  { label: '未知', value: 'UNKNOWN' },
  { label: '通过', value: 'PASS' },
  { label: '问题', value: 'WARNING' },
  { label: '不通过', value: 'FAIL' }
]
const lifecycleOptions: Array<{ label: string; value: ClipLifecycleStatus }> = [
  { label: '活跃', value: 'ACTIVE' },
  { label: '已归档', value: 'ARCHIVED' },
  { label: '已废弃', value: 'DEPRECATED' }
]

const sourceTypeLabel = (value?: string) =>
  sourceTypeOptions.find((item) => item.value === value)?.label || value || '-'
const processStatusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.CLIP_PROCESS_STATUS, value) || value || '-'
const qualityStatusLabel = (value?: string) =>
  qualityStatusOptions.find((item) => item.value === value)?.label || value || '-'
const lifecycleLabel = (value?: string) =>
  lifecycleOptions.find((item) => item.value === value)?.label || value || '-'
const processStatusType = (value?: string) =>
  value === 'FAILED'
    ? 'danger'
    : value === 'STANDARDIZED'
      ? 'success'
      : value === 'STANDARDIZING'
        ? 'primary'
        : 'info'
const qualityStatusType = (value?: string) =>
  value === 'PASS'
    ? 'success'
    : value === 'WARNING'
      ? 'warning'
      : value === 'FAIL'
        ? 'danger'
        : 'info'

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0)
const endOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999)
const subtractMonths = (date: Date, months: number) => {
  const result = new Date(date)
  const day = result.getDate()
  result.setDate(1)
  result.setMonth(result.getMonth() - months)
  result.setDate(Math.min(day, new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()))
  return result
}
const setDatePreset = (preset: string) => {
  datePreset.value = preset
  const today = new Date()
  if (preset === 'today') {
    dateRange.value = [startOfDay(today), endOfDay(today)]
  } else if (preset === 'yesterday') {
    const yesterday = new Date(today)
    yesterday.setDate(today.getDate() - 1)
    dateRange.value = [startOfDay(yesterday), endOfDay(yesterday)]
  } else if (preset === '3months' || preset === '6months') {
    const start = subtractMonths(today, preset === '3months' ? 3 : 6)
    dateRange.value = [startOfDay(start), endOfDay(today)]
  } else {
    const days = preset === '30days' ? 30 : 7
    const start = new Date(today)
    start.setDate(today.getDate() - days + 1)
    dateRange.value = [startOfDay(start), endOfDay(today)]
  }
}

const splitVehicleIds = () =>
  filters.vehicleIds
    .split(/[，,\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
const buildMetadataFilter = (): ClipMetadataFilter => ({
  vehicleIds: splitVehicleIds(),
  sourceTypes: filters.sourceTypes,
  qualityStatus: undefined,
  standardizationStatus: 'STANDARDIZED',
  artifactTypes: filters.artifactTypes,
  lifecycleStatus: filters.lifecycleStatus,
  labelingStatus: filters.labelingStatus,
  datasetStatus: filters.datasetStatus
})
const buildTimeRange = () => ({
  start: dateRange.value?.[0]?.toISOString(),
  end: dateRange.value?.[1]?.toISOString()
})
const buildQueryRequest = (direction?: 'NEXT' | 'PREV') => ({
  collectTime: buildTimeRange(),
  metadataFilter: buildMetadataFilter(),
  tagFilter: serializeTagGroups(tagGroups.value),
  page: {
    pageNum: page.pageNum,
    pageSize: page.pageSize,
    startClipId: direction === 'PREV' ? firstClipId.value : '',
    endClipId: direction === 'NEXT' ? lastClipId.value : '',
    direction
  },
  sort: sort.field && sort.direction ? [{ field: sort.field, direction: sort.direction }] : []
})

const buildDistributionRequest = (): SliceApi.ClipDistributionRequest => ({
  collectTime: buildTimeRange(),
  metadataFilter: buildMetadataFilter(),
  tagFilter: serializeTagGroups(tagGroups.value),
  distributionType: 'QUALITY',
  bucketSpec: { maxBuckets: 20, tagCategory: 'tag_value' }
})
const loadAllDistributions = async () => {
  const resp = await SliceApi.getAllDistributions(buildDistributionRequest())
  qualityDistribution.value = resp.qualityDistribution || {}
  allTagBuckets.value = resp.tagDistribution?.buckets || []
  allTimeBuckets.value = resp.timeDistribution?.buckets || []
  // Clip 列表的总条数使用 all 接口返回的 total
  total.value = resp.total ?? 0
}
// 保存筛选及每页条数；游标为服务端会话数据，恢复链接时从首批结果开始。
setDatePreset('30days')
const searchUrlState = reactive({
  ...toRefs(filters),
  pageSize: toRef(page, 'pageSize'),
  sortField: toRef(sort, 'field'),
  sortDirection: toRef(sort, 'direction'),
  rangeStart: computed({ get: () => dateRange.value?.[0]?.toISOString() || '', set: (value: string) => {
    const start = new Date(value)
    if (value && !Number.isNaN(start.getTime())) dateRange.value = [start, dateRange.value?.[1] || start]
  }}),
  rangeEnd: computed({ get: () => dateRange.value?.[1]?.toISOString() || '', set: (value: string) => {
    const end = new Date(value)
    if (value && !Number.isNaN(end.getTime())) dateRange.value = [dateRange.value?.[0] || end, end]
  }}),
  tagConditions: computed({ get: () => JSON.stringify(tagGroups.value), set: (value: string) => {
    try {
      const parsed: unknown = JSON.parse(value)
      if (Array.isArray(parsed) && parsed.every(group => group && typeof group.id === 'string' &&
        ['AND', 'OR'].includes(group.relationToPrevious) && Array.isArray(group.conditions) &&
        group.conditions.every((item: Record<string, unknown>) => item && typeof item.id === 'string' &&
          typeof item.field === 'string' && typeof item.operator === 'string' && Array.isArray(item.tagOptions) && Array.isArray(item.valueOptions)))) {
        tagGroups.value = parsed as TagGroupDraft[]
      }
    } catch { /* 忽略无效的筛选链接 */ }
  }})
})
const { syncToUrl: syncSearchToUrl, reset: resetSearchUrl } = useUrlTableState(searchUrlState, {
  booleanKeys: ['labelingStatus', 'datasetStatus'],
  onRestore: () => { page.pageNum = 1; queryId.value = ''; firstClipId.value = ''; lastClipId.value = ''; void loadData(true) }
})
const savedDateRange = !!useRoute().query.rangeStart
if (savedDateRange) datePreset.value = 'custom'

const loadData = async (withDistribution = false, direction?: 'NEXT' | 'PREV') => {
  syncSearchToUrl()
  loading.value = true
  try {
    const queryPromise = SliceApi.queryClips(buildQueryRequest(direction))
    if (withDistribution) {
      const [queryResult, distResult] = await Promise.allSettled([
        queryPromise,
        loadAllDistributions()
      ])
      if (queryResult.status === 'rejected') throw queryResult.reason
      applyQueryResult(queryResult.value)
      if (distResult.status === 'rejected') {
        qualityDistribution.value = {}
        allTagBuckets.value = []
        allTimeBuckets.value = []
      }
    } else {
      applyQueryResult(await queryPromise)
    }
  } finally {
    loading.value = false
  }
}
const applyQueryResult = (data: SliceApi.ClipQueryResponse) => {
  list.value = data.clips || []
  queryId.value = data.queryId || ''
  sourceExecutions.value = data.sourceExecutions || []
  queryErrors.value = data.errors || []
  queryWarnings.value = data.warnings || []
  hasMore.value = data.pageInfo?.hasMore ?? false
  hasPrev.value = data.pageInfo?.hasPrev ?? false
  firstClipId.value = data.pageInfo?.firstClipId || ''
  lastClipId.value = data.pageInfo?.lastClipId || ''
}
const handleQuery = () => {
  page.pageNum = 1
  loadData(true)
}
const handlePrevPage = () => {
  if (!hasPrev.value) return
  page.pageNum = Math.max(1, page.pageNum - 1)
  loadData(false, 'PREV')
}
const handleNextPage = () => {
  if (!hasMore.value) return
  page.pageNum += 1
  loadData(false, 'NEXT')
}
const handlePageSizeChange = () => {
  page.pageNum = 1
  loadData(true)
}
const handleSortChange = ({
  prop,
  order
}: {
  prop: string
  order?: 'ascending' | 'descending'
}) => {
  sort.field = order ? prop : ''
  sort.direction = order === 'ascending' ? 'ASC' : order === 'descending' ? 'DESC' : undefined
  page.pageNum = 1
  loadData(false)
}
const resetQuery = () => {
  resetSearchUrl()
  Object.assign(filters, {
    vehicleIds: '',
    sourceTypes: [],
    qualityStatus: undefined,
    processStatus: 'STANDARDIZED',
    artifactTypes: [],
    lifecycleStatus: undefined,
    labelingStatus: undefined,
    datasetStatus: undefined
  })
  tagGroups.value = []
  sort.field = ''
  sort.direction = undefined
  page.pageNum = 1
  setDatePreset('6months')
  loadData(true)
}

const tagChips = computed(() => buildTagChips(tagGroups.value))
const applyTagGroups = (groups: TagGroupDraft[]) => {
  tagGroups.value = groups
}
const removeChip = (conditionId: string) => {
  tagGroups.value = removeTagCondition(tagGroups.value, conditionId)
}

const formatNumber = (value: number) => Number(value || 0).toLocaleString('zh-CN')
const currentPageDuration = computed(() =>
  (list.value.reduce((sum, item) => sum + Number(item.durationSec || 0), 0) / 3600).toFixed(1)
)
const toPercent = (value?: string, count?: number, totalCount?: number) => {
  if (value) {
    const parsed = Number.parseFloat(value)
    if (!Number.isNaN(parsed)) return Number(parsed.toFixed(1))
  }
  return totalCount ? Number((((count || 0) / totalCount) * 100).toFixed(1)) : 0
}
const toBucketPercent = (value?: string, count?: number, totalCount?: number) => {
  const parsed = Number.parseFloat(value || '')
  if (!Number.isNaN(parsed)) return Number(parsed.toFixed(2))
  return totalCount ? Number((((count || 0) / totalCount) * 100).toFixed(2)) : 0
}
const qualityPassRate = computed(() =>
  toPercent(
    qualityDistribution.value.passPercentage,
    qualityDistribution.value.passCount,
    qualityDistribution.value.total
  ).toFixed(1)
)
const qualityRows = computed(() => {
  const totalCount = qualityDistribution.value.total || 0
  return [
    {
      key: 'pass',
      label: '通过',
      count: qualityDistribution.value.passCount || 0,
      percent: toPercent(
        qualityDistribution.value.passPercentage,
        qualityDistribution.value.passCount,
        totalCount
      ),
      color: '#67c23a'
    },
    {
      key: 'warning',
      label: '问题',
      count: qualityDistribution.value.warningCount || 0,
      percent: toPercent(
        qualityDistribution.value.warningPercentage,
        qualityDistribution.value.warningCount,
        totalCount
      ),
      color: '#e6a23c'
    },
    {
      key: 'fail',
      label: '不通过',
      count: qualityDistribution.value.failCount || 0,
      percent: toPercent(
        qualityDistribution.value.failPercentage,
        qualityDistribution.value.failCount,
        totalCount
      ),
      color: '#f56c6c'
    },
    {
      key: 'unknown',
      label: '未知',
      count: qualityDistribution.value.unknownCount || 0,
      percent: toPercent(
        qualityDistribution.value.unknownPercentage,
        qualityDistribution.value.unknownCount,
        totalCount
      ),
      color: '#909399'
    }
  ]
})
const qualityDonutStyle = computed(() => {
  let cursor = 0
  const segments = qualityRows.value.map((item) => {
    const start = cursor
    cursor += item.percent
    return `${item.color} ${start}% ${cursor}%`
  })
  return {
    background: qualityDistribution.value.total
      ? `conic-gradient(${segments.join(',')})`
      : 'var(--app-color-fill-secondary)'
  }
})
const buildPageDistribution = (names: string[]) => {
  const counts = new Map<string, number>()
  names.filter(Boolean).forEach((name) => counts.set(name, (counts.get(name) || 0) + 1))
  const max = Math.max(1, ...counts.values())
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([name, count]) => ({ name, count, percent: Math.round((count / max) * 100) }))
}
const tagDistribution = computed(() => {
  const buckets = allTagBuckets.value
  if (!buckets.length) return []
  return buckets
    .slice()
    .sort((a, b) => (b.count || 0) - (a.count || 0))
    .slice(0, 20)
    .map((b) => ({
      name: b.tagName && b.tagValue ? `${b.tagName}(${b.tagValue})` : b.tagName || b.tagValue || b.tagCode || '-',
      count: b.count || 0,
      percent: toBucketPercent(b.percentage, b.count, total.value)
    }))
})
const timeDistribution = computed(() => {
  const buckets = allTimeBuckets.value
  if (!buckets.length) return []
  const max = Math.max(1, ...buckets.map((b) => b.count || 0))
  return buckets.map((b) => ({
    name: b.timeLabel || formatDate(new Date(b.start || b.end || 0), 'YYYY-MM-DD') || '-',
    count: b.count || 0,
    percent: Math.round(((b.count || 0) / max) * 100)
  }))
})
const formatDuration = (seconds?: number) => (seconds == null ? '-' : `${seconds} 秒`)
const formatTimestamp = (value?: number) => {
  if (value == null) return '-'
  const timestamp = value < 1_000_000_000_000 ? value * 1000 : value
  return formatDate(new Date(timestamp))
}
const queryMessages = computed(
  () =>
    [...queryErrors.value, ...queryWarnings.value]
      .map((item) => item.message)
      .filter(Boolean) as string[]
)
const hasQueryErrors = computed(() => queryErrors.value.length > 0)
const openDetail = (row: ClipVO) => {
  currentClipNo.value = row.clipNo || ''
  detailVisible.value = true
}
const getTagDisplayItems = (row: ClipVO) => {
  if (row.tagDetails?.length) {
    return row.tagDetails.map(
      (tag) => tag.tagValue || tag.tagName || tag.tagCode || '-'
    )
  }
  return row.tags || []
}
const tagDetailRows = computed<ClipTagDetail[]>(() => {
  if (tagDetailRow.value?.tagDetails?.length) return tagDetailRow.value.tagDetails
  return (tagDetailRow.value?.tags || []).map((tag) => ({
    categoryNamePath: '',
    tagCode: '',
    tagName: tag,
    tagValue: ''
  }))
})
const openTagDetail = (row: ClipVO) => {
  tagDetailRow.value = row
  tagDetailVisible.value = true
}

onMounted(() => {
  setDatePreset('6months')
  loadData(true)
})
</script>

<style scoped>
.data-search-page {
  padding: 0 var(--app-space-4) var(--app-space-20);
}

.stat-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--app-space-16);
  margin-bottom: var(--app-space-16);
}

.stat-card {
  display: flex;
  min-width: 0;
  padding: var(--app-space-24) var(--app-space-24);
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  box-shadow: none;
  align-items: center;
  gap: var(--app-space-16);
}

.stat-icon {
  display: grid;
  width: 54px;
  height: 54px;
  font-size: var(--app-font-size-heading-2);
  border-radius: var(--app-radius);
  flex: 0 0 54px;
  place-items: center;
}

.stat-icon.is-blue {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.stat-icon.is-green {
  color: var(--app-color-success);
  background: var(--app-color-success-bg);
}

.stat-icon.is-orange {
  color: var(--app-color-warning);
  background: var(--app-color-warning-bg);
}

.stat-label {
  margin-bottom: var(--app-space-6);
  font-size: var(--app-font-size);
  color: var(--app-color-text-tertiary);
}

.stat-value {
  font-size: var(--app-font-size-display);
  font-weight: 700;
  line-height: 1.1;
  color: var(--app-color-text);
}

.stat-value small {
  font-size: var(--app-font-size-description);
  font-weight: 400;
  color: var(--app-color-text-tertiary);
}

.stat-note {
  margin-top: var(--app-space-6);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.filter-card :deep(.el-card__body) {
  padding-bottom: var(--app-space-16);
}

.time-filter-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-16);
}

.filter-label {
  width: 96px;
  flex: 0 0 96px;
  color: var(--app-color-text-secondary);
  text-align: right;
  white-space: nowrap;
}

.date-range-picker {
  width: 390px !important;
}

.metadata-filter-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--app-space-12) var(--app-space-20);

  @media (min-width: 1920px) {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  @media (max-width: 1280px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @media (max-width: 1024px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.filter-item {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--app-space-8);
}

.filter-item > :deep(.el-select),
.filter-item > :deep(.el-input),
.filter-item > :deep(.el-date-editor) {
  min-width: 0;
  flex: 1;
}

.smart-search-area {
  margin-top: var(--app-space-16);
}

.smart-tabs {
  display: flex;
  border-bottom: 2px solid var(--app-color-border-secondary);
}

.smart-tab {
  display: inline-flex;
  height: 34px;
  padding: 0 var(--app-space-16);
  margin-bottom: calc(-1 * var(--app-space-2));
  color: var(--app-color-text-secondary);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  align-items: center;
  gap: var(--app-space-4);
}

.smart-tab.is-active {
  color: var(--app-color-primary);
  border-bottom-color: var(--app-color-primary);
}

.smart-tab.is-disabled {
  color: var(--app-color-text-tertiary);
  cursor: not-allowed;
}

.smart-tab small {
  font-size: var(--app-font-size-sm);
}

.tab-badge {
  height: 17px;
  min-width: 17px;
  padding: 0 var(--app-space-4);
  font-size: var(--app-font-size-sm);
  line-height: 17px;
  color: var(--app-color-white);
  text-align: center;
  background: var(--app-color-primary);
  border-radius: var(--app-radius);
}

.smart-search-bar {
  display: flex;
  min-height: 42px;
  margin-top: var(--app-space-10);
  overflow: hidden;
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: 1.5px solid var(--app-color-primary);
  border-radius: var(--app-radius);
  box-shadow: var(--app-shadow-none);
  align-items: center;
}

.add-tag-button {
  display: grid;
  width: 42px;
  color: var(--app-color-text-tertiary);
  cursor: pointer;
  background: transparent;
  border: 0;
  align-self: stretch;
  flex: 0 0 42px;
  place-items: center;
}

.add-tag-button:hover {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.tag-chip-list {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
  gap: var(--app-space-6);
  padding: var(--app-space-6) var(--app-space-10) var(--app-space-6) 0;
}

.smart-placeholder {
  color: var(--app-color-text-tertiary);
}

.filter-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--app-space-8);
  margin-top: var(--app-space-12);
}

.query-alert {
  margin-bottom: var(--app-space-16);
}

.result-layout {
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  gap: var(--app-space-16);
  align-items: start;
}

.distribution-panel {
  position: sticky;
  top: 12px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-12);
}

.panel-title {
  font-size: var(--app-font-size-card);
  font-weight: 600;
  color: var(--app-color-text);
}

.panel-subtitle {
  margin-top: var(--app-space-4);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.distribution-card {
  padding: var(--app-space-12);
  background: var(--app-color-fill-quaternary);
  border-radius: var(--app-radius);
}

.distribution-card + .distribution-card {
  margin-top: var(--app-space-12);
}

.distribution-title {
  display: flex;
  margin-bottom: var(--app-space-10);
  font-size: var(--app-font-size-sm);
  font-weight: 600;
  color: var(--app-color-text);
  align-items: center;
  gap: var(--app-space-6);
}

.bar-list {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr) max-content max-content;
  max-height: 240px;
  align-items: center;
  gap: var(--app-space-8) var(--app-space-6);
  overflow-y: auto;
  font-size: var(--app-font-size-sm);
}

.compact-list {
  display: flex;
  max-height: 240px;
  flex-direction: column;
  gap: var(--app-space-8);
  overflow-y: auto;
}

.bar-row {
  display: contents;
}

.bar-name {
  overflow: hidden;
  color: var(--app-color-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bar-track {
  height: 6px;
  overflow: hidden;
  background: var(--app-color-fill-secondary);
  border-radius: var(--app-radius);
}

.bar-track > span {
  display: block;
  height: 100%;
  background: var(--app-color-primary);
  border-radius: var(--app-radius);
}

.bar-percent {
  color: var(--app-color-text-tertiary);
  text-align: right;
  white-space: nowrap;
}

.bar-row strong {
  color: var(--app-color-warning);
  text-align: right;
  white-space: nowrap;
}

.compact-row {
  display: grid;
  grid-template-columns: 88px 1fr 30px;
  gap: var(--app-space-8);
  align-items: center;
  font-size: var(--app-font-size-sm);
}

.compact-row :deep(.el-progress) {
  width: 100%;
}

.compact-row strong {
  text-align: right;
}

.quality-distribution {
  display: flex;
  align-items: center;
  gap: 18px;
}

.quality-donut {
  position: relative;
  display: grid;
  width: 110px;
  height: 110px;
  text-align: center;
  border-radius: var(--app-radius-circle);
  flex: 0 0 110px;
  place-content: center;
}

.quality-donut::after {
  position: absolute;
  width: 72px;
  height: 72px;
  /* 圆心必须不透明，遮住底下的扇区；叠加后与 distribution-card 底色一致。 */
  background:
    linear-gradient(var(--app-color-fill-quaternary), var(--app-color-fill-quaternary)),
    var(--app-color-bg-container);
  border-radius: var(--app-radius-circle);
  content: '';
  inset: 19px;
}

.quality-donut span,
.quality-donut small {
  position: relative;
  z-index: 1;
}

.quality-donut span {
  font-size: 18px;
  font-weight: 700;
}

.quality-donut small {
  font-size: 10px;
  color: var(--app-color-text-tertiary);
}

.quality-list {
  min-width: 0;
  flex: 1;
}

.quality-row {
  display: grid;
  grid-template-columns: 1fr 44px 42px;
  gap: var(--app-space-6);
  padding: var(--app-space-4) 0;
  font-size: 11px;
}

.quality-row span {
  display: flex;
  align-items: center;
  gap: 5px;
}

.quality-row i {
  width: 7px;
  height: 7px;
  border-radius: var(--app-radius-circle);
}

.quality-row strong,
.quality-row em {
  text-align: right;
}

.quality-row em {
  font-style: normal;
  color: var(--app-color-text-tertiary);
}

.clip-list-panel {
  min-width: 0;
}

.clip-pagination {
  display: flex;
  padding: var(--app-space-8) 0;
  margin-top: var(--app-space-16);
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
}

.pagination-total {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-tertiary);
}

.pagination-buttons {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
}

.current-page {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
}

.page-size-select {
  width: 130px;
}

.clip-table {
  width: 100%;
  font-size: var(--app-font-size-description);
}

.tag-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-4);
  cursor: pointer;
  flex-wrap: wrap;
}

.tag-more {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-2);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
}

.execution-item {
  padding: var(--app-space-8) 0;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.execution-item:last-child {
  border-bottom: 0;
}

.execution-item > div:first-child {
  display: flex;
  justify-content: space-between;
  color: var(--app-color-text);
}

.timeout-text,
.error-text {
  color: var(--app-color-error);
}

.tag-detail-summary {
  margin-bottom: var(--app-space-12);
  color: var(--app-color-text-tertiary);
}

.tag-detail-summary span {
  color: var(--app-color-primary);
}

.tag-detail-table {
  width: 100%;
  font-size: var(--app-font-size-description);
}

@media (width <= 1400px) {
  .metadata-filter-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .result-layout {
    grid-template-columns: 320px minmax(0, 1fr);
  }
}

@media (width <= 1100px) {
  .metadata-filter-grid {
    grid-template-columns: 1fr;
  }

  .result-layout {
    grid-template-columns: 1fr;
  }

  .distribution-panel {
    position: static;
  }

  .time-filter-row {
    flex-wrap: wrap;
  }
}
</style>
