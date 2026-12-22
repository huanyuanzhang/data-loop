<template>
  <div class="dataset-page">
    <!-- 列表视图 -->
    <DatasetListView v-if="isListView" />

    <!-- 新建视图 -->
    <DatasetCreateView
      v-else-if="isCreateView"
      :current-step="create.currentStep.value"
      :source="create.source.value"
      :submitting="create.submitting.value"
      :form="create.form"
      :basic-error="create.basicError.value"
      :dataset-no="create.datasetNo.value"
      :dataset-no-loading="create.datasetNoLoading.value"
      :creator="create.creator.value"
      :clips="create.clips.value"
      :valid-clips="create.validClips.value"
      :invalid-clips="create.invalidClips.value"
      :manual-clip-no-text="create.manualClipNoText.value"
      :clip-no-text="create.clipNoText.value"
      :is-clip-valid="create.isClipValid"
      :usage-options="create.usageOptions"
      :is-usage-locked="create.isUsageLocked.value"
      :data-type-options="create.dataTypeOptions"
      :mining-task-options="mining.tasks.value"
      :mining-loading="mining.loading.value"
      :mining-task-id="create.miningTaskId.value"
      :mining-hit-count="create.miningHitCount.value"
      :mining-error="create.miningError.value"
      :is-preset-locked="!!create.isPresetLocked.value"
      :preset-detail="create.presetDetail.value"
      :overview="create.overview.value"
      :overview-loading="create.overviewLoading.value"
      :overview-error="create.overviewError.value"
      :page-clips="create.pageClips.value"
      :page-no="create.pageNo.value"
      :page-size="create.pageSize.value"
      :page-total="create.pageTotal.value"
      :page-loading="create.pageLoading.value"
      @cancel="cancelCreate"
      @prev="create.prev"
      @next="handleNext"
      @back-to-search="backToSearch"
      @select-source="(s) => create.selectSource(s)"
      @select-mining-task="(id, no, count) => create.selectMiningTask(id, no, count)"
      @update:manual-clip-no-text="(text) => create.setManualClipNoText(text)"
      @mining-blur="create.markMiningTaskError"
      @clear-basic-error="create.clearBasicError"
      @update:form="(f) => create.updateForm(f)"
      @preview-no="create.previewDatasetNo"
      @page-no-change="(p) => create.fetchPage(p)"
      @page-size-change="(s) => create.fetchPage(1, s)"
    />

    <!-- 详情视图 -->
    <DatasetDetailView
      v-else
      :loading="detail.loading.value"
      :detail="detail.detail.value"
      :statistics="detail.statistics.value"
      :versions="detail.versions.value"
      :versions-loading="detail.versionsLoading.value"
      :syncing="detail.syncing.value"
      :version-creating="detail.versionCreating.value"
      :mining-increment="detail.miningIncrement.value"
      v-model:active-tab="detail.activeTab.value"
      :on-change-status="detail.changeVersionStatus"
      :on-update-description="detail.updateVersionDescription"
      :change-dataset-status-handler="changeDatasetStatus"
      @back="backToList"
      @sync="detail.syncMining"
      @create-version="detail.createVersion"
      @delete="deleteFromDetail"
      @clips-removed="detail.refreshVersionItems"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 数据集管理路由壳
 *
 * 根据 route.query.view 派发：
 *   - 无 view            → 列表
 *   - view=create        → 新建（3 步表单）
 *   - view=detail&id=xx  → 详情（含 overview / versions tabs）
 *
 * 业务逻辑全部下沉到 composables 与 components，本文件只做：
 *   1. 路由解析与跳转
 *   2. 视图组件组合
 *   3. 路由 query 变化时同步加载数据
 */
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { microApps } from '@/micro-apps'
import { useDatasetCreate } from './composables/useDatasetCreate'
import { useDatasetDetail } from './composables/useDatasetDetail'
import { useMiningTaskList } from './composables/useMiningTaskList'
import { clearManualDatasetDraft } from './draft-transfer'
import DatasetListView from './components/DatasetListView.vue'
import DatasetCreateView from './components/DatasetCreateView.vue'
import DatasetDetailView from './components/DatasetDetailView.vue'

defineOptions({ name: 'DataDatasetManagement' })

const router = useRouter()
const route = useRoute()

/** 仅允许返回到已注册子应用的挂载路径（basePath），防止开放重定向 */
const MICRO_BASE_PATHS = Object.values(microApps)
  .map((a) => a.basePath || a.path)
  .filter((p): p is string => !!p && p !== '/')

/** 取消 / 创建完成后：子应用跳入时带 returnPath 则回来源，否则回列表（与原行为一致） */
const resolveReturnTarget = () => {
  const p = typeof route.query.returnPath === 'string' ? route.query.returnPath : ''
  const allowed = MICRO_BASE_PATHS.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))
  return allowed ? p : '/dataset'
}

const isListView = computed(() => !route.query.view)
const isCreateView = computed(() => route.query.view === 'create')

const create = useDatasetCreate()
const detail = useDatasetDetail()
const mining = useMiningTaskList()

// 详情返回：子应用跳入时带 returnPath 则回来源，否则回列表（与原行为一致）
const backToList = () => router.push(resolveReturnTarget())

// 详情删除数据集：成功后回列表（已删数据集详情不可再访问）
const deleteFromDetail = async () => {
  const removed = await detail.remove()
  if (removed) backToList()
}
const backToSearch = () => router.push('/data-mining/search')
const cancelCreate = () => {
  // 用户主动取消：清理 preset 与圈选草稿，避免下次进入 create 页时又被带入
  create.clearPreset()
  clearManualDatasetDraft()
  router.push(resolveReturnTarget())
}

/** 新建视图的下一步/提交：成功后跳回列表 */
const handleNext = async () => {
  const wasOnLastStep = create.currentStep.value === 4
  const ok = await create.next()
  if (ok && wasOnLastStep) {
    // 提交成功：清理 preset 与圈选草稿（任务已完成，无须再携带）
    create.clearPreset()
    clearManualDatasetDraft()
    // 只有在 step 4 提交成功才跳转；中间步推进不要跳。
    router.replace(resolveReturnTarget())
  }
}

/** 数据集状态严格按 ACTIVE → LOCKED → ARCHIVED 单向逐级流转。 */
const changeDatasetStatus = async (nextStatus: string) => {
  if (nextStatus === 'LOCKED') return detail.freeze(true)
  if (nextStatus === 'ARCHIVED') return detail.archive(true)
  return false
}

/**
 * 路由 query 变化时同步加载数据
 *  - 进入列表 → 列表 composable 内部 onMounted/路由监听自动拉
 *  - 进入新建 → 重置草稿 + 拉挖掘任务
 *  - 进入详情 → 根据 id 拉详情 + 版本
 */
const syncRouteView = async () => {
  // 本页被 keep-alive 缓存，watch 对任意路由的 query 变化都会触发（如跳转挖掘任务详情
  // /data-mining/task?view=detail&id=x），若不按 path 过滤会用任务 id 误调数据集详情接口
  if (route.path !== '/dataset') return
  if (isCreateView.value) {
    create.enter()
    mining.fetchTasks()
  } else if (!isListView.value) {
    await detail.loadByRoute()
  }
}

watch(() => [route.query.view, route.query.id], syncRouteView, { immediate: true })
</script>

<style scoped>
.dataset-page {
  min-width: 0;
}
</style>
