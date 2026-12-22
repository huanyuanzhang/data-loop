/**
 * GtMainView —— GT 主 3D 视图宿主（设计 D2 / M2-5，替换 M1-15 临时叠盒）
 *
 * <p>PointCloudEngine 生命周期：mount 新建 / unmount dispose（M3-5 起 dispose 内含
 * forceContextLoss 真归还 context）。按需 requestRender，禁连续循环。
 *
 * <p>点云加载（M5-8，设计 §4.7）：GtPcdLoader 逐关键帧重载（不继承 ViewerPage frozenLidarUrls
 * 播放冻结），按 lidar id 复用 Points + updateData(Float32Array) 命中零解析；缺失/失败沿用上一帧，
 * 点云就绪不入播放门控；±2 序数预取；首次 fitCameraToPoints。loader 随 deps（source/frames/kfIndices）
 * 重建 / unmount dispose；键与 GT 标注版本无关，切版本天然保留命中（§4.8）。
 *
 * <p>gtMainBridge（M3-7，模块单例）：向 GtThreeViewPanel 暴露 engine/layer（共享几何/材质所有权归本组件，D4）；
 * 点云加载完成回调 onPointsReady 供三视图按需重渲染。卸载顺序「先三视图后主引擎」由
 * GtThreeViewPanel 的 useLayoutEffect cleanup 先于本组件 passive cleanup 保证。
 *
 * <p>GtBoxLayer 挂 engine.annotateGroup：帧数据 id 增量 diff、标签显隐、选中/hover 态。
 * 拾取（设计 v13/H2）：pointerdown/up 位移 ≤4px 判点击（范式 AnnotationCanvas），
 * 射线命中 → store.selectObject（空击取消）；hover rAF 节流提亮棱边 + pointer 光标。
 * 选中框内点染色：boxInfo type=0 + inverse(box.matrixWorld)（设计 §6），持续保持不 restore
 * （set→render→restore 串行纪律归 M3 三视图 type=1）。
 *
 * <p>标签剔除：controls change / 容器 resize 时 cullLabels（距离 >150m 或投影高 <10px）。
 * 卸载逆序释放：监听 → layer.dispose + disposeSharedResources（D4 共享几何所有权归主引擎）
 * → 逐路 Points 几何 → engine.dispose。
 *
 * @module pages/GtAnnotationPage/components/GtMainView
 */

