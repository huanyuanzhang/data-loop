/**
 * 打标台 Mock 数据 — 对齐后端 DTO
 */
import type {
  ClockResp,
  LoginReq,
  LoginResp,
  ManualRecordReq,
  OpenTaskReq,
  OpenTaskResp,
  PanelGroup,
  PanelResp,
  RunningItem,
  StartReq,
  StartResp,
  StationRecord,
  StopReq,
  SubmitReq,
  SubmitResp,
} from './types';

// ============ 模拟时钟 ============
// 使用当前时间作为服务器时钟基线，避免开发环境时钟偏差锁
const SERVER_BASE = Date.now();
const WALL_BASE = Date.now();
const now = () => SERVER_BASE + (Date.now() - WALL_BASE);

const fmtDate = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ============ 静态数据 ============
const WEATHER_VALUES = ['晴天', '大雨', '小雨', '阴天', '雪天', '雾天'];
const SCENE_VALUES = ['路口VRU横穿', '鬼探头', '施工区（临时标线）', '加塞', '逆行车辆', '抛洒物'];

// 计划明细按钮（planItemId → 标签定义）
interface PlanItem {
  planItemId: number;
  tagCode: string;
  tagName: string;
  valueType: string;
  tagValue: string;
  sortOrder: number;
}

const PLAN_ITEMS: PlanItem[] = [
  ...WEATHER_VALUES.map((v, i) => ({
    planItemId: 30011 + i,
    tagCode: 'tag_environment_weather',
    tagName: '天气',
    valueType: 'ENUM',
    tagValue: v,
    sortOrder: i + 1,
  })),
  ...SCENE_VALUES.map((v, i) => ({
    planItemId: 30020 + i,
    tagCode: 'tag_corner_case_scenario',
    tagName: '具体场景',
    valueType: 'ENUM',
    tagValue: v,
    sortOrder: i + 1,
  })),
];

// 面板分组：按目录链分组
const PANEL_GROUPS: PanelGroup[] = [
  {
    categoryCode: 'cate_environment_natural',
    categoryPath: [
      { categoryCode: 'cate_environment', categoryName: '环境条件' },
      { categoryCode: 'cate_environment_natural', categoryName: '自然环境' },
    ],
    buttons: PLAN_ITEMS.filter((p) => p.tagCode === 'tag_environment_weather'),
  },
  {
    categoryCode: 'cate_corner_case_scene',
    categoryPath: [
      { categoryCode: 'cate_corner_case', categoryName: '难例（cornercase）' },
      { categoryCode: 'cate_corner_case_scene', categoryName: 'cornercase 场景' },
    ],
    buttons: PLAN_ITEMS.filter((p) => p.tagCode === 'tag_corner_case_scenario'),
  },
];

// 会话状态
interface Session {
  stationToken: string;
  planNo: string;
  planId: number;
  planName: string;
  tagger: string;
  vehicleScope: string[];
  dateFrom: string;
  dateTo: string;
}

const SESSIONS: Session[] = [
  {
    stationToken: 'st-mock-token-K7M2',
    planNo: 'B20260819001',
    planId: 3024,
    planName: '华东高速八月计划',
    tagger: '张明',
    vehicleScope: ['E2521_2286', 'E2521_2287', 'E2521_5340'],
    dateFrom: '2026-08-19',
    dateTo: '2026-12-31',
  },
  {
    stationToken: 'st-mock-token-R3W9',
    planNo: 'B20260819001',
    planId: 3024,
    planName: '华东高速八月计划',
    tagger: '孙磊',
    vehicleScope: ['E2521_2286', 'E2521_2287', 'E2521_5340'],
    dateFrom: '2026-08-19',
    dateTo: '2026-12-31',
  },
];

const ACCESS_CODES: { code: string; tagger: string; planNo: string }[] = [
  { code: 'K7M2QX9T', tagger: '张明', planNo: 'B20260819001' },
  { code: 'R3W9ZK6P', tagger: '孙磊', planNo: 'B20260819001' },
];

// 作业状态
interface Task {
  taskId: number;
  taskName: string;
  vehicleNo: string;
  bizDate: string;
  tagger: string;
  stationToken: string;
  expireTime: string;
  submitted: boolean;
}

const _today = fmtDate(SERVER_BASE);
const TASKS: Task[] = [
  {
    taskId: 2048,
    taskName: `E2521_2286 ${_today} 张明`,
    vehicleNo: 'E2521_2286',
    bizDate: _today,
    tagger: '张明',
    stationToken: 'st-mock-token-K7M2',
    expireTime: '2026-12-31 23:59:59',
    submitted: false,
  },
];

