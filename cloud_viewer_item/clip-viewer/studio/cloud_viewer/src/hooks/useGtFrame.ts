/**
 * useGtFrame —— GT 当前关键帧供给 hook（M1-11，设计 §3.4 / §4.7 / §4.8）
 *
 * <p>挂 GtAnnotationView（GT 路由激活才实例化），管 GtFrameLoader 生命周期：
 * deps（clipRoot/source/treeRoots/frames）变化 → 重建加载器 + 目录发现 + 域写入 store；
 * 域设置后吸附最近关键帧（nearestKeyframe，等距取较早）；当前帧精确关键帧供给 objects，
 * 非关键帧空框（M1 播放链路不改，GT JSON 绝不入 isFrameReady 门控）。
 *
 * <p>类型 / 版本切换（§4.8）：暂停 + loader.switchVersion（JSON LRU 清 + epoch bump）+
 * 重吸附 + selectedId 清空；域缺失回退旧选择 + toast（选择器读 store，不写即回退）。
 * 默认类型 = 第一个有效类型（目录树序），默认版本 = 该类型版本清单末项（不排序）。
 * PCD/相机 LRU 不在本加载器，天然保留。
 *
 * <p>store.gtDomain 仅存 {kfIndices, type, version}（可序列化子集）；完整 GtDomain（含 Map）
 * 归 loader 所有，本 hook 以局部 state 暴露响应式句柄，与 store 域同点写入，不构成双事实源。
 *
 * @module hooks/useGtFrame
 */

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { ViewerStoreContext, useViewerStore } from '../store/useViewerStore'
import { showToast } from '../components/ui/Toast'
import {
  GtFrameLoader,
  type GtDirStatus,
  type GtDiscoverResult,
} from '../pages/GtAnnotationPage/gt/GtFrameLoader'
import { resolveExternalGt, resolveFallbackClipNo } from '../pages/GtAnnotationPage/gt/externalGt'
import { GtFailureToast } from '../pages/GtAnnotationPage/gt/gtFailureToast'
import { gtMainBridge } from '../pages/GtAnnotationPage/gt/gtMainBridge'
import {
  nearestKeyframe,
  realToOrdinal,
  type GtDomain,
} from '../pages/GtAnnotationPage/gt/GtFrameAligner'
import {
  EMPTY_PAYLOAD,
  resolvePlugin,
  type GtFramePayload,
} from '../pages/GtAnnotationPage/gt/gtPluginRegistry'

/** 手动导航预取防抖（ms）：最后一次 seek 后再发预取，连点中间态不预取（>点击间隔避免每点必发） */
const PREFETCH_DEBOUNCE_MS = 300
/** 可重试超时退避间隔（ms）：排队超时非真失败，保留上一帧 + 维持 loading 退避重试 */
const GT_TIMEOUT_RETRY_DELAY_MS = 500

/** useGtFrame 输出（开发计划 §3.4 签名 + GtToolbar 所需版本/切换/重试） */
export interface UseGtFrameResult {
  /** 当前关键帧 GT payload（非关键帧 / 未加载 = EMPTY_PAYLOAD） */
  objects: GtFramePayload
  /** 当前版本完整对齐域（null = 未发现 / 加载中） */
  domain: GtDomain | null
  /** 当前帧关键帧序数（非关键帧 = -1） */
  ordinal: number
  /** 目录级状态（null = 发现中；F1 区分 empty/error） */
  status: GtDirStatus | null
  /** GT 类型清单（gt 子目录名，目录树序） */
  types: string[]
  /** 当前选中类型（'' = 无） */
  type: string
  /** 切换 GT 类型（版本重置为该类型末项；§4.8 切换链路） */
  switchType: (type: string) => void
  /** GT 标注版本清单（当前类型下，目录树序） */
  versions: string[]
  /** 当前选中版本（'' = 无） */
  version: string
  /** 切换标注版本（§4.8：暂停 + 选择性失效 + 重吸附 + 清选中；失败回退 + toast） */
  switchVersion: (version: string) => void
  /** F1 目录级错误重试（重拉文件树 → 重新发现） */
  retry: () => void
}

