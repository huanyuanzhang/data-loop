/**
 * 标注功能类型定义
 *
 * 包含标注草稿/结果、标签记录、感知输出三类数据模型，
 * 以及 useAnnotation Hook 的对外 API 接口定义。
 *
 * @module types/annotation
 */

// ===== 标注 =====

/** 标注类型：漏检 / 误检 / 修改 */
export type AnnotationKind = 'miss' | 'fp' | 'hd'

/** 标注状态：录制中 / 就绪 / 已生成 */
export type AnnotationStatus = 'recording' | 'ready' | 'generated'

/** 标注草稿/结果 */
export interface AnnotationDraft {
  /** 全局真值编号 (GT-N) */
  gid: number
  /** 类型内序号 */
  id: number
  /** 创建人 */
  user: string
  /** 修改人（修正时写入） */
  modifiedBy?: string
  /** 更新时间 */
  updatedAt: string
  /** 标注类型 */
  kind: AnnotationKind
  /** 标注状态 */
  status: AnnotationStatus

  /** 目标类型名称（类型下拉框选中值，如 car/bus；null = 未选类型（漏检新建默认 1-car，可手动清空）；写入归档文件 class_name；旧数据可能为 rider/cone 等 legacy 值） */
  type: string | null
  /** 子类型编码（类型下拉框选中项的 key，如 1=car；写入归档文件 sub_type，与 class_name 平级；旧数据可能缺失） */
  subType?: number
  /** 感知目标 ID（fp/hd 专用，关联 PerceptionTrack.id） */
  fpId?: string

  // ===== 帧范围 =====
  /** 起始帧 */
  f0: number
  /** 结束帧（null = 未指定） */
  f1: number | null
  /** 单帧模式 / 区间模式 */
  single: boolean

  // ===== 坐标 =====
  /** 起始帧 x 坐标（miss 专用，null = 未拾取） */
  x0: number | null
  /** 起始帧 y 坐标 */
  y0: number | null
  /** 起始帧 z 坐标（离地高度） */
  z0: number
  /** 结束帧 x 坐标 */
  x1: number | null
  /** 结束帧 y 坐标 */
  y1: number | null
  /** 结束帧 z 坐标 */
  z1: number

  // ===== 尺寸 =====
  /** 长度（沿航向，米） */
  l: number
  /** 宽度（米） */
  w: number
  /** 高度（米） */
  h: number

  // ===== 朝向 =====
  /** 原始 heading（hd 专用，记录修正前的值） */
  hd0?: number
  /** 当前 heading（度）；漏检区间 = 起帧朝向 */
  hd: number
  /** 漏检区间止帧朝向（度）；未设置 = 与起帧一致（旧数据兼容） */
  hdEnd?: number
}

// ===== 标签 =====

/** 标签来源 */
export type TagSource = '人工数采' | '人工补标' | '规则自动' | '模型自动'

/** 标签审核状态 */
export type TagStatus = 'pending' | 'ok' | 'mis' | 'na'

/** 标签记录 */
export interface TagRecord {
  id: number
  /** 目录路径 */
  dir: string
  /** 分类键 */
  key: string
  /** 标签值 */
  val: string
  /** 起始帧 */
  f0: number
  /** 结束帧（null = 单帧） */
  f1: number | null
  /** 来源 */
  src: TagSource
  /** 审核状态 */
  status: TagStatus
  /** 描述/备注 */
  note?: string
}

// ===== 感知输出 =====

/** 障碍物快照（当前帧实时障碍物数据，供误检标注的几何拾取与表单展示） */
export interface ObstacleSnapshot {
  /** tracking id（跨帧稳定，误检回显的关联键） */
  id: number
  /** 位置（车辆系，米，z 为底面高度） */
  x: number
  y: number
  z: number
  /** 长宽高（米） */
  l: number
  w: number
  h: number
  /** 朝向 theta（弧度，0 朝 +x，逆时针为正） */
  theta: number
  /** 目标类型（type 字段编码的字符串形式，兼容旧数据） */
  type: string
  /** 子类型编码（sub_type，与画布标签「1-car」体系一致；误检类型下拉初值来源） */
  subType?: number
}

/** 感知目标 track（来自 clip 内 topic 数据） */
export interface PerceptionTrack {
  /** 目标 ID，如 P-03 */
  id: string
  /** 起始帧 */
  f0: number
  /** 结束帧 */
  f1: number
  /** x 坐标（自车坐标系，米） */
  x: number
  /** y 坐标（米） */
  y: number
  /** 长度（米） */
  l: number
  /** 宽度（米） */
  w: number
  /** heading（度） */
  hd: number
  /** 目标类型 */
  type: string
}