import { useContext, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

import { Loader2 } from 'lucide-react'
import * as THREE from 'three'

import { PointCloudEngine, EGO_DEFAULT_VIEW } from '@/engine/PointCloudEngine'
import Points from '@/engine/Points'
import { ColorModeEnum } from '@/engine/types'
import { ViewerStoreContext, useViewerStore } from '../../../store/useViewerStore'
import { selectObjects3d } from '../../../store/slices/gtSlice'
import { GtBoxLayer } from '../gt/GtBoxLayer'
import { GtRegionLayer } from '../gt/GtRegionLayer'
import { applyFilterUniform } from '../gt/gtFilterUniform'
import { gtMainBridge } from '../gt/gtMainBridge'
import { GtPcdLoader } from '../gt/GtPcdLoader'
import { GtFailureToast } from '../gt/gtFailureToast'
import { showToast } from '../../../components/ui/Toast'
import GtViewOverlay from './GtViewOverlay'

/** 点击/拖拽判定阈值（像素；范式 AnnotationCanvas CLICK_DRAG_THRESHOLD） */
const CLICK_DRAG_THRESHOLD = 4

/** 手动导航预取防抖（ms）：最后一次 seek 后再发预取，连点中间态不预取（>点击间隔避免每点必发） */
const PREFETCH_DEBOUNCE_MS = 300

/** 反选相机定位动画时长（ms，ease-out） */
const FOCUS_DURATION_MS = 300
/** 定位距离系数：(框最长边 + 1.5m) × 系数 */
const FOCUS_DIST_FACTOR = 2.8
/** 定位最小距离（m）：小框不至于贴脸 */
const FOCUS_MIN_DIST = 5

export default function GtMainView() {
  const store = useContext(ViewerStoreContext)
  if (!store) throw new Error('GtMainView must be used within ViewerStoreProvider')

  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<PointCloudEngine | null>(null)
  const layerRef = useRef<GtBoxLayer | null>(null)
  const regionLayerRef = useRef<GtRegionLayer | null>(null)
  const pointsMapRef = useRef<Map<string, Points>>(new Map())
  const hasFittedViewRef = useRef(false)
  const loaderRef = useRef<GtPcdLoader | null>(null)
  const pcdFailureToastRef = useRef<GtFailureToast | null>(null)
  // 手动导航代际取消 + 预取防抖（播放态绕过，门控语义不变）
  const pcdPrevFrameRef = useRef(-1)
  const pcdPrefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 窄 selector 订阅（store 单一事实源）
  // GT 逐关键帧重载（M5-8）：不继承 ViewerPage frozenLidarUrls（播放冻结），
  // 直接订阅帧索引 / 数据源 / 帧列表 / 选中 lidar / 派生关键帧域，框点同帧零错位
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const source = useViewerStore((s) => s.source)
  const frames = useViewerStore((s) => s.datasetIndex?.frames)
  const selectedLidarIds = useViewerStore((s) => s.selectedLidarIds)
  const colorMode = useViewerStore((s) => s.colorMode)
  const gtKfIndices = useViewerStore((s) => s.gtDomain?.kfIndices)
  const gtFrameLoad = useViewerStore((s) => s.gtFrameLoad)
  const gtObjects = useViewerStore(selectObjects3d)
  const showBoxes = useViewerStore((s) => s.showBoxes)
  const showLabels = useViewerStore((s) => s.showLabels)
  const selectedId = useViewerStore((s) => s.selectedId)
  const gtLayoutDragging = useViewerStore((s) => s.gtLayoutDragging)
  const regions = useViewerStore((s) => s.regions)
  const showRegions = useViewerStore((s) => s.showRegions)

  // ===== Effect 1: 引擎 + 框层生命周期 + 交互事件（mount 建 / unmount 逆序释放）=====
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const engine = new PointCloudEngine(container, {
      pointSize: 1,
      colorMode: ColorModeEnum.HEIGHT,
    })
    // 旋转灵敏度：OrbitControls 默认 1 在 GT 矮 canvas 下手感过快；
    // 环绕中心改自车后 0.3 偏慢，调至 0.5
    engine.controls.rotateSpeed = 0.5
    engineRef.current = engine
    const layer = new GtBoxLayer(engine.annotateGroup)
    layerRef.current = layer
    // 自车区域层：独立 Group 挂 scene（不受 showBoxes/annotateGroup 显隐牵连）
    const regionGroup = new THREE.Group()
    engine.scene.add(regionGroup)
    const regionLayer = new GtRegionLayer(regionGroup)
    regionLayerRef.current = regionLayer
    const s0 = store.getState()
    regionLayer.update(s0.regions)
    regionLayer.setVisible(s0.showRegions)
    gtMainBridge.engine = engine
    gtMainBridge.layer = layer
    const pointsMap = pointsMapRef.current

    const dom = engine.renderer.domElement

    // ===== 2D 反选相机定位（gtMainBridge.focusObject）：300ms ease-out，保留当前视线方向 =====
    // pointerdown / wheel 立即打断（用户接管视角）；卸载取消 rAF + 移除监听 + 桥置空
    let focusRaf = 0
    const cancelFocus = () => {
      if (focusRaf) cancelAnimationFrame(focusRaf)
      focusRaf = 0
    }
    gtMainBridge.focusObject = (id) => {
      const obj = selectObjects3d(store.getState()).find((o) => o.tracking_info.id === id)
      const box = obj?.objects_3d[0]?.box
      if (!box) return
      const center = new THREE.Vector3(box.xyz_m[0], box.xyz_m[1], box.xyz_m[2])
      const maxDim = Math.max(...box.lwh_m)
      const dist = Math.max(FOCUS_MIN_DIST, (maxDim + 1.5) * FOCUS_DIST_FACTOR)
      const dir = engine.camera.position.clone().sub(engine.controls.target)
      if (dir.lengthSq() < 1e-8) dir.set(...EGO_DEFAULT_VIEW.position)
      dir.normalize()
      const fromPos = engine.camera.position.clone()
      const fromTarget = engine.controls.target.clone()
      const toPos = center.clone().add(dir.multiplyScalar(dist))
      const start = performance.now()
      cancelFocus()
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / FOCUS_DURATION_MS)
        const k = 1 - Math.pow(1 - t, 3)
        engine.camera.position.lerpVectors(fromPos, toPos, k)
        engine.controls.target.lerpVectors(fromTarget, center, k)
        engine.controls.update()
        engine.requestRender()
        focusRaf = t < 1 ? requestAnimationFrame(step) : 0
      }
      focusRaf = requestAnimationFrame(step)
    }
    dom.addEventListener('pointerdown', cancelFocus)
    dom.addEventListener('wheel', cancelFocus, { passive: true })

    const raycaster = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const pickAt = (clientX: number, clientY: number): string | null => {
      const rect = dom.getBoundingClientRect()
      ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(ndc, engine.camera)
      return layer.pick(raycaster)
    }

    // 点击选中 / 空击取消（位移 >4px 视为拖拽旋转，不误选）
    let downX = 0
    let downY = 0
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }
    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > CLICK_DRAG_THRESHOLD) return
      store.getState().selectObject(pickAt(e.clientX, e.clientY))
    }

    // hover rAF 节流：命中变化才改棱边色 / 光标 / 请求渲染
    let hoverId: string | null = null
    let hoverRaf = 0
    let pendingHover: { x: number; y: number } | null = null
    const onPointerMove = (e: PointerEvent) => {
      pendingHover = { x: e.clientX, y: e.clientY }
      if (hoverRaf) return
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0
        const p = pendingHover
        pendingHover = null
        if (!p) return
        const id = pickAt(p.x, p.y)
        if (id === hoverId) return
        hoverId = id
        layer.setHover(id)
        dom.style.cursor = id ? 'pointer' : ''
        engine.requestRender()
      })
    }

    // 相机变化 / 容器尺寸变化 → 标签距离/屏幕尺寸剔除
    const onControlsChange = () => {
      layer.cullLabels(engine.camera, container.clientHeight)
    }
    engine.controls.addEventListener('change', onControlsChange)

    // 视角快照日志（采集默认视角用）：controls 变化后 400ms 防抖（等阻尼 settles）
    // 输出一行相机位置/目标点 JSON；复制满意的一行发回即可写为默认视角
    let viewLogTimer = 0
    const onControlsChangeLog = () => {
      window.clearTimeout(viewLogTimer)
      viewLogTimer = window.setTimeout(() => {
        const c = engine.camera
        const t = engine.controls.target
        const r = (n: number) => Math.round(n * 1000) / 1000
        console.log(
          '[gt-view-diag] ' +
            JSON.stringify({
              position: [r(c.position.x), r(c.position.y), r(c.position.z)],
              target: [r(t.x), r(t.y), r(t.z)],
            }),
        )
      }, 400)
    }
    engine.controls.addEventListener('change', onControlsChangeLog)
    const resizeObserver = new ResizeObserver(() => {
      // 分隔条拖拽中冻结：标签剔除延后到松手补一次（见 Effect 5）
      if (store.getState().gtLayoutDragging) return
      layer.cullLabels(engine.camera, container.clientHeight)
    })
    resizeObserver.observe(container)

    dom.addEventListener('pointerdown', onPointerDown)
    dom.addEventListener('pointerup', onPointerUp)
    dom.addEventListener('pointermove', onPointerMove)

    return () => {
      // D4：三视图 layout cleanup 已先于本 passive cleanup 执行（先三视图后主引擎）
      gtMainBridge.engine = null
      gtMainBridge.layer = null
      gtMainBridge.focusObject = null
      cancelFocus()
      dom.removeEventListener('pointerdown', cancelFocus)
      dom.removeEventListener('wheel', cancelFocus)
      resizeObserver.disconnect()
      engine.controls.removeEventListener('change', onControlsChange)
      window.clearTimeout(viewLogTimer)
      engine.controls.removeEventListener('change', onControlsChangeLog)
      dom.removeEventListener('pointerdown', onPointerDown)
      dom.removeEventListener('pointerup', onPointerUp)
      dom.removeEventListener('pointermove', onPointerMove)
      if (hoverRaf) cancelAnimationFrame(hoverRaf)
      layer.dispose()
      layer.disposeSharedResources()
      regionLayer.dispose()
      engine.scene.remove(regionGroup)
      regionLayerRef.current = null
      pointsMap.forEach((points) => {
        engine.pointsGroup.remove(points)
        points.geometry.dispose()
      })
      pointsMap.clear()
      engine.dispose()
      engineRef.current = null
      layerRef.current = null
    }
  }, [store])

  // ===== 着色模式（store 单一事实源；同 MultiPointCloudViewer Effect 3 范式）=====
  // 声明置于 Effect 1 之后：mount 先建引擎再应用 store 值（覆盖普通态已选非高度模式再进 GT）；
  // setUniforms 按键合并仅改 colorMode，不触碰 boxInfo（选中框内点染色不受影响）
  useEffect(() => {
    engineRef.current?.setColorMode(colorMode)
  }, [colorMode])

  // ===== Effect 1.5: GtPcdLoader 生命周期（clip 身份变化重建 / unmount dispose）=====
  // deps 仅 source/frames（clip 身份）：键 = realIndex:lidarId 与 GT 标注版本无关，
  // 切标注版本（gtKfIndices 偏移）不重建 loader → PCD LRU 天然保留命中（§4.8 选择性失效）
  useEffect(() => {
    if (!source || !frames || frames.length === 0) {
      loaderRef.current = null
      return
    }
    const failureToast = new GtFailureToast((msg) => showToast(msg), 400, '点云')
    pcdFailureToastRef.current = failureToast
    const loader = new GtPcdLoader({
      source,
      frames,
      onFrameFailed: (realIndex) => failureToast.failed(realIndex),
    })
    loaderRef.current = loader
    // 播放门控 / 跳帧 / 预取注册（调用时读最新选中 lidar；卸载置 null → 门控放行）
    gtMainBridge.pcdReady = (idx) => loader.isReady(idx, store.getState().selectedLidarIds)
    gtMainBridge.pcdFailed = (idx) => loader.isFailed(idx, store.getState().selectedLidarIds)
    gtMainBridge.kickPcdPrefetch = (idx) => {
      const s = store.getState()
      const kf = s.gtDomain?.kfIndices
      const ord = kf ? kf.indexOf(idx) : -1
      // 有域：以目标帧序数为中心预取；无域：直载目标帧（防门控死锁）
      if (kf && ord >= 0) loader.prefetch(ord, kf, s.selectedLidarIds)
      else for (const id of s.selectedLidarIds) void loader.load(idx, id)
    }
    return () => {
      gtMainBridge.pcdReady = null
      gtMainBridge.pcdFailed = null
      gtMainBridge.kickPcdPrefetch = null
      store.getState().resetGtFrameLoad()
      failureToast.dispose()
      pcdFailureToastRef.current = null
      loader.dispose()
      loaderRef.current = null
    }
  }, [source, frames, store])

  // ===== Effect 2: 逐关键帧多路 PCD 重载（复用 Points / 命中零解析 / 缺失沿用上一帧）=====
  // 声明置于 loader 生命周期之后：deps 变化时先重建 loader 再读本 effect 的 loaderRef.current
  useEffect(() => {
    const engine = engineRef.current
    const loader = loaderRef.current
    if (!engine) return
    store.getState().beginGtFramePart(currentFrameIndex, 'pcd')
    pcdFailureToastRef.current?.frameChanged()
    // 手动导航（非播放态）帧变化：取消旧代际在途 PCD 释放连接（播放态门控语义不变）
    const frameChanged = currentFrameIndex !== pcdPrevFrameRef.current
    pcdPrevFrameRef.current = currentFrameIndex
    if (loader && frameChanged && !store.getState().isPlaying) {
      loader.beginNavigation()
    }
    if (!loader) {
      // 无数据源 / 帧列表：点云无可加载 → 落定 ok（不残留 loading）
      store.getState().settleGtFramePart(currentFrameIndex, 'pcd', 'ok')
      return
    }
    let cancelled = false
    const lidarIds = Array.from(selectedLidarIds).sort()
    // LRU 容量随选中 lidar 数动态扩容（预取帧数 × 路数），避免多路预取互相淘汰
    loader.setLidarCount(lidarIds.length)

    // 移除不再选中的 lidar Points（释放几何）；选中的按 id 复用（updateData 尺寸自适应）
    for (const [id, points] of pointsMapRef.current) {
      if (!selectedLidarIds.has(id)) {
        engine.pointsGroup.remove(points)
        points.geometry.dispose()
        pointsMapRef.current.delete(id)
      }
    }
    if (lidarIds.length === 0) {
      hasFittedViewRef.current = false
      engine.requestRender()
      store.getState().settleGtFramePart(currentFrameIndex, 'pcd', 'ok')
      return
    }

    void Promise.all(
      lidarIds.map(async (id) => {
        const data = await loader.load(currentFrameIndex, id)
        // 缺失 / 失败 / 陈旧 → 沿用上一帧（不清空），点云就绪不入播放门控（§4.7）
        if (cancelled || !data) return
        let points = pointsMapRef.current.get(id)
        if (!points) {
          points = new Points(engine.material)
          engine.pointsGroup.add(points)
          pointsMapRef.current.set(id, points)
        }
        points.updateData(data)
      }),
    ).then(() => {
      if (cancelled) return
      engine.updateHeightRange()
      engine.updateIntensityRange()
      if (!hasFittedViewRef.current && pointsMapRef.current.size > 0) {
        engine.camera.position.set(...EGO_DEFAULT_VIEW.position)
        engine.controls.target.set(...EGO_DEFAULT_VIEW.target)
        engine.controls.update()
        hasFittedViewRef.current = true
      }
      engine.requestRender()
      gtMainBridge.onPointsReady?.()
      // 聚合落定：任一 lidar fail/timeout → pcd 失败/超时（隐藏 loading）；全 ok → ok
      let result: 'ok' | 'fail' | 'timeout' = 'ok'
      for (const id of lidarIds) {
        const r = loader.failReasons.get(`${currentFrameIndex}:${id}`)
        if (r === 'timeout') {
          result = 'timeout'
          break
        }
        if (r === 'fail') result = 'fail'
      }
      store.getState().settleGtFramePart(currentFrameIndex, 'pcd', result)
    })

    // 序数预取：手动导航防抖 ~300ms + 窗口 1（连点中间态少预取）；播放态窗口 2（门控语义不变）
    const ordinal = gtKfIndices ? gtKfIndices.indexOf(currentFrameIndex) : -1
    if (ordinal >= 0 && gtKfIndices) {
      if (store.getState().isPlaying) {
        loader.prefetch(ordinal, gtKfIndices, lidarIds, 2)
      } else {
        if (pcdPrefetchTimerRef.current !== null) clearTimeout(pcdPrefetchTimerRef.current)
        const kf = gtKfIndices
        pcdPrefetchTimerRef.current = setTimeout(() => {
          pcdPrefetchTimerRef.current = null
          if (loaderRef.current !== loader) return
          loader.prefetch(ordinal, kf, lidarIds, 1)
        }, PREFETCH_DEBOUNCE_MS)
      }
    }

    return () => {
      cancelled = true
      if (pcdPrefetchTimerRef.current !== null) {
        clearTimeout(pcdPrefetchTimerRef.current)
        pcdPrefetchTimerRef.current = null
      }
    }
    // source/frames 为 loader 重建触发项（经 loaderRef 间接消费），须入 deps 保证重建后重载
  }, [currentFrameIndex, selectedLidarIds, source, frames, gtKfIndices, store])

  // ===== Effect 3: 帧数据 / 显隐开关 → 框层增量更新 + 选中染色 =====
  useEffect(() => {
    const engine = engineRef.current
    const layer = layerRef.current
    if (!engine || !layer) return
    engine.annotateGroup.visible = showBoxes
    layer.setShowLabels(showLabels)
    layer.updateFrame(gtObjects)
    const sel = store.getState().selectedId
    layer.setSelected(sel)
    applyFilterUniform(engine.material, layer, gtObjects, sel)
    layer.cullLabels(engine.camera, containerRef.current?.clientHeight ?? 0)
    engine.requestRender()
  }, [gtObjects, showBoxes, showLabels, store])

  // ===== Effect 4: 选中态 → 高亮材质 + 框内点染色 =====
  useEffect(() => {
    const engine = engineRef.current
    const layer = layerRef.current
    if (!engine || !layer) return
    layer.setSelected(selectedId)
    applyFilterUniform(engine.material, layer, gtObjects, selectedId)
    engine.requestRender()
  }, [selectedId, gtObjects])

  // ===== Effect 4.5: 自车区域配置 → 区域层增量更新 + 总显隐 =====
  useEffect(() => {
    const engine = engineRef.current
    const layer = regionLayerRef.current
    if (!engine || !layer) return
    layer.update(regions)
    layer.setVisible(showRegions)
    engine.requestRender()
  }, [regions, showRegions])

  // ===== Effect 5: 分隔条拖拽抑制 → 主 3D resize 冻结 / 松手补一次 =====
  // 拖拽中 engine 内部 ResizeObserver 跳过 resize（drawing buffer 不变，CSS 拉伸占位）；
  // 松手 setResizePaused(false) 强制 resize 一次（覆盖松手宽度无变化致 RO 不触发），
  // 并补拖拽期跳过的标签剔除
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    engine.setResizePaused(gtLayoutDragging)
    if (!gtLayoutDragging) {
      layerRef.current?.cullLabels(engine.camera, containerRef.current?.clientHeight ?? 0)
    }
  }, [gtLayoutDragging])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {/* 点云右上角悬浮控件：GT框显隐（眼睛）+ 属性浮面板（Info 开关，选中才显示） */}
      <GtViewOverlay />
      {/* 帧数据加载浮层：全局顶部居中（portal 挂 body），品牌蓝浅 tint 磨砂 pill
          （沿用主题 --primary-soft 底 / --primary-ink 字 / --primary 图标，与全站选中态一致）；
          top 60px；仅 loading 可见，pointer-events none 不挡交互、不遮罩 canvas；GT-only */}
      {gtFrameLoad?.phase === 'loading' &&
        createPortal(
          <div
            className="pointer-events-none fixed left-1/2 z-[1000] -translate-x-1/2"
            style={{ top: 60 }}
            role="status"
          >
            <div
              className="flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium backdrop-blur"
              style={{
                background: 'hsl(var(--primary-soft) / 0.92)',
                color: 'hsl(var(--primary-ink))',
                border: '1px solid hsl(var(--primary) / 0.22)',
                boxShadow: '0 8px 24px hsl(var(--primary) / 0.18)',
              }}
            >
              <Loader2 className="size-[14px] animate-spin" style={{ color: 'hsl(var(--primary))' }} />
              <span>帧数据加载中（帧 {gtFrameLoad.frameIndex}）</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
