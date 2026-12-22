/**
 * 数据集详情（overview + versions）的状态与操作
 *
 * 职责：根据 route.query.id 拉详情/版本/统计，提供同步/新建版本/归档三个操作
 * 不涉及：UI 渲染、路由跳转（由调用方决定）
 */
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import * as DatasetApi from '@/api/data/dataset'
import type {
  DatasetRespVO,
  DatasetStatisticsRespVO,
  DatasetVersionRespVO
} from '@/api/data/dataset'
import { VERSION_STATUS_NEXT, VERSION_STATUS_TEXT } from '../constants'

export const useDatasetDetail = () => {
  const message = useMessage()
  const route = useRoute()

  const loading = ref(false)
  const detail = ref<DatasetRespVO>()
  /** 概览 tab KPI 统计（Clip 数 / 总帧数 / 总时长）。失败时为 undefined，UI 显示 — */
  const statistics = ref<DatasetStatisticsRespVO>()
  const versionsLoading = ref(false)
  const versions = ref<DatasetVersionRespVO[]>([])
  const activeTab = ref<'overview' | 'versions' | 'replica' | 'task'>('versions')
  const syncing = ref(false)
  const versionCreating = ref(false)
  const archiving = ref(false)
  /** 最新挖掘轮次增量命中数（>0 时「同步挖掘增量」按钮显示角标并可用） */
  const miningIncrement = ref(0)
  /** 冻结数据集（ACTIVE → LOCKED）进行中 */
  const freezing = ref(false)

  const datasetId = computed(() => Number(route.query.id))

  const hasValidId = computed(() => Number.isFinite(datasetId.value) && datasetId.value > 0)

  const fetchVersions = async (id: number, opts?: { silent?: boolean }) => {
    // silent：原地静默刷新（如新建版本后），不显示 loading 遮罩，避免页面闪烁
    if (!opts?.silent) versionsLoading.value = true
    try {
      versions.value = await DatasetApi.getDatasetVersions(id)
    } catch {
      // 版本列表拉取失败：清空列表，错误提示由请求层统一弹出
      versions.value = []
    } finally {
      if (!opts?.silent) versionsLoading.value = false
    }
  }

  /**
   * 拉取概览 KPI 统计。失败时清空 statistics，UI 显示 — 占位。
   * 约定：不弹顶部错误（按用户决定）。
   */
  const fetchStatistics = async (id: number) => {
    try {
      statistics.value = await DatasetApi.getDatasetStatistics(id)
    } catch {
      // 失败时清空 statistics，UI 显示 — 占位
      statistics.value = undefined
    }
  }

  /** 拉取最新挖掘轮次增量数；仅挖掘来源(MINING)才请求该接口，失败或返回空视为无可同步增量 */
  const fetchMiningLatestRound = async (id: number) => {
    if (detail.value?.sourceType !== 'MINING') {
      miningIncrement.value = 0
      return
    }
    try {
      const resp = await DatasetApi.getDatasetMiningLatestRound(id)
      miningIncrement.value = resp?.roundIncrementCount ?? 0
    } catch {
      miningIncrement.value = 0
    }
  }

  const fetchDetail = async (id: number, opts?: { resetTab?: boolean }) => {
    loading.value = true
    try {
      try {
        detail.value = await DatasetApi.getDataset(id)
      } catch {
        // 数据集不存在/接口失败：清空详情，错误提示由请求层统一弹出，不再注入 mock
        detail.value = undefined
      }
      // 默认进入「数据版本」；原地刷新（新建版本 / 同步）时保持当前 tab，避免 v-show 来回跳动
      if (opts?.resetTab !== false) {
        activeTab.value = 'versions'
      }
      await Promise.all([fetchVersions(id), fetchStatistics(id), fetchMiningLatestRound(id)])
    } finally {
      loading.value = false
    }
  }

  /** 根据当前 route.query.id 拉详情；id 无效时返回 false */
  const loadByRoute = async (): Promise<boolean> => {
    if (!hasValidId.value) {
      message.warning('缺少有效的数据集 ID')
      return false
    }
    await fetchDetail(datasetId.value)
    return true
  }

  const syncMining = async () => {
    if (!detail.value) return
    syncing.value = true
    try {
      const versionId = await DatasetApi.syncMiningDataset({ datasetId: detail.value.id })
      message.success(`同步成功，已创建新版本（ID：${versionId}）`)
      await fetchDetail(detail.value.id, { resetTab: false })
    } finally {
      syncing.value = false
    }
  }

  const createVersion = async () => {
    if (!detail.value) return
    versionCreating.value = true
    try {
      const versionId = await DatasetApi.createDatasetVersion({ datasetId: detail.value.id })
      message.success(`版本创建成功（ID：${versionId}）`)
      if (activeTab.value === 'versions') {
        // 已在版本 tab：静默刷新（多出一行），不显示 loading，避免页面闪烁
        await fetchVersions(detail.value.id, { silent: true })
      } else {
        // 切 tab 会触发下方 watch 重新拉取版本列表
        activeTab.value = 'versions'
      }
    } finally {
      versionCreating.value = false
    }
  }

  /** Clip 移出版本后，静默刷新版本数量与概览统计。 */
  const refreshVersionItems = async () => {
    if (!detail.value) return
    await Promise.all([
      fetchVersions(detail.value.id, { silent: true }),
      fetchStatistics(detail.value.id)
    ])
  }

  /**
   * 变更版本状态。
   * 单向流转：BUILDING → RELEASED → DEPRECATED，仅允许切到下一状态。
   * - BUILDING → RELEASED：调用 release 接口（body 传 versionId）。
   * - RELEASED → DEPRECATED：调用 deprecate 接口（query 传 versionId）。
   * 成功后统一重新拉取版本列表。
   */
  const changeVersionStatus = async (
    versionId: number,
    nextStatus?: string,
    useType?: string
  ): Promise<boolean> => {
    const target = versions.value.find((v) => v.id === versionId)
    if (!target) {
      message.warning('未找到该版本')
      return false
    }
    const allowed = VERSION_STATUS_NEXT[target.status]
    if (nextStatus && (!allowed || allowed !== nextStatus)) {
      message.warning(`状态流转非法：${target.status} 不可直接变更为 ${nextStatus}`)
      return false
    }

    const isSimulation = (detail.value?.usageType || '').toUpperCase() === 'SIMULATION'
    const useTypeChanged = isSimulation && useType !== (target.useType || '')
    if (!nextStatus && !useTypeChanged) {
      message.warning('状态和使用类型均未修改')
      return false
    }
    if (isSimulation && !useType) {
      message.warning('请选择使用类型')
      return false
    }

    try {
      // 已发布版本允许单独修正使用类型；与废弃操作同时发生时，先保存使用类型。
      if (useTypeChanged && nextStatus !== 'RELEASED') {
        await DatasetApi.releaseDatasetVersion({ versionId, useType })
      }
      if (nextStatus === 'RELEASED') {
        await DatasetApi.releaseDatasetVersion({
          versionId,
          ...(isSimulation ? { useType } : {})
        })
      } else if (nextStatus === 'DEPRECATED') {
        await DatasetApi.deprecateDatasetVersion(versionId)
      } else if (nextStatus) {
        message.warning(`暂不支持流转到 ${nextStatus}`)
        return false
      }

      // 状态接口成功后立即同步本地数据，避免版本列表接口存在短暂延迟时，
      // 当前选中版本仍按旧的 BUILDING 状态展示“移出数据集”等草稿操作。
      if (nextStatus) target.status = nextStatus
      if (isSimulation && useType) target.useType = useType

      if (nextStatus) {
        message.success(
          `版本 ${target.versionNo} 已流转为 ${VERSION_STATUS_TEXT[nextStatus] || nextStatus}`
        )
      } else {
        message.success(`版本 ${target.versionNo} 的使用类型已更新`)
      }
      await fetchVersions(datasetId.value)

      // 后端查询可能存在最终一致性延迟；本次写接口已成功，以写入结果修正当前列表。
      const refreshedTarget = versions.value.find((version) => version.id === versionId)
      if (refreshedTarget) {
        if (nextStatus) refreshedTarget.status = nextStatus
        if (isSimulation && useType) refreshedTarget.useType = useType
      }
      return true
    } catch {
      // 接口失败时拦截器已弹错误提示，静默返回 false
      return false
    }
  }

  /** 更新版本变更说明：成功后本地回写并静默刷新版本列表 */
  const updateVersionDescription = async (
    versionId: number,
    description: string
  ): Promise<boolean> => {
    const target = versions.value.find((v) => v.id === versionId)
    if (!target) {
      message.warning('未找到该版本')
      return false
    }
    try {
      await DatasetApi.updateDatasetVersionDescription({ versionId, description })
      target.description = description
      message.success(`版本 ${target.versionNo} 的变更说明已更新`)
      if (detail.value) await fetchVersions(detail.value.id, { silent: true })
      return true
    } catch {
      // 接口失败时拦截器已弹错误提示，静默返回 false
      return false
    }
  }

  /**
   * 归档当前详情页对应的数据集。
   * - 用户取消确认 → 静默返回 false
   * - API 失败      → 静默返回 false（与列表页 archive 行为一致）
   * - 成功          → 自动重新拉详情，返回 true
   */
  const archive = async (confirmed = false): Promise<boolean> => {
    if (!detail.value) return false
    archiving.value = true
    try {
      if (!confirmed) {
        await message.confirm(`确认归档数据集「${detail.value.name}」吗？归档后将不可继续使用。`)
      }
      await DatasetApi.archiveDataset(detail.value.id)
      message.success(`数据集「${detail.value.name}」已归档`)
      await fetchDetail(detail.value.id)
      return true
    } catch {
      message.error('归档数据集失败，请稍后重试')
      return false
    } finally {
      archiving.value = false
    }
  }

  /**
   * 冻结数据集：ACTIVE → LOCKED（单向，不可回退）。
   * 成功后本地同步 status，立即隐藏编辑按钮；真实状态以刷新后的详情为准。
   */
  const freeze = async (confirmed = false): Promise<boolean> => {
    if (!detail.value) return false
    freezing.value = true
    try {
      if (!confirmed) {
        await message.confirm(`确认冻结数据集「${detail.value.name}」吗？冻结后将不可进行增量同步。`)
      }
      await DatasetApi.freezeDataset(detail.value.id)
      message.success(`数据集「${detail.value.name}」已冻结`)
      await fetchDetail(detail.value.id)
      return true
    } catch {
      message.error('冻结数据集失败，请稍后重试')
      return false
    } finally {
      freezing.value = false
    }
  }

  /** 监听路由 id 变化自动重新加载 */
  watch(
    () => route.query.id,
    async () => {
      if (hasValidId.value) await fetchDetail(datasetId.value)
    }
  )

  /** 切 tab 时重新请求对应 tab 的数据：数据版本 → 版本列表；数据分布 → KPI 统计 */
  watch(activeTab, (tab) => {
    if (!hasValidId.value) return
    if (tab === 'versions') {
      fetchVersions(datasetId.value)
    } else if (tab === 'overview') {
      fetchStatistics(datasetId.value)
    }
  })

  /**
   * 删除数据集（逻辑删除，仅送标数据集，入口可见性由调用方控制）。
   * 删除成功返回 true，跳转由调用方处理
   */
  const remove = async (): Promise<boolean> => {
    const current = detail.value
    if (!current) return false
    try {
      await message.confirm(`确认删除数据集「${current.name}」吗？操作不可恢复。`)
    } catch {
      return false
    }
    try {
      await DatasetApi.deleteDataset(current.id)
      message.success(`数据集「${current.name}」已删除`)
      return true
    } catch {
      return false
    }
  }

  return {
    // state
    loading,
    detail,
    statistics,
    versionsLoading,
    versions,
    activeTab,
    syncing,
    versionCreating,
    archiving,
    miningIncrement,
    freezing,
    datasetId,
    hasValidId,
    // actions
    loadByRoute,
    fetchDetail,
    fetchStatistics,
    syncMining,
    createVersion,
    refreshVersionItems,
    archive,
    freeze,
    changeVersionStatus,
    updateVersionDescription,
    remove
  }
}