// ===== Hook API =====

/** 当前编辑的关键帧 */
export type ActiveKeyFrame = 'start' | 'end'

/** useAnnotation Hook 对外暴露的 API */
export interface AnnotationApi {
  // === 数据 ===
  drafts: AnnotationDraft[]
  active: AnnotationDraft | null
  sel: Set<number>
  tagRecs: TagRecord[]
  perceptionTracks: PerceptionTrack[]
  excludedIds: Set<string>
  headingFix: Record<string, number>
  clickPt: [number, number] | null
  /** 当前帧障碍物快照（供误检回显跟随目标实时位置 / 相机投影） */
  obstacleSnapshots: ObstacleSnapshot[]
  /** 标注结果刷新中（结果列表头部刷新按钮 loading 态） */
  resultsLoading: boolean

  // === 交互态 ===
  missArm: number
  fpArm: boolean
  hdArm: boolean
  activeKf: ActiveKeyFrame
  correcting: boolean
  /** 漏检绘制态（等待/进行拖拽画框 或 编辑漏检草稿）：冻结画布交互（播放不锁定） */
  missDrawing: boolean
  /** 误检标注态（点击拾取障碍物）：画布交互可用（播放不锁定） */
  fpDrawing: boolean
  /** 播放锁定（漏检/误检均已解锁：标注中可播放、暂停捕获当前帧） */
  playbackLocked: boolean
  /** 播放状态（镜像传入值，供组件按播放态展示帧输入框跟随） */
  isPlaying: boolean
  /** 草稿保存被拦截的原因（漏检/误检通用；非空 → 信息栏弹框提示；空 = 可保存） */
  saveWhy: string
  /** 当前帧（镜像传入值，供组件使用） */
  currentFrame: number

  // === 标注操作 ===
  startMiss(): void
  /** 漏检拖拽完成回调：以拖拽向量生成漏检草稿（中心/长度/朝向），宽高取车型默认 */
  onMissDraw(cx: number, cy: number, length: number, headingDeg: number): void
  /** 误检拾取回调：以障碍物快照生成误检草稿（属性来自 topic 实时数据） */
  startFP(snapshot: ObstacleSnapshot): void
  /** 误检 3D 拾取结果回调（画布 Raycaster 求交结果；null = 未点中任何感知框） */
  onFpPick(snapshot: ObstacleSnapshot | null): void
  startHD(track: PerceptionTrack): void
  markCycle(kind: AnnotationKind): void
  cancelDraft(): void
  saveDraft(): void
  submitDrafts(): void
  deleteDraft(gid: number): void
  /** 删除标注结果（确认后删除；BOS 数据源同步回写远端） */
  deleteResult(gid: number): void
  /** 刷新标注结果（重新拉取持久化数据；BOS 数据源保留本地未提交草稿） */
  refreshResults(): void
  openDraft(d: AnnotationDraft): void
  retargetDraft(track: PerceptionTrack): void
  setDraftField(field: keyof AnnotationDraft, value: unknown): void
  /**
   * 应用类型选择（类型下拉框统一入口；同时写 type + subType）：
   * null = 清空类型（尺寸不动）；编码 = 写入对应名称，漏检且类型带尺寸时全量覆盖 L/W/H。
   */
  applyType(subType: number | null): void
  setKeyFrame(kf: ActiveKeyFrame): void
  setSingleMode(single: boolean): void
  markCurrentFrame(): void
  /** 清除保存拦截提示（漏检/误检通用；弹框「知道了」） */
  clearSaveWhy(): void
  /** 播放中按下拖拽 → 先暂停再继续（暂停瞬间由 hook 捕获当前帧到活跃关键帧） */
  onPauseAfterPointerDown(): void
  toggleSelect(gid: number): void
  toggleSelectAll(checked: boolean): void
  toggleFpArm(): void
  toggleHdArm(): void
  /** 接收当前帧障碍物快照（由 AnnotationCanvas 从 EmObstaclesLayer 转发，供误检拾取） */
  onObstacleSnapshots(snapshots: ObstacleSnapshot[]): void

  // === 标签操作 ===
  toggleTag(key: string, val: string): void
  confirmTag(id: number): void
  markMisTag(id: number): void
  setTagNote(id: number, note: string): void

  // === 派生 ===
  draftWhy(d: AnnotationDraft): string
  visibleDrafts: AnnotationDraft[]

  // === 网格点击 ===
  onCanvasClick(x: number, y: number): void

  // === Toast 通知 ===
  setNotify(fn: (msg: string) => void): void

  // === 标签查询 ===
  hasRecAt(key: string, val: string, frame: number): boolean
}
