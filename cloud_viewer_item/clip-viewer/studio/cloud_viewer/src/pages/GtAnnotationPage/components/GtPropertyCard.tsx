/**
 * GtPropertyCard —— 选中对象属性卡（右栏通高下半，设计 §3.1 v9 / M2-6）
 *
 * <p>selector 订阅 store.selectedId + gtObjects 派生当前对象（单一事实源，
 * 与左栏列表 / 主 3D 框层共享选中态）。无选中 → 占位「点击长方体或列表行选中对象」。
 *
 * <p>选中态：头 = 类别色点 + #id + 类别原始值；体 = raw 原始对象通用键值平铺
 * （不做字段映射 / 中文翻译——不同 GT 类型属性名各异，有什么属性展示什么）：
 * 嵌套对象点路径展开；对象数组带索引展开（objects_3d[0].box.xyz_m）；
 * 原始值数组直显 JSON。
 *
 * @module pages/GtAnnotationPage/components/GtPropertyCard
 */

import { memo } from 'react'

import { useViewerStore } from '../../../store/useViewerStore'
import { selectObjects3d } from '../../../store/slices/gtSlice'
import { gtClassColor } from '../gt/gtColors'
import { flattenRaw } from '../gt/gtFlattenRaw'

function GtPropertyCard() {
  const selectedId = useViewerStore((s) => s.selectedId)
  const objects = useViewerStore(selectObjects3d)
  const obj = selectedId ? objects.find((o) => o.tracking_info.id === selectedId) : undefined

  if (!obj) {
    return <div className="gt-property-card gt-placeholder">点击长方体或列表行选中对象</div>
  }

  const color = gtClassColor(obj.class_name)
  const rows: Array<[string, string]> = []
  flattenRaw(obj.raw, '', rows)

  return (
    <div className="gt-property-card">
      <div className="gt-prop-body">
        <div className="gt-prop-head">
          <span className="gt-prop-dot" style={{ background: color }} aria-hidden="true" />
          <span className="gt-prop-title">
            #{obj.tracking_info.id} {obj.class_name}
          </span>
        </div>
        {rows.map(([key, value]) => (
          <div className="gt-prop-row" key={key}>
            <span className="gt-prop-key">{key}</span>
            <span className="gt-prop-val">{value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default memo(GtPropertyCard)
