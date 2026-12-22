/**
 * GtObjectList —— GT 对象列表（左栏 Labels tab 内容，设计 §3.1 / M1-14）
 *
 * <p>当前关键帧 GT 对象清单：每行 #id + 类别色点 + 类别原始值，点击行 = selectObject +
 * gtMainBridge.focusObject 相机定位（与 GtCameraGrid 2D 反选同款：300ms ease-out 保留视线方向，
 * 点云 pointerdown/wheel 可打断；桥未挂载 / 无 3D 框时静默 no-op）。
 * selectedId 入 store.gt 共享（左栏列表与中央三视图/2D/属性卡 selector 订阅同一选中态）。
 * 外壳（标题栏 + tree-scroll）由 FileTree 提供，本组件只输出列表内容（类比 TopicListPanel）。
 *
 * <p>搜索：query 为组件局部态（无跨视图共享需求，不入 store）；过滤结果 render 期派生
 * （id + class_name 拼接串大小写不敏感子串匹配，不用正则）。搜索行吸顶（.tree-search），
 * 空帧也渲染避免输入框卸载丢焦点；换帧保留 query，切 tab 卸载重置。
 *
 * <p>类别色表统一取 gt/gtColors（设计 §5，与 3D/2D 框色一致），未知类别兜底灰；
 * 类别名直显原始标注值（不做中文翻译）。
 *
 * <p>// @vercel-react-best-practices/rerender-move-effect-to-event: 定位副作用放点击处理器，
 *    不入 store.selectObject（避免污染 3D 拾取 / 换帧反选调用点）
 * <p>// @vercel-react-best-practices/rerender-derived-state-no-effect: 过滤 render 期派生，
 *    无 effect；O(n) 廉价且无 memo 子组件消费数组身份，不包 useMemo
 * <p>// @vercel-react-best-practices/rendering-conditional-render: 空态 / 清空按钮用三元而非 &&
 * <p>// @vercel-composition-patterns/state-lift-state: query 无兄弟共享需求，保持局部态不提升
 *
 * @module pages/GtAnnotationPage/components/GtObjectList
 */

import { memo, useState } from 'react'
import { X } from 'lucide-react'

import { useViewerStore } from '../../../store/useViewerStore'
import { selectObjects3d } from '../../../store/slices/gtSlice'
import { gtClassColor } from '../gt/gtColors'
import { gtMainBridge } from '../gt/gtMainBridge'

function GtObjectList() {
  // 窄 selector 订阅当前帧对象 + 选中态 + 选中 action（单一事实源 store.gt）
  const objects = useViewerStore(selectObjects3d)
  const selectedId = useViewerStore((s) => s.selectedId)
  const selectObject = useViewerStore((s) => s.selectObject)
  // 空态归因所需信号（store 已有字段，不新增）
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const gtDomain = useViewerStore((s) => s.gtDomain)
  const gtStatus = useViewerStore((s) => s.gtStatus)
  const gtFrameLoad = useViewerStore((s) => s.gtFrameLoad)

  // 搜索词局部态：换帧保留（组件挂载不变），切 tab 卸载重置
  const [query, setQuery] = useState('')

  // 点击行 = 选中 + 相机定位（与 GtCameraGrid.handleAnnotationClick 同款；
  // 定位所需最新 gtObjects 由桥内 store.getState() 按需读取，列表不新增订阅）
  const activate = (id: string) => {
    selectObject(id)
    gtMainBridge.focusObject?.(id)
  }

  // render 期派生过滤：与行显示文本一致的拼接串匹配（天然支持跨字段查询）
  const q = query.trim().toLowerCase()
  const visible = q
    ? objects.filter((o) => `${o.tracking_info.id} ${o.class_name}`.toLowerCase().includes(q))
    : objects

  // 空态归因（优先级：目录态 → 非关键帧 → 加载中 → 失败/超时 → 真空）：
  // 只看 gt 路不看 phase（phase 为 pcd+gt 聚合，点云慢会拖累）；frameIndex 校验丢弃陈旧帧聚合态
  const gtPart =
    gtFrameLoad && gtFrameLoad.frameIndex === currentFrameIndex ? gtFrameLoad.gt : null
  const isKeyframe = gtDomain ? gtDomain.kfIndices.includes(currentFrameIndex) : false
  let emptyHint = '当前帧无 GT 对象（标注为空）'
  if (gtStatus === 'loading') emptyHint = 'GT 目录加载中…'
  else if (gtStatus === 'empty') emptyHint = '该 clip 无 GT 数据'
  else if (gtStatus === 'error') emptyHint = 'GT 目录加载失败'
  else if (!isKeyframe) emptyHint = '当前帧非关键帧，无 GT 标注'
  else if (gtPart === 'pending') emptyHint = 'GT 加载中…'
  else if (gtPart === 'fail') emptyHint = '当前帧 GT 加载失败，点刷新重试'
  else if (gtPart === 'timeout') emptyHint = '当前帧 GT 加载超时，点刷新重试'

  return (
    <>
      <div className="tree-search">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          name="gt-object-search"
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索 id / 类别…"
          aria-label="搜索 GT 对象"
        />
        {query ? (
          <button
            type="button"
            className="tree-refresh-btn"
            aria-label="清空搜索"
            onClick={() => setQuery('')}
          >
            <X strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {objects.length === 0 ? (
        <div className="tree-hint" role="status">
          {emptyHint}
        </div>
      ) : visible.length === 0 ? (
        <div className="tree-hint" role="status">
          无匹配对象
        </div>
      ) : (
        visible.map((obj) => {
          const id = obj.tracking_info.id
          const active = selectedId === id
          const color = gtClassColor(obj.class_name)
          const label = obj.class_name
          return (
            <div
              key={id}
              className={`tree-row file${active ? ' active' : ''}`}
              style={{ paddingLeft: 8, cursor: 'pointer' }}
              onClick={() => activate(id)}
              title={`${id} ${label}`}
            >
              <span className="tree-icon">
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: color,
                  }}
                />
              </span>
              <span className="tree-name">
                {id} {label}
              </span>
            </div>
          )
        })
      )}
    </>
  )
}

export default memo(GtObjectList)