export function useGtFrame(): UseGtFrameResult {
  const store = useContext(ViewerStoreContext)
  if (!store) throw new Error('useGtFrame must be used within ViewerStoreProvider')

  // ===== 窄 selector 订阅（store.data / frameClock / gt / ui）=====
  const rootPath = useViewerStore((s) => s.rootPath)
  const source = useViewerStore((s) => s.source)
  const indexClipRoot = useViewerStore((s) => s.datasetIndex?.clipRoot)
  const frames = useViewerStore((s) => s.datasetIndex?.frames)
  const treeRoots = useViewerStore((s) => s.treeRoots)
  const treeRefreshing = useViewerStore((s) => s.treeRefreshing)
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const gtDomainState = useViewerStore((s) => s.gtDomain)
  const gtPayload = useViewerStore((s) => s.gtPayload)
  const gtTypes = useViewerStore((s) => s.gtTypes)
  const gtVersions = useViewerStore((s) => s.gtVersions)
  const gtStatus = useViewerStore((s) => s.gtStatus)
  const gtRefreshNonce = useViewerStore((s) => s.gtRefreshNonce)
  const setGtDomain = useViewerStore((s) => s.setDomain)
  const setGtTypes = useViewerStore((s) => s.setGtTypes)
  const setGtVersions = useViewerStore((s) => s.setGtVersions)
  const setPayload = useViewerStore((s) => s.setPayload)
  const setStatus = useViewerStore((s) => s.setStatus)
  const selectObject = useViewerStore((s) => s.selectObject)
  const seek = useViewerStore((s) => s.seek)
  const pause = useViewerStore((s) => s.pause)
  const refreshTree = useViewerStore((s) => s.refreshTree)
  // 当前 clip 编号（兜底接口 clipNos 入参；ViewerPage 写入 header，路径入口兜底 displayName）
  const headerClipNo = useViewerStore((s) => s.header.clipNo)

  // 有效根路径镜像 ViewerPage effectiveClipRoot：label 用索引返回 clipRoot，其余用输入路径
  const clipRoot = source?.kind === 'label' ? indexClipRoot ?? '' : rootPath
  // label 入口无队列、header.clipNo 恒空 → clipRoot 末段推导（实测可靠；推导不出则不触发兜底）
  const clipNo = resolveFallbackClipNo(headerClipNo, source?.kind, clipRoot)

  // 完整域句柄（loader 所有；仅异步发现回调 / 版本切换回调写入，与 store.gtDomain 同点更新）
  const [domain, setDomain] = useState<GtDomain | null>(null)
  const loaderRef = useRef<GtFrameLoader | null>(null)
  // F3 失败聚合节流（与 loader 同生命周期；切帧重置计数 / 切版本清去重）
  const failureToastRef = useRef<GtFailureToast | null>(null)
  // 空标注帧 toast 去重（插件 toastOnEmpty；按关键帧序数；版本/类型切换 / deps 重建重置）
  const emptyToastRef = useRef<Set<number>>(new Set())

  // 有效域纯派生：store 域（kfIndices 引用）与局部句柄一致才生效；
  // deps 重建 / 空态 / 加载中 store 域为 null → 对外 null（不暴露陈旧域）
  const activeDomain =
    gtDomainState && domain && domain.kfIndices === gtDomainState.kfIndices ? domain : null

  // 目录级状态由 store.gtStatus 派生（F1 区分 empty/error；loading → null 发现中）
  const dirStatus = useMemo<GtDirStatus | null>(() => {
    if (gtStatus === 'loading') return null
    if (gtStatus === 'ready') return { kind: 'ready', versions: gtVersions }
    return gtStatus === 'error' ? { kind: 'error', retryable: true } : { kind: 'empty' }
  }, [gtStatus, gtVersions])

  // ===== 加载器生命周期 + 目录发现（deps 变化重建；卸载 dispose）=====
  useEffect(() => {
    // 无数据源 / 无帧：空态（F1 不可重试）
    if (!clipRoot || !source || !frames || frames.length === 0) {
      loaderRef.current = null
      failureToastRef.current = null
      emptyToastRef.current.clear()
      setGtDomain(null)
      setGtTypes([])
      setGtVersions([])
      setPayload(EMPTY_PAYLOAD)
      selectObject(null)
      setStatus('empty')
      return
    }
    // 文件树加载中：等待就绪再发现（不误报 error 可重试）
    if (treeRefreshing) {
      setStatus('loading')
      return
    }

    // 重入 GT 保留上次选中类型 + 版本（store 壳层常驻；域重建不丢选择）
    const preferred = store.getState().gtDomain
    const failureToast = new GtFailureToast((msg) => showToast(msg))
    failureToastRef.current = failureToast
    emptyToastRef.current.clear()
    const onFrameFailed = (realIndex: number) => failureToast.failed(realIndex)

    let cancelled = false
    // 兜底接口请求中断（卸载 / 重入）；外部取树无 signal，结果由 cancelled 丢弃
    const extController = new AbortController()

    // 初始本地加载器；bridge 动态读 loaderRef.current，外部兜底替换加载器后仍指向最新
    let loader = new GtFrameLoader({ clipRoot, source, treeRoots, frames, onFrameFailed })
    loaderRef.current = loader
    // 播放门控 / 跳帧 / 预取注册（调用时读 store 最新版本 + 当前加载器；卸载置 null → 门控放行）
    gtMainBridge.gtJsonReady = (idx) => {
      const d = store.getState().gtDomain
      const l = loaderRef.current
      return d && l ? l.isReady(d.type, d.version, idx) : true
    }
    gtMainBridge.gtJsonFailed = (idx) => loaderRef.current?.isFailed(idx) ?? false
    gtMainBridge.kickGtPrefetch = (idx) => {
      const d = store.getState().gtDomain
      const l = loaderRef.current
      if (!d || !l) return
      const dom = l.getDomain(d.type, d.version)
      if (!dom) return
      const ord = realToOrdinal(dom, idx)
      if (ord >= 0) l.prefetch(d.type, d.version, ord)
    }
    setGtDomain(null)
    setGtTypes([])
    setGtVersions([])
    setPayload(EMPTY_PAYLOAD)
    selectObject(null)
    setStatus('loading')

    // 发现结果落 store（本地 / 外部共用；默认第一有效类型 + 末项版本，重入保留上次选择）
    const applyResult = (l: GtFrameLoader, result: GtDiscoverResult) => {
      if (result.kind !== 'ready') {
        setDomain(null)
        setStatus(result.kind)
        return
      }
      setGtTypes(result.types.map((t) => t.type))
      const typeInfo =
        (preferred?.type && result.types.find((t) => t.type === preferred.type)) || result.types[0]
      const type = typeInfo.type
      const versions = typeInfo.versions
      setGtVersions(versions)
      const version =
        preferred?.type === type && preferred.version && versions.includes(preferred.version)
          ? preferred.version
          : versions[versions.length - 1]
      const full = l.getDomain(type, version)
      if (!full) {
        // 理论上不可达（versions 源自 domains）；防御性 error 可重试
        setDomain(null)
        setStatus('error')
        return
      }
      setDomain(full)
      setGtDomain({ kfIndices: full.kfIndices, type, version })
      setStatus('ready')
    }

    void (async () => {
      let result = await loader.discoverVersions()
      if (cancelled) return
      // 仅本地确认无 GT（empty）触发兜底；ready 用本地、error 走现有重试，均不调接口
      if (result.kind === 'empty' && clipNo) {
        const ext = await resolveExternalGt(clipNo, extController.signal)
        if (cancelled) return
        if (ext.kind === 'error') {
          result = { kind: 'error', retryable: true }
        } else if (ext.kind === 'hit') {
          // 替换为外部加载器：clipRoot=外部 bos:/ 前缀，合成 gt 树，external 强制后端代理
          loader.dispose()
          loader = new GtFrameLoader({
            clipRoot: ext.bosRoot,
            source,
            treeRoots: ext.treeRoots,
            frames,
            external: true,
            onFrameFailed,
          })
          loaderRef.current = loader
          result = await loader.discoverVersions()
          if (cancelled) return
        }
        // miss → result 保持 empty（真正无 GT）
      }
      if (cancelled) return
      applyResult(loader, result)
    })()

    return () => {
      cancelled = true
      extController.abort()
      gtMainBridge.gtJsonReady = null
      gtMainBridge.gtJsonFailed = null
      gtMainBridge.kickGtPrefetch = null
      loaderRef.current?.dispose()
      loaderRef.current = null
      failureToast.dispose()
      failureToastRef.current = null
    }
  }, [
    clipRoot,
    source,
    frames,
    treeRoots,
    treeRefreshing,
    clipNo,
    store,
    setGtDomain,
    setGtTypes,
    setGtVersions,
    setPayload,
    setStatus,
    selectObject,
  ])

  // ===== 域设置后吸附最近关键帧（进入 GT / 切版本 / deps 重建；设计 §4.7 / §4.8）=====
  // 仅域对象变化时吸附一次；播放 / seek 引起的 currentFrameIndex 变化不重吸附
  const snappedDomainRef = useRef<GtDomain | null>(null)
  useEffect(() => {
    if (!activeDomain) {
      snappedDomainRef.current = null
      return
    }
    if (snappedDomainRef.current === activeDomain) return
    snappedDomainRef.current = activeDomain
    const real = nearestKeyframe(activeDomain, currentFrameIndex)
    if (real !== currentFrameIndex) seek(real)
  }, [activeDomain, currentFrameIndex, seek])

  // ===== 当前帧供给（精确关键帧 loadFrame + ±2 预取；非关键帧空框）=====
  const lastRefreshRef = useRef(0)
  // 手动导航代际取消 + 预取防抖（播放态绕过，门控语义不变）
  const prevFrameRef = useRef(-1)
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    // F3：切帧重置失败聚合计数（surfaced 保留，同帧不重复提示）
    failureToastRef.current?.frameChanged()
    const loader = loaderRef.current
    const type = gtDomainState?.type
    const version = gtDomainState?.version
    const { beginGtFramePart, settleGtFramePart } = store.getState()
    beginGtFramePart(currentFrameIndex, 'gt')
    // 手动导航（非播放态）帧变化：取消旧代际在途请求释放连接（播放态门控语义不变）
    const frameChanged = currentFrameIndex !== prevFrameRef.current
    prevFrameRef.current = currentFrameIndex
    if (loader && frameChanged && !store.getState().isPlaying) {
      loader.beginNavigation()
    }
    // 无加载器 / 无域 / 发现中 / 非 ready：GT JSON 无可加载 → 落定 ok（不残留 loading）
    if (!loader || !activeDomain || !type || !version || gtStatus !== 'ready') {
      settleGtFramePart(currentFrameIndex, 'gt', 'ok')
      return
    }
    // Labels 刷新 nonce 变化：清当前帧失败哨兵允许重拉（平时不循环重试失败帧）
    if (gtRefreshNonce !== lastRefreshRef.current) {
      lastRefreshRef.current = gtRefreshNonce
      loader.failedFrames.delete(currentFrameIndex)
      loader.failReasons.delete(currentFrameIndex)
    }
    const ordinal = realToOrdinal(activeDomain, currentFrameIndex)
    if (ordinal < 0) {
      setPayload(EMPTY_PAYLOAD)
      settleGtFramePart(currentFrameIndex, 'gt', 'ok')
      return
    }
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    // 供给重试循环：可重试超时（未进 failedFrames）→ 退避重试，保留上一帧 objects + 维持 loading；
    // 预算耗尽（failedFrames 哨兵）或非超时结果 → 落定（修复连点下一帧排队超时永久空框）
    const attempt = () => {
      void loader.loadFrame(type, version, currentFrameIndex).then((payload) => {
        if (cancelled) return
        const reason = loader.failReasons.get(currentFrameIndex)
        if (reason === 'timeout' && !loader.failedFrames.has(currentFrameIndex)) {
          retryTimer = setTimeout(attempt, GT_TIMEOUT_RETRY_DELAY_MS)
          return
        }
        const plugin = resolvePlugin(type)
        const finish = (final: GtFramePayload) => {
          if (cancelled) return
          setPayload(final)
          // 空标注帧 toast（插件声明 toastOnEmpty；按序数去重；objects3d 空帧不 toast，legacy 零差）
          if (plugin.toastOnEmpty && plugin.isEmpty(final) && !emptyToastRef.current.has(ordinal)) {
            emptyToastRef.current.add(ordinal)
            showToast('当前帧无 GT 标注', 3000, 'info')
          }
          settleGtFramePart(currentFrameIndex, 'gt', reason ?? 'ok')
        }
        // 版本级资产合并：plugin.assets.ensure（版本级缓存）→ 最终 payload 投递（avm=npz 标定）
        if (plugin.assets) {
          void plugin.assets
            .ensure({ type, version, fetchAsset: (p, s) => loader.fetchAsset(p, s) }, payload)
            .then(finish)
        } else {
          finish(payload)
        }
      })
    }
    attempt()
    // 预取防抖：手动导航窗口 1（连点中间态少预取）；播放态窗口 2（门控语义不变）
    if (store.getState().isPlaying) {
      loader.prefetch(type, version, ordinal, 2)
    } else {
      if (prefetchTimerRef.current !== null) clearTimeout(prefetchTimerRef.current)
      prefetchTimerRef.current = setTimeout(() => {
        prefetchTimerRef.current = null
        if (loaderRef.current !== loader) return
        loader.prefetch(type, version, ordinal, 1)
      }, PREFETCH_DEBOUNCE_MS)
    }
    return () => {
      cancelled = true
      if (retryTimer !== null) clearTimeout(retryTimer)
      if (prefetchTimerRef.current !== null) {
        clearTimeout(prefetchTimerRef.current)
        prefetchTimerRef.current = null
      }
    }
  }, [activeDomain, gtDomainState, currentFrameIndex, gtStatus, gtRefreshNonce, setPayload, store])

  // ===== 类型 / 版本切换（设计 §4.8：④暂停 ⑤选择性失效 ②清选中 ①重吸附；失败回退 + toast）=====
  const applySwitch = useCallback(
    (type: string, version: string) => {
      const loader = loaderRef.current
      if (!loader) return
      const full = loader.getDomain(type, version)
      if (!full) {
        // 不写 store → 选择器（读 gtDomain）天然回退旧选择
        showToast(`GT ${type}/${version} 加载失败，已回退原选择`, 6000)
        return
      }
      pause()
      loader.switchVersion(type, version)
      failureToastRef.current?.versionChanged()
      emptyToastRef.current.clear()
      selectObject(null)
      setPayload(EMPTY_PAYLOAD)
      setGtVersions(loader.getVersions(type))
      setDomain(full)
      setGtDomain({ kfIndices: full.kfIndices, type, version })
      setStatus('ready')
      // 重吸附由域变化 effect 承担（snappedDomainRef 检测新域对象）
    },
    [pause, selectObject, setPayload, setGtVersions, setGtDomain, setStatus],
  )

  const switchVersion = useCallback(
    (next: string) => {
      const current = gtDomainState
      if (!current || !next || next === current.version) return
      applySwitch(current.type, next)
    },
    [gtDomainState, applySwitch],
  )

  const switchType = useCallback(
    (nextType: string) => {
      const loader = loaderRef.current
      if (!loader || !nextType || nextType === gtDomainState?.type) return
      const versions = loader.getVersions(nextType)
      if (versions.length === 0) {
        showToast(`GT 类型 ${nextType} 无有效版本，已回退原选择`, 6000)
        return
      }
      // 切类型版本重置为该类型末项（目录树序）
      applySwitch(nextType, versions[versions.length - 1])
    },
    [gtDomainState, applySwitch],
  )

  // ===== F1 目录级错误重试：重拉文件树（treeRoots 新引用 → 重新发现）=====
  const retry = useCallback(() => refreshTree(), [refreshTree])

  return {
    objects: gtPayload,
    domain: activeDomain,
    ordinal: activeDomain ? realToOrdinal(activeDomain, currentFrameIndex) : -1,
    status: dirStatus,
    types: gtTypes,
    type: gtDomainState?.type ?? '',
    switchType,
    versions: gtVersions,
    version: gtDomainState?.version ?? '',
    switchVersion,
    retry,
  }
}
