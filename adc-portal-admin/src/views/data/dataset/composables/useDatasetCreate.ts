/**
 * 数据集新建（4 步表单）的状态机与提交
 *
 * 职责：
 *   - 接管从数据搜索传递过来的草稿（人工圈选 Clip 列表）
 *   - 控制 currentStep
 *   - 来源选择（MINING / MANUAL）
 *   - 挖掘任务命中数加载（mock 走 useMiningTaskList）
 *   - datasetNo 预览（带请求竞态保护）
 *   - 校验、提交
 *
 * 步骤机：
 *   step 1 选来源（MINING/MANUAL）+ MINING 下选任务  → 2
 *   step 2 填基本信息 + 校验                       → 3
 *   step 3 校验 clip 列表                          → 4
 *   step 4 发布方式确认 + 提交                      → 提交成功后由调用方跳转
 */
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { ClipVO } from '@/api/data/slice'
import * as DatasetApi from '@/api/data/dataset'
import type { DatasetType, DatasetUsageType } from '@/api/data/dataset'
import { useUserStore } from '@/store/modules/user'
import { useMiningTaskPresetStore } from '@/store/modules/miningTaskPreset'
import type { DatasetClipDraftSource } from '@/store/modules/datasetClipDraft'
import { clearManualDatasetDraft, readManualDatasetDraft } from '../draft-transfer'
import { USAGE_OPTIONS } from '../constants'

export type CreateStep = 1 | 2 | 3 | 4
export type DatasetSource = 'MINING' | 'MANUAL'

export interface CreateForm {
  datasetName: string
  dataType: DatasetType
  usage: DatasetUsageType
  description: string
  /** 创建即发布 / 新建草稿：默认值由用途决定（仿真默认发布，其他默认草稿），第 4 步可改 */
  publish: boolean
  /** 发布使用类型：仅仿真数据集选择发布时必填 */
  publishUseType: '' | DatasetApi.DatasetVersionUseType
}

const DEFAULT_FORM: CreateForm = {
  datasetName: '',
  dataType: 'CLIP',
  usage: 'GENERAL',
  description: '',
  // publish 默认值不在静态表单里写死：由 applyPublishDefault 按用途决定（仿真=true，其他=false）
  publish: false,
  publishUseType: ''
}

const isClipValid = (clip: ClipVO) =>
  clip.processStatus === 'STANDARDIZED' && clip.lifecycleStatus === 'ACTIVE'

/** 圈选草稿成功带入后的可展示元信息（Step 1 说明行使用） */
export interface DatasetDraftInfo {
  /** 草稿入口：数据搜索 / 数据集版本详情 */
  source: DatasetClipDraftSource
  /** 草稿写入时间戳（即本次清单带入时间） */
  createdAt: number
  /** 本次带入的 clipNo 条数 */
  count: number
  /** 本地时区展示文本，精确到分钟 */
  timeLabel: string
}

/**
 * 草稿元信息放在模块级：新建页只有一个 useDatasetCreate 实例，
 * StepSource 通过 useDatasetDraftInfo() 读取同一份 ref，避免为一行说明扩展 props 透传链路。
 * 用户改动 textarea 后由 setManualClipNoText 置空，说明行随之失效。
 */
const draftInfo = ref<DatasetDraftInfo | null>(null)

/** Step 1 说明行读取草稿元信息（只读；生命周期由 useDatasetCreate 维护） */
export const useDatasetDraftInfo = () => draftInfo

