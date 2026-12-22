/**
 * 打标台类型定义 — 对齐后端 OpenAPI DTO
 */

/** 通用响应：{ code, msg, data }，code === 0 表示成功 */
export interface CommonResult<T> {
  code: number;
  msg: string;
  data: T;
}

// ============ 登录 ============

/** POST /login 请求 */
export interface LoginReq {
  accessCode: string;
  planNo: string;
}

/** POST /login 响应 data */
export interface LoginResp {
  /** 会话令牌，后续请求都要带上 */
  stationToken: string;
  planId: number;
  planNo: string;
  planName: string;
  tagger: string;
  /** 可选车辆白名单 */
  vehicleScope: string[];
  /** 可打标日期范围起 */
  dateFrom: string;
  /** 可打标日期范围止 */
  dateTo: string;
}

// ============ 选车打开作业 ============

/** POST /open-task 请求 */
export interface OpenTaskReq {
  stationToken: string;
  vehicleNo: string;
}

/** 进行中打点项 */
export interface RunningItem {
  /** 计划明细按钮ID */
  planItemId: number;
  /** 服务端盖章的开始毫秒 */
  startMillis: number;
}

/** POST /open-task 响应 data */
export interface OpenTaskResp {
  taskId: number;
  taskName: string;
  vehicleNo: string;
  bizDate: string;
  tagger: string;
  /** 未作废记录数 */
  recordCount: number;
  /** 链接有效期至 */
  expireTime: string;
  /** 仍在进行中的打点，断线重连时恢复按钮状态 */
  runningItems: RunningItem[];
}

// ============ 打标面板 ============

/** 目录链节点 */
export interface CategoryNode {
  categoryCode: string;
  categoryName: string;
}

/** 面板按钮（一条计划明细） */
export interface PanelButton {
  /** 计划明细按钮ID */
  planItemId: number;
  tagCode: string;
  tagName: string;
  /** 标签值类型：ENUM / BOOL */
  valueType: string;
  tagValue: string;
  sortOrder: number;
}

/** 面板分组（一个标签目录） */
export interface PanelGroup {
  categoryCode: string;
  /** 目录链快照，从根到叶子 */
  categoryPath: CategoryNode[];
  buttons: PanelButton[];
}

/** GET /panel 响应 data */
export interface PanelResp {
  taskId: number;
  groups: PanelGroup[];
  /** 仍在进行中的打点，刷新页面时恢复按钮状态 */
  runningItems?: RunningItem[];
}

// ============ 时钟 ============

/** GET /clock 响应 data */
export interface ClockResp {
  serverTime: number;
}

// ============ 开始打点 ============

/** POST /start 请求 */
export interface StartReq {
  stationToken: string;
  planItemId: number;
  /** 客户端本地开始毫秒 */
  clientStartMillis?: number;
}

/** POST /start 响应 data */
export interface StartResp {
  planItemId: number;
  /** 服务端盖章的开始毫秒 */
  startMillis: number;
}

// ============ 停止打点 ============

/** POST /stop 请求 */
export interface StopReq {
  stationToken: string;
  planItemId: number;
  /** 客户端请求ID，离线重放幂等键 */
  clientRequestId?: string;
  clientEndMillis?: number;
  clockOffsetMillis?: number;
}

/** 记录状态：1待筛选 2已筛选 3已作废 */
export type RecordStatus = 1 | 2 | 3;
/** 录入方式：1实时打点 2手工补录 */
export type InputMode = 1 | 2;

/** 打标记录（停止/补录/列表共用） */
export interface StationRecord {
  recordId: number;
  planItemId: number;
  tagCode: string;
  tagName: string;
  tagValue: string;
  startTime: number;
  endTime: number;
  durationMs: number;
  recordStatus: RecordStatus;
  inputMode: InputMode;
  /** 是否为幂等命中的重放请求 */
  duplicate: boolean;
}

// ============ 手工补录 ============

/** POST /manual-record 请求 */
export interface ManualRecordReq {
  stationToken: string;
  planItemId: number;
  startTime: number;
  endTime: number;
  clientRequestId?: string;
}

// ============ 记录列表 ============

// GET /record-list 响应 data 直接是 StationRecord[]

// ============ 提交作业 ============

/** POST /submit 请求 */
export interface SubmitReq {
  stationToken: string;
  remark?: string;
}

// ============ 删除记录 ============

/** POST /delete-record 请求 */
export interface DeleteRecordReq {
  stationToken: string;
  recordId: number;
  clientRequestId?: string;
}

/** POST /submit 响应 data */
export interface SubmitResp {
  taskId: number;
  /** 提交时仍未结束、被废弃的打点数 */
  discardedCount: number;
  /** 被废弃打点对应的计划明细ID列表 */
  discardedPlanItemIds: number[];
  /** 作业最终未作废记录数 */
  recordCount: number;
  /** 作业状态：2已提交 */
  taskStatus: number;
}

// ============ 前端派生类型 ============

/** 面板 + 作业信息合并视图 */
export interface PanelView {
  task: OpenTaskResp;
  panel: PanelResp;
}

/** 时钟 + 客户端偏差 */
export interface ClockView {
  serverTime: number;
  /** 客户端与服务端偏差（ms），正值=客户端快 */
  clockSkewMs: number;
  /** 偏差等级 */
  level: 'OK' | 'WARN' | 'ERROR' | 'NETWORK_ERROR';
}
