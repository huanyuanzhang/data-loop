/**
 * GtThreeViewPanel —— GT 选中框三视图（设计 §6 / M3-1~4）
 *
 * <p>1 额外 WebGLRenderer + 单 canvas + 3 scissor 视口（横排 3 列）+ 3 OrthographicCamera；
 * 共享主引擎点云几何/材质（D4 所有权归主引擎，本组件仅 dispose+forceContextLoss
 * 自己的 renderer，不 dispose 共享 geometry/material）。renderer 常驻 GT mount（D3：
 * mount 即建、无选中渲染空点云三视口，常驻 1 context），否决懒创建避播放中自动取消选中致
 * context churn。共享桥 gtMainBridge（模块单例）读 engine/layer。
 *
 * <p>框内点（type=1 剔除）：boxInfo={matrix:inverse(box.matrixWorld),min/max:±0.5,type:1}
 * 只留框内点、背景全黑；整块 set 一次（三视口共享）、渲染后调 applyFilterUniform 恢复
 * 主视图 type=0 染色（three r185 每次 render 重置 _currentMaterialId → 下次 render 全量
 * 上传 uniform，set→render→restore 同步串行安全，互不串扰）。
 * 选中框棱边线框同场景叠加（复用主视图 edges 几何/材质，仅棱边不画面；空态不画）。
 *
 * <p>渲染时机纯按需：selectedId/gtObjects 变化、点云加载完成（gtMainBridge.onPointsReady）、
 * 容器 resize；选中存续每关键帧 re-fit。autoClear=false + 逐视口 scissor clear，
 * setViewport/setScissor 传 CSS 像素（three 内部按 pixelRatio 换算）。
 *
 * <p>卸载顺序 D4：renderer 生命周期挂 useLayoutEffect —— unmount 时 layout cleanup
 * 先于 GtMainView 的 passive cleanup（主引擎 dispose）执行，保证「先三视图后主引擎」，
 * 共享几何无 use-after-free。
 *
 * @module pages/GtAnnotationPage/components/GtThreeViewPanel
 */

import { useContext, useEffect, useLayoutEffect, useRef } from 'react'

import * as THREE from 'three'

import type { PointCloudEngine } from '@/engine/PointCloudEngine'
import { ViewerStoreContext, useViewerStore } from '../../../store/useViewerStore'
import { selectObjects3d } from '../../../store/slices/gtSlice'
import { GT_ARROW_LENGTH } from '../gt/GtBoxLayer'
import { applyFilterUniform } from '../gt/gtFilterUniform'
import { gtMainBridge } from '../gt/gtMainBridge'
import { THREE_VIEWS, computeThreeViewFit, placeViewCamera } from '../gt/gtThreeViewFit'

/** 各视图尺寸文字（水平×垂直：lwh_m 索引 + 语义名）：顶=长×宽、正(+x)=宽×高、侧(+y)=长×高 */
const VIEW_DIMS: ReadonlyArray<readonly [number, number, string, string]> = [
  [0, 1, '长', '宽'],
  [1, 2, '宽', '高'],
  [0, 2, '长', '高'],
]

/** 空态取景：整片点云合并 bbox 合成虚拟框矩阵（center + size 作 scale、旋转单位阵），
 * 复用 placeViewCamera/computeThreeViewFit（±0.5 角点 × scale）；无点云回退 10m 立方保证视口可渲染。 */
function emptyFrameMatrix(engine: PointCloudEngine): THREE.Matrix4 {
  const bbox = new THREE.Box3()
  let has = false
  for (const child of engine.pointsGroup.children) {
    if (!(child instanceof THREE.Points)) continue
    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox()
    if (child.geometry.boundingBox) {
      bbox.union(child.geometry.boundingBox)
      has = true
    }
  }
  const center = has ? bbox.getCenter(new THREE.Vector3()) : new THREE.Vector3()
  const size = has ? bbox.getSize(new THREE.Vector3()) : new THREE.Vector3(10, 10, 10)
  // 退化保护：单点/平面点云 size 分量可能为 0，clamp 到 1m 避 fit 除零
  size.set(Math.max(size.x, 1), Math.max(size.y, 1), Math.max(size.z, 1))
  return new THREE.Matrix4().compose(center, new THREE.Quaternion(), size)
}