/** 草稿时间展示：YYYY-MM-DD HH:mm（无效时间返回空串，由模板省略时间片段） */
const formatDraftTime = (timestamp: number): string => {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export const useDatasetCreate = () => {
  const route = useRoute()
  const message = useMessage()
  const userStore = useUserStore()
  const presetStore = useMiningTaskPresetStore()

  // ─── 步骤与来源 ──────────────────────────────────────────────
  const currentStep = ref<CreateStep>(1)
  const source = ref<DatasetSource>('MINING')
  const miningTaskId = ref<number | null>(null)
  const miningTaskNo = ref<string>('') // 选中的挖掘任务编号（用于 preview overview 入参）
  const miningHitCount = ref<number | null>(null)

  /**
   * 是否处于「带 preset 锁定」状态
   * - 来源：URL query 参数 miningTaskId（首选，F5 友好）
   * - 兜底：Pinia 持久化 store
   * - 当锁定时，来源必须为 MINING，任务不可更换
   */
  const lockedPreset = computed(() => {
    const idFromUrl = Number(route.query.miningTaskId)
    if (Number.isFinite(idFromUrl) && idFromUrl > 0) {
      return {
        miningTaskId: idFromUrl,
        miningTaskName: String(route.query.miningTaskName ?? ''),
        miningTaskNo: String(route.query.miningTaskNo ?? ''),
        hitCount: Number(route.query.hitCount) || null
      }
    }
    if (presetStore.isPresetLocked) {
      return {
        miningTaskId: presetStore.miningTaskId!,
        miningTaskName: presetStore.miningTaskName,
        miningTaskNo: presetStore.miningTaskNo,
        hitCount: presetStore.hitCount
      }
    }
    return null
  })

  /** URL 传入的用途（仅接受 enabled 的可选项，用于预填 + 锁定） */
  const usageFromUrl = computed<DatasetUsageType | null>(() => {
    const raw = String(route.query.usageType ?? '').toUpperCase()
    return USAGE_OPTIONS.some((o) => o.enabled && o.value === raw) ? (raw as DatasetUsageType) : null
  })
  /** 用途锁定：URL 携带合法用途时锁定（子应用跳入 ?usageType=SIMULATION，或详情页版本「新建数据集」继承源用途） */
  const isUsageLocked = computed(() => usageFromUrl.value !== null)

  // ─── 提交态 ─────────────────────────────────────────────────
  const submitting = ref(false)
  const datasetNoLoading = ref(false)
  const datasetNo = ref('')
  /** Step 2 校验错误：goToValidate 失败时设置，StepBasic 监听后高亮 + 自动 focus */
  const basicError = ref<{ field: string; message: string } | null>(null)
  /** Step 1 MINING 任务下拉错误：onBlur 时如果未选则红边 + 红字，值变化时清空 */
  const miningError = ref<{ field: string; message: string } | null>(null)

  // ─── Step 3 KPI 概览（previewOverview） ─────────────────────
  const overview = ref<DatasetApi.DatasetOverviewRespVO | null>(null)
  const overviewLoading = ref(false)
  /** overview 请求失败标记：true 时卡片显示 — + 顶部 message 提示；不自动重试 */
  const overviewError = ref(false)

  // ─── Step 3 Clip 分页列表（previewPage） ───────────────────
  const pageNo = ref(1)
  const pageSize = ref(10) // 默认 10（你确认的）
  const pageTotal = ref(0)
  const pageClips = ref<DatasetApi.PreviewClipVO[]>([])
  const pageLoading = ref(false)

  // ─── Clip（MANUAL 模式草稿） ─────────────────────────────────
  const clips = ref<ClipVO[]>([])
  const form = reactive<CreateForm>({ ...DEFAULT_FORM })

  const creator = computed(() => userStore.getUser.nickname || '-')

  // 人工圈选 textarea 文本（受控；data search 草稿带入时也写入这里）
  const manualClipNoText = ref<string>('')
  // 解析后的 clipNo 数组：trim + 过滤空行 + 去重（保留首次出现）
  const parsedManualClipNos = computed<string[]>(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const raw of manualClipNoText.value.split('\n')) {
      const no = raw.trim()
      if (!no || seen.has(no)) continue
      seen.add(no)
      result.push(no)
    }
    return result
  })

  const validClips = computed(() => clips.value.filter(isClipValid))
  const invalidClips = computed(() => clips.value.filter((c) => !isClipValid(c)))
  // textarea 显示用：草稿带入时显示原始文本，编辑后实时反映用户输入
  // 注：clipNoText 不再是 computed，data search 带入时由 enter() 写入
  const clipNoText = computed(() => manualClipNoText.value)

  // ─── Actions ────────────────────────────────────────────────
  /** 入口：重置 state → 按 URL 同步 preset store → 载入圈选草稿（读取不删除，刷新可恢复） */
  const enter = () => {
    currentStep.value = 1
    datasetNo.value = ''
    source.value = 'MINING'
    miningTaskId.value = null
    miningTaskNo.value = ''
    miningHitCount.value = null
    basicError.value = null
    miningError.value = null
    // 每次进入页面重置草稿元信息；只有本次草稿成功带入且未被 preset 锁定才重新赋值
    draftInfo.value = null
    // 每次进入页面重置 KPI 概览，避免显示上次残留数据
    overview.value = null
    overviewLoading.value = false
    overviewError.value = false
    // 重置分页（保留默认 pageSize=10，pageNo=1）
    pageNo.value = 1
    pageTotal.value = 0
    pageClips.value = []
    pageLoading.value = false
    Object.assign(form, DEFAULT_FORM)
    // 子应用（如仿真平台场景库）跳入 / 详情页版本「新建数据集」时预填用途并锁定：?usageType=…
    if (usageFromUrl.value) {
      form.usage = usageFromUrl.value
    }
    // 发布方式默认值随用途走（仿真默认新建发布，其他默认新建草稿）
    applyPublishDefault()

    // URL 是 preset 的 source of truth：进入页面时强制 store 与 URL 对齐
    // - URL 有 miningTaskId → 写入 store（覆盖可能存在的旧值）
    // - URL 无 miningTaskId → 清空 store（避免下次进入时仍被旧 preset 锁定）
    const idFromUrl = Number(route.query.miningTaskId)
    if (Number.isFinite(idFromUrl) && idFromUrl > 0) {
      presetStore.set({
        miningTaskId: idFromUrl,
        miningTaskName: String(route.query.miningTaskName ?? ''),
        miningTaskNo: String(route.query.miningTaskNo ?? ''),
        hitCount: Number(route.query.hitCount) || null
      })
    } else {
      presetStore.clear()
    }

    // 同步到 state：此时 store 已与 URL 对齐
    if (presetStore.isPresetLocked) {
      source.value = 'MINING'
      miningTaskId.value = presetStore.miningTaskId
      miningTaskNo.value = presetStore.miningTaskNo
      miningHitCount.value = presetStore.hitCount
    }

    // 圈选草稿：读取不删除，F5 / 路由往返 / 取消后重进都能恢复
    // - preset 已锁定来源时以 URL 为准，不覆盖来源（原实现会锁着 MINING 却把 source 改成 MANUAL）
    // - 过期 / 结构变更的草稿直接丢弃并提示，避免静默带入不全的清单
    const draftResult = readManualDatasetDraft()
    if (draftResult.status === 'ok' && draftResult.draft) {
      if (presetStore.isPresetLocked) {
        clearManualDatasetDraft()
        message.warning('当前来源已锁定为挖掘任务，已忽略上次圈选的 Clip')
      } else {
        // setManualClipNoText 会同步 clips（仅含 clipNo），textarea 与 Step 1 计数一起恢复
        setManualClipNoText(draftResult.draft.clipNos.join('\n'))
        source.value = 'MANUAL'
        // 注意：必须在 setManualClipNoText 之后赋值（该方法会先置空，代表「用户改动后失效」）
        draftInfo.value = {
          source: draftResult.draft.source === 'VERSION_PANEL' ? 'VERSION_PANEL' : 'SEARCH',
          createdAt: draftResult.draft.createdAt,
          count: draftResult.draft.clipNos.length,
          timeLabel: formatDraftTime(draftResult.draft.createdAt) || '未知'
        }
      }
    } else if (draftResult.status === 'expired' || draftResult.status === 'stale' || draftResult.status === 'invalid') {
      message.warning('上次圈选的 Clip 清单已失效，请重新圈选')
    }
  }

  /** 切换来源（清掉对应子状态） */
  const selectSource = (s: DatasetSource) => {
    // preset 锁定时禁止切换来源
    if (lockedPreset.value) return
    if (s === source.value) return
    source.value = s
    miningTaskId.value = null
    miningTaskNo.value = ''
    miningHitCount.value = null
    miningError.value = null
  }

  /** 选中挖掘任务：写入命中数（命中数由 useMiningTaskList 提供的数据算出） */
  const selectMiningTask = (id: number, taskNo: string, hitCount: number | null) => {
    // preset 锁定时禁止更换任务
    if (lockedPreset.value) return
    miningTaskId.value = id
    miningTaskNo.value = taskNo
    miningHitCount.value = hitCount
    miningError.value = null
  }

  /** Step 1 MINING 任务下拉 onBlur：如果未选则红边 + 红字 */
  const markMiningTaskError = () => {
    // preset 锁定时任务已选，不可能未选
    if (lockedPreset.value) {
      miningError.value = null
      return
    }
    if (miningTaskId.value == null) {
      miningError.value = { field: 'miningTaskId', message: '请选择挖掘任务' }
    } else {
      miningError.value = null
    }
  }

  /** 显式清空 preset（提交成功 / 取消时调用） */
  const clearPreset = () => {
    presetStore.clear()
  }

  /** datasetNo 预览请求 id，用于避免竞态覆盖 */
  let noRequestSeq = 0
  const previewDatasetNo = async () => {
    const seq = ++noRequestSeq
    datasetNo.value = ''
    datasetNoLoading.value = true
    try {
      const value = await DatasetApi.previewDatasetNo({
        datasetType: form.dataType,
        usageType: form.usage
      })
      if (seq === noRequestSeq) datasetNo.value = value
    } catch {
      if (seq === noRequestSeq) datasetNo.value = ''
    } finally {
      if (seq === noRequestSeq) datasetNoLoading.value = false
    }
  }

  /** 步骤 1 → 2 的前置校验：MINING 必须选任务，MANUAL 必须有 clips */
  const ensureStep1Ready = (): boolean => {
    if (source.value === 'MINING') {
      if (miningTaskId.value == null) {
        markMiningTaskError()
        return false
      }
    } else if (!clips.value.length) {
      message.warning('请先从数据搜索圈选 Clip')
      return false
    }
    return true
  }

  const goToBasic = async () => {
    if (!ensureStep1Ready()) return
    currentStep.value = 2
    await previewDatasetNo()
  }

  /** 步骤 2 → 3：手动校验基本信息必填项 */
  const validateBasic = (): { ok: boolean; field?: string; message: string } => {
    const name = (form.datasetName || '').trim()
    if (!name) return { ok: false, field: 'datasetName', message: '请填写数据集名称' }
    if (name.length > 64) return { ok: false, field: 'datasetName', message: '数据集名称不能超过 64 个字符' }
    if (!form.dataType) return { ok: false, field: 'dataType', message: '请选择数据类型' }
    if (!form.usage) return { ok: false, field: 'usage', message: '请选择用途' }
    if ((form.description || '').length > 500) {
      return { ok: false, field: 'description', message: '描述不能超过 500 个字符' }
    }
    return { ok: true, message: '' }
  }

  /** 步骤 4 → 提交：仿真数据集创建即发布时必须选择版本使用类型 */
  const validatePublish = (): { ok: boolean; field?: string; message: string } => {
    if (form.publish && form.usage === 'SIMULATION' && !form.publishUseType) {
      return { ok: false, field: 'publishUseType', message: '仿真数据集创建即发布时请选择版本使用类型' }
    }
    return { ok: true, message: '' }
  }

  /**
   * 发布方式默认值：仅仿真数据集默认「新建即发布」，其他用途默认「新建草稿」；
   * 用途变化时重置（重进页面 enter() 也会调用）
   */
  const applyPublishDefault = () => {
    form.publish = form.usage === 'SIMULATION'
    if (form.usage !== 'SIMULATION') form.publishUseType = ''
  }

  // 用途变化时重置发布方式默认值（用户改用途后不应带着上一个用途的默认值）
  watch(
    () => form.usage,
    () => applyPublishDefault()
  )

  const goToValidate = async (): Promise<boolean> => {
    const check = validateBasic()
    if (!check.ok) {
      // 字段级红边 + 红字提示（顶部 message 弹框已去掉，避免打扰用户）
      basicError.value = { field: check.field!, message: check.message }
      return false
    }
    basicError.value = null
    if (!datasetNo.value) await previewDatasetNo()
    if (!datasetNo.value) {
      // datasetNo 失败时仍用 message 提示，因为没有具体字段可高亮
      message.error('数据集编号生成失败，请稍后重试')
      return false
    }
    // 进入 step 3 前并发发 KPI 概览 + 第 1 页 Clip 列表（失败不阻塞进入提交页）
    await Promise.all([fetchOverview(), fetchPage()])
    currentStep.value = 3
    return true
  }

  /**
   * 拉取 Step 3 KPI 概览：进入 step 3 时调用。
   * - MINING：只传 sourceType + sourceRefId（clipNoList 字段不写）
   * - MANUAL：只传 sourceType + clipNoList（sourceRefId 字段不写）
   * - 失败：overviewError=true，调用方自己弹 message；不自动重试
   */
  const fetchOverview = async (): Promise<void> => {
    overviewLoading.value = true
    overviewError.value = false
    overview.value = null
    try {
      const req: DatasetApi.DatasetOverviewReqVO =
        source.value === 'MINING'
          ? {
              sourceType: 'MINING',
              sourceRefId: miningTaskId.value != null ? String(miningTaskId.value) : undefined,
              usageType: form.usage
              // MINING 模式不带 clipNoList
            }
          : {
              sourceType: 'MANUAL',
              // MANUAL 模式：直接用 parsedManualClipNos（用户的输入/草稿），不依赖 clips（clips 可能为空数组）
              clipNoList: parsedManualClipNos.value,
              usageType: form.usage
              // MANUAL 模式不带 sourceRefId
            }
      const res = await DatasetApi.previewOverview(req)
      overview.value = res
    } catch {
      overviewError.value = true
      message.error('KPI 概览加载失败，请退回上一步重试')
    } finally {
      overviewLoading.value = false
    }
  }

  /**
   * 拉取 Step 3 Clip 分页列表：进入 step 3 时调第 1 页；用户切页时再次调用。
   * - 失败不弹 message（按你要求），pageClips 保持空数组，表格自然显示空
   * - pageNo/pageSize 改变时调用此方法（传 nextPageNo / nextPageSize）
   */
  const fetchPage = async (nextPageNo?: number, nextPageSize?: number): Promise<void> => {
    if (nextPageNo != null) pageNo.value = nextPageNo
    if (nextPageSize != null) pageSize.value = nextPageSize
    pageLoading.value = true
    try {
      const req: DatasetApi.PreviewPageReqVO =
        source.value === 'MINING'
          ? {
              sourceType: 'MINING',
              sourceRefId: miningTaskId.value != null ? String(miningTaskId.value) : undefined,
              pageNo: pageNo.value,
              pageSize: pageSize.value,
              usageType: form.usage
            }
          : {
              sourceType: 'MANUAL',
              clipNoList: parsedManualClipNos.value,
              pageNo: pageNo.value,
              pageSize: pageSize.value,
              usageType: form.usage
            }
      const res = await DatasetApi.previewPage(req)
      pageClips.value = res.clips || []
      pageTotal.value = res.total
    } catch {
      // 失败不加提示（按你要求）；pageClips 保持空，表格显示空
      pageClips.value = []
      pageTotal.value = 0
    } finally {
      pageLoading.value = false
    }
  }

  /** Step 2 用户改正输入时，实时清除 basicError（不等点下一步） */
  const clearBasicError = () => {
    if (basicError.value) basicError.value = null
  }

  /** 步骤 3 → 提交 */
  const submit = async (): Promise<boolean> => {
    // MANUAL 模式前端兜底校验：previewOverview 的 passCount 才是「满足入集条件」的真实数量
    // （本地 clips 仅含 clipNo，无 processStatus/lifecycleStatus，不能用 validClips 判定）
    if (source.value === 'MANUAL' && !(overview.value?.passCount ?? 0)) {
      message.warning('没有满足入集条件的 Clip')
      return false
    }
    submitting.value = true
    try {
      await DatasetApi.createDataset({
        datasetNo: datasetNo.value,
        name: form.datasetName,
        description: form.description || undefined,
        datasetType: 'CLIP',
        usageType: form.usage,
        sourceType: source.value,
        // MINING 模式：传 sourceRefId（任务 id 转字符串）；MANUAL 模式：不传该字段
        ...(source.value === 'MINING' && miningTaskId.value != null
          ? { sourceRefId: String(miningTaskId.value) }
          : {}),
        visibility: 'TENANT',
        tags: '[]',
        metadata: JSON.stringify({
          source: source.value,
          selectedCount: parsedManualClipNos.value.length,
          validCount: validClips.value.length,
          miningTaskId: miningTaskId.value ?? undefined
        }),
        clipNoList:
          source.value === 'MANUAL'
            ? parsedManualClipNos.value  // 全部用户输入/草稿交后端判，前端不过滤
            : [],
        // 创建即发布（默认选中）：MINING 来源为导入完成后自动发布；仿真数据集需携带使用类型
        publish: form.publish,
        ...(form.publish && form.usage === 'SIMULATION' && form.publishUseType
          ? { publishUseType: form.publishUseType }
          : {})
      })
      if (form.publish) {
        message.success(
          source.value === 'MINING'
            ? `数据集「${form.datasetName}」创建成功，导入完成后将自动发布`
            : `数据集「${form.datasetName}」创建成功并已发布`
        )
      } else {
        message.success(`数据集「${form.datasetName}」创建成功`)
      }
      return true
    } catch (e) {
      // 后端语义：数据集已创建成功但自动发布失败不回滚（此时 axios 拦截器已弹出后端错误信息），引导手动发布
      if (e instanceof Error && e.message.includes('自动发布失败')) {
        message.warning('数据集已创建，但自动发布失败，请到数据集列表手动发布该版本')
        return true
      }
      throw e
    } finally {
      submitting.value = false
    }
  }

  /** 主入口：根据当前 step 推进或提交 */
  const next = async (): Promise<boolean> => {
    if (currentStep.value === 1) {
      await goToBasic()
      return true
    }
    if (currentStep.value === 2) {
      return goToValidate()
    }
    // step 3 → 4：进入发布方式确认（无额外数据要拉）
    if (currentStep.value === 3) {
      currentStep.value = 4
      return true
    }
    // step 4：KPI 或分页列表仍在加载时，禁止提交（防止带空数据提交）
    if (overviewLoading.value || pageLoading.value) {
      message.warning('数据加载中，请稍候')
      return false
    }
    // step 4 → 提交：先校验发布方式（仿真必选版本使用类型）
    const check = validatePublish()
    if (!check.ok) {
      basicError.value = { field: check.field!, message: check.message }
      return false
    }
    basicError.value = null
    return submit()
  }

  const prev = () => {
    if (currentStep.value > 1) currentStep.value = (currentStep.value - 1) as CreateStep
  }

  // 当在 step 2/3 改变 dataType/usage 时，重新拉 datasetNo
  watch(
    () => [form.dataType, form.usage] as const,
    () => {
      if (route.query.view === 'create' && currentStep.value >= 2) previewDatasetNo()
    }
  )

  /** Step 2 子组件用：替换 form（immuta 模式） */
  const updateForm = (next: CreateForm) => Object.assign(form, next)

  /** Step 1 子组件用：更新人工圈选 textarea 文本（受控） */
  const setManualClipNoText = (text: string) => {
    // 用户改动清单（含显式重置）后，草稿的来源/带入时间不再成立，说明行失效
    draftInfo.value = null
    manualClipNoText.value = text
    // 同步到 clips：让 validClips / invalidClips / Step 1 alert「已圈选 N 个 Clip」仍能用 clips.length
    // （clipNo 字符串本身不带 processStatus/lifecycleStatus，所以全部走 isClipValid=false；
    //   真正的 valid/invalid 判定交给后端 previewOverview/previewPage）
    clips.value = parsedManualClipNos.value.map((no) => ({ clipNo: no } as ClipVO))
  }

  return {
    // state
    currentStep,
    source,
    miningTaskId,
    miningTaskNo,
    miningHitCount,
    submitting,
    datasetNoLoading,
    datasetNo,
    form,
    basicError,
    miningError,
    // Step 3 KPI 概览
    overview,
    overviewLoading,
    overviewError,
    // Step 3 Clip 分页
    pageNo,
    pageSize,
    pageTotal,
    pageClips,
    pageLoading,
    clips,
    validClips,
    invalidClips,
    manualClipNoText,
    parsedManualClipNos,
    clipNoText,
    // 草稿成功带入后的来源/时间/条数（Step 1 说明行；用户改动 textarea 后为 null）
    draftInfo,
    isClipValid,
    creator,
    // preset 完整数据（用于子组件展示任务名/编号/命中数；空对象表示无 preset）
    presetDetail: lockedPreset,
    // 是否处于「带 preset 锁定」状态（URL 或 Pinia 携带 miningTaskId 时为 true）
    isPresetLocked: computed(() => lockedPreset.value !== null),
    // 用途锁定（从子应用跳入时锁定，其他用途 disabled）
    isUsageLocked,
    // 用途只展示 enabled=true 的项（其他已通过 enabled=false 暂存，后续启用）
    usageOptions: USAGE_OPTIONS.filter((o) => o.enabled).map(({ label, value }) => ({
      label,
      value
    })),
    dataTypeOptions: [{ label: 'Clip', value: 'CLIP' }] as Array<{ label: string; value: DatasetType }>,
    // actions
    enter,
    selectSource,
    selectMiningTask,
    markMiningTaskError,
    clearBasicError,
    clearPreset,
    setManualClipNoText,
    fetchOverview,
    fetchPage,
    next,
    prev,
    previewDatasetNo,
    updateForm
  }
}
