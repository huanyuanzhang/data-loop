<template>
  <section aria-label="补扫作业">
    <el-tabs v-model="activeTab">
      <el-tab-pane label="作业列表" name="list">
        <DataTablePage
          title="补扫作业"
          description="管理 BACKFILL / RETAG / RETRY 补扫作业；声明版本取创建时点当前 ACTIVE 并冻结分母"
        >
          <template #filter>
            <el-form :model="query" inline @submit.prevent="search">
              <el-form-item label="状态">
                <el-select
                  v-model="query.status"
                  clearable
                  placeholder="全部状态"
                  class="!w-200px"
                >
                  <el-option v-for="item in taskStatuses" :key="item" :label="item" :value="item" />
                </el-select>
              </el-form-item>
              <el-form-item label="Tagger">
                <el-select
                  v-model="query.taggerId"
                  clearable
                  filterable
                  placeholder="全部 Tagger"
                  class="!w-230px"
                  @focus="ensureTaggers"
                >
                  <el-option
                    v-for="item in taggers"
                    :key="item.id"
                    :value="item.id"
                    :label="`${item.taggerCode}${item.versionNo ? `（${item.versionNo}）` : ''}`"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="声明版本">
                <el-input
                  v-model="query.targetVersion"
                  clearable
                  placeholder="如 v1.3"
                  class="!w-140px"
                  @keyup.enter="search"
                />
              </el-form-item>
              <el-form-item label="类型">
                <el-select
                  v-model="query.taskType"
                  clearable
                  placeholder="全部类型"
                  class="!w-140px"
                >
                  <el-option v-for="item in taskTypes" :key="item" :label="item" :value="item" />
                </el-select>
              </el-form-item>
              <el-form-item class="portal-filter-actions"
              ><el-button type="primary" native-type="submit">查询</el-button
              ><el-button @click="reset">重置</el-button></el-form-item
              >
            </el-form>
          </template>
          <template #toolbar>
            <div class="w-full flex flex-wrap items-center justify-between gap-8px">
              <div class="flex flex-wrap items-center gap-8px">
                <el-input
                  v-model="taskIdInput"
                  clearable
                  placeholder="按任务 ID 直达详情"
                  class="!w-180px"
                  @keyup.enter="openById"
                />
                <el-button @click="openById">打开详情</el-button>
              </div>
              <el-button type="primary" @click="openCreate">新建补扫作业</el-button>
            </div>
          </template>
          <template #default="{ tableHeight }"><el-table border :height="tableHeight" v-loading="loading" :data="rows" row-key="id">
            <el-table-column label="任务 ID" min-width="100" fixed="left">
              <template #default="{ row }">
                <a
                  class="link-button"
                  :href="detailHref(row.id)"
                  @click.prevent="emit('open-detail', row.id)"
                >
                  {{ row.id }}
                </a>
              </template>
            </el-table-column>
            <el-table-column label="Tagger" min-width="150">
              <template #default="{ row }">{{ row.taggerName || row.taggerId }}</template>
            </el-table-column>
            <el-table-column label="类型" width="115">
              <template #default="{ row }">
                <el-tag class="portal-status-chip" effect="light">{{ row.taskType }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="状态" min-width="160">
              <template #default="{ row }">
                <el-tag class="portal-status-chip" :type="statusTag(row.status)" effect="light">{{ row.status }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="声明版本" width="105">
              <template #default="{ row }">
                <el-tag class="portal-status-chip" v-if="row.targetVersion" effect="light">{{ row.targetVersion }}</el-tag>
                <span v-else class="empty-hint">—</span>
              </template>
            </el-table-column>
            <el-table-column prop="createdBy" label="创建人" min-width="100">
              <template #default="{ row }">{{ row.createdBy || '-' }}</template>
            </el-table-column>
            <el-table-column label="创建时间" min-width="165">
              <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="90" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="emit('open-detail', row.id)">详情</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty description="暂无作业：可调整筛选条件或新建补扫作业" />
            </template>
          </el-table></template>
          <template #pagination><Pagination
            :total="total"
            v-model:page="query.pageNum"
            v-model:limit="query.pageSize"
            @pagination="load"
          /></template>
        </DataTablePage>
      </el-tab-pane>

      <el-tab-pane label="Gap 对账导入" name="reconcile">
        <el-alert
          type="warning"
          show-icon
          :closable="false"
          class="mb-12px"
          title="候选清单是增量补入指令而非删除指令：逐项按当前配置复核后仅补入无主待处理缺口，调度字段（归属 / 追溯 / 超时重试标记）一律不被对账覆盖。"
          description="支持按 dm_clip 条件批量圈选已标准化 clip，也支持粘贴数仓 T+1 候选清单；清理无主多余行需显式勾选。"
        />
        <ContentWrap
          title="按条件导入"
          description="clip 状态服务端固定 STANDARDIZED；命中 clip 分页并行复核后仅补入无主缺口，并按本次新插入缺口扇出 BACKFILL 补扫作业（已存在缺口不重复扇出），进度在补扫作业列表查看。"
        >
          <el-form label-width="150px" @submit.prevent>
            <div class="gap-import-grid gap-import-grid--compact">
              <el-form-item label="Clip 创建时间">
                <el-date-picker
                  v-model="clipCreateRange"
                  type="datetimerange"
                  :default-time="rangeDefaultTime"
                  value-format="YYYY-MM-DD HH:mm:ss"
                  range-separator="至"
                  start-placeholder="开始时间"
                  end-placeholder="结束时间"
                  style="width: 100%"
                />
              </el-form-item>
              <el-form-item label="Clip 采集时间">
                <el-date-picker
                  v-model="clipCollectRange"
                  type="datetimerange"
                  :default-time="rangeDefaultTime"
                  value-format="YYYY-MM-DD HH:mm:ss"
                  range-separator="至"
                  start-placeholder="开始时间"
                  end-placeholder="结束时间"
                  style="width: 100%"
                />
              </el-form-item>
              <el-form-item label="Clip 编码">
                <el-input
                  v-model="condition.clipNosText"
                  type="textarea"
                  :rows="3"
                  placeholder="多个编码用换行或逗号分隔，自动去重，如：C001, C002"
                />
              </el-form-item>
              <el-form-item label="车辆编码">
                <el-input
                  v-model="condition.vehicleIds"
                  type="textarea"
                  :rows="3"
                  placeholder="多个编码用换行或逗号分隔，自动去重"
                />
              </el-form-item>
            </div>
            <!-- 扇出作业参数暂不开放：隐藏后 condition 值保持 undefined，导入时走系统默认 -->
            <p v-if="false" class="coverage-note">扇出作业参数（可空取系统默认，仅影响本次新建的补扫作业）：</p>
            <div v-if="false" class="gap-import-grid gap-import-grid--3">
              <el-form-item label="单页发起 clip 数">
                <el-input-number
                  v-model="condition.batchSize"
                  :min="1"
                  :max="1000"
                  controls-position="right"
                  placeholder="1~1000，空 = 默认"
                  class="!w-200px"
                />
              </el-form-item>
              <el-form-item label="限速 rateLimit">
                <el-input-number
                  v-model="condition.rateLimit"
                  :min="1"
                  controls-position="right"
                  placeholder="空 = 默认"
                  class="!w-200px"
                />
              </el-form-item>
              <el-form-item label="回调超时（秒）">
                <el-input-number
                  v-model="condition.dispatchTimeoutSec"
                  :min="1"
                  controls-position="right"
                  placeholder="空 = 默认"
                  class="!w-200px"
                />
              </el-form-item>
            </div>
          </el-form>
          <div class="gap-import-actions">
            <el-button :loading="previewing" @click="previewConditionImport">预览命中数</el-button>
            <el-button
              type="primary"
              :loading="importingCondition"
              :disabled="!conditionImportable"
              @click="submitConditionImport"
            >按条件导入</el-button
            >
            <span v-if="conditionPreview" class="empty-hint"
            >命中 {{ conditionPreview?.matchedClipCount ?? 0 }} 个已标准化 clip / 单次上限
              {{ conditionPreview?.maxClips ?? 0 }}</span
            >
            <span v-else class="empty-hint">先预览命中数，未超上限才可导入；修改条件后需重新预览。</span>
          </div>
          <el-alert
            v-if="conditionPreview?.exceeded"
            class="mt-12px"
            type="error"
            show-icon
            :closable="false"
            :title="`命中 ${conditionPreview?.matchedClipCount ?? 0} 个 clip，超出单次上限 ${
              conditionPreview?.maxClips ?? 0
            }，已禁止导入：请收窄时间范围、Clip 编码或车辆编码后重新预览。`"
          />
        </ContentWrap>
        <ContentWrap
          v-if="conditionResult"
          title="条件导入结果"
          :description="
            conditionResult.summary?.snapshotId ? `snapshotId: ${conditionResult.summary.snapshotId}` : ''
          "
        >
          <template #header>
            <el-button link type="primary" @click="openTaskList">前往补扫作业列表</el-button>
          </template>
          <el-alert
            v-if="conditionResult.aborted"
            class="dialog-alert"
            type="warning"
            show-icon
            :closable="false"
            :title="`导入中途终止（${abortReasonText(
              conditionResult.abortReason
            )}）：摘要与扇出结果仅反映已成功处理的部分，已插入的缺口照常扇出。`"
          />
          <GapReconcileSummary v-if="conditionResult.summary" :summary="conditionResult.summary" />
          <p class="coverage-note">扇出结果（每个有新插入缺口的 Tagger / 版本一行）：</p>
          <el-table border :data="conditionResult.jobs || []">
            <el-table-column label="Tagger" min-width="190">
              <template #default="{ row }"
              >{{ row.taggerCode || row.taggerId
              }}{{ row.taggerName ? ` · ${row.taggerName}` : '' }}</template
              >
            </el-table-column>
            <el-table-column label="目标版本" width="110">
              <template #default="{ row }">
                <el-tag v-if="row.targetVersion" class="portal-status-chip" effect="light">{{
                  row.targetVersion
                }}</el-tag>
                <span v-else class="empty-hint">—</span>
              </template>
            </el-table-column>
            <el-table-column label="新插入缺口" width="110">
              <template #default="{ row }">{{ row.newGapCount ?? 0 }}</template>
            </el-table-column>
            <el-table-column label="补扫作业" min-width="140">
              <template #default="{ row }">
                <el-button
                  v-if="row.taskId"
                  link
                  type="primary"
                  @click="emit('open-detail', row.taskId)"
                >#{{ row.taskId }} 详情</el-button>
                <span v-else class="empty-hint">未建作业</span>
              </template>
            </el-table-column>
            <el-table-column label="扇出结果" min-width="220">
              <template #default="{ row }">
                <div class="tag-value-cell">
                  <el-tag
                    class="portal-status-chip"
                    :type="row.skipped ? 'warning' : 'success'"
                    effect="light"
                  >{{ row.skipped ? '已跳过' : '已扇出' }}</el-tag>
                  <span v-if="row.skipped" class="empty-hint">{{
                    skipReasonText(row.skipReason)
                  }}</span>
                </div>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty description="本次没有新插入缺口，未扇出补扫作业" />
            </template>
          </el-table>
        </ContentWrap>
        <ContentWrap title="按候选清单导入">
          <el-form label-width="150px">
            <el-form-item label="快照标识">
              <el-input
                v-model="reconcile.snapshotId"
                placeholder="数仓产出，留痕 / 日志，可空"
                class="max-w-360px"
              />
            </el-form-item>
            <el-form-item label="候选 Clip 编号">
              <el-input
                v-model="reconcile.clipNosText"
                type="textarea"
                :rows="6"
                placeholder="每行一个，自动去重，如：&#10;C001&#10;C002"
                class="max-w-480px"
              />
            </el-form-item>
            <el-form-item>
              <el-checkbox v-model="reconcile.cleanupObsolete"
              >清理无主多余行 cleanupObsolete（仅删除复核后确认不再需要且无主的行，慎选）</el-checkbox
              >
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="reconciling" @click="submitReconcile"
              >导入对账</el-button
              >
            </el-form-item>
          </el-form>
        </ContentWrap>
        <ContentWrap
          v-if="reconcileResult"
          title="导入结果摘要（互斥处理结论）"
          :description="reconcileResult.snapshotId ? `snapshotId: ${reconcileResult.snapshotId}` : ''"
        >
          <GapReconcileSummary :summary="reconcileResult" />
        </ContentWrap>
      </el-tab-pane>
    </el-tabs>

    <AppDialog
      v-model="createVisible"
      title="新建补扫作业（BACKFILL / RETAG / RETRY）"
      width="640px"
      destroy-on-close
      :loading="(submitting)">
      <el-alert
        type="info"
        show-icon
        :closable="false"
        class="dialog-alert"
        title="声明版本不由前端指定：后端取创建时点当前 ACTIVE 并冻结分母；创建后由调度器推进发起，接口内不同步执行。"
      />
      <el-form ref="createFormRef" :model="form" :rules="rules" label-width="150px">
        <el-form-item label="目标 Tagger" prop="taggerId">
          <el-select v-model="form.taggerId" filterable placeholder="请选择" style="width: 100%">
            <el-option
              v-for="item in taggers"
              :key="item.id"
              :value="item.id"
              :label="`${item.taggerCode} · ${item.taggerName || ''}${
                item.versionNo ? `（${item.versionNo}）` : '（无 ACTIVE 版本，禁建）'
              }`"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="作业类型" prop="taskType">
          <el-select v-model="form.taskType" style="width: 100%">
            <el-option label="BACKFILL（存量补扫）" value="BACKFILL" />
            <el-option label="RETAG（指定版本重跑）" value="RETAG" />
            <el-option label="RETRY（超时项全局重试）" value="RETRY" />
          </el-select>
        </el-form-item>
        <el-form-item label="触发模式">
          <el-select v-model="form.triggerMode" style="width: 100%">
            <el-option label="MANUAL" value="MANUAL" />
            <el-option label="SCHEDULED" value="SCHEDULED" />
            <el-option label="EVENT" value="EVENT" />
          </el-select>
        </el-form-item>
        <el-form-item label="单页发起 clip 数">
          <el-input-number
            v-model="form.batchSize"
            :min="1"
            controls-position="right"
            placeholder="空 = 系统默认"
            class="!w-200px"
          />
        </el-form-item>
        <el-form-item label="限速 rateLimit">
          <el-input-number
            v-model="form.rateLimit"
            :min="1"
            controls-position="right"
            placeholder="空 = 默认"
            class="!w-200px"
          />
        </el-form-item>
        <el-form-item label="回调超时（秒）">
          <el-input-number
            v-model="form.dispatchTimeoutSec"
            :min="1"
            controls-position="right"
            placeholder="空 = 系统默认"
            class="!w-200px"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="(submitting)" @click="createVisible = false">取消</el-button>
        <el-button :disabled="(submitting)" type="primary" :loading="submitting" @click="submitCreate">创建</el-button>
      </template>
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import { onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import {
  createBackfillTask,
  getBackfillTaskPage,
  getTaggerPage,
  importGapReconcile,
  importGapReconcileByCondition,
  previewGapReconcileByCondition,
  type TaggerBackfillTaskVO,
  type TaggerGapConditionImportRespVO,
  type TaggerGapImportDispatchParamsVO,
  type TaggerGapImportFilterReqVO,
  type TaggerGapImportPreviewRespVO,
  type TaggerGapReconcileRespVO,
  type TaggerVO
} from '@/api/data/tagger'
import GapReconcileSummary from './GapReconcileSummary.vue'

const emit = defineEmits<{ 'open-detail': [id: number] }>()
const route = useRoute()
const router = useRouter()
const detailHref = (id: number) =>
  router.resolve({ path: route.path, query: { view: 'detail', id } }).href

const taskStatuses = [
  'CREATED',
  'READY',
  'RUNNING',
  'PAUSED',
  'COMPLETED',
  'COMPLETED_WITH_ERRORS',
  'CLOSED'
]
const taskTypes = ['BACKFILL', 'RETAG', 'RETRY']

const rows = ref<TaggerBackfillTaskVO[]>([])
const taggers = ref<TaggerVO[]>([])
const total = ref(0)
const loading = ref(false)
const activeTab = ref('list')
const taskIdInput = ref('')
const query = reactive({
  status: '',
  taggerId: undefined as number | undefined,
  targetVersion: '',
  taskType: '',
  pageNum: 1,
  pageSize: 20
})

const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

// 筛选下拉与新建弹窗需要 Tagger 选项：首次交互按需拉取，页面加载不再请求
let taggersLoaded = false
const ensureTaggers = async () => {
  if (taggersLoaded) return
  taggersLoaded = true
  try {
    const data = await getTaggerPage({ pageNum: 1, pageSize: 100 })
    taggers.value = data.rows
  } catch {
    taggersLoaded = false
  }
}
const statusTag = (value?: string) =>
  value === 'RUNNING'
    ? 'primary'
    : value === 'PAUSED' || value === 'COMPLETED_WITH_ERRORS'
      ? 'warning'
      : value === 'COMPLETED'
        ? 'success'
        : 'info'

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(query, { onRestore: () => { void load() } })

const load = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await getBackfillTaskPage({ ...query })
    rows.value = data.rows
    total.value = data.total
  } finally {
    loading.value = false
  }
}
const search = () => {
  query.pageNum = 1
  load()
}
const reset = () => {
  resetTableState()
  Object.assign(query, {
    status: '',
    taggerId: undefined,
    targetVersion: '',
    taskType: '',
    pageNum: 1
  })
  load()
}
const openById = () => {
  const id = Number.parseInt(taskIdInput.value, 10)
  if (!id) {
    ElMessage.warning('请输入数字任务 ID')
    return
  }
  emit('open-detail', id)
}

const createVisible = ref(false)
const submitting = ref(false)
const createFormRef = ref<FormInstance>()
const newForm = () => ({
  taggerId: undefined as number | undefined,
  taskType: 'BACKFILL',
  triggerMode: 'MANUAL',
  batchSize: undefined as number | undefined,
  rateLimit: undefined as number | undefined,
  dispatchTimeoutSec: undefined as number | undefined
})
const form = reactive(newForm())
const rules: FormRules = {
  taggerId: [{ required: true, message: '请选择目标 Tagger', trigger: 'change' }],
  taskType: [{ required: true, message: '请选择作业类型', trigger: 'change' }]
}
const openCreate = () => {
  ensureTaggers()
  Object.assign(form, newForm())
  createVisible.value = true
}
const submitCreate = async () => {
  if (!(await createFormRef.value?.validate().catch(() => false))) return
  submitting.value = true
  try {
    const id = await createBackfillTask({
      taggerId: form.taggerId!,
      taskType: form.taskType,
      triggerMode: form.triggerMode,
      batchSize: form.batchSize,
      rateLimit: form.rateLimit,
      dispatchTimeoutSec: form.dispatchTimeoutSec
    })
    ElMessage.success(`补扫作业已创建 #${id}（声明版本取创建时点当前 ACTIVE 冻结）`)
    createVisible.value = false
    if (id) emit('open-detail', id)
    else await load()
  } finally {
    submitting.value = false
  }
}

