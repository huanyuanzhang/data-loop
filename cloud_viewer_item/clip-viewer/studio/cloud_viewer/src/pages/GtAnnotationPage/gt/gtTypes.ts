/**
 * GT 真值标注 JSON 契约镜像类型 + 边界校验（设计 §1.2，开发计划 §3.4 / M1-8）
 *
 * <p>仅校验渲染必需字段（box / sensor_name / class_name / objects_3d / objects_2d / version）；
 * 其余字段经 {@link GtObject.raw} 原样透传——不同 GT 类型（three_d_fusion /
 * autolabel_od / odd / leader_car …）属性名各异，不做字段映射 / 中文翻译，
 * 属性卡按 raw 通用键值展示。
 *
 * <p>tracking_info = null（无跟踪信息，如 autolabel_od）→ 合成 id
 * `{idPrefix}_{对象序号}`（idPrefix = 文件时间戳，跨帧必不同；选中态由现有
 * 「selectedId 不在当前帧 objects → 清空」逻辑自然复位，不跨帧保持）。
 *
 * <p>{@link sanitizeGtObjects} 是 F4 逐帧隔离的边界校验：帧级非法（根非对象 / objects 非数组）
 * 抛错交由 loader 标记损坏帧；对象级缺渲染必需字段跳过该对象，不崩整帧。
 * 仅在数据边界校验，内部消费信任类型。
 *
 * @module pages/GtAnnotationPage/gt/gtTypes
 */

/** 长方体盒（自车系 z-up，单位米 / 角度制；设计 §1.4） */
export interface GtBox {
  /** 盒中心 [x, y, z]（米） */
  xyz_m: [number, number, number]
  /** 尺寸 [长, 宽, 高]（米） */
  lwh_m: [number, number, number]
  /** 姿态 [yaw, pitch, roll]（角度制；R=Rz(yaw)·Ry(pitch)·Rx(roll)） */
  ypr_deg: [number, number, number]
}

/** 单传感器 3D 框（仅渲染必需字段；其余属性见 GtObject.raw） */
export interface GtObject3d {
  version?: number | string
  sensor_name: string
  box: GtBox
}

/** 2D 像素框（原图 native 像素坐标，左上 / 右下角点） */
export interface GtBox2d {
  x_min: number
  y_min: number
  x_max: number
  y_max: number
}

/** 单传感器 2D 标注（部件级；仅渲染必需字段，其余属性见 GtObject.raw） */
export interface GtObject2d {
  version?: number | string
  /** 部件名（如 gan / pillar；缺失为 ''） */
  part: string
  sensor_name: string
  box: GtBox2d
  /** 遮挡等级（0 = 无遮挡；非零才展示徽标） */
  occlusion_level?: number
  /** 截断等级（0 = 无截断；非零才展示徽标） */
  truncation_level?: number
}

/** GT 已知类别（色表键；未知类别原样保留字符串，渲染层色表兜底） */
export type GtClassName = 'car' | 'trailer' | 'freight_hauler' | 'light_truck'

/** 单个 GT 对象（跨帧跟踪键 = tracking_info.id；无跟踪信息时为合成 id） */
export interface GtObject {
  version: number | string
  /** 真实 2D 标注（部件级，native 像素坐标）；非法项剔除，缺失时 [] */
  objects_2d: GtObject2d[]
  objects_3d: GtObject3d[]
  tracking_info: { version: string; id: string }
  /** 类别原始值（不限已知四类，新 GT 类型原样保留） */
  class_name: string
  /** 原始对象透传（属性卡通用键值展示，不做字段映射） */
  raw: Record<string, unknown>
}

