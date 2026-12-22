<template>
  <!-- 统计卡片 -->
  <ContentWrap class="statistics-panel">
    <div class="stat-row">
      <div class="stat-card" :title="statistics.todayNewCount ? `今日新增 ${statistics.todayNewCount}` : undefined">
        <div class="stat-icon blue">
          <Icon icon="ep:document" />
        </div>
        <div class="stat-info">
          <div class="stat-label">Clip 总数</div>
          <div class="stat-value">{{ statistics.totalCount ?? '-' }}</div>
          <div class="stat-sub" v-if="statistics.todayNewCount">今日新增 {{ statistics.todayNewCount }}</div>
        </div>
      </div>
      <div class="stat-card" :title="statistics.standardizedRate ? `完成率 ${statistics.standardizedRate}%` : undefined">
        <div class="stat-icon green">
          <Icon icon="ep:circle-check" />
        </div>
        <div class="stat-info">
          <div class="stat-label">处理完成</div>
          <div class="stat-value">{{ statistics.standardizedCount ?? '-' }}</div>
          <div class="stat-sub" v-if="statistics.standardizedRate">{{ statistics.standardizedRate }}%</div>
        </div>
      </div>
      <div class="stat-card" :title="qualityBreakdown || undefined">
        <div class="stat-icon orange">
          <Icon icon="ep:data-analysis" />
        </div>
        <div class="stat-info">
          <div class="stat-label">质检通过率</div>
          <div class="stat-value">{{ statistics.qualityPassRate ?? '-' }}%</div>
          <div class="stat-sub" v-if="qualityBreakdown">
            {{ qualityBreakdown }}
          </div>
        </div>
      </div>
      <div class="stat-card" :title="lifecycleBreakdown || undefined">
        <div class="stat-icon purple">
          <Icon icon="ep:files" />
        </div>
        <div class="stat-info">
          <div class="stat-label">活跃 Clip</div>
          <div class="stat-value">{{ activeCount ?? '-' }}</div>
          <div class="stat-sub" v-if="lifecycleBreakdown">{{ lifecycleBreakdown }}</div>
        </div>
      </div>
    </div>
  </ContentWrap>

  <!-- 搜索区域 -->
  <DataTablePage :active-filter-count="activeFilterCount">
    <template #filter>
      <el-form
        class="filter-form"
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="100px"
      >
        <el-form-item :label="'Clip 编号'" prop="clipNo">
          <el-input
            v-model="queryParams.clipNo"
            :placeholder="'请输入 Clip 编号'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'车辆 ID'" prop="vehicleId">
          <el-input
            v-model="queryParams.vehicleId"
            :placeholder="'请输入车辆 ID'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'业务来源'" prop="sourceType">
          <el-select
            v-model="queryParams.sourceType"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.CLIP_SOURCE_TYPE)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'业务来源ID'" prop="sourceRefIdText">
          <el-input
            v-model="queryParams.sourceRefIdText"
            :placeholder="'多个ID用逗号分隔'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'数据来源类型'" prop="cutSourceType">
          <el-select
            v-model="queryParams.cutSourceType"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.CLIP_CUT_SOURCE_TYPE)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'数据来源ID'" prop="cutSourceIdText">
          <el-input
            v-model="queryParams.cutSourceIdText"
            :placeholder="'多个ID用逗号分隔'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'处理状态'" prop="processStatus">
          <el-select
            v-model="queryParams.processStatus"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.CLIP_PROCESS_STATUS)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'质量状态'" prop="qualityStatus">
          <el-select
            v-model="queryParams.qualityStatus"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.CLIP_QUALITY_STATUS)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'生命周期'" prop="lifecycleStatus">
          <el-select
            v-model="queryParams.lifecycleStatus"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.CLIP_LIFECYCLE_STATUS)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'标注项目'">
          <el-select
            v-model="taskType"
            multiple
            filterable
            collapse-tags
            clearable
            :placeholder="'请选择'"
            class="!w-240px"
          >
            <el-option
              v-for="p in annotationProjectOptions"
              :key="p.code"
              :label="`${p.name}（${p.code}）`"
              :value="p.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'时长(s)'" prop="durationSec">
          <el-input-number
            v-model="queryParams.durationSec"
            :min="1"
            :controls="false"
            :placeholder="'如 30'"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'采集时间'" prop="timeRange">
          <el-date-picker
            v-model="timeRange"
            type="datetimerange"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="'开始时间'"
            :end-placeholder="'结束时间'"
            value-format="YYYY-MM-DD HH:mm:ss"
            class="!w-320px"
          />
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" /> 查询
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" /> 重置
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar><div class="table-toolbar">
      <span class="title">Clip 列表</span>
      <span class="summary">共 {{ total }} 条</span>

    </div></template>
    <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" @sort-change="handleSortChange" border>

  
      <el-table-column :label="'Clip 编号'" align="center" prop="clipNo" min-width="180" show-overflow-tooltip>
        <template #default="scope">
          <strong>{{ scope.row.clipNo || '-' }}</strong>
        </template>
      </el-table-column>
      <el-table-column :label="'车辆 ID'" align="center" prop="vehicleId" min-width="120" show-overflow-tooltip />
      <el-table-column :label="'业务来源'" align="center" min-width="100" show-overflow-tooltip>
        <template #default="scope">
          <span>{{ getDictLabel(DICT_TYPE.CLIP_SOURCE_TYPE, scope.row.sourceType) || scope.row.sourceType || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'业务来源ID'" align="center" min-width="140" show-overflow-tooltip>
        <template #default="scope">
          <a
            v-if="isPingcode(scope.row.sourceType) && scope.row.pingCodeUrl"
            class="link cursor-pointer"
            :href="scope.row.pingCodeUrl"
            target="_blank"
            rel="noopener noreferrer"
          >{{ scope.row.sourceRefId || '-' }}</a>
          <span v-else>{{ scope.row.sourceRefId || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'数据来源'" align="center" min-width="100" show-overflow-tooltip>
        <template #default="scope">
          <span>{{ getDictLabel(DICT_TYPE.CLIP_CUT_SOURCE_TYPE, scope.row.cutSourceType) || scope.row.cutSourceType || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'数据来源ID'" align="center" prop="cutSourceId" min-width="170" show-overflow-tooltip>
        <template #default="scope">
          <el-button
            v-if="scope.row.cutSourceType === 'slice' && scope.row.cutSourceId"
            link
            type="primary"
            @click="goToSlice(scope.row.cutSourceId)"
          >
            {{ scope.row.cutSourceId }}
          </el-button>
          <el-button
            v-else-if="scope.row.cutSourceType === 'raw' && scope.row.cutSourceId"
            link
            type="primary"
            @click="goToRaw(scope.row.cutSourceId)"
          >
            {{ scope.row.cutSourceId }}
          </el-button>
          <span v-else>{{ scope.row.cutSourceId || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'时长'" align="center" min-width="80" show-overflow-tooltip>
        <template #default="scope">
          <span>{{ scope.row.durationSec != null ? scope.row.durationSec + 's' : '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'处理状态'" align="center" min-width="100" show-overflow-tooltip>
        <template #default="scope">
          <el-tag class="portal-status-chip" :type="getDictTagType(DICT_TYPE.CLIP_PROCESS_STATUS, scope.row.processStatus)" size="small">
            {{ getDictLabel(DICT_TYPE.CLIP_PROCESS_STATUS, scope.row.processStatus) || scope.row.processStatus || '-' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="'质量状态'" align="center" min-width="90" show-overflow-tooltip>
        <template #default="scope">
          <el-tag class="portal-status-chip" :type="getDictTagType(DICT_TYPE.CLIP_QUALITY_STATUS, scope.row.qualityStatus)" size="small">
            {{ getDictLabel(DICT_TYPE.CLIP_QUALITY_STATUS, scope.row.qualityStatus) || scope.row.qualityStatus || '-' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="'标注项目'" min-width="340" align="left">
        <template #default="scope">
          <div v-if="getLabelProjectItems(scope.row).length" class="label-project-cell">
            <div v-for="item in getLabelProjectItems(scope.row)" :key="item.key" class="label-project-row">
              <el-tag class="portal-status-chip" size="small" effect="light" :type="item.gtPath ? 'primary' : 'warning'">{{ item.key }}</el-tag>
              <span v-if="item.deliveryDate" class="label-project-date">{{ item.deliveryDate }}</span>
              <a
                v-if="item.gtPath"
                class="link cursor-pointer label-project-path"
                :title="item.gtPath"
                @click="handleCopy(item.gtPath)"
              >{{ item.gtPath }}</a>
              <span
                    v-else-if="getDictLabel(DICT_TYPE.CLIP_LABEL_STATUS, String(item.status))"
                    class="label-project-labeling"
                  >{{ getDictLabel(DICT_TYPE.CLIP_LABEL_STATUS, String(item.status)) }}</span>
              <el-tag class="portal-status-chip" v-else size="small" type="info">未经标注</el-tag>
            </div>
          </div>
          <el-tag class="portal-status-chip" v-else size="small" type="info">未经标注</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="'产物数'" align="center" min-width="90" show-overflow-tooltip>
        <template #default="scope">
          <span>{{ scope.row.artifactCount != null ? scope.row.artifactCount + ' 个' : '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'Clip 路径'" align="center" min-width="200" show-overflow-tooltip>
        <template #default="scope">
          <a v-if="scope.row.clipPath" class="link cursor-pointer" @click="handleCopy(scope.row.clipPath)">
            {{ scope.row.clipPath }}
          </a>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column :label="'生命周期'" align="center" min-width="90" show-overflow-tooltip>
        <template #default="scope">
          <el-tag class="portal-status-chip" :type="getDictTagType(DICT_TYPE.CLIP_LIFECYCLE_STATUS, scope.row.lifecycleStatus)" size="small">
            {{ getDictLabel(DICT_TYPE.CLIP_LIFECYCLE_STATUS, scope.row.lifecycleStatus) || scope.row.lifecycleStatus || '-' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="'开始时间'"
        align="center"
        prop="startTime"
        min-width="160"
        show-overflow-tooltip
        sortable="custom"
      >
        <template #default="scope">
          <span>{{ formatTimestamp(scope.row.startTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="'结束时间'"
        align="center"
        prop="endTime"
        min-width="160"
        show-overflow-tooltip
        sortable="custom"
      >
        <template #default="scope">
          <span>{{ formatTimestamp(scope.row.endTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="'创建时间'"
        align="center"
        prop="createTime"
        min-width="160"
        show-overflow-tooltip
        sortable="custom"
      >
        <template #default="scope">
          <span>{{ formatTimestamp(scope.row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="'操作'" align="center" width="260" fixed="right">
        <template #default="scope">
          <div class="action-cell">
            <el-button link type="primary" size="small" @click="openArtifacts(scope.row)">产物清单</el-button>
            <el-button
              v-if="scope.row.cutSourceType === 'raw'"
              link
              type="primary"
              size="small"
              @click="openBagFile(scope.row)"
            >
              BagFile
            </el-button>
            <el-button
              v-if="scope.row.clipPath && scope.row.processStatus === 'STANDARDIZED'"
              link
              type="primary"
              size="small"
              @click="openClipViewer(scope.row)"
            >
              ClipView
            </el-button>
          </div>
        </template>
      </el-table-column>
    </el-table></template>
    <template #pagination><Pagination
      :total="total"
      v-model:page="queryParams.pageNo"
      v-model:limit="queryParams.pageSize"
      @pagination="handlePagination"
    /></template>
  </DataTablePage>

  <!-- Clip 产物清单弹窗 -->
  <AppDialog v-model="artifactVisible" title="Clip 产物清单" width="820px" destroy-on-close>
    <div class="dialog-body-scroll">
      <div class="mb-12px text-[var(--app-font-size-sm)] text-[var(--app-color-text-secondary)]">
        共 <strong class="text-primary">{{ artifactTotal }}</strong> 个可用产物
      </div>
      <div v-loading="artifactLoading">
        <div v-for="group in artifactGroups" :key="group.groupKey" class="artifact-group">
          <div class="artifact-group-header">
            {{ group.groupName }}
            <span class="group-count">{{ group.items.length }} 个</span>
          </div>
          <el-table :data="group.items" border size="small">
            <el-table-column :label="'产物类型'" align="center" prop="type" min-width="140" show-overflow-tooltip />
            <el-table-column :label="'名称'" align="center" prop="name" min-width="150" show-overflow-tooltip />
            <template v-if="group.items.some((item) => item.topic)">
              <el-table-column :label="'帧数'" align="center" width="90" show-overflow-tooltip>
                <template #default="scope">
                  <span>{{ scope.row.frameCount ?? '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="'帧率(Hz)'" align="center" width="100" show-overflow-tooltip>
                <template #default="scope">
                  <span>{{ scope.row.frequencyHz ?? '-' }}</span>
                </template>
              </el-table-column>
            </template>
            <el-table-column :label="'格式'" align="center" width="120" show-overflow-tooltip>
              <template #default="scope">
                <el-tag class="portal-status-chip" size="small" type="info">{{ scope.row.format || '-' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="'大小'" align="center" width="110" show-overflow-tooltip>
              <template #default="scope">
                <span>{{ formatFileSize(scope.row.size) || '-' }}</span>
              </template>
            </el-table-column>
            <el-table-column :label="'状态'" align="center" width="100" show-overflow-tooltip>
              <template #default="scope">
                <el-tag class="portal-status-chip" size="small" :type="artifactStatusType(scope.row.status)">
                  {{ scope.row.status || '-' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="'存储路径'" align="center" min-width="200" show-overflow-tooltip>
              <template #default="scope">
                <a v-if="scope.row.storageUri" class="link cursor-pointer" @click="handleCopy(scope.row.storageUri)">
                  {{ scope.row.storageUri }}
                </a>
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
    <div class="dialog-body-scroll">
      <div class="mb-12px text-[var(--app-font-size-sm)] text-[var(--app-color-text-secondary)]" v-if="bagFileRow">
        Clip <strong class="text-primary">{{ bagFileRow.clipNo }}</strong> 关联 <strong class="text-primary">{{ bagFileList.length }}</strong> 个 BagFile
      </div>
      <el-table v-loading="bagFileLoading" :data="bagFileList" border>
        <el-table-column :label="'分片序号'" align="center" prop="seqIndex" width="90" />
        <el-table-column :label="'文件路径'" align="center" min-width="240" show-overflow-tooltip>
          <template #default="scope">
            <a v-if="scope.row.fileUri" class="link cursor-pointer" @click="handleCopy(scope.row.fileUri)">
              {{ scope.row.fileUri }}
            </a>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column :label="'开始时间'" align="center" min-width="190" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ formatNsTimestamp(scope.row.startNs) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="'结束时间'" align="center" min-width="190" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ formatNsTimestamp(scope.row.endNs) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="'起始时间戳 (ns)'" align="center" prop="startNs" min-width="180" show-overflow-tooltip />
        <el-table-column :label="'结束时间戳 (ns)'" align="center" prop="endNs" min-width="180" show-overflow-tooltip />
      </el-table>
      <el-empty v-if="!bagFileLoading && bagFileList.length === 0" description="暂无关联 BagFile" />
    </div>
    <template #footer>
      <el-button @click="bagFileVisible = false">关闭</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import * as ClipApi from '@/api/data/clip'
import { DICT_TYPE, getDictLabel, getStrDictOptions, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'
import { formatDate, formatNsTimestamp } from '@/utils/formatTime'
import { formatFileSize } from '@/utils/file'
import { useUrlQuery } from '@/hooks/web/useUrlQuery'
import { useRouter } from 'vue-router'

import {
  getDataLabelProjectPage,
  withFzQuickLabel,
  type DataLabelProjectVO
} from '@/api/data/label'
import type { ElTable } from 'element-plus'

defineOptions({ name: 'DataClip' })

const message = useMessage()
const router = useRouter()

const loading = ref(true)
const total = ref(0)
const list = ref<ClipApi.ClipRespVO[]>([])
const queryFormRef = ref()
const tableRef = ref<InstanceType<typeof ElTable>>()
const isSyncingTableSort = ref(false)

const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  clipNo: '',
  vehicleId: '',
  sourceType: '',
  sourceRefIdText: '',
  cutSourceType: '',
  cutSourceIdText: '',
  processStatus: '',
  qualityStatus: '',
  lifecycleStatus: '',
  startTimeBegin: '',
  startTimeEnd: '',
  durationSec: undefined as number | undefined,
  sortField: '',
  sortOrder: '' as 'asc' | 'desc' | ''
})
const timeRange = ref<string[]>([])
/** 标注项目多选（独立 ref，避免数组进入 useUrlQuery 的标量参数约束） */
const taskType = ref<string[]>([])
const activeFilterCount = computed(() => {
  const values = [
    queryParams.clipNo,
    queryParams.vehicleId,
    queryParams.sourceType,
    queryParams.sourceRefIdText,
    queryParams.cutSourceType,
    queryParams.cutSourceIdText,
    queryParams.processStatus,
    queryParams.qualityStatus,
    queryParams.lifecycleStatus,
    queryParams.durationSec,
    taskType.value.length ? taskType.value : undefined,
    timeRange.value?.length === 2 ? timeRange.value : undefined
  ]
  return values.filter((value) => {
    if (typeof value === 'number') return Number.isFinite(value)
    if (typeof value === 'string') return value.trim().length > 0
    return value !== undefined && value !== null
  }).length
})

const { syncToUrl } = useUrlQuery(queryParams, {
  keys: [
    'clipNo',
    'vehicleId',
    'sourceType',
    'processStatus',
    'qualityStatus',
    'lifecycleStatus',
    'startTimeBegin',
    'startTimeEnd',
    'durationSec',
    'pageNo',
    'pageSize',
    'sortField',
    'sortOrder'
  ],
  defaults: { pageNo: 1 },
  parsers: { pageNo: Number, pageSize: Number, durationSec: Number }
})

const getElementSortOrder = () => {
  return queryParams.sortOrder === 'asc'
    ? 'ascending'
    : queryParams.sortOrder === 'desc'
      ? 'descending'
      : null
}

/** 将 queryParams 中的排序状态同步到表头排序箭头（URL 回显/重置时使用） */
const syncTableSortState = async () => {
  isSyncingTableSort.value = true
  await nextTick()
  const order = getElementSortOrder()
  if (!queryParams.sortField || !order) {
    tableRef.value?.clearSort()
    await nextTick()
    isSyncingTableSort.value = false
    return
  }
  tableRef.value?.sort(queryParams.sortField, order)
  await nextTick()
  isSyncingTableSort.value = false
}

// 统计
const statistics = ref<ClipApi.ClipStatisticsRespVO>({
  totalCount: 0,
  todayNewCount: 0,
  standardizedCount: 0,
  standardizedRate: 0,
  qualityStatusCountMap: {},
  qualityPassRate: 0,
  lifecycleStatusCountMap: {}
})
const qualityBreakdown = ref('')
const lifecycleBreakdown = ref('')
const activeCount = ref<number | undefined>(undefined)

/** 拆分逗号/空白分隔的 ID 列表 */
const splitIds = (text: string): string[] => {
  if (!text) return []
  return text
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

/** 判断业务来源是否为 PINGCODE（大小写不敏感） */
const isPingcode = (sourceType?: string) =>
  !!sourceType && sourceType.toLowerCase() === 'pingcode'

// ── 标注项目（多选，接口 /data-label/project/page，与数据搜索一致） ──
const annotationProjectOptions = ref<DataLabelProjectVO[]>([])

const loadAnnotationProjects = async () => {
  try {
    const data = await getDataLabelProjectPage({
      pageNo: 1,
      pageSize: 100,
      status: 'ENABLED'
    })
    annotationProjectOptions.value = withFzQuickLabel(data?.list)
  } catch {
    annotationProjectOptions.value = []
  }
}

/** 查询列表 */
/** 采集时间 ref 转写到 queryParams（必须在 syncToUrl 之前调用，否则路由上带不上时间条件） */
const syncTimeRangeToParams = () => {
  if (timeRange.value && timeRange.value.length === 2) {
    queryParams.startTimeBegin = timeRange.value[0]
    queryParams.startTimeEnd = timeRange.value[1]
  } else {
    queryParams.startTimeBegin = ''
    queryParams.startTimeEnd = ''
  }
}

const getList = async () => {
  loading.value = true
  try {
    syncTimeRangeToParams()
    const { sourceRefIdText, cutSourceIdText, ...rest } = queryParams
    const data = await ClipApi.getClipPage({
      ...rest,
      sourceRefIds: splitIds(sourceRefIdText),
      cutSourceIds: splitIds(cutSourceIdText),
      taskTypeList: taskType.value.length ? taskType.value : undefined
    })
    list.value = data.list
    total.value = data.total
  } finally {
    loading.value = false
  }
}

/** 查询统计 */
const getStatistics = async () => {
  try {
    const data = await ClipApi.getClipStatistics()
    statistics.value = data
    const qualityMap = data.qualityStatusCountMap || {}
    const parts = ['PASS', 'WARNING', 'FAIL']
      .filter((k) => qualityMap[k])
      .map((k) => `${k} ${qualityMap[k]}`)
    qualityBreakdown.value = parts.length ? parts.join(' / ') : ''
    const lifecycleMap = data.lifecycleStatusCountMap || {}
    const active = data.totalCount - (lifecycleMap.ARCHIVED || 0) - (lifecycleMap.DEPRECATED || 0)
    activeCount.value = active
    const lifeParts = ['ACTIVE', 'ARCHIVED', 'DEPRECATED']
      .filter((k) => lifecycleMap[k])
      .map((k) => `${k} ${lifecycleMap[k]}`)
    lifecycleBreakdown.value = lifeParts.length ? lifeParts.join(' / ') : ''
  } catch {}
}

/** 搜索 */
const handleQuery = () => {
  if (splitIds(queryParams.sourceRefIdText).length > 0 && !queryParams.sourceType) {
    message.warning('按业务来源ID查询时，请先选择业务来源')
    return
  }
  if (splitIds(queryParams.cutSourceIdText).length > 0 && !queryParams.cutSourceType) {
    message.warning('按数据来源ID查询时，请先选择数据来源类型')
    return
  }
  queryParams.pageNo = 1
  syncTimeRangeToParams()
  syncToUrl()
  getList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  timeRange.value = []
  queryParams.startTimeBegin = ''
  queryParams.startTimeEnd = ''
  queryParams.durationSec = undefined
  taskType.value = []
  queryParams.sortField = ''
  queryParams.sortOrder = ''
  syncTableSortState()
  queryParams.pageNo = 1
  syncToUrl()
  getList()
}

/** 表格排序（参考切片数据列表：点击表头按字段查询后端排序） */
const handleSortChange = ({
  prop,
  order
}: {
  prop: string
  order: 'ascending' | 'descending' | null
}) => {
  if (isSyncingTableSort.value) {
    return
  }
  queryParams.pageNo = 1
  queryParams.sortField = order ? prop || '' : ''
  queryParams.sortOrder = order === 'ascending' ? 'asc' : order === 'descending' ? 'desc' : ''
  syncToUrl()
  getList()
}

/** 分页 / 排序变化 */
const handlePagination = () => {
  syncToUrl()
  getList()
}

/** 打开 Clip Viewer：跳转到查看器，raw 为 Clip 路径 */
const openClipViewer = (row: ClipApi.ClipRespVO) => {
  const base = import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  window.open(`${base}?src=standard&raw=${encodeURIComponent(row.clipPath)}`)
}

// 产物清单
const artifactVisible = ref(false)
const artifactLoading = ref(false)
const artifactGroups = ref<ClipApi.ClipArtifactGroupRespVO[]>([])
const artifactTotal = ref(0)

const openArtifacts = async (row: ClipApi.ClipRespVO) => {
  artifactVisible.value = true
  artifactGroups.value = []
  artifactTotal.value = 0
  artifactLoading.value = true
  try {
    const data = await ClipApi.getClipArtifacts(row.id as number)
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

// BagFile
const bagFileVisible = ref(false)
const bagFileLoading = ref(false)
const bagFileList = ref<ClipApi.ClipBagFileRefRespVO[]>([])
const bagFileRow = ref<ClipApi.ClipRespVO | null>(null)

const openBagFile = async (row: ClipApi.ClipRespVO) => {
  bagFileVisible.value = true
  bagFileRow.value = row
  bagFileList.value = []
  bagFileLoading.value = true
  try {
    const data = await ClipApi.getClipBagFileRefs(row.id as number)
    bagFileList.value = data
  } catch {
    message.error('BagFile 关联加载失败')
  } finally {
    bagFileLoading.value = false
  }
}

/** 从字典获取标签类型 */
const getDictTagType = (dictType: string, value: string) => {
  const options = getDictOptions(dictType)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(value))
  return (option?.colorType as 'success' | 'info' | 'warning' | 'danger' | 'primary') || 'info'
}

/** 兼容秒/毫秒级时间戳格式化 */
const formatTimestamp = (value: string | number | undefined | null) => {
  if (value === undefined || value === null || value === '') {
    return '-'
  }
  const rawValue = String(value).trim()
  let dateValue: Date | string = rawValue
  if (/^\d{13}$/.test(rawValue)) {
    dateValue = new Date(Number(rawValue))
  } else if (/^\d{10}$/.test(rawValue)) {
    dateValue = new Date(Number(rawValue) * 1000)
  }
  const formatted = formatDate(dateValue)
  return formatted === 'Invalid Date' ? rawValue : formatted
}

/** 跳转到切片列表页面 */
const goToSlice = (sliceDataNo: string) => {
  router.push({ path: '/data/slice', query: { sliceDataNo } })
}

/** 跳转到原始数据列表页面 */
const goToRaw = (rawDataNo: string) => {
  router.push({ path: '/data/raw', query: { rawDataNo } })
}

/** 将 labelStatus 对象转为 [{ key, status, gtPath, deliveryDate }] 列表 */
const getLabelProjectItems = (row: ClipApi.ClipRespVO) => {
  const ls = row.labelStatus
  if (!ls || typeof ls !== 'object') return []
  return Object.entries(ls).map(([key, value]) => ({
    key,
    status: value?.status,
    gtPath: value?.gtPath,
    deliveryDate: value?.deliveryDate
  }))
}

/** 复制到剪贴板 */
const handleCopy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

onMounted(() => {
  void loadAnnotationProjects()
  // useUrlQuery 已从 URL 恢复 queryParams，反向同步日期范围
  if (queryParams.startTimeBegin && queryParams.startTimeEnd) {
    timeRange.value = [queryParams.startTimeBegin, queryParams.startTimeEnd]
  }
  syncTableSortState()
  getStatistics()
  getList()
})
</script>

<style scoped>
.stat-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--app-space-16);
}
.stat-card {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--app-space-16);
  padding: var(--app-space-20);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container, var(--app-color-bg-container));
  border: 1px solid var(--app-color-border-secondary, var(--app-color-border-secondary));
  transition: all 0.25s ease;
}
.stat-card:hover {
  transform: translateY(-2px);
  box-shadow: none;
}
.stat-icon {
  width: 48px;
  height: 48px;
  border-radius: var(--app-radius-surface);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: var(--app-font-size-heading-3);
}
.stat-icon.blue {
  background: color-mix(in srgb, var(--app-color-primary) 10%, transparent);
  color: var(--app-color-primary);
}
.stat-icon.green {
  background: color-mix(in srgb, var(--app-color-success) 10%, transparent);
  color: var(--app-color-success);
}
.stat-icon.orange {
  background: color-mix(in srgb, var(--app-color-warning) 10%, transparent);
  color: var(--app-color-warning);
}
.stat-icon.purple {
  background: color-mix(in srgb, var(--app-color-purple) 10%, transparent);
  color: var(--app-color-purple);
}
.stat-info {
  flex: 1;
  min-width: 0;
}
.stat-label {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  margin-bottom: var(--app-space-6);
}
.stat-value {
  font-size: var(--app-font-size-heading-2);
  font-weight: 700;
  color: var(--app-color-text, var(--app-color-text));
  line-height: 1;
}
.stat-sub {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  margin-top: var(--app-space-6);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.table-toolbar {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-height: var(--app-control-height-sm);
}
.table-toolbar .title {
  font-size: var(--app-font-size);
  font-weight: 600;
  color: var(--app-color-text, var(--app-color-text));
}
.table-toolbar .summary {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
}
@media (max-width: 1536px), (max-height: 900px) {
  .statistics-panel :deep(.el-card__body) {
    padding: var(--app-space-12) !important;
  }
  .stat-row {
    gap: var(--app-space-12);
  }
  .stat-card {
    gap: var(--app-space-8);
    padding: var(--app-space-8) var(--app-space-12);
    min-height: var(--app-space-48);
  }
  .stat-icon {
    width: var(--app-space-32);
    height: var(--app-space-32);
    border-radius: var(--app-radius);
    font-size: var(--app-font-size-lg);
  }
  .stat-info {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--app-space-8);
  }
  .stat-label {
    margin-bottom: 0;
    white-space: nowrap;
  }
  .stat-value {
    font-size: var(--app-font-size-xl);
    line-height: var(--app-line-height-title);
  }
  .stat-sub {
    display: none;
  }
}
@media (max-width: 1024px) {
  .stat-icon {
    display: none;
  }
  .stat-info {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--app-space-4);
  }
}
@media (max-width: 640px) {
  .stat-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.action-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}
.label-project-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-4);
}
.label-project-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
  max-width: 100%;
}
.label-project-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 260px;
}
.label-project-labeling {
  color: var(--app-color-warning);
}

.label-project-date {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-success);
  white-space: nowrap;
}
.artifact-group {
  margin-bottom: var(--app-space-12);
}
.artifact-group-header {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-fill-tertiary, var(--app-color-bg-container));
  border-radius: var(--app-radius) var(--app-radius) 0 0;
  font-size: var(--app-font-size-description);
  font-weight: 500;
  color: var(--app-color-text, var(--app-color-text));
}
.artifact-group-header .group-count {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  font-weight: 400;
  margin-left: auto;
}
.dialog-body-scroll {
  max-height: 60vh;
  overflow-y: auto;
  padding-right: var(--app-space-4);
}
.link {
  color: var(--app-color-primary);
  text-decoration: none;
}
.link:hover {
  text-decoration: underline;
}
.cursor-pointer {
  cursor: pointer;
}
</style>
