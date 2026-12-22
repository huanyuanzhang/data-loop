import { computed, ref } from 'vue'
import { formatDateTime } from '../formatters'
import * as SyncApi from '@/api/data/dataset/sync'
import { getDatasetVersions } from '@/api/data/dataset'
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import type {
  DatasetSyncReplicaVersionRowRespVO,
  DatasetSyncTaskClipRespVO,
  DatasetSyncTaskRespVO,
  DatasetSyncTarget
} from '@/api/data/dataset/sync'

export const useDatasetSync = (datasetId: () => number | undefined) => {
  const message = useMessage()

  /** 当前可见子页签：只刷新可见页签的数据，避免互相触发无谓请求 */
  let currentTab: 'replica' | 'task' = 'task'

  // ---------- 副本矩阵 ----------
  const matrixRows = ref<DatasetSyncReplicaVersionRowRespVO[]>([])
  const matrixLoading = ref(false)

  const fetchMatrix = async () => {
    const id = datasetId()
    if (!id) return
    matrixLoading.value = true
    try {
      const resp = await SyncApi.getSyncReplicaMatrix(id)
      matrixRows.value = resp?.versions || []
    } catch {
      matrixRows.value = []
    } finally {
      matrixLoading.value = false
    }
  }

  // ---------- 版本选项（创建同步任务用，内存只保留已发布版本） ----------
  const syncVersions = ref<DatasetVersionRespVO[]>([])

  const fetchSyncVersions = async () => {
    const id = datasetId()
    if (!id) return
    try {
      const list = await getDatasetVersions(id)
      syncVersions.value = (list || []).filter((v) => v.status === 'RELEASED')
    } catch {
      syncVersions.value = []
    }
  }

  // ---------- 同步任务列表 ----------
  const tasks = ref<DatasetSyncTaskRespVO[]>([])
  const tasksLoading = ref(false)
  const tasksTotal = ref(0)
  const taskPageNo = ref(1)
  const taskPageSize = ref(10)
  const taskStatusFilter = ref<string>('')

  const fetchTasks = async () => {
    const id = datasetId()
    if (!id) return
    tasksLoading.value = true
    try {
      const resp = await SyncApi.getSyncTaskPage({
        pageNo: taskPageNo.value,
        pageSize: taskPageSize.value,
        datasetId: id,
        status: taskStatusFilter.value || undefined
      })
      tasks.value = resp?.list || []
      tasksTotal.value = resp?.total || 0
    } catch {
      tasks.value = []
      tasksTotal.value = 0
    } finally {
      tasksLoading.value = false
    }
  }

  const onTaskPageChange = (pageNo: number) => {
    taskPageNo.value = pageNo
    fetchTasks()
  }
  const onTaskPageSizeChange = (size: number) => {
    taskPageSize.value = size
    taskPageNo.value = 1
    fetchTasks()
  }
  const onTaskStatusFilterChange = () => {
    taskPageNo.value = 1
    fetchTasks()
  }

  /** 手动刷新「数据同步」页签：任务列表 + 已发布版本选项（保持在当前页，不重置分页） */
  const refreshTaskTab = async () => {
    await Promise.all([fetchSyncVersions(), fetchTasks()])
  }

  /** 版本号映射（任务列表 / 抽屉展示版本用）；矩阵与已发布版本列表互补 */
  const versionNoMap = computed(() => {
    const map = new Map<number, string>()
    matrixRows.value.forEach((row) => map.set(row.versionId, row.versionNo))
    syncVersions.value.forEach((v) => map.set(v.id, v.versionNo))
    return map
  })
  const versionNoOf = (versionId: number): string =>
    versionNoMap.value.get(versionId) || `#${versionId}`

  // ---------- 创建同步任务弹窗 ----------
  const createVisible = ref(false)
  const createSubmitting = ref(false)
  const createVersionId = ref<number>()
  const createTarget = ref<DatasetSyncTarget | undefined>()

  /** 可选版本：仅已发布（内存已过滤） */
  const creatableVersions = computed(() => syncVersions.value)

  const openCreate = async (versionId?: number, target?: DatasetSyncTarget) => {
    // 版本状态随时可能变化（如新发布），每次打开都重新拉取已发布版本列表并匹配填充
    await fetchSyncVersions()
    if (!creatableVersions.value.length) {
      message.warning('暂无已发布版本，请先发布数据集版本')
      return
    }
    const matched = creatableVersions.value.some((v) => v.id === versionId)
    createVersionId.value = matched ? versionId : creatableVersions.value[0]?.id
    createTarget.value = target ?? SyncApi.getSyncTargetOptions()[0]?.value
    createVisible.value = true
  }

  const closeCreate = () => {
    createVisible.value = false
  }

  const submitCreate = async () => {
    const id = datasetId()
    if (!id || !createVersionId.value || !createTarget.value) {
      message.warning('请选择版本与同步目标')
      return false
    }
    createSubmitting.value = true
    try {
      const resp = await SyncApi.createSyncTask({
        versionId: createVersionId.value,
        targetRegion: createTarget.value
      })
      message.success(
        resp?.existed
          ? `该版本已有同步任务 ${resp.taskNo}，已为你打开任务进度`
          : `同步任务 ${resp.taskNo} 创建成功`
      )
      createVisible.value = false
      await (currentTab === 'replica' ? fetchMatrix() : fetchTasks())
      if (resp?.taskId) openTask(resp.taskId)
      return true
    } catch (e) {
      // 创建被拒（副本已可用 / 已有终态任务）：刷新当前页签数据，引导用户到任务列表查看
      await (currentTab === 'replica' ? fetchMatrix() : fetchTasks())
      const msg = (e as Error)?.message || ''
      if (msg.includes('无需重复同步')) {
        message.warning('该版本该目标已同步完成')
      } else if (msg.includes('请使用重试') || msg.includes('已有同步任务')) {
        message.warning('该版本该目标已有同步任务，请在任务列表查看')
      }
      return false
    } finally {
      createSubmitting.value = false
    }
  }

  // ---------- 任务进度抽屉 ----------
  const drawerVisible = ref(false)
  const drawerLoading = ref(false)
  const drawerTask = ref<DatasetSyncTaskRespVO>()
  const clips = ref<DatasetSyncTaskClipRespVO[]>([])
  const clipsLoading = ref(false)
  const clipsTotal = ref(0)
  const clipPageNo = ref(1)
  const clipPageSize = ref(10)
  const clipStatusFilter = ref<string>('')

  const openTask = async (taskId: number) => {
    drawerVisible.value = true
    drawerLoading.value = true
    try {
      drawerTask.value = await SyncApi.getSyncTask(taskId)
    } catch {
      drawerVisible.value = false
      return
    } finally {
      drawerLoading.value = false
    }
    clipStatusFilter.value = ''
    clipPageNo.value = 1
    clips.value = []
    await loadClips()
  }

  const reloadTask = async () => {
    if (!drawerTask.value) return
    try {
      drawerTask.value = await SyncApi.getSyncTask(drawerTask.value.id)
    } catch {
      /* 轮询失败静默，下一轮再试 */
    }
  }

  /** 拉取当前页明细（页码分页） */
  const loadClips = async () => {
    if (!drawerTask.value) return
    clipsLoading.value = true
    try {
      const resp = await SyncApi.getSyncTaskClips(drawerTask.value.id, {
        status: clipStatusFilter.value || undefined,
        pageNo: clipPageNo.value,
        pageSize: clipPageSize.value
      })
      clips.value = resp?.list || []
      clipsTotal.value = resp?.total || 0
    } catch {
      clips.value = []
      clipsTotal.value = 0
    } finally {
      clipsLoading.value = false
    }
  }

  const onClipFilterChange = () => {
    clipPageNo.value = 1
    loadClips()
  }
  const onClipPageChange = (pageNo: number) => {
    clipPageNo.value = pageNo
    loadClips()
  }
  const onClipPageSizeChange = (size: number) => {
    clipPageSize.value = size
    clipPageNo.value = 1
    loadClips()
  }

  /** 抽屉手动刷新：任务概要 + 当前页明细（活动态由轮询自动刷新，此按钮用于终态或即时查看） */
  const refreshDrawer = async () => {
    if (!drawerTask.value) return
    drawerLoading.value = true
    try {
      await Promise.all([reloadTask(), loadClips()])
    } finally {
      drawerLoading.value = false
    }
  }

  /**
   * 重试（抽屉不传 id 时对当前抽屉任务；列表传入任务 id）：重置失败与未同步的 Clip 并重新提交流水线
   */
  const retryTask = async (taskId?: number) => {
    const target = taskId ?? drawerTask.value?.id
    if (!target) return
    try {
      await message.confirm('将重置失败与未同步的 Clip 并重新提交流水线，确认重试？')
    } catch {
      return
    }
    try {
      await SyncApi.retrySyncTask(target)
      message.success('已重新提交流水线')
      await Promise.all([reloadTask(), loadClips(), currentTab === 'replica' ? fetchMatrix() : fetchTasks()])
    } catch {
      /* 错误由请求拦截器提示 */
    }
  }

  /** 取消（抽屉不传时对当前抽屉任务；列表传入任务行，用于展示剩余同步中数量） */
  const cancelTask = async (task?: DatasetSyncTaskRespVO) => {
    const target = task ?? drawerTask.value
    if (!target) return
    const remain = target.pendingCount ?? 0
    try {
      await message.confirm(
        `是否确认取消同步？剩余 ${remain} 个 Clip 同步中，成功记录将保留。`
      )
    } catch {
      return
    }
    try {
      await SyncApi.cancelSyncTask(target.id)
      message.success('已取消同步')
      await Promise.all([reloadTask(), loadClips(), currentTab === 'replica' ? fetchMatrix() : fetchTasks()])
    } catch {
      /* 错误由请求拦截器提示 */
    }
  }

  const drawerTaskActive = computed(() => SyncApi.isSyncTaskActive(drawerTask.value?.status))

  const timeText = (value?: string | null) => formatDateTime(value)

  /** tab 激活：只拉取当前页签所需数据（版本选项走 dataset/versions，不再依赖副本矩阵） */
  const activate = (tab: 'replica' | 'task') => {
    currentTab = tab
    if (tab === 'replica') {
      fetchMatrix()
    } else {
      fetchSyncVersions()
      fetchTasks()
    }
  }

  return {
    // 矩阵
    matrixRows,
    matrixLoading,
    fetchMatrix,
    // 任务列表
    tasks,
    tasksLoading,
    tasksTotal,
    taskPageNo,
    taskPageSize,
    taskStatusFilter,
    fetchTasks,
    refreshTaskTab,
    onTaskPageChange,
    onTaskPageSizeChange,
    onTaskStatusFilterChange,
    versionNoOf,
    timeText,
    // 创建弹窗
    createVisible,
    createSubmitting,
    createVersionId,
    createTarget,
    creatableVersions,
    openCreate,
    closeCreate,
    submitCreate,
    // 抽屉
    drawerVisible,
    drawerLoading,
    drawerTask,
    clips,
    clipsLoading,
    clipsTotal,
    clipPageNo,
    clipPageSize,
    clipStatusFilter,
    drawerTaskActive,
    openTask,
    onClipFilterChange,
    onClipPageChange,
    onClipPageSizeChange,
    refreshDrawer,
    retryTask,
    cancelTask,
    // 生命周期
    activate
  }
}

export type DatasetSyncStore = ReturnType<typeof useDatasetSync>
