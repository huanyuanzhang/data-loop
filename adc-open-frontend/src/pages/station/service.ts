/**
 * 打标台页面级 API
 * 真实接口走 /open/rpc-api/collection/tagging-station/* 前缀
 * 需 HMAC-SHA256 签名（sign.ts 负责计算）
 * USE_MOCK=true 时走 _mock.ts；后端就绪后改为 false
 */
import { request } from '@umijs/max';
import { buildPathWithQuery, signRequest } from './sign';
import { clearQueue } from './offlineQueue';
import type {
  ClockResp,
  CommonResult,
  DeleteRecordReq,
  LoginReq,
  LoginResp,
  ManualRecordReq,
  OpenTaskReq,
  OpenTaskResp,
  PanelResp,
  StartReq,
  StartResp,
  StationRecord,
  StopReq,
  SubmitReq,
  SubmitResp,
} from './types';

import {
  mockClock,
  mockLogin,
  mockLogout,
  mockManualRecord,
  mockOpenTask,
  mockPanel,
  mockRecordList,
  mockStart,
  mockStop,
  mockSubmit,
} from './_mock';

/** 是否使用 mock（后端已就绪，改为 false 走真实接口） */
const USE_MOCK = false;

const BASE = '/open/rpc-api/collection/tagging-station';

/** 通用结果解包：{ code, msg, data } */
function unwrap<T>(r: CommonResult<T>): T {
  if (r.code !== 0) throw new Error(r.msg || `错误码 ${r.code}`);
  return r.data;
}

// ============ 签名请求工具 ============

/** 带签名的 POST 请求 */
async function signedPost<T>(path: string, body: unknown): Promise<T> {
  const bodyStr = JSON.stringify(body);
  const headers = signRequest('POST', path, bodyStr);
  const res = await request<CommonResult<T>>(path, {
    method: 'POST',
    data: body,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
  return unwrap(res);
}

/** 带签名的 GET 请求 */
async function signedGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const pathWithQuery = buildPathWithQuery(path, params);
  const headers = signRequest('GET', pathWithQuery, '');
  const res = await request<CommonResult<T>>(pathWithQuery, {
    method: 'GET',
    headers: { ...headers },
  });
  return unwrap(res);
}

// ============ 真实接口 ============

async function realLogin(req: LoginReq): Promise<LoginResp> {
  return signedPost<LoginResp>(`${BASE}/login`, req);
}
async function realOpenTask(req: OpenTaskReq): Promise<OpenTaskResp> {
  return signedPost<OpenTaskResp>(`${BASE}/open-task`, req);
}
async function realPanel(stationToken: string): Promise<PanelResp> {
  return signedGet<PanelResp>(`${BASE}/panel`, { stationToken });
}
async function realClock(stationToken: string): Promise<ClockResp> {
  return signedGet<ClockResp>(`${BASE}/clock`, { stationToken });
}
async function realStart(req: StartReq): Promise<StartResp> {
  return signedPost<StartResp>(`${BASE}/start`, req);
}
async function realStop(req: StopReq): Promise<StationRecord> {
  return signedPost<StationRecord>(`${BASE}/stop`, req);
}
async function realManualRecord(req: ManualRecordReq): Promise<StationRecord> {
  return signedPost<StationRecord>(`${BASE}/manual-record`, req);
}
async function realRecordList(stationToken: string): Promise<StationRecord[]> {
  return signedGet<StationRecord[]>(`${BASE}/record-list`, { stationToken });
}
async function realSubmit(req: SubmitReq): Promise<SubmitResp> {
  return signedPost<SubmitResp>(`${BASE}/submit`, req);
}
async function realDeleteRecord(req: DeleteRecordReq): Promise<boolean> {
  return signedPost<boolean>(`${BASE}/delete-record`, req);
}
async function realLogout(stationToken: string): Promise<boolean> {
  const pathWithQuery = buildPathWithQuery(`${BASE}/logout`, { stationToken });
  const headers = signRequest('POST', pathWithQuery, '');
  const res = await request<CommonResult<boolean>>(pathWithQuery, {
    method: 'POST',
    headers: { ...headers },
  });
  return unwrap(res);
}

// ============ 对外 API（自动切换 mock / real） ============

export function stationLogin(req: LoginReq): Promise<LoginResp> {
  return USE_MOCK ? mockLogin(req) : realLogin(req);
}
export function stationOpenTask(req: OpenTaskReq): Promise<OpenTaskResp> {
  return USE_MOCK ? mockOpenTask(req) : realOpenTask(req);
}
export function stationPanel(stationToken: string): Promise<PanelResp> {
  return USE_MOCK ? mockPanel(stationToken) : realPanel(stationToken);
}
export function stationClock(stationToken: string): Promise<ClockResp> {
  return USE_MOCK ? mockClock(stationToken) : realClock(stationToken);
}
export function stationStart(req: StartReq): Promise<StartResp> {
  return USE_MOCK ? mockStart(req) : realStart(req);
}
export function stationStop(req: StopReq): Promise<StationRecord> {
  return USE_MOCK ? mockStop(req) : realStop(req);
}
export function stationManualRecord(req: ManualRecordReq): Promise<StationRecord> {
  return USE_MOCK ? mockManualRecord(req) : realManualRecord(req);
}
export function stationRecordList(stationToken: string): Promise<StationRecord[]> {
  return USE_MOCK ? mockRecordList(stationToken) : realRecordList(stationToken);
}
export function stationSubmit(req: SubmitReq): Promise<SubmitResp> {
  return USE_MOCK ? mockSubmit(req) : realSubmit(req);
}
export function stationDeleteRecord(req: DeleteRecordReq): Promise<boolean> {
  return USE_MOCK ? Promise.resolve(true) : realDeleteRecord(req);
}
export function stationLogout(stationToken: string): Promise<boolean> {
  return USE_MOCK ? mockLogout(stationToken) : realLogout(stationToken);
}

/**
 * 批量停止所有计时（用于页面关闭 beforeunload 场景）
 * 使用 fetch keepalive 确保请求在页面卸载时仍能发出
 */
export function stopAllBeacon(
  stationToken: string,
  planItemIds: number[],
  getServerNow: () => number,
): void {
  if (planItemIds.length === 0) return;
  const path = `${BASE}/stop`;
  for (const planItemId of planItemIds) {
    const clientEnd = Date.now();
    const body = JSON.stringify({
      stationToken,
      planItemId,
      clientRequestId: `cli-${clientEnd}-${planItemId}`,
      clientEndMillis: clientEnd,
      clockOffsetMillis: Date.now() - getServerNow(),
    });
    const headers = signRequest('POST', path, body);
    try {
      fetch(path, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json', ...headers },
        keepalive: true,
      }).catch(() => {});
    } catch { /* ignore */ }
  }
}

// ============ Token 管理 ============

const TOKEN_KEY = 'station_token';
const TASK_KEY = 'station_task';

export function saveStationToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}
export function getStationToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}
export function clearStationToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  // 同步清理离线队列（token 失效，队列中的操作无法重放）
  clearQueue();
}
export function saveTaskInfo(task: unknown): void {
  sessionStorage.setItem(TASK_KEY, JSON.stringify(task));
}
export function getTaskInfo<T>(): T | null {
  try {
    const raw = sessionStorage.getItem(TASK_KEY);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}
export function clearTaskInfo(): void {
  sessionStorage.removeItem(TASK_KEY);
}
