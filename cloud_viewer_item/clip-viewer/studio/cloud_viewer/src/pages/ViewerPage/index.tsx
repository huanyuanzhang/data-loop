/**
 * ViewerPage - 数据查看页面（clip-viewer 风格布局）
 *
 * 职责：
 *   1. 管理 clip 路径与版本 / Profile 选择（由 DataSidebar 触发）
 *   2. 加载数据集索引（相机 + Lidar + 帧列表）
 *   3. 管理全局状态：选中相机、选中 Lidar 集合、当前帧索引
 *   4. 显示：投影大图 + 多路相机网格 + 三维点云
 *
 * 数据链路（v2）：
 *   路径输入 → fetchVersions → 选版本 → fetchProfiles → 选 Profile
 *   → fetchClipIndex → useFramePlayer（单帧预取）+ member URL（图片/PCD）
 *
 * 布局（clip-viewer 风格）：
 *   NavBar
 *   ├── DataSidebar (左栏：路径/版本/Profile/统计)
 *   └── Workspace
 *       ├── FrameToolbar (帧控制 + 统计 + 融合开关[置灰])
 *       ├── MediaWorkspace (投影大图 + 相机网格)
 *       └── PointCloudPanel (右栏：三维点云)
 *
 * 本轮关闭融合：融合开关与透明度滑块保留但置灰，投影叠加逻辑不启用。
 *
 * @module pages/ViewerPage
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'

import MainLayout from '@/layouts/MainLayout'
import type {
  CameraInfo,
  EntrySource,
} from '../../types'
import { ViewerStoreProvider } from '../../store/ViewerStoreProvider'
import { useViewerStore } from '../../store/useViewerStore'
import {
  BOS_DIRECT_MEMBERS,
  fetchClipIndex,
  fetchLabelIndex,
  fetchProfiles,
  fetchTree,
  fetchVersions,
} from '../../services/api'
import { fetchMemberBufferDirect, isBosClipRoot } from '../../services/bosDirect'
import { clearLabelSignedUrlCache, fetchLabelBufferDirect } from '../../services/labelDirect'
import { usePlayback } from '../../hooks/usePlayback'
import { useFramePlayer, PRIMARY_CAMERA_IDS } from '../../hooks/useFramePlayer'
import { useCurrentFrames } from '../../hooks/useCurrentFrames'
import { useCameraVideo } from '../../hooks/useCameraVideo'
import { useFusionProjection } from '../../hooks/useFusionProjection'
import { useLidarUrls } from '../../hooks/useLidarUrls'
import { mapEngineColorMode } from '../../utils/colorize'
import type { PointCloudItem } from '../../components/MultiPointCloudViewer'

import ViewerLayout from './layout/ViewerLayout'
import NavBar from './components/nav/NavBar'
import DataSidebar from './components/sidebar/DataSidebar'
import { resolvePlugin } from '../GtAnnotationPage/gt/gtPluginRegistry'
import { gtMainBridge } from '../GtAnnotationPage/gt/gtMainBridge'
import FrameToolbar from './components/toolbar/FrameToolbar'
import ViewTabs from './components/toolbar/ViewTabs'
import TimelineBar from './components/timeline/TimelineBar'
import CameraStage from './components/views/CameraStage'
import { PROJECTION_OPACITY, type NormalWorkspaceProps } from './components/views/NormalWorkspace'
import { collectDefaultTopicChannels } from './components/views/QuickAnnotateView/layers/TopicLayerRegistry'
import { TopicVisibilityProvider } from './components/views/QuickAnnotateView/TopicVisibilityContext'
import WorkbenchPanel from './components/workbench/WorkbenchPanel'
import { FilePreviewModal } from './components/preview/FilePreviewModal'
import { showToast, ToastHost } from '../../components/ui/Toast'
import { isInWujie } from '../../micro/wujie'
import ClipSwitchBar from './components/clipbar/ClipSwitchBar'
import ClipStatusCheckbox from '../../components/ClipStatusCheckbox'
import ClipSwitchConfirmDialog from './components/sidebar/ClipSwitchConfirmDialog'
import TaggingTaskConfirmDialog from './components/workbench/components/TaggingTaskConfirmDialog'

import { useAnnotation } from '../../hooks/useAnnotation'
import { useClipQueue } from '../../hooks/useClipQueue'
import type { TaggingGuardApi } from '../../hooks/useTaggingTasks'
import { useDatasetClipPager } from '../../hooks/useDatasetClipPager'
import { useDatasetItemStatus } from '../../hooks/useDatasetItemStatus'
import { useClipSwitchHotkeys } from '../../hooks/useClipSwitchHotkeys'
import { useSpacePlayHotkeys } from '../../hooks/useSpacePlayHotkeys'
import { fetchPerceptionTracks } from '../../services/perceptionApi'
import { topicFrameCache } from '@/services/topicData'

/**
 * /clips/index 的 topics 白名单 + 播放门控通道列表（单一事实来源：默认 Layer 订阅的并集）
 *
 * <p>用于 isFrameReady/resumeReady 统一就绪检查：图片 + topic 都就绪才推进播放，
 * 保证 topic 和视频同步播放。模块加载时收集一次（纯数据，无副作用）。
 */
const TOPIC_CHANNELS = collectDefaultTopicChannels()

interface ViewerPageProps {
  /** 入口数据源（外部平台跳转：label / standard / dataset；null 表示默认 clip 手动流程） */
  entrySource?: EntrySource | null
}

export default function ViewerPage({ entrySource = null }: ViewerPageProps) {
  // 每实例 store Provider（与 ViewerPage 同生命周期）；内容组件经 useViewerStore 订阅共享态
  return (
    <ViewerStoreProvider entrySource={entrySource}>
      <ViewerPageContent />
    </ViewerStoreProvider>
  )
}

/**
 * ViewerShell - 路由壳层（pathless layout route element，设计 A2 / M1-2）
 *
 * <p>MainLayout 下沉至此（App 只留鉴权门禁 + RouterProvider）；ViewerPage 为 layout element
 * 常驻零 remount，中央视图经 Outlet 切换（index = NormalWorkspace / gt = GtAnnotationView）。
 * wujie 头部隐藏逻辑（NavBar isInWujie 判断）与路由正交，行为不变。
 */
export function ViewerShell({ entrySource = null }: ViewerPageProps) {
  return (
    <MainLayout>
      <ViewerPage entrySource={entrySource} />
    </MainLayout>
  )
}