export default function GtThreeViewPanel() {
  const store = useContext(ViewerStoreContext)
  if (!store) throw new Error('GtThreeViewPanel must be used within ViewerStoreProvider')

  const containerRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const groupRef = useRef<THREE.Group | null>(null)
  const camerasRef = useRef<THREE.OrthographicCamera[]>([])
  const renderRef = useRef<() => void>(() => {})

  // 窄 selector 订阅：仅触发按需渲染（渲染函数读 store.getState() 取最新值）
  const selectedId = useViewerStore((s) => s.selectedId)
  const gtObjects = useViewerStore(selectObjects3d)
  const gtLayoutDragging = useViewerStore((s) => s.gtLayoutDragging)

  const render = () => {
    const renderer = rendererRef.current
    const scene = sceneRef.current
    const group = groupRef.current
    const container = containerRef.current
    if (!renderer || !scene || !group || !container) return
    const sel = store.getState().selectedId
    const objects = selectObjects3d(store.getState())
    const engine = gtMainBridge.engine
    const layer = gtMainBridge.layer
    if (!engine) return
    const w = container.clientWidth
    const h = container.clientHeight
    if (w === 0 || h === 0) return

    const boxGroup = sel && layer ? layer.getGroup(sel) : undefined
    // 取景参考矩阵：选中 → 框自身矩阵；无选中 → 整片点云 bbox 虚拟框（空点云、视口常驻）
    let frameMatrix: THREE.Matrix4
    let arrowTip: THREE.Vector3 | undefined
    if (boxGroup && layer) {
      // 共享几何/材质：每次渲染重建 Points 包装（包装自身不持有资源，D4 所有权归主引擎；
      // 重建天然适配切 clip 后几何替换）
      group.clear()
      for (const child of engine.pointsGroup.children) {
        if (child instanceof THREE.Points) {
          group.add(new THREE.Points(child.geometry, engine.material))
        }
      }
      boxGroup.updateMatrixWorld(true)
      frameMatrix = boxGroup.matrixWorld
      // 选中框棱边线框：复用 edges 子对象几何/材质（包装不持有资源，D4）；
      // 相机沿框自身轴，12 棱边在每个视图恰好投影为该视角矩形外框。
      // 场景根为单位阵，matrixAutoUpdate=false + copy matrixWorld 即世界位姿
      const edges = boxGroup.getObjectByName('edges') as THREE.LineSegments | undefined
      if (edges) {
        const wire = new THREE.LineSegments(edges.geometry, edges.material)
        wire.matrixAutoUpdate = false
        wire.matrix.copy(frameMatrix)
        group.add(wire)
      }
      // 朝向箭头：保留原展示（前脸中心 + 定长 GT_ARROW_LENGTH + 垂直 V），与主视图
      // 顶面自适应箭头解耦；几何归 layer 所有（D4），材质复用 edges 类别色三态
      // （主视图 arrow 已改固定色 LineMaterial，不可复用）。
      // 矩阵 = frameMatrix·T(0.5,0,0)·S(1/l,1/w,1/h) → 前脸中心 + 米制几何（逆补偿）
      const arrow = boxGroup.getObjectByName('arrow')
      if (arrow && edges) {
        const arrowWire = new THREE.LineSegments(layer.getViewArrowGeometry(), edges.material)
        arrowWire.matrixAutoUpdate = false
        const arrowMatrix = new THREE.Matrix4().copy(frameMatrix)
        arrowMatrix.multiply(new THREE.Matrix4().makeTranslation(0.5, 0, 0))
        arrowMatrix.multiply(
          new THREE.Matrix4().makeScale(
            1 / boxGroup.scale.x,
            1 / boxGroup.scale.y,
            1 / boxGroup.scale.z,
          ),
        )
        arrowWire.matrix.copy(arrowMatrix)
        group.add(arrowWire)
        // 尖端世界点并入 fit 防伸出框外被裁（局部 x = 0.5 + 定长/l）
        arrowTip = boxGroup.localToWorld(
          new THREE.Vector3(0.5 + GT_ARROW_LENGTH / boxGroup.scale.x, 0, 0),
        )
      }
      const inverse = new THREE.Matrix4().copy(frameMatrix).invert()
      // type=1 剔除整块 set 一次（三视口共享），渲染后恢复主视图 type=0
      engine.material.setUniforms({
        hasFilterBox: 1,
        boxInfo: {
          type: 1,
          matrix: inverse,
          min: new THREE.Vector3(-0.5, -0.5, -0.5),
          max: new THREE.Vector3(0.5, 0.5, 0.5),
          color: new THREE.Color(0xffffff),
        },
      })
    } else {
      // 空态：清空点云，顶/正/侧视口正常渲染；不写 filter uniform（主视图染色不受影响）
      group.clear()
      frameMatrix = emptyFrameMatrix(engine)
    }

    const colW = w / THREE_VIEWS.length
    THREE_VIEWS.forEach((view, i) => {
      const camera = camerasRef.current[i]
      placeViewCamera(camera, frameMatrix, view.axis, view.up)
      const fit = computeThreeViewFit(
        frameMatrix,
        camera.matrixWorldInverse,
        colW / h,
        1.15,
        arrowTip ? [arrowTip] : undefined,
      )
      camera.left = -fit.halfW
      camera.right = fit.halfW
      camera.top = fit.halfH
      camera.bottom = -fit.halfH
      camera.near = 0
      camera.far = fit.far
      camera.updateProjectionMatrix()
      // WebGL viewport 原点左下：第 i 列（左→右）x = i*colW，y=0 通高；CSS 像素（内部按 DPR 换算）
      const x = i * colW
      renderer.setViewport(x, 0, colW, h)
      renderer.setScissor(x, 0, colW, h)
      renderer.clear()
      renderer.render(scene, camera)
    })

    // restore 主视图染色（set→render→restore 串行纪律，互不串扰；空态未写 uniform 无需 restore）
    if (boxGroup && layer) applyFilterUniform(engine.material, layer, objects, sel)
  }

  // renderRef 赋值入 effect（react-hooks/refs：render 期间不写 ref）；先于触发 effect 声明
  useEffect(() => {
    renderRef.current = render
  })

  // ===== renderer 生命周期（layout effect：unmount cleanup 先于主引擎 passive cleanup，D4）=====
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false })
    renderer.setPixelRatio(window.devicePixelRatio || 1)
    renderer.setClearColor(0x000000, 1)
    renderer.autoClear = false
    renderer.setScissorTest(true)
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer
    const scene = new THREE.Scene()
    const group = new THREE.Group()
    scene.add(group)
    sceneRef.current = scene
    groupRef.current = group
    camerasRef.current = THREE_VIEWS.map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1))

    const ro = new ResizeObserver(() => {
      // 分隔条拖拽中冻结 resize 重绘（松手由抑制态 effect 补一次）
      if (store.getState().gtLayoutDragging) return
      const w = container.clientWidth
      const h = container.clientHeight
      if (w === 0 || h === 0) return
      renderer.setSize(w, h, false)
      renderRef.current()
    })
    ro.observe(container)
    gtMainBridge.onPointsReady = () => renderRef.current()

    return () => {
      gtMainBridge.onPointsReady = null
      ro.disconnect()
      rendererRef.current = null
      sceneRef.current = null
      groupRef.current = null
      camerasRef.current = []
      // D1-A/D4：仅释放自己的 renderer + 真归还 context，不 dispose 共享 geometry/material
      renderer.dispose()
      renderer.forceContextLoss()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [store])

  // ===== 选中/帧变化 → 按需渲染（选中存续每关键帧 re-fit）=====
  useEffect(() => {
    renderRef.current()
  }, [selectedId, gtObjects])

  // ===== 分隔条拖拽抑制：拖拽中跳过 resize 重绘，松手强制 setSize+render 一次 =====
  // 覆盖松手宽度无变化致 RO 不触发；mount 时等价 RO 首次触发，无副作用
  useEffect(() => {
    if (gtLayoutDragging) return
    const container = containerRef.current
    const renderer = rendererRef.current
    if (!container || !renderer) return
    const w = container.clientWidth
    const h = container.clientHeight
    if (w === 0 || h === 0) return
    renderer.setSize(w, h, false)
    renderRef.current()
  }, [gtLayoutDragging])

  // 选中框尺寸（objects_3d 经校验非空）；空态不显示
  const lwh = selectedId
    ? gtObjects.find((o) => o.tracking_info.id === selectedId)?.objects_3d[0].box.lwh_m
    : undefined

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="gt-three-view-canvas" />
      <div className="gt-three-view-labels">
        {THREE_VIEWS.map((view, i) => (
          <span
            key={view.label}
            style={{ left: `calc(${(i * 100) / THREE_VIEWS.length}% + 4px)`, top: '4px' }}
          >
            {view.label}
          </span>
        ))}
        {/* 尺寸文字：右对齐锚本列右缘（向左生长），不会越界遮挡相邻视图标签 */}
        {lwh &&
          THREE_VIEWS.map((view, i) => {
            const [a, b, na, nb] = VIEW_DIMS[i]
            return (
              <span
                key={`dim-${view.label}`}
                style={{
                  left: `calc(${((i + 1) * 100) / THREE_VIEWS.length}% - 4px)`,
                  top: '4px',
                  transform: 'translateX(-100%)',
                  whiteSpace: 'nowrap',
                }}
              >
                {na}×{nb}：{lwh[a].toFixed(2)}×{lwh[b].toFixed(2)}
              </span>
            )
          })}
      </div>
    </div>
  )
}