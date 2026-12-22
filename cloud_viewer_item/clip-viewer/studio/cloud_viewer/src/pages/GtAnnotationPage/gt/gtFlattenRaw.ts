/**
 * gtFlattenRaw —— GT 对象 raw 通用键值平铺（属性展示单一事实源）
 *
 * <p>嵌套对象点路径展开；对象数组带索引展开（objects_3d[0].box.xyz_m）；
 * 原始值数组直显 JSON。不做字段映射 / 中文翻译——不同 GT 类型属性名各异，
 * 有什么属性展示什么。flattenRaw 供属性卡（GtPropertyCard）全量平铺；
 * filterGtAttributes 供点云属性浮面板（GtViewOverlay）结构化过滤关键属性。
 *
 * <p>与组件分文件：react-refresh/only-export-components（error 级）要求组件文件只导出组件。
 *
 * @module pages/GtAnnotationPage/gt/gtFlattenRaw
 */

/** raw 通用键值平铺：嵌套点路径 / 对象数组带索引 / 原始值数组直显 */
export function flattenRaw(value: unknown, path: string, out: Array<[string, string]>): void {
  if (value === null || typeof value !== 'object') {
    out.push([path, String(value)])
    return
  }
  if (Array.isArray(value)) {
    if (value.some((v) => v !== null && typeof v === 'object')) {
      value.forEach((v, i) => flattenRaw(v, `${path}[${i}]`, out))
    } else {
      out.push([path, JSON.stringify(value)])
    }
    return
  }
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0) {
    out.push([path, '{}'])
    return
  }
  for (const [k, v] of entries) {
    flattenRaw(v, path ? `${path}.${k}` : k, out)
  }
}

/** 属性面板噪声黑名单键（任意层级剔除）：版本冗余 / 传感器名 / 几何 / 恒空 2D / 头部已示字段 */
const ATTR_BLACKLIST = new Set([
  'version',
  'annotation_version',
  'sensor_name',
  'box',
  'objects_2d',
  'class_name',
  'tracking_info',
])

/** 键名短化：去 attributes. / objects_3d[i]. 前缀，面板更紧凑 */
function shortenAttrKey(path: string): string {
  return path.replace(/^attributes\./, '').replace(/^objects_3d\[\d+\]\./, '')
}

/**
 * 通用结构化属性过滤（type 无关）：按「形态 + 黑名单」提取关键属性。
 *
 * <p>剔除对象数组（结构噪声）与黑名单键（version/sensor_name/box 几何/objects_2d/头部字段）；
 * objects_3d 递归取元素标量/数值数组（box 已黑名单 → 几何剔除，剩 truncation/occluded/scores）；
 * 嵌套对象（attributes）递归保留标量叶子；原始值数组直显 JSON。
 *
 * <p>有用属性多为标量、噪声多为对象数组/几何 → 跨 GT type 自适应，零配置。值原样不翻译。
 */
export function filterGtAttributes(raw: unknown): Array<[string, string]> {
  const out: Array<[string, string]> = []
  const walk = (value: unknown, path: string): void => {
    if (value === null || typeof value !== 'object') {
      out.push([shortenAttrKey(path), String(value)])
      return
    }
    if (Array.isArray(value)) {
      // 原始值数组直显；对象数组视为结构噪声剔除（objects_3d 在对象分支特判递归）
      if (!value.some((v) => v !== null && typeof v === 'object')) {
        out.push([shortenAttrKey(path), JSON.stringify(value)])
      }
      return
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (ATTR_BLACKLIST.has(k)) continue
      if (k === 'objects_3d' && Array.isArray(v)) {
        v.forEach((item, i) => walk(item, `objects_3d[${i}]`))
        continue
      }
      walk(v, path ? `${path}.${k}` : k)
    }
  }
  walk(raw, '')
  return out
}