function ViewerPageContent() {
  // 入口数据源从 store 读取（Provider 已注入；单一事实源）
  const entrySource = useViewerStore((s) => s.entrySource)
  /** 是否为 label 数据源入口（无版本/profile，成员 bos:/ 路径直取） */
  const isLabel = entrySource?.kind === 'label'

  // ===== 数据路径状态（store.data slice）=====
  const rootPath = useViewerStore((s) => s.rootPath)
  const setRootPath = useViewerStore((s) => s.setRootPath)

  // ===== 版本 / Profile 状态（store.data slice；列表/选中值由 DataSidebar 直接订阅）=====
  const setVersions = useViewerStore((s) => s.setVersions)
  const setProfiles = useViewerStore((s) => s.setProfiles)
  const selectedVersion = useViewerStore((s) => s.selectedVersion)
  const setSelectedVersion = useViewerStore((s) => s.setSelectedVersion)
  const setSelectedProfile = useViewerStore((s) => s.setSelectedProfile)

  // ===== 扫描状态（store.data slice）=====
  const scanning = useViewerStore((s) => s.scanning)
  const setScanning = useViewerStore((s) => s.setScanning)

  // ===== 物理文件树状态（treeRoots 归 store.data；selectedFile/刷新态归 store.ui；侧栏直接订阅）=====
  const setTreeRoots = useViewerStore((s) => s.setTreeRoots)
  const selectedFile = useViewerStore((s) => s.selectedFile)
  const setSelectedFile = useViewerStore((s) => s.setSelectedFile)
  // 手动刷新序号：递增即重触发文件树请求（刷新按钮驱动）
  const treeNonce = useViewerStore((s) => s.treeNonce)
  const setTreeRefreshing = useViewerStore((s) => s.setTreeRefreshing)
  // 刷新逻辑收敛于 store action，直接透传为回调
  const refreshTree = useViewerStore((s) => s.refreshTree)

  // ===== 数据集索引（store.data slice）=====
  const datasetIndex = useViewerStore((s) => s.datasetIndex)
  const setDatasetIndex = useViewerStore((s) => s.setDatasetIndex)
  const loading = useViewerStore((s) => s.loading)
  const setLoading = useViewerStore((s) => s.setLoading)

  // ===== 自定义标定覆盖（store.data slice；仅当前 clip 的内存态） =====
  // 版本/Profile 切换保持（索引 effect 依赖 customCalib，自动携带重载）；
  // 换 clip（handleScan）重置；页面刷新即清除
  const customCalib = useViewerStore((s) => s.customCalib)
  const setCustomCalib = useViewerStore((s) => s.setCustomCalib)
  const handleCalibChange = useCallback(
    (data: Record<string, unknown> | null, fileName: string | null) => {
      setCustomCalib(data === null || fileName === null ? null : { fileName, data })
    },
    [setCustomCalib],
  )

  // ===== 入口帧跳转（frame_sid：帧 timestamp 纳秒）=====
  // 索引加载完成后按帧时间戳定位一次；消费后清空，
  // 避免用户后续切换版本/Profile 重新加载索引时再次强制跳转
  const pendingSeekSidRef = useRef<string | undefined>(entrySource?.frameSid)

  // ===== 图片视图状态（store.camera slice）=====
  const selectedCameraId = useViewerStore((s) => s.selectedCameraId)
  const setSelectedCameraId = useViewerStore((s) => s.setSelectedCameraId)

  // ===== 点云视图状态（store.pointCloud slice）=====
  const selectedLidarIds = useViewerStore((s) => s.selectedLidarIds)
  const setSelectedLidarIds = useViewerStore((s) => s.setSelectedLidarIds)
  const setPcTotalPoints = useViewerStore((s) => s.setTotalPoints)
  const pcColorMode = useViewerStore((s) => s.colorMode)

  // ===== 点云标注状态（store.annotation：标注开关 + 已完成折线） =====
  const annotationEnabled = useViewerStore((s) => s.annotationEnabled)
  const setAnnotationEnabled = useViewerStore((s) => s.setAnnotationEnabled)
  const clearLines = useViewerStore((s) => s.clearLines)

  // 标注播放锁镜像（useAnnotation 创建于 handleTogglePlay 之后，用 ref 桥接）
  const playbackLockedRef = useRef(false)

  // ===== 共享状态（store.frameClock）=====
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const setCurrentFrameIndex = useViewerStore((s) => s.setCurrentFrameIndex)

  // ===== 视图模式状态（store.ui：快速标注 / 九宫格 / 主画面 / 点云） =====
  const viewMode = useViewerStore((s) => s.viewMode)
  const setViewMode = useViewerStore((s) => s.setViewMode)

  // ===== 播放倍速（store.frameClock；主时钟帧间隔 + 视频 playbackRate 同速驱动） =====
  const playbackSpeed = useViewerStore((s) => s.speed)
  const setPlaybackSpeed = useViewerStore((s) => s.setSpeed)

  // ===== 快速标注视图相机清单（store.camera slice；默认前视 2 路，用户可添加/移除其余 4 路） =====
  // 状态提升到顶层：播放门控（activeCameraIds）与预取清单（viewTargetCameras）
  // 必须与相机条显示清单完全一致；且视图切换会卸载 QuickAnnotateView，状态不能放其内部
  const quickCameraIds = useViewerStore((s) => s.quickCameraIds)

  // ===== 投影开关状态（store.ui：播放时自动关闭/置灰，停止后恢复原态） =====
  const projectionEnabled = useViewerStore((s) => s.projectionEnabled)
  // 开关逻辑收敛于 store action，直接透传为回调
  const toggleProjection = useViewerStore((s) => s.toggleProjection)

  // ===== 沉浸模式（store.ui：隐藏标题栏 / 左栏数据面板 / 右栏工作台，最大化主视区） =====
  // ViewerLayout 依据此值控制三区域显隐（state-lift-state）
  const focusMode = useViewerStore((s) => s.focusMode)
  const setFocusMode = useViewerStore((s) => s.setFocusMode)
  const toggleFocus = useViewerStore((s) => s.toggleFocus)

  // Esc 仅退出沉浸模式（不进入）：退出是幂等操作，不会与输入框/弹窗的 Esc 关闭冲突
  // setFocusMode 为稳定 store action，监听只注册一次
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setFocusMode])

  // ===== 扫描路径（v2：列出可用版本） =====
  const handleScan = useCallback(async (path: string) => {
    setScanning(true)
    try {
      const list = await fetchVersions(path)
      setRootPath(path)
      // 换 clip：重置自定义标定（仅作用于当前 clip）
      setCustomCalib(null)
      setVersions(list)
      if (list.length === 0) {
        // 错误统一走顶部居中 Toast（与 PingCode 查询等接口错误展示一致）
        showToast('该路径下未找到标准化版本（clip_standardization/）', 6000)
      } else {
        // 默认选 latest，否则第一个版本
        const latest = list.find((v) => v.isLatest) ?? list[0]
        setSelectedVersion(latest.name)
      }
    } catch (err) {
      showToast(`扫描失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
      setVersions([])
    } finally {
      setScanning(false)
    }
  }, [setScanning, setRootPath, setCustomCalib, setVersions, setSelectedVersion])

  // ===== standard 入口：预填路径后自动触发一次默认标准解析（版本/Profile 链路） =====
  useEffect(() => {
    if (entrySource?.kind !== 'standard') return
    void handleScan(entrySource.clipRoot)
  }, [entrySource, handleScan])

  // ===== 文件树/预览的有效根路径：label 用索引返回的 clipRoot（后端取自 clip_addr），其余链路用输入路径 =====
  const effectiveClipRoot = isLabel ? datasetIndex?.clipRoot ?? '' : rootPath

  // ===== 加载物理文件树（随 effectiveClipRoot 变化；treeNonce 递增即手动刷新重拉） =====
  useEffect(() => {
    if (!effectiveClipRoot) {
      setTreeRoots([])
      setSelectedFile(null)
      return
    }
    let cancelled = false
    setTreeRefreshing(true)
    fetchTree(effectiveClipRoot)
      .then((tree) => {
        if (!cancelled) setTreeRoots(tree)
      })
      .catch(() => {
        if (!cancelled) setTreeRoots([])
      })
      .finally(() => {
        if (!cancelled) setTreeRefreshing(false)
      })
    return () => {
      cancelled = true
    }
  }, [effectiveClipRoot, treeNonce, setTreeRoots, setSelectedFile, setTreeRefreshing])

  // ===== 选择版本后加载 Profile =====
  useEffect(() => {
    if (!rootPath || !selectedVersion) {
      setProfiles([])
      setSelectedProfile('')
      return
    }
    let cancelled = false
    fetchProfiles(rootPath, selectedVersion)
      .then((result) => {
        if (cancelled) return
        setProfiles(result.profiles)
        // 默认 profile：优先 label_10hz（常用标注对齐版本），无则回退 primary / 第一个
        const names = result.profiles.map((p) => p.name)
        setSelectedProfile(
          names.includes('label_10hz')
            ? 'label_10hz'
            : result.primary || result.profiles[0]?.name || '',
        )
      })
      .catch((err) => {
        if (cancelled) return
        setProfiles([])
        setSelectedProfile('')
        showToast(`Profile 加载失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
      })
    return () => {
      cancelled = true
    }
  }, [rootPath, selectedVersion, setProfiles, setSelectedProfile])

  // ===== 统一数据源（store.data slice：deriveSource 在相关 action 内同步重算，单一事实源）=====
  const source = useViewerStore((s) => s.source)

  // ===== 加载数据集索引（统一按 source 路由 clip / label）=====
  useEffect(() => {
    // 切数据源：清空 label 直连签名缓存（防止跨数据集复用错误签名）
    clearLabelSignedUrlCache()
    if (!source) {
      setDatasetIndex(null)
      return
    }
    // 立即清空旧 datasetIndex，避免下游 hook 在 source 已变 / datasetIndex 未更新的时间窗内
    // 用旧帧句柄 + 新 source 去拉数据，造成画面闪烁。
    // @vercel-react-best-practices/avoid-race-conditions: source 变化即作废旧数据
    setDatasetIndex(null)
    setLoading(true)
    let cancelled = false
    // 切换 source（profile/clip/label）时中断旧索引请求：旧请求继续跑完会占用
    // 同域并发连接，阻塞新 profile 的索引与图像请求，造成「切换 profile 后加载变慢」
    const controller = new AbortController()

    // 本次请求是否携带自定义标定：失败时据此决定是否回退默认标定并重载
    const withCustomCalib = source.kind === 'clip' && customCalib !== null

    const request =
      source.kind === 'label'
        ? fetchLabelIndex(source.rawUrl, controller.signal)
        // 传入 topic 白名单：后端在 frames[].topics 携带标准化对齐句柄，
        // 播放门控 / 预取 / 渲染统一按句柄寻址，所有数据源天然对齐
        : fetchClipIndex(source.clipRoot, source.version, source.profile, TOPIC_CHANNELS, controller.signal,
            customCalib?.data)

    request
      .then((index) => {
        if (cancelled) return
        setDatasetIndex(index)
        // 自定义标定反馈：首条为加载成功提示（绿色），其余为通道告警（合并为一条中性色）；
        // 红色 toast 仅保留给真实错误（回退默认标定、文件非法等）
        const calibMsgs = index.calibWarnings
        if (calibMsgs && calibMsgs.length > 0) {
          showToast(calibMsgs[0], 6000, 'success')
          if (calibMsgs.length > 1) {
            showToast(calibMsgs.slice(1).join('；'), 6000, 'info')
          }
        }
        // 自动选中第一个有数据的相机
        const firstCamera = index.cameras.find((c) => c.id === 'front_wide') ?? index.cameras[0]
        if (firstCamera) setSelectedCameraId(firstCamera.id)
        // 自动选中第一个有数据的 Lidar
        const firstFrame = index.frames[0]
        if (firstFrame) {
          const firstLidar = index.lidars.find((l) => !!firstFrame.pointClouds[l.id])
          if (firstLidar) setSelectedLidarIds(new Set([firstLidar.id]))
        }
        // 入口帧跳转：frame_sid 命中帧时间戳则直接定位；未命中（或无参数）回退首帧
        const seekSid = pendingSeekSidRef.current
        pendingSeekSidRef.current = undefined
        if (seekSid) {
          const target = index.frames.findIndex((f) => f.timestamp === seekSid)
          if (target >= 0) {
            setCurrentFrameIndex(target)
          } else {
            showToast(`未找到帧 ${seekSid}，已定位到首帧`, 6000)
            setCurrentFrameIndex(0)
          }
        } else {
          setCurrentFrameIndex(0)
        }
      })
      .catch((err) => {
        // AbortError：source 已切换，旧索引请求被主动中断，直接忽略
        if (cancelled || err instanceof DOMException && err.name === 'AbortError') return
        console.warn(`[ViewerPage][loadIndex] FAIL:`, err)
        const msg = err instanceof Error ? err.message : '未知错误'
        if (withCustomCalib) {
          // 自定义标定不被后端接受（如 400 结构错误）：清空覆盖，
          // customCalib 变化触发本 effect 以默认标定自动重载
          setCustomCalib(null)
          showToast(`自定义标定加载失败，已回退默认标定：${msg}`, 6000)
        } else {
          showToast(`数据加载失败：${msg}`, 6000)
        }
        setDatasetIndex(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [source, customCalib, setDatasetIndex, setLoading, setCurrentFrameIndex, setCustomCalib, setSelectedCameraId, setSelectedLidarIds])

  // ===== 派生数据 =====

  const selectedCamera = useMemo<CameraInfo | undefined>(
    () => datasetIndex?.cameras.find((c) => c.id === selectedCameraId),
    [datasetIndex, selectedCameraId],
  )

  const currentFrame = useMemo(
    () => datasetIndex?.frames[currentFrameIndex],
    [datasetIndex, currentFrameIndex],
  )

  // ===== 主画面视频（有 camera_video 数据时中间大图换视频播放，按相机粒度降级） =====
  const cameraVideo = useCameraVideo({
    clipRoot: source?.kind === 'clip' ? source.clipRoot : null,
    camera: selectedCamera,
    frames: datasetIndex?.frames,
  })
  // 桥接 hook 输出写 store.camera（hook 本身零改动）：useCameraVideo 每渲染返回新对象，
  // 解构按字段级 deps 写入，避免对象恒等导致无限写循环；markFailed/resign 为稳定回调
  const setCameraVideo = useViewerStore((s) => s.setCameraVideo)
  const {
    status: cvStatus,
    videoUrl: cvVideoUrl,
    pts: cvPts,
    geometry: cvGeometry,
    expected: cvExpected,
    markFailed: cvMarkFailed,
    resign: cvResign,
  } = cameraVideo
  useEffect(() => {
    setCameraVideo({
      status: cvStatus,
      videoUrl: cvVideoUrl,
      pts: cvPts,
      geometry: cvGeometry,
      expected: cvExpected,
      markFailed: cvMarkFailed,
      resign: cvResign,
    })
  }, [cvStatus, cvVideoUrl, cvPts, cvGeometry, cvExpected, cvMarkFailed, cvResign, setCameraVideo])
  /**
   * 视频模式生效：主画面视图 + 当前相机「预期有视频」（含加载中）。
   *
   * 关键：切相机时新视频尚在加载（status=loading）也视为视频模式生效，
   * 避免瞬间退出视频模式 → 唤醒图片追帧洪泛（startSecondaryPlaybackMulti + strictWait）
   * 抢光同域 BOS 并发连接 → 新视频 Range 请求被饿死、长 loading，且视频越加载不出
   * 视频模式越保持关闭、图片越抢带宽的自强化卡死。
   * 仅当视频确认缺失/失败降级（expected=false）才退出视频模式，恢复图片机器。
   */
  const videoModeActive = viewMode === 'main' && cameraVideo.expected
  // render 阶段镜像：供起播异步回调读取最新视频模式，避免旧闭包把暂停态踩回
  const videoModeActiveRef = useRef(videoModeActive)
  videoModeActiveRef.current = videoModeActive

  /** 所有帧中至少有一帧有图片的相机 ID 集合（用于过滤侧边栏） */
  const availableCameraIds = useMemo<Set<string>>(() => {
    if (!datasetIndex) return new Set()
    const ids = new Set<string>()
    for (const frame of datasetIndex.frames) {
      for (const cameraId of Object.keys(frame.images)) {
        ids.add(cameraId)
      }
    }
    return ids
  }, [datasetIndex])

  /** 可见相机列表（过滤后有数据） */
  const visibleCameras = useMemo<CameraInfo[]>(
    () => datasetIndex?.cameras.filter((c) => availableCameraIds.has(c.id)) ?? [],
    [datasetIndex, availableCameraIds],
  )

  /** 辅助相机列表（除当前主相机外的可见相机，供主画面/点云视图侧栏使用） */
  const secondaryCameras = useMemo<CameraInfo[]>(
    () => visibleCameras.filter((c) => c.id !== selectedCameraId),
    [visibleCameras, selectedCameraId],
  )

  const totalFrames = datasetIndex?.frames.length ?? 0

  // ===== 活跃相机列表（随视图模式变化，驱动多路同步播放门控）=====
  const activeCameraIds = useMemo<string[]>(() => {
    switch (viewMode) {
      case 'quick':
        // 与快速标注视图相机条显示清单（quickCameraIds）保持一致：
        // 播放追帧的相机必须 = 画面显示的相机，否则显示的相机无人追帧，一直「加载中」
        return quickCameraIds.filter((id) => availableCameraIds.has(id))
      case 'grid':
        return visibleCameras.map((c) => c.id)
      case 'point':
        return [selectedCameraId, ...secondaryCameras.slice(0, 2).map((c) => c.id)].filter(Boolean)
      case 'main':
      default:
        return [selectedCameraId, ...secondaryCameras.slice(0, 8).map((c) => c.id)].filter(Boolean)
    }
  }, [viewMode, quickCameraIds, visibleCameras, secondaryCameras, selectedCameraId, availableCameraIds])

  /** 活跃相机中的次相机 ID 列表（主相机由预下载链独立管理）*/
  const activeSecondaryIds = useMemo(
    () => activeCameraIds.filter((id) => !PRIMARY_CAMERA_IDS.has(id)),
    [activeCameraIds],
  )
  /** 是否有活跃次相机（决定是否启用严格等待模式）*/
  const hasSecondary = activeSecondaryIds.length > 0

  // ===== 帧播放器（多相机分区缓存，必须在 usePlayback 之前，以便传入 isFrameReady） =====

  const framePlayer = useFramePlayer({
    source,
    datasetIndex,
    cameraId: selectedCameraId,
    currentFrameIndex,
  })

  // 视频优先：主画面检测到视频（含加载中）即暂停背景图片预取链，
  // 把 BOS 同域连接与带宽让给视频 Range 请求；离开主画面或视频降级时恢复
  useEffect(() => {
    framePlayer.setPrefetchPaused(videoModeActive)
  }, [videoModeActive, framePlayer.setPrefetchPaused])


  // ===== GT 路由态（useLocation 派生；壳层常驻，路由切换不 remount）=====
  // 声明置于播放段之前：isFramePlayable 关键帧谓词 / usePlayback GT 节拍依赖 isGt（设计 §4.7 / M5-2）；
  // 亦在 dataSidebar 之前：左栏 Labels tab 注入依赖 isGt（设计 §3.1 / M1-7）
  const location = useLocation()
  const isGt = location.pathname === '/gt'
  const navigate = useNavigate()
  const handleEnterGt = useCallback(() => navigate('/gt'), [navigate])

  // GT 关键帧域（kfIndices 由 useGtFrame/GtFrameAligner 供给，M1-4；全派生非写死）
  const gtKfIndices = useViewerStore((s) => s.gtDomain?.kfIndices)
  // GT 类型（左栏 Labels 列表按插件解析：objects3d=GtObjectList / avm=AvmShapeList，v18 P1）
  const gtType = useViewerStore((s) => s.gtDomain?.type)
  /** 关键帧索引 Set：稀疏可播谓词 O(1) 查询（设计 §4.7） */
  const gtKfSet = useMemo(() => new Set(gtKfIndices ?? []), [gtKfIndices])
  /** 最大相邻关键帧间隔：自适应跳过守卫（防稀疏间隔 >50 被默认 MAX_SKIPS_PER_TICK 截断，M5-2） */
  const gtMaxKfGap = useMemo(() => {
    if (!gtKfIndices || gtKfIndices.length < 2) return 0
    let max = 0
    for (let i = 1; i < gtKfIndices.length; i++) {
      max = Math.max(max, gtKfIndices[i] - gtKfIndices[i - 1])
    }
    return max
  }, [gtKfIndices])

  // ===== 播放控制 =====

  const handleAdvance = useCallback((nextIndex: number) => {
    setCurrentFrameIndex(nextIndex)
  }, [setCurrentFrameIndex])

  const isFramePlayable = useCallback(
    (frameIndex: number) => {
      // GT 稀疏可播（设计 §4.7）：非关键帧不进入播放域；关键帧仍走原图片检查
      if (isGt && !gtKfSet.has(frameIndex)) return false
      // GT 失败 / 超时帧跳过（点云或 GT JSON 任一哨兵命中 → 不可播，播放继续推进）
      if (isGt && (gtMainBridge.pcdFailed?.(frameIndex) || gtMainBridge.gtJsonFailed?.(frameIndex))) {
        return false
      }
      const frame = datasetIndex?.frames[frameIndex]
      if (!frame) return false
      // 任意活跃相机有图且未失败即可播放
      for (const camId of activeCameraIds) {
        if (!frame.images[camId]) continue
        if (framePlayer.isFrameFailedOf(camId, frameIndex)) continue
        return true
      }
      return false
    },
    [isGt, gtKfSet, datasetIndex, activeCameraIds, framePlayer],
  )

  // Bug fix: 主相机优先 —— isFrameReady/resumeReady 只检查核心相机（selectedCameraId + 前 2 路次相机）
  // 避免任意一路慢相机导致 strict-wait 永不恢复
  const coreCameraIds = useMemo(
    () => [selectedCameraId, ...activeSecondaryIds.slice(0, 2)].filter(Boolean) as string[],
    [selectedCameraId, activeSecondaryIds],
  )

  // 统一就绪检查：图片 + topic 都就绪才推进播放，保证 topic 和视频同步播放
  // topic 就绪检查只查前端 LRU 缓存（TopicFrameCache.has），零网络开销
  //
  // topic 门控按 /clips/index 返回的对齐句柄判定（frames[i].topics）：
  //   - 句柄为 null/缺失：该帧该通道无对齐数据 → 直接放行（绝不等待不存在的句柄，防死锁）
  //   - 有句柄：查缓存是否命中句柄内的 frameId（预取填充）
  //   - 索引无 topics 字段（旧后端兜底）：退化为旧的整路 hasOrMissing 判定
  const isTopicHandlesReady = useCallback(
    (frameIndex: number): boolean => {
      if (source?.kind !== 'clip') return true
      const frame = datasetIndex?.frames[frameIndex]
      const frameId = frame?.timestamp
      if (!frameId) return false
      const { clipRoot, version } = source
      const topicsMap = frame.topics
      for (const tp of TOPIC_CHANNELS) {
        const handle = topicsMap?.[tp]
        if (handle == null) {
          if (topicsMap == null) {
            // 兜底：索引未返回 topics 字段 → 旧门控（整路缓存命中或确认无数据）
            if (!topicFrameCache.hasOrMissing(clipRoot, version, tp, frameId)) {
              return false
            }
          }
          // 句柄模式下该帧无该通道对齐数据：放行
          continue
        }
        const handleFrameId = handle.slice(handle.lastIndexOf('#') + 1) || frameId
        if (!topicFrameCache.hasOrMissing(clipRoot, version, tp, handleFrameId)) {
          return false
        }
      }
      return true
    },
    [source, datasetIndex],
  )

  const isFrameReady = useCallback(
    (frameIndex: number) => {
      const frame = datasetIndex?.frames[frameIndex]
      const frameId = frame?.timestamp
      if (!framePlayer.isAllCamerasReady(frameIndex, coreCameraIds)) {
        return false
      }
      if (!frameId) return false
      if (!isTopicHandlesReady(frameIndex)) return false
      // GT 专属：点云 + GT JSON 也就绪才推进（其他页面 bridge 为 null → 放行，行为不变）；
      // 未就绪时幂等触发预取，防「无人启动加载 → 门控死锁」
      if (isGt) {
        const pcdOk = gtMainBridge.pcdReady?.(frameIndex) ?? true
        const gtOk = gtMainBridge.gtJsonReady?.(frameIndex) ?? true
        if (!pcdOk || !gtOk) {
          gtMainBridge.kickPcdPrefetch?.(frameIndex)
          gtMainBridge.kickGtPrefetch?.(frameIndex)
          return false
        }
      }
      return true
    },
    [framePlayer, coreCameraIds, datasetIndex, isTopicHandlesReady, isGt],
  )

  const handleStall = useCallback((stalledFrame: number) => {
    console.warn(`[playback] 帧推进停滞超时，等待帧: ${stalledFrame}`)
  }, [])

  const playback = usePlayback(
    totalFrames,
    currentFrameIndex,
    handleAdvance,
    isFramePlayable,
    // 视频模式门控放宽（R8）：小图不参与同步播放，不等图片/topic 缓存，主时钟自由推进
    // GT 页例外：即便视频模式也须等帧数据（点云 + GT JSON）就绪才切帧
    videoModeActive && !isGt ? () => true : isFrameReady,
    handleStall,
    // 有活跃次相机时启用严格等待：缓存未就绪即停播 loading，攒够 resumeThreshold 帧可播才恢复
    // 末尾剩余帧不足阈值时，全部就绪即可恢复（避免到末尾卡死）
    // 视频模式关闭严格等待（小图冻结，不追帧）
    // GT 页恒严格等待：下一帧数据未就绪即停住（不软等待 150ms 强推），就绪即恢复
    isGt || (hasSecondary && !videoModeActive),
    (from) => {
      // GT 单帧就绪即恢复（关键帧步率 2Hz + 预取窗口 ±2，不攒连续就绪阈值）
      if (isGt) return isFrameReady(from)
      // 图片连续就绪
      const imageReady = framePlayer.getConsecutiveReadyAll(from, coreCameraIds)
      // topic 连续就绪（按对齐句柄判定，与 isFrameReady 同源）
      let topicReady = 0
      if (source?.kind === 'clip' && datasetIndex) {
        for (let i = from; i < totalFrames; i++) {
          if (!isTopicHandlesReady(i)) break
          topicReady++
        }
      } else {
        topicReady = imageReady
      }
      const ready = Math.min(imageReady, topicReady)
      return ready >= framePlayer.resumeThreshold || from + ready >= totalFrames
    },
    playbackSpeed,
    // GT 基础节拍 500ms（2Hz 关键帧步率，设计 §4.7）；普通 100ms 逐行不变
    isGt ? 500 : 100,
    // 自适应跳过守卫：上限 ≥ 派生最大关键帧间隔 + 1（防稀疏域截断，M5-2）
    isGt ? Math.max(50, gtMaxKfGap + 1) : 50,
  )

  // ===== 播放/暂停 =====
  const handleTogglePlay = useCallback(() => {
    // 漏检标注态：锁定播放，禁止起播（暂停仍允许，防御性保留）
    if (playbackLockedRef.current && !playback.isPlaying) return
    if (playback.isPlaying) {
      playback.pause()
      return
    }
    // 有活跃次相机：合并起播加载 30 帧（loading），完成后播放
    // 视频模式跳过（R8）：小图不追帧，无起播缓冲门槛，直接起播
    if (hasSecondary && !videoModeActive) {
      if (framePlayer.isStarting) return
      // Bug fix: 起播期间暂停主相机预下载链，避免抢 BOS 带宽，起播完成后恢复
      framePlayer.setPrefetchPaused(true)
      void framePlayer.startSecondaryPlaybackMulti(activeSecondaryIds, currentFrameIndex).then((ok) => {
        // 按最新视频模式恢复：起播期间视频变为 expected 时保持暂停（视频优先）
        framePlayer.setPrefetchPaused(videoModeActiveRef.current)
        if (ok) playback.play()
      })
      return
    }
    playback.play()
  }, [playback, framePlayer, currentFrameIndex, hasSecondary, activeSecondaryIds, videoModeActive])

  // ===== 视图切换 / 快速标注相机清单变化：播放中按新活跃次相机清单重启合并追帧 =====
  // 追帧循环在起播时以当时的 activeSecondaryIds 固化（fire-and-forget），
  // 视图切换（或快速标注视图增删相机）后播放门控（coreCameraIds）所需的相机可能无人追帧，
  // strictWait 持续等待且恢复门槛永远攒不够 → 播放停止。
  // 播放中用新清单重启追帧：已缓存相机走续播分支不清缓存，无缝衔接。
  useEffect(() => {
    // 视频模式不起次相机追帧（R8）；降级回 canvas 时 videoModeActive 变 false 自动恢复
    if (!playback.isPlaying || !hasSecondary || videoModeActive) return
    console.log(`[viewswitch] 播放中活跃相机变化，重启追帧 viewMode=${viewMode} secondaries=${activeSecondaryIds.join(',')}`)
    void framePlayer.startSecondaryPlaybackMulti(activeSecondaryIds, currentFrameIndex)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, activeSecondaryIds, videoModeActive])

  // ===== 投影融合（状态提升：开关 + 播放自动关闭，数据按当前视角懒加载） =====

  /** 当前视角需要显示的相机列表（当前帧/投影只针对这些相机加载，切视角即收敛，性能优化） */
  const viewTargetCameras = useMemo<CameraInfo[]>(() => {
    switch (viewMode) {
      case 'quick':
        // 与 activeCameraIds 的 quick 分支同源：只显示（并预取）相机条清单内的相机
        return visibleCameras.filter((c) => quickCameraIds.includes(c.id))
      case 'point':
        return secondaryCameras.slice(0, 2)
      case 'grid':
      case 'main':
      default:
        // grid 与 main 共用同一稳定引用（同一组可见相机）：切视图不改变 cameras 引用，
        // useCurrentFrames / useFusionProjection 不重跑 → 杜绝清空投影/重复拉帧造成的黑屏闪烁。
        // 显示顺序与大图/rail 布局由 CameraStage 布局层处理，数据层不感知视图差异。
        return visibleCameras
    }
  }, [viewMode, quickCameraIds, visibleCameras, secondaryCameras])

  /** 投影实际生效态：开启 && 非播放（播放时自动关闭，停止后恢复 projectionEnabled 原态） */
  const projectionActive = projectionEnabled && !playback.isPlaying

  /** 当前视角各相机格子的「当前帧」（非播放始终同步当前帧；播放冻结，停止后防抖 600ms） */
  const pausedFrames = useCurrentFrames({
    source,
    datasetIndex,
    currentFrameIndex,
    cameras: viewTargetCameras,
    isPlaying: playback.isPlaying,
  })

  /** 播放中：从 framePlayer 多路缓存同步构建帧 Map（帧已被追帧循环缓存，isFrameReady 保证就绪） */
  const playingFrames = useMemo(() => {
    if (!playback.isPlaying) return new Map<string, ImageBitmap>()
    const map = new Map<string, ImageBitmap>()
    for (const cam of viewTargetCameras) {
      const bmp = framePlayer.getFrameOf(cam.id, currentFrameIndex)
      if (bmp) map.set(cam.id, bmp)
    }
    return map
  }, [playback.isPlaying, currentFrameIndex, framePlayer.getFrameOf, viewTargetCameras])

  /**
   * 暂停优先读播放缓存：暂停瞬间 framePlayer 已持有当前帧位图（播放门控保证就绪），
   * 直接显示，避免 useCurrentFrames 先展示其冻结的旧帧、再防抖 600ms 重新拉取造成的「画面刷新跳变」。
   * 缓存未命中（如被 LRU 淘汰）时回退 useCurrentFrames 主动拉取。
   *
   * 注意：不持有位图所有权（不 close），且过滤已被 LRU 淘汰关闭的位图（width===0），避免绘制黑屏。
   */
  const mergedPausedFrames = useMemo(() => {
    if (playback.isPlaying || pausedFrames.size === 0) return pausedFrames
    const map = new Map<string, ImageBitmap>()
    for (const cam of viewTargetCameras) {
      const cached = framePlayer.getFrameOf(cam.id, currentFrameIndex)
      if (cached && cached.width > 0) {
        map.set(cam.id, cached)
        continue
      }
      const paused = pausedFrames.get(cam.id)
      if (paused) map.set(cam.id, paused)
    }
    return map
  }, [playback.isPlaying, pausedFrames, currentFrameIndex, framePlayer.getFrameOf, viewTargetCameras])

  /** 当前帧 Map：播放时从 framePlayer 缓存同步读取，暂停时优先播放缓存、未命中回退主动拉取
   *  视频模式播放中走冻结的 pausedFrames（R8：小图冻结在起播帧，暂停/seek 后防抖刷新） */
  const currentFrames =
    playback.isPlaying && !videoModeActive ? playingFrames : mergedPausedFrames
  // 桥接当前帧 Map 写 store.camera（播放中每帧新 Map → 每帧写入；消费者 task8 窄订阅）
  const setCurrentFrames = useViewerStore((s) => s.setCurrentFrames)
  useLayoutEffect(() => {
    setCurrentFrames(currentFrames)
  }, [currentFrames, setCurrentFrames])

  /** 当前视角各相机的「点云投影」结果（投影开启且非播放才计算，防抖 600ms 与当前帧对齐） */
  const projections = useFusionProjection({
    source,
    datasetIndex,
    currentFrameIndex,
    lidarIds: selectedLidarIds,
    cameras: viewTargetCameras,
    enabled: projectionActive,
    colorMode: mapEngineColorMode(pcColorMode),
  })
  // 桥接投影结果写 store.camera（hook 本身零改动；Map 恒等稳定，仅变化时写入）
  const setProjections = useViewerStore((s) => s.setProjections)
  useEffect(() => {
    setProjections(projections)
  }, [projections, setProjections])

  // ===== 点云数据（播放时冻结，避免 3D 面板重载） =====
  //
  // 两种模式：
  //   - 后端代理：useMemo 同步构造后端 URL（保持原路径零改动）
  //   - BOS 直连：签名是异步的，effect 异步拉字节 + objectURL
  //     （objectURL 在下一批加载前保持有效，播放冻结期间不会失效）
  //     label 天然直连（成员为独立对象）；clip 直连仍受开关约束
  const directLidar =
    !!source &&
    (source.kind === 'label' || (BOS_DIRECT_MEMBERS && isBosClipRoot(source.clipRoot)))

  // 后端代理 URL 清单（播放冻结逻辑逐行保留于 hook 内部；输出桥接写 store）
  const syncLidarUrls = useLidarUrls({
    directLidar,
    datasetIndex,
    currentFrame,
    selectedLidarIds,
    source,
    isPlaying: playback.isPlaying,
  })

  const [directLidarUrls, setDirectLidarUrls] = useState<PointCloudItem[]>([])
  useEffect(() => {
    // 非直连或播放中冻结：不重载也不作废上一批
    if (!directLidar || playback.isPlaying) return

    // 直连：签名 → Range GET → objectURL（竞态防护：cancelled 标志 + 过期 URL 即时释放；
    // setState 在 Promise.all 之后执行，避免 effect 同步 setState 引发级联渲染）
    let cancelled = false
    const objectUrls: string[] = []
    void (async () => {
      const refs =
        datasetIndex && currentFrame && source
          ? Array.from(selectedLidarIds)
              .sort()
              .map((id) => ({ id, ref: currentFrame.pointClouds[id] }))
              .filter((x): x is { id: string; ref: string } => !!x.ref)
          : []

      const items: PointCloudItem[] = []
      await Promise.all(
        refs.map(async ({ id, ref }) => {
          // label 直连：签名 → 整对象 GET；clip 直连：签名 → Range GET
          const buf =
            source!.kind === 'label'
              ? await fetchLabelBufferDirect(ref)
              : await fetchMemberBufferDirect(source!.clipRoot, source!.version, ref)
          if (!buf) return
          const url = URL.createObjectURL(new Blob([buf]))
          if (cancelled) {
            URL.revokeObjectURL(url)
            return
          }
          objectUrls.push(url)
          items.push({ id, url })
        }),
      )
      if (cancelled) return
      items.sort((a, b) => a.id.localeCompare(b.id))
      setDirectLidarUrls(items)
    })()
    return () => {
      cancelled = true
      for (const u of objectUrls) URL.revokeObjectURL(u)
    }
  }, [directLidar, datasetIndex, currentFrame, selectedLidarIds, source, playback.isPlaying])

  const lidarUrls = directLidar ? directLidarUrls : syncLidarUrls
  // 桥接合并 PCD 清单写 store.pointCloud（冻结 ref / 直连异步 effect 留本页；
  // 消费者 task8 selector 化，store 暂为只写投影）
  const setLidarUrls = useViewerStore((s) => s.setLidarUrls)
  useEffect(() => {
    setLidarUrls(lidarUrls)
  }, [lidarUrls, setLidarUrls])

  // ===== 交互回调 =====

  const handleSeek = useCallback(
    (frame: number) => {
      playback.pause()
      // 有活跃次相机：作废合并追帧并清空缓存，seek 目标帧由 MainDisplay 单帧显示
      if (hasSecondary) {
        framePlayer.resetSecondaryPlaybackMulti(true, activeSecondaryIds)
      }
      setCurrentFrameIndex(frame)
    },
    [playback, framePlayer, hasSecondary, activeSecondaryIds, setCurrentFrameIndex],
  )

  const handleSelectCamera = useCallback(
    (cameraId: string) => {
      if (cameraId !== selectedCameraId) {
        playback.pause()
        // 有活跃次相机：作废合并追帧并清空缓存，避免后台继续追旧相机
        if (hasSecondary) {
          framePlayer.resetSecondaryPlaybackMulti(true, activeSecondaryIds)
        }
      }
      setSelectedCameraId(cameraId)
    },
    [selectedCameraId, playback, framePlayer, hasSecondary, activeSecondaryIds, setSelectedCameraId],
  )

  const handlePcLoadComplete = useCallback((info: { totalPoints: number }) => {
    setPcTotalPoints(info.totalPoints)
  }, [setPcTotalPoints])

  // ===== 感知输出（store.annotation；clip 内 topic 数据，暂用 demo，后续对接接口） =====
  const perceptionTracks = useViewerStore((s) => s.perceptionTracks)
  const setPerceptionTracks = useViewerStore((s) => s.setPerceptionTracks)
  useEffect(() => {
    if (!source) {
      setPerceptionTracks([])
      return
    }
    let cancelled = false
    fetchPerceptionTracks(source).then((tracks) => {
      if (!cancelled) setPerceptionTracks(tracks)
    })
    return () => {
      cancelled = true
    }
  }, [source, setPerceptionTracks])

  // ===== 标注功能 Hook（ViewerPage 零 useState 侵入，仅此一行） =====
  // getFrameTimestamp：标注帧号 1-based → datasetIndex.frames 0-based（frames[f-1].timestamp）
  // clipNo 桥接 ref：annotation 创建早于 clipQueue（clipQueue 依赖 hasEditingDrafts(annotation)），
  // 故先声明 ref、clipQueue 就绪后赋值，标注状态回传提交时读取
  const annotationClipNoRef = useRef<string | undefined>(undefined)
  const annotation = useAnnotation({
    currentFrame: currentFrameIndex,
    totalFrames,
    isPlaying: playback.isPlaying,
    onSeek: handleSeek,
    onPause: playback.pause,
    source,
    perceptionTracks,
    getClipNo: () => annotationClipNoRef.current,
    getFrameTimestamp: useCallback(
      (frame1: number) => datasetIndex?.frames[frame1 - 1]?.timestamp ?? '',
      [datasetIndex],
    ),
    // 误检区间归档逐帧拉取 topic 真实坐标的查询 id：
    // 优先标准化对齐行句柄（topics 通道 '路径#frameId'），缺失兜底帧时间戳（后端最近邻）
    getFrameTopicId: useCallback(
      (frame1: number) => {
        const frame = datasetIndex?.frames[frame1 - 1]
        if (!frame) return ''
        const handle = frame.topics?.['perception/em/obstacles']
        if (handle) {
          const hashIdx = handle.lastIndexOf('#')
          if (hashIdx >= 0 && hashIdx < handle.length - 1) return handle.slice(hashIdx + 1)
        }
        return frame.timestamp
      },
      [datasetIndex],
    ),
  })

  // ===== 行为引擎句柄注册（非响应式；store slice actions 经 engines 委托 imperative 调用）=====
  const registerEngines = useViewerStore((s) => s.registerEngines)
  registerEngines({ framePlayer, annotation, playback })

  // 漏检标注态 → 锁定播放（漏检标注下无法播放；annotation 创建晚于 handleTogglePlay，用 ref 桥接）
  useEffect(() => {
    playbackLockedRef.current = annotation.playbackLocked
  }, [annotation.playbackLocked])

  // ===== 多 Clip 队列（队列驱动 rootPath，rootPath 驱动现有链路）=====
  // 激活 = 暂停播放 + 复用 handleScan 重新走版本/Profile 默认解析（不沿用旧选择）；
  // 切换前若存在编辑中草稿 → 弹确认对话框（已保存草稿按 clip 持久化不丢）
  const handleClipActivate = useCallback(
    (clipRoot: string) => {
      playback.pause()
      void handleScan(clipRoot)
    },
    [playback, handleScan],
  )

  // 打标任务守卫（由 WorkbenchPanel 注册）：存在进行中打标任务时切换 clip 需拦截确认。
  // state 驱动确认弹窗渲染；ref 供 hasEditingDrafts 闭包读取最新快照
  const [tagGuard, setTagGuard] = useState<TaggingGuardApi | null>(null)
  const tagGuardRef = useRef<TaggingGuardApi | null>(null)
  const handleRegisterTagGuard = useCallback((guard: TaggingGuardApi | null) => {
    tagGuardRef.current = guard
    setTagGuard(guard)
  }, [])

  const hasEditingDrafts = useCallback(
    () =>
      annotation.drafts.some((d) => d.status !== 'generated') ||
      annotation.active !== null ||
      (tagGuardRef.current?.hasDiscard ?? tagGuardRef.current?.hasRunning === true),
    [annotation.drafts, annotation.active],
  )

  const clipQueue = useClipQueue({
    // src=standard 入口：队列预置该单条（不触发 onActivate，自动扫描由原 effect 完成）
    initialItems:
      entrySource?.kind === 'standard'
        ? [
            {
              clipRoot: entrySource.clipRoot,
              displayName:
                entrySource.clipRoot
                  .replace(/^bos:\/+/i, 'bos:/')
                  .split('/')
                  .filter(Boolean)
                  .pop() ?? entrySource.clipRoot,
            },
          ]
        : [],
    onActivate: handleClipActivate,
    hasEditingDrafts,
  })

  // 同步当前 clip 业务编号到标注 hook（提交回传时读取；路径入口无 clipNo 时为末段 displayName）
  const currentClipNo = clipQueue.current?.clipNo ?? clipQueue.current?.displayName
  useEffect(() => {
    annotationClipNoRef.current = currentClipNo
  }, [currentClipNo])

  // ===== Dataset 入口：游标分页拉取数据集关联 clips =====
  // 首页自动拉取并经 applyExternal 入队（复用队列激活 / 草稿确认机制）；
  // isActive 守卫：队列未被其他数据源接管（sourceType 为 null / dataset）才允许提交，
  // 用户切换其他数据源后旧页响应作废不再覆盖队列
  const datasetPager = useDatasetClipPager({
    datasetNo: entrySource?.kind === 'dataset' ? entrySource.datasetNo : '',
    versionNo: entrySource?.kind === 'dataset' ? entrySource.versionNo : '',
    datasetId: entrySource?.kind === 'dataset' ? entrySource.datasetId : '',
    addedOnly: entrySource?.kind === 'dataset' ? entrySource.addedOnly : true,
    isActive: useCallback(
      () => clipQueue.sourceType === 'dataset' || clipQueue.sourceType === null,
      [clipQueue.sourceType],
    ),
    applyExternal: clipQueue.applyExternal,
  })

  // ===== Dataset 入口：clip 状态开关编排（提交制翻转；按 itemId 双补丁，不重查） =====
  const itemStatus = useDatasetItemStatus({
    datasetId: entrySource?.kind === 'dataset' ? entrySource.datasetId : '',
    current: clipQueue.current,
    patchQueueItemStatus: clipQueue.patchItemStatus,
    patchCachedItemStatus: datasetPager.patchCachedItemStatus,
  })

  // ===== Q/E 键盘切换 Clip（两种模式都生效；防误触由 hook 内守卫链承担） =====
  useClipSwitchHotkeys({
    busy: scanning || loading || datasetPager.loading,
    queue: clipQueue.queue,
    currentIndex: clipQueue.currentIndex,
    pendingTarget: clipQueue.pendingTarget,
    requestSwitch: clipQueue.requestSwitch,
    hasEditingDrafts,
  })

  // ===== 切帧 / 切雷达 / 切数据源：自动退出标注模式（3D 线与相机投影随关闭一并清空） =====
  useEffect(() => {
    setAnnotationEnabled(false)
  }, [currentFrameIndex, selectedLidarIds, source, setAnnotationEnabled])

  // ===== 标注关闭时：同步清空参考相机上的投影线（3D 线由引擎 setAnnotationMode(false) 清空） =====
  useEffect(() => {
    if (!annotationEnabled) {
      clearLines()
    }
  }, [annotationEnabled, clearLines])

  // ===== 渲染 =====

  const hasDataset = !!datasetIndex

  // 嵌入主应用时不渲染项目头（主应用自带导航）；独立运行保持原样。
  // 与沉浸模式正交：布局层 {!focusMode && {navBar}} 照常工作，进入/退出沉浸不受影响
  const navBar = isInWujie() ? null : <NavBar connected calibrationLoaded={!!datasetIndex} />

  // Clip 切换条：队列非空且非 label 入口时渲染（扫描/加载期间禁用翻页）；
  // Dataset 来源时附加游标翻页控件（下拉菜单内 ←/→ 翻页）
  const clipBar =
    !isLabel && clipQueue.queue.length > 0 ? (
      <ClipSwitchBar
        queue={clipQueue.queue}
        currentIndex={clipQueue.currentIndex}
        missing={clipQueue.missing}
        busy={scanning || loading || datasetPager.loading}
        onSwitch={clipQueue.requestSwitch}
        pager={
          clipQueue.sourceType === 'dataset'
            ? {
                page: datasetPager.page,
                hasPrev: datasetPager.hasPrev,
                hasNext: datasetPager.hasNext,
                loading: datasetPager.loading,
                onPrev: datasetPager.gotoPrevPage,
                onNext: datasetPager.gotoNextPage,
                versionPicker:
                  datasetPager.versions !== null
                    ? {
                        versions: datasetPager.versions,
                        loading: datasetPager.versionsLoading,
                        selected: datasetPager.selectedVersion,
                        onSwitch: datasetPager.switchVersion,
                      }
                    : undefined,
                filters: {
                  status: datasetPager.status,
                  addedOnly: datasetPager.addedOnly,
                  onStatusChange: datasetPager.switchStatus,
                  onAddedOnlyChange: datasetPager.switchAddedOnly,
                },
              }
            : null
        }
      />
    ) : null

  // Labels tab 列表组件：按 GT 类型插件解析（lazyPanel 懒加载；objects3d 默认 = GtObjectList）
  const GtListPanel = resolvePlugin(gtType ?? '').ListPanel

  const dataSidebar = (
    <DataSidebar
      isLabel={isLabel}
      rootPath={effectiveClipRoot}
      sourceType={entrySource?.kind === 'dataset' ? 'dataset' : undefined}
      sourceInitialValue={entrySource?.kind === 'dataset' ? entrySource.datasetNo : undefined}
      sourceReadonly={entrySource?.kind === 'dataset'}
      frameCount={totalFrames}
      lidarCount={datasetIndex?.lidars.length ?? 0}
      onSourceFetch={clipQueue.fetch}
      sourceFetching={clipQueue.fetching}
      clipBar={clipBar}
      onVersionChange={setSelectedVersion}
      onProfileChange={setSelectedProfile}
      calibFileName={customCalib?.fileName ?? null}
      onCalibChange={handleCalibChange}
      onSelectFile={setSelectedFile}
      onRefreshTree={refreshTree}
      showLabelsTab={isGt}
      labelsPanel={<GtListPanel />}
    />
  )

  // 进入 GT：暂停播放（吸附最近关键帧由 useGtFrame 承担）；退出 GT 保留当前帧索引（设计 §4.7）
  useEffect(() => {
    if (isGt) playback.pause()
    // playback.pause 为稳定 useCallback，仅 isGt 变化时触发；无需整对象入 deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGt, playback.pause])

  // ===== GT 关键帧域 Pager（序数域；gtKfIndices 声明已上移至播放段之前，M5-2）=====
  // 主时钟仍在真实索引域（设计 §4.7 稀疏可播 A）；工具栏 Pager 喂序数 k，onSeek 翻译回真实索引
  const gtTotal = gtKfIndices?.length ?? 0
  const gtOrdinal = gtKfIndices ? Math.max(0, gtKfIndices.indexOf(currentFrameIndex)) : 0
  const handleGtSeek = useCallback(
    (ordinal: number) => {
      const real = gtKfIndices?.[ordinal]
      if (real !== undefined) handleSeek(real)
    },
    [gtKfIndices, handleSeek],
  )
  // GT 帧条 tooltip 双帧号（设计 §4.7）：序数 k →「关键帧 k+1/N · 帧 真实索引+1」
  const gtFormatFrame = useCallback(
    (ordinal: number) =>
      `关键帧 ${ordinal + 1}/${gtTotal} · 帧 ${(gtKfIndices?.[ordinal] ?? 0) + 1}`,
    [gtTotal, gtKfIndices],
  )

  // GT title 条播放句柄（GtToolbar Pager 经 engines 消费；复用包装回调，
  // 含次相机编排/播放锁/末帧重播，与底部播放条语义一致）。
  // effect 内注册：回调捕获 ref，render 阶段传递违反 react-hooks/refs；
  // engines 非响应式且仅交互时消费，effect 时序安全
  useEffect(() => {
    registerEngines({ gtPlayback: { togglePlay: handleTogglePlay, seekOrdinal: handleGtSeek } })
  }, [registerEngines, handleTogglePlay, handleGtSeek])

  // GT 态头部工具栏整行隐藏（返回/Pager/沉浸并入 GtToolbar title 条）；普通态原样
  const frameToolbar = isGt ? null : (
    <FrameToolbar>
      <div className="toolbar-left-tools">
        <FrameToolbar.Pager
          currentFrame={hasDataset ? currentFrameIndex : 0}
          totalFrames={totalFrames}
          isPlaying={playback.isPlaying}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
        />
        <ViewTabs value={viewMode} onChange={setViewMode} />
      </div>
      <div className="toolbar-right-tools">
        {/* 沉浸模式按钮（位于投影按钮左侧） */}
        <FrameToolbar.FocusModeButton active={focusMode} onToggle={toggleFocus} />
        <FrameToolbar.ProjectionButton
          enabled={projectionActive}
          onToggle={toggleProjection}
          disabled={playback.isPlaying || !hasDataset}
        />
        {/* 竖线：区分 Lidar投影 与 GT 标注入口 */}
        <span className="toolbar-sep" aria-hidden="true" />
        {/* GT 标注入口（无 GT 数据也可进，视图内显空态，设计 §3.1；Lidar投影右侧） */}
        <FrameToolbar.GtEntryButton onClick={handleEnterGt} />
      </div>
    </FrameToolbar>
  )

  // 右栏：标签结果（真实数据，来自 admin API 网关标签树）
  const tagPanel = (
    <WorkbenchPanel
      annotation={annotation}
      currentFrame={currentFrameIndex}
      totalFrames={totalFrames}
      onSeek={handleSeek}
      clipNo={clipQueue.current?.clipNo ?? clipQueue.current?.displayName}
      frames={datasetIndex?.frames ?? []}
      getFrameTimestampNs={(frame1) =>
        datasetIndex?.frames[frame1 - 1]?.timestamp ?? ''
      }
      onRegisterTagGuard={handleRegisterTagGuard}
      onPausePlayback={playback.pause}
    />
  )

  const currentTimestamp = currentFrame?.timestamp ?? ''

  // 结束态：未播放且停在末帧（播放按钮显示重播图标，点击回第一帧）
  // GT 感知：末关键帧（序数域）为结束态；普通模式末真实帧（设计 §4.7）
  const timelineEnded =
    hasDataset &&
    !playback.isPlaying &&
    (isGt ? gtTotal > 0 && gtOrdinal === gtTotal - 1 : currentFrameIndex === totalFrames - 1)
  // 重播：回到第一帧（GT 回首个关键帧；后续起播仍走现有起播缓冲链路）
  const handleReplay = useCallback(() => {
    if (isGt) {
      const first = gtKfIndices?.[0]
      if (first !== undefined) handleSeek(first)
      return
    }
    handleSeek(0)
  }, [isGt, gtKfIndices, handleSeek])

  // 空格热键动作：完全镜像播放按钮语义（结束态重播回第一帧，其余播放/暂停）
  const handleSpacePlay = useCallback(() => {
    if (!playback.isPlaying && timelineEnded) handleReplay()
    else handleTogglePlay()
  }, [playback.isPlaying, timelineEnded, handleReplay, handleTogglePlay])
  useSpacePlayHotkeys({ onAction: handleSpacePlay })

  // GT 帧条喂序数域（N=kfIndices.length 派生格数，onSeek 序数→真实索引）；
  // 副行显示当前帧原始纳秒 + tooltip 双帧号 + Hz=1000/500=2Hz（设计 §4.7 / M5-3/4）
  const timeline = (
    <TimelineBar
      currentFrame={isGt ? gtOrdinal : hasDataset ? currentFrameIndex : 0}
      totalFrames={isGt ? gtTotal : totalFrames}
      isPlaying={playback.isPlaying}
      timestamp={currentTimestamp}
      onTogglePlay={handleTogglePlay}
      onSeek={isGt ? handleGtSeek : handleSeek}
      buffering={false}
      ended={timelineEnded}
      onReplay={handleReplay}
      speed={playbackSpeed}
      onSpeedChange={setPlaybackSpeed}
      frameInterval={isGt ? 500 : 100}
      formatFrame={isGt ? gtFormatFrame : undefined}
    />
  )

  // ===== 主画布 header 元信息（写 store.ui；NormalWorkspace 经 selector 读取）=====
  // 优先取队列当前项（pingcode / dataset / path 入口）；
  // label 入口无队列，clipRoot 兜底 effectiveClipRoot（索引返回的 clip_addr）
  // useLayoutEffect：paint 前同步写入，订阅者同帧更新，无空 header 闪烁
  const setHeader = useViewerStore((s) => s.setHeader)
  const headerClipNo = clipQueue.current?.clipNo ?? clipQueue.current?.displayName
  const headerClipRoot = clipQueue.current?.clipRoot || effectiveClipRoot
  const headerPingCode = clipQueue.current?.sourceRefId
  useLayoutEffect(() => {
    setHeader({ clipNo: headerClipNo, clipRoot: headerClipRoot, pingCode: headerPingCode })
  }, [headerClipNo, headerClipRoot, headerPingCode, setHeader])

  // ===== clip 状态开关（仅 dataset 入口；受控值 = 当前队列项 itemStatus，四 header 共用） =====
  const currentItemStatus = clipQueue.current?.itemStatus
  const statusSwitch =
    entrySource?.kind === 'dataset' &&
    entrySource.usageType?.toUpperCase() === 'ANNOTATION' &&
    itemStatus.canToggle &&
    currentItemStatus != null ? (
      <ClipStatusCheckbox
        value={currentItemStatus}
        disabled={itemStatus.updating || scanning || loading || datasetPager.loading}
        onChange={itemStatus.toggle}
      />
    ) : null

  // 普通模式编排 props：经 Outlet context 注入 index 路由子视图（NormalWorkspaceRoute）。
  // 共享态仍由子视图 selector 读 store（单一事实源）；桥接输出传本地 fresh 值保证零时序变化。
  const normalWorkspaceProps: NormalWorkspaceProps = {
    onSeek: handleSeek,
    onTogglePlay: handleTogglePlay,
    onSelectCamera: handleSelectCamera,
    onLoadComplete: handlePcLoadComplete,
    secondaryCameras,
    statusSwitch,
    currentFrames,
    projections,
    lidarUrls,
  }

  // 中部工作区（设计 A2 / M1-3）：CameraStage 留壳层（非 Outlet child），
  // display:none = isGt || quick || point → 跨 viewMode/路由不卸载、video 恒等；
  // Outlet 切换中央视图（index = NormalWorkspaceRoute / gt = GtAnnotationView）。
  const workspace = (
    <>
      {hasDataset && (
        <div style={{ display: isGt || viewMode === 'quick' || viewMode === 'point' ? 'none' : 'contents' }}>
          <CameraStage
            mode={viewMode === 'main' ? 'main' : 'grid'}
            cameras={visibleCameras}
            selectedCamera={selectedCamera}
            frames={currentFrames}
            projections={projections}
            opacity={PROJECTION_OPACITY}
            onSelectCamera={handleSelectCamera}
            statusSwitch={statusSwitch}
            cameraVideo={cameraVideo}
          />
        </div>
      )}
      <Outlet context={normalWorkspaceProps} />
    </>
  )

  return (
    <TopicVisibilityProvider>
      <ViewerLayout
        navBar={navBar}
        dataSidebar={dataSidebar}
        frameToolbar={frameToolbar}
        workspace={workspace}
        timeline={timeline}
        tagPanel={tagPanel}
        focusMode={focusMode}
        forceRightCollapsed={isGt}
      />

      {selectedFile && effectiveClipRoot && (
        <FilePreviewModal
          clipRoot={effectiveClipRoot}
          path={selectedFile}
          onClose={() => setSelectedFile(null)}
        />
      )}

      {/* 切换 Clip 前的拦截确认：有进行中打标任务/未保存草稿 → 丢弃项清单确认（丢弃后切换）；
          否则走未完成草稿确认 */}
      {clipQueue.pendingTarget &&
        (tagGuard?.hasDiscard ? (
          <TaggingTaskConfirmDialog
            title="存在进行中的打标任务或未保存草稿"
            description={`即将切换到 ${clipQueue.pendingTarget.targetName}。`}
            items={tagGuard.discardItems}
            onConfirm={() => {
              tagGuard.clearAll()
              tagGuard.clearDrafts()
              clipQueue.confirmSwitch()
            }}
            onCancel={clipQueue.cancelSwitch}
          />
        ) : (
          <ClipSwitchConfirmDialog
            targetName={clipQueue.pendingTarget.targetName}
            onConfirm={clipQueue.confirmSwitch}
            onCancel={clipQueue.cancelSwitch}
          />
        ))}

      {/* 全局 Toast 宿主（顶部居中错误/提示浮层，查询失败等场景统一走此出口） */}
      <ToastHost />
    </TopicVisibilityProvider>
  )
}