// 运行中的打点：stationToken -> { planItemId: startMillis }
const RUNNING: Record<string, Record<number, number>> = {
  'st-mock-token-K7M2': { 30012: SERVER_BASE - 101000, 30022: SERVER_BASE - 132000 },
};

// 已有记录
let RECORD_SEQ = 88300;
const RECORDS: StationRecord[] = [
  { recordId: 88229, planItemId: 30022, tagCode: 'tag_corner_case_scenario', tagName: '具体场景', tagValue: '施工区（临时标线）', startTime: 1787112200000, endTime: 1787112320000, durationMs: 120000, recordStatus: 2, inputMode: 1, duplicate: false },
  { recordId: 88231, planItemId: 30012, tagCode: 'tag_environment_weather', tagName: '天气', tagValue: '大雨', startTime: 1787112230000, endTime: 1787112260000, durationMs: 30000, recordStatus: 1, inputMode: 1, duplicate: false },
  { recordId: 88234, planItemId: 30020, tagCode: 'tag_corner_case_scenario', tagName: '具体场景', tagValue: '路口VRU横穿', startTime: 1787112250000, endTime: 1787112290000, durationMs: 40000, recordStatus: 2, inputMode: 1, duplicate: false },
  { recordId: 88236, planItemId: 30011, tagCode: 'tag_environment_weather', tagName: '天气', tagValue: '晴天', startTime: 1787112276058, endTime: 1787112306058, durationMs: 30000, recordStatus: 1, inputMode: 1, duplicate: false },
  { recordId: 88240, planItemId: 30021, tagCode: 'tag_corner_case_scenario', tagName: '具体场景', tagValue: '鬼探头', startTime: 1787112300000, endTime: 1787112360000, durationMs: 60000, recordStatus: 1, inputMode: 1, duplicate: false },
  { recordId: 88250, planItemId: 30023, tagCode: 'tag_corner_case_scenario', tagName: '具体场景', tagValue: '加塞', startTime: 1787112000000, endTime: 1787112047000, durationMs: 47000, recordStatus: 2, inputMode: 2, duplicate: false },
];

let TASK_SEQ = 2060;

// ============ 工具 ============
const delay = (ms = 200) => new Promise<void>((r) => setTimeout(r, ms + Math.random() * 60));
const sessionByToken = (token: string) => SESSIONS.find((s) => s.stationToken === token);
const taskByToken = (token: string) => TASKS.find((t) => t.stationToken === token && !t.submitted);

// ============ Mock API ============

export async function mockLogin(req: LoginReq): Promise<LoginResp> {
  await delay();
  const ac = ACCESS_CODES.find((x) => x.code === req.accessCode.toUpperCase().replace(/[\s-]/g, '') && x.planNo === req.planNo);
  if (!ac) throw new Error('访问码不正确，请逐位核对后重新输入');
  const session = SESSIONS.find((s) => s.tagger === ac.tagger && s.planNo === ac.planNo);
  if (!session) throw new Error('计划不存在或已关闭');
  const today = fmtDate(now());
  if (today < session.dateFrom || today > session.dateTo) throw new Error('计划不在有效日期范围内');
  return {
    stationToken: session.stationToken,
    planId: session.planId,
    planNo: session.planNo,
    planName: session.planName,
    tagger: session.tagger,
    vehicleScope: session.vehicleScope,
    dateFrom: session.dateFrom,
    dateTo: session.dateTo,
  };
}

export async function mockOpenTask(req: OpenTaskReq): Promise<OpenTaskResp> {
  await delay();
  const session = sessionByToken(req.stationToken);
  if (!session) throw new Error('链接已失效');
  if (!session.vehicleScope.includes(req.vehicleNo)) throw new Error('车辆不在计划白名单内');
  const bizDate = fmtDate(now());
  let task = TASKS.find((t) => t.stationToken === req.stationToken && t.vehicleNo === req.vehicleNo && t.bizDate === bizDate && !t.submitted);
  if (!task) {
    task = {
      taskId: TASK_SEQ++,
      taskName: `${req.vehicleNo} ${bizDate} ${session.tagger}`,
      vehicleNo: req.vehicleNo,
      bizDate,
      tagger: session.tagger,
      stationToken: req.stationToken,
      expireTime: `${session.dateTo} 23:59:59`,
      submitted: false,
    };
    TASKS.unshift(task);
    RUNNING[req.stationToken] = RUNNING[req.stationToken] || {};
  }
  const runningMap = RUNNING[req.stationToken] || {};
  const runningItems: RunningItem[] = Object.entries(runningMap).map(([id, start]) => ({
    planItemId: Number(id),
    startMillis: start,
  }));
  const recordCount = RECORDS.filter((r) => r.planItemId > 0).length; // 简化
  return {
    taskId: task.taskId,
    taskName: task.taskName,
    vehicleNo: task.vehicleNo,
    bizDate: task.bizDate,
    tagger: task.tagger,
    recordCount,
    expireTime: task.expireTime,
    runningItems,
  };
}