const reconcile = reactive({ snapshotId: '', clipNosText: '', cleanupObsolete: false })
const reconciling = ref(false)
const reconcileResult = ref<TaggerGapReconcileRespVO>()
const submitReconcile = async () => {
  const clipNos = [
    ...new Set(
      reconcile.clipNosText
        .split(/\n+/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ]
  if (!clipNos.length) {
    ElMessage.warning('请输入至少一个候选 clipNo（每行一个）')
    return
  }
  reconciling.value = true
  try {
    reconcileResult.value = await importGapReconcile({
      snapshotId: reconcile.snapshotId.trim() || undefined,
      clipNos,
      cleanupObsolete: reconcile.cleanupObsolete
    })
    ElMessage.success(`对账导入完成：共 ${reconcileResult.value.totalCandidates ?? 0} 条候选`)
  } finally {
    reconciling.value = false
  }
}

// 条件导入：按 dm_clip 条件圈选已标准化 clip，对账补入缺口后按新插入缺口扇出补扫作业
// 日期选择器只取时分秒，用显式构造避免非标准字符串在不同引擎下解析失败
const rangeDefaultTime: [Date, Date] = [
  new Date(2000, 0, 1, 0, 0, 0),
  new Date(2000, 0, 1, 23, 59, 59)
]
const clipCreateRange = ref<[string, string] | null>(null)
const clipCollectRange = ref<[string, string] | null>(null)
const condition = reactive({
  clipNosText: '',
  vehicleIds: '',
  batchSize: undefined as number | undefined,
  rateLimit: undefined as number | undefined,
  dispatchTimeoutSec: undefined as number | undefined
})

// 批量编码按换行 / 逗号 / 空白切分去重，与服务端 trim、去空、去重口径一致
const splitTokens = (value: string) => [
  ...new Set(
    value
      .split(/[\s,，]+/)
      .map((item) => item.trim())
      .filter(Boolean)
  )
]

const toTimeRange = (range: [string, string] | null) =>
  range?.[0] && range?.[1] ? { start: range[0], end: range[1] } : undefined

const buildConditionFilter = (): TaggerGapImportFilterReqVO => {
  const createTime = toTimeRange(clipCreateRange.value)
  const collectTime = toTimeRange(clipCollectRange.value)
  const clipNos = splitTokens(condition.clipNosText)
  const vehicleIds = splitTokens(condition.vehicleIds)
  return {
    createTime,
    collectTime,
    clipNos: clipNos.length ? clipNos : undefined,
    vehicleIds: vehicleIds.length ? vehicleIds : undefined,
    filterPresent: Boolean(createTime || collectTime || clipNos.length || vehicleIds.length),
    timeRangeValid: [createTime, collectTime].every(
      (item) => !item || (item.start ?? '') <= (item.end ?? '')
    )
  }
}

const previewing = ref(false)
const conditionPreview = ref<TaggerGapImportPreviewRespVO>()
// 预览是导入闸门：未预览或超限一律禁止导入
const conditionImportable = computed(
  () => Boolean(conditionPreview.value) && !conditionPreview.value?.exceeded
)

// 条件变更后旧预览失效，必须重新预览
watch(
  () => [clipCreateRange.value, clipCollectRange.value, condition.clipNosText, condition.vehicleIds],
  () => {
    conditionPreview.value = undefined
  }
)

const requireConditionFilter = () => {
  const filter = buildConditionFilter()
  if (!filter.filterPresent) {
    ElMessage.warning('请至少填写一个筛选条件：Clip 创建/采集时间、Clip 编码或车辆编码')
    return null
  }
  return filter
}

const previewConditionImport = async () => {
  const filter = requireConditionFilter()
  if (!filter) return
  previewing.value = true
  conditionPreview.value = undefined
  try {
    conditionPreview.value = await previewGapReconcileByCondition(filter)
    if (conditionPreview.value.exceeded) {
      ElMessage.warning(
        `命中 ${conditionPreview.value.matchedClipCount ?? 0} 个 clip，超出单次上限 ${
          conditionPreview.value.maxClips ?? 0
        }，请收窄筛选条件`
      )
    }
  } finally {
    previewing.value = false
  }
}

const importingCondition = ref(false)
const conditionResult = ref<TaggerGapConditionImportRespVO>()

const abortReasonText = (reason?: string) =>
  reason === 'QUERY_FAILED' ? '分页查询异常' : reason || '原因未返回'

const skipReasonText = (reason?: string) =>
  reason === 'VERSION_DRIFT'
    ? '导入后版本已切换'
    : reason === 'TAGGER_UNAVAILABLE'
      ? '未上线 / 未绑流水线 / 无 ACTIVE 版本'
      : reason === 'CREATE_FAILED'
        ? '作业创建异常'
        : reason || '未建作业'

const submitConditionImport = async () => {
  const filter = requireConditionFilter()
  if (!filter) return
  if (!conditionPreview.value) {
    ElMessage.warning('请先预览命中数，确认未超出单次上限后再导入')
    return
  }
  if (conditionPreview.value.exceeded) {
    ElMessage.warning(
      `命中 ${conditionPreview.value.matchedClipCount ?? 0} 个 clip 超出单次上限 ${
        conditionPreview.value.maxClips ?? 0
      }，请收窄筛选条件后重新预览`
    )
    return
  }
  try {
    await ElMessageBox.confirm(
      `将按当前条件对账补入缺口，覆盖命中的 ${
        conditionPreview.value.matchedClipCount ?? 0
      } 个已标准化 clip；仅为本次新插入缺口扇出 BACKFILL 补扫作业（已存在缺口不重复扇出），进度到补扫作业列表查看。`,
      '按条件导入',
      { type: 'warning', confirmButtonText: '开始导入', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  const dispatchParams: TaggerGapImportDispatchParamsVO = {
    batchSize: condition.batchSize ?? undefined,
    rateLimit: condition.rateLimit ?? undefined,
    dispatchTimeoutSec: condition.dispatchTimeoutSec ?? undefined
  }
  importingCondition.value = true
  try {
    conditionResult.value = await importGapReconcileByCondition({
      filter,
      dispatchParams: Object.values(dispatchParams).some((item) => item !== undefined)
        ? dispatchParams
        : undefined
    })
    // 缺口已写入，旧预览不再代表当前数据
    conditionPreview.value = undefined
    const summary = conditionResult.value.summary
    if (conditionResult.value.aborted) {
      ElMessage.warning(
        `条件导入中途终止（${abortReasonText(
          conditionResult.value.abortReason
        )}）：已插入缺口照常扇出，请核对结果摘要`
      )
    } else {
      ElMessage.success(
        `条件导入完成：新增缺口 ${summary?.insertedNew ?? 0} 个、新版本行 ${
          summary?.newVersionRow ?? 0
        } 个，扇出 ${conditionResult.value.jobs?.length ?? 0} 个补扫作业`
      )
    }
    // 扇出会新建补扫作业，静默刷新作业列表便于切换后直接跟进进度
    await load()
  } finally {
    importingCondition.value = false
  }
}

const openTaskList = () => {
  activeTab.value = 'list'
  load()
}

onMounted(() => {
  load()
})
</script>