/** 判定有限数值（2D 框四元 / 等级字段边界校验） */
function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** 判定有限数值三元组（盒 xyz/lwh/ypr 边界校验） */
function isFiniteTriple(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

/** 校验并规整盒（缺字段 / 非有限数值 → null） */
function sanitizeBox(raw: unknown): GtBox | null {
  if (raw === null || typeof raw !== 'object') return null
  const b = raw as Record<string, unknown>
  if (!isFiniteTriple(b.xyz_m) || !isFiniteTriple(b.lwh_m) || !isFiniteTriple(b.ypr_deg)) {
    return null
  }
  return { xyz_m: b.xyz_m, lwh_m: b.lwh_m, ypr_deg: b.ypr_deg }
}

/** 校验并规整单传感器 3D 框（box 非法 → null） */
function sanitizeObject3d(raw: unknown): GtObject3d | null {
  if (raw === null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const box = sanitizeBox(o.box)
  if (!box) return null
  return {
    version: typeof o.version === 'number' || typeof o.version === 'string' ? o.version : undefined,
    sensor_name: typeof o.sensor_name === 'string' ? o.sensor_name : '',
    box,
  }
}

/** 校验并规整 2D 像素框（四元有限数值；缺字段 / 非有限 → null） */
function sanitizeBox2d(raw: unknown): GtBox2d | null {
  if (raw === null || typeof raw !== 'object') return null
  const { x_min, y_min, x_max, y_max } = raw as Record<string, unknown>
  if (!isFiniteNum(x_min) || !isFiniteNum(y_min) || !isFiniteNum(x_max) || !isFiniteNum(y_max)) {
    return null
  }
  return { x_min, y_min, x_max, y_max }
}

/** 校验并规整单传感器 2D 标注（box / sensor_name 非法 → null，渲染无法定位） */
function sanitizeObject2d(raw: unknown): GtObject2d | null {
  if (raw === null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const box = sanitizeBox2d(o.box)
  if (!box) return null
  if (typeof o.sensor_name !== 'string' || o.sensor_name.length === 0) return null
  return {
    version: typeof o.version === 'number' || typeof o.version === 'string' ? o.version : undefined,
    part: typeof o.part === 'string' ? o.part : '',
    sensor_name: o.sensor_name,
    box,
    occlusion_level: isFiniteNum(o.occlusion_level) ? o.occlusion_level : undefined,
    truncation_level: isFiniteNum(o.truncation_level) ? o.truncation_level : undefined,
  }
}

/**
 * 校验并规整单对象（缺 objects_3d/box/class_name → null，F4 跳过）。
 * tracking_info 缺失 / null / id 非法 → 合成 id `{idPrefix}_{ordinal}`。
 */
function sanitizeObject(raw: unknown, idPrefix: string, ordinal: number): GtObject | null {
  if (raw === null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>

  if (typeof o.class_name !== 'string') return null

  if (!Array.isArray(o.objects_3d)) return null
  const boxes = o.objects_3d
    .map(sanitizeObject3d)
    .filter((b): b is GtObject3d => b !== null)
  if (boxes.length === 0) return null

  const tracking =
    o.tracking_info !== null && typeof o.tracking_info === 'object'
      ? (o.tracking_info as Record<string, unknown>)
      : null
  const rawId = tracking?.id
  // 数字 id 归一为字符串（Number.isFinite 对非数字恒 false，无需额外 typeof）
  const normalizedId = Number.isFinite(rawId) ? String(rawId) : rawId
  const id =
    typeof normalizedId === 'string' && normalizedId.length > 0
      ? normalizedId
      : `${idPrefix}_${ordinal}`

  return {
    version: typeof o.version === 'number' || typeof o.version === 'string' ? o.version : 0,
    objects_2d: Array.isArray(o.objects_2d)
      ? o.objects_2d.map(sanitizeObject2d).filter((b): b is GtObject2d => b !== null)
      : [],
    objects_3d: boxes,
    tracking_info: {
      version: typeof tracking?.version === 'string' ? tracking.version : '',
      id,
    },
    // 未知类别保留原值，渲染层色表兜底（M2），不在此丢弃对象
    class_name: o.class_name,
    raw: o,
  }
}

/**
 * F4 边界校验：解析后的帧根 → 合法 GtObject[]。
 *
 * <p>帧级非法（根非对象 / objects 非数组）抛错（loader 据此标记损坏帧，0 重试）；
 * 对象级缺字段跳过该对象（逐帧隔离，不崩整帧）。
 *
 * @param raw JSON.parse 后的帧根（unknown，边界校验）
 * @param idPrefix 合成 id 前缀（文件时间戳；跨帧不同 → 选中不跨帧保持）
 * @throws 帧级 schema 非法
 */
export function sanitizeGtObjects(raw: unknown, idPrefix: string): GtObject[] {
  if (raw === null || typeof raw !== 'object') {
    throw new Error('GT 帧根节点非对象')
  }
  const objects = (raw as { objects?: unknown }).objects
  if (!Array.isArray(objects)) {
    throw new Error('GT 帧缺少 objects 数组')
  }
  const result: GtObject[] = []
  objects.forEach((item, ordinal) => {
    const obj = sanitizeObject(item, idPrefix, ordinal)
    if (obj) result.push(obj)
  })
  return result
}

/**
 * avm BEV 标注线带（labelme linestrip；960×960 BEV 像素坐标，v18 P1 设计 §12）。
 * 无跟踪信息 → 合成 id `{label}#{shapes 数组序号}`（跨帧同 label 同序号 id 相同）。
 */
export interface AvmShape {
  /** 合成 id（`${label}#${i}`；选中 / 反选 / 列表键） */
  id: string
  /** 标注标签（left / right；其余原样保留，色表兜底灰） */
  label: string
  /** 像素顶点序列 [u, v]（≥2 点，全部有限数值；非法 shape 整条跳过） */
  points: [number, number][]
  /** 原始 shape 全量（含 points；供属性面板复制原始数据；可选以兼容最小构造） */
  raw?: Record<string, unknown>
}

/** lane_bev_2d 线类别（对应帧内 lanelines / curblines / lane_marklines 三数组） */
export type LaneCategory = 'lane' | 'curb' | 'mark'

/**
 * 单条车道线（GT_HDMAP_V4；points 自车系米制 [x, y, z]）。
 * 无跟踪信息 → 合成 id `${category}:${instance_id}#${piece_index}`
 * （同 instance 多 piece 各自独立可选中；跨帧同 id 语义稳定）。
 */
export interface LaneLine {
  /** 合成 id（选中 / 反选 / 列表键） */
  id: string
  /** 线类别（lane / curb / mark） */
  category: LaneCategory
  /** 实例 id（同实例多 piece 共享；分组引用键） */
  instanceId: number
  /** 分段序号（同实例内第几段） */
  pieceIndex: number
  /** 线型 class（solid / dash / fence / cone / wall / roadside / landmark…原样保留） */
  cls: string
  /** 子类 subclass（原样保留） */
  subclass: string
  /** 颜色属性（white / yellow / other…原样保留，色表兜底） */
  color: string
  /** 自车系米制顶点 [x, y, z]（≥2 点全部有限；非法整条跳过；非 ego 帧已经 global2ego 换算） */
  points: [number, number, number][]
  /** 所属组 id 清单（*_group.line_ids 按 instance_id 反查；列表分组元数据） */
  groupIds: number[]
  /** 原始线 item 全量（含 points；供属性面板复制原始数据；可选以兼容最小构造） */
  raw?: Record<string, unknown>
}

/** 线组（GT_HDMAP_V4 *_group；line_ids 引用 instance_id，仅分组元数据非几何） */
export interface LaneGroup {
  category: LaneCategory
  groupId: number
  /** 组类型（merge / long_curb_group…原样保留） */
  type: string
  /** 引用的 instance_id 清单 */
  lineIds: number[]
}

/**
 * 自车区域几何（自车系 +x 前 / +y 左 / +z 上，z=0 地面）。
 * 矩形以原点为参考的前/后/左/右米数（允许非对称）；圆形单半径。
 */
export type RegionGeometry =
  | { shape: 'rect'; front: number; back: number; left: number; right: number }
  | { shape: 'circle'; radius: number }

/** 自车区域组（全局持久化，跨 clip 保留；可多组同心矩形/圆） */
export interface RegionGroup {
  id: string
  name: string
  color: string
  visible: boolean
  geometry: RegionGeometry
}