export async function mockPanel(stationToken: string): Promise<PanelResp> {
  await delay();
  const task = taskByToken(stationToken);
  if (!task) throw new Error('作业不存在或已提交');
  const runningMap = RUNNING[stationToken] || {};
  const runningItems: RunningItem[] = Object.entries(runningMap).map(([id, start]) => ({
    planItemId: Number(id),
    startMillis: start,
  }));
  return { taskId: task.taskId, groups: PANEL_GROUPS, runningItems };
}

export async function mockClock(_stationToken: string): Promise<ClockResp> {
  await delay(100);
  return { serverTime: now() };
}

export async function mockStart(req: StartReq): Promise<StartResp> {
  await delay(150);
  const task = taskByToken(req.stationToken);
  if (!task) throw new Error('链接已失效');
  RUNNING[req.stationToken] = RUNNING[req.stationToken] || {};
  const run = RUNNING[req.stationToken];
  const start = now();
  run[req.planItemId] = start;
  return { planItemId: req.planItemId, startMillis: start };
}

export async function mockStop(req: StopReq): Promise<StationRecord> {
  await delay(150);
  const task = taskByToken(req.stationToken);
  if (!task) throw new Error('链接已失效');
  const run = RUNNING[req.stationToken] || {};
  const startMs = run[req.planItemId];
  if (!startMs) throw new Error('该标签值没有正在进行的计时');
  const endMs = now();
  delete run[req.planItemId];
  const item = PLAN_ITEMS.find((p) => p.planItemId === req.planItemId);
  const record: StationRecord = {
    recordId: RECORD_SEQ++,
    planItemId: req.planItemId,
    tagCode: item?.tagCode || '',
    tagName: item?.tagName || '',
    tagValue: item?.tagValue || '',
    startTime: startMs,
    endTime: endMs,
    durationMs: endMs - startMs,
    recordStatus: 1,
    inputMode: 1,
    duplicate: false,
  };
  RECORDS.unshift(record);
  return record;
}

export async function mockManualRecord(req: ManualRecordReq): Promise<StationRecord> {
  await delay();
  const task = taskByToken(req.stationToken);
  if (!task) throw new Error('链接已失效');
  const item = PLAN_ITEMS.find((p) => p.planItemId === req.planItemId);
  const record: StationRecord = {
    recordId: RECORD_SEQ++,
    planItemId: req.planItemId,
    tagCode: item?.tagCode || '',
    tagName: item?.tagName || '',
    tagValue: item?.tagValue || '',
    startTime: req.startTime,
    endTime: req.endTime,
    durationMs: req.endTime - req.startTime,
    recordStatus: 1,
    inputMode: 2,
    duplicate: false,
  };
  RECORDS.unshift(record);
  return record;
}

export async function mockRecordList(stationToken: string): Promise<StationRecord[]> {
  await delay();
  const task = taskByToken(stationToken);
  if (!task) throw new Error('链接已失效');
  // 简化：返回全部记录按时间倒序
  return RECORDS.slice().sort((a, b) => b.startTime - a.startTime);
}

export async function mockSubmit(req: SubmitReq): Promise<SubmitResp> {
  await delay();
  const task = taskByToken(req.stationToken);
  if (!task) throw new Error('链接已失效');
  const run = RUNNING[req.stationToken] || {};
  const runningIds = Object.keys(run).map(Number);
  const discardedPlanItemIds = runningIds;
  // 废弃运行中的打点
  for (const id of runningIds) delete run[id];
  task.submitted = true;
  const recordCount = RECORDS.filter((r) => r.recordStatus !== 3).length;
  return {
    taskId: task.taskId,
    discardedCount: discardedPlanItemIds.length,
    discardedPlanItemIds,
    recordCount,
    taskStatus: 2,
  };
}

export async function mockLogout(stationToken: string): Promise<boolean> {
  await delay(100);
  // 清理运行中的打点
  delete RUNNING[stationToken];
  return true;
}

// 兼容旧引用（如有）
export const mockCategories = undefined;
