import axios, { type AxiosError } from 'axios';
import { notifyApiError } from '../apiNotify';
import type { AdcCommonResult } from './types';

export const ADC_API_BASE_URL = import.meta.env.VITE_ADC_API_BASE_URL || '/admin-api';

type WujieRuntime = typeof globalThis & {
  $wujie?: {
    props?: {
      token?: string;
    };
  };
};

function normalizeBearerToken(token?: string | null) {
  if (!token) return '';
  return token.startsWith('Bearer ') ? token : `Bearer ${token}`;
}

function resolveAccessToken() {
  const runtime = globalThis as WujieRuntime;
  const tokenFromHost = runtime.$wujie?.props?.token;
  if (tokenFromHost) return normalizeBearerToken(tokenFromHost);

  const tokenFromLocalStorage = globalThis.localStorage?.getItem('ACCESS_TOKEN');
  if (tokenFromLocalStorage) return normalizeBearerToken(tokenFromLocalStorage);

  const tokenFromSessionStorage = globalThis.sessionStorage?.getItem('ACCESS_TOKEN');
  return normalizeBearerToken(tokenFromSessionStorage);
}

function resolveTenantId() {
  const fromEnv = import.meta.env.VITE_ADC_TENANT_ID;
  if (fromEnv) return String(fromEnv);
  return globalThis.localStorage?.getItem('tenant-id') ?? '';
}

const http = axios.create({
  baseURL: ADC_API_BASE_URL,
  timeout: 30000,
  withCredentials: false,
});

http.interceptors.request.use((config) => {
  const accessToken = resolveAccessToken();
  if (accessToken) {
    config.headers.Authorization = accessToken;
  }
  const tenantId = resolveTenantId();
  if (tenantId) {
    config.headers['tenant-id'] = tenantId;
  }
  return config;
});

function formatAdcError(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    if (error instanceof Error && error.message) return error.message;
    return '请求失败';
  }

  const ax = error as AxiosError<AdcCommonResult<unknown>>;
  const status = ax.response?.status;
  const bodyMessage = typeof ax.response?.data?.msg === 'string' ? ax.response.data.msg : undefined;

  if (bodyMessage) return bodyMessage;
  if (status === 401) return '登录已过期，请重新登录';
  if (status) return `请求失败（HTTP ${status}）`;
  if (ax.code === 'ECONNABORTED' || /timeout/i.test(ax.message)) return '请求超时';
  if (ax.code === 'ERR_NETWORK' || ax.message === 'Network Error') return '数据平台网络连接失败';
  return ax.message || '请求失败';
}

http.interceptors.response.use(
  (response) => {
    const body = response.data as AdcCommonResult<unknown> | undefined;
    if (body && typeof body.code === 'number' && body.code !== 0 && body.code !== 200) {
      const text = body.msg || `请求失败（code ${body.code}）`;
      notifyApiError(text);
      return Promise.reject(new Error(text));
    }
    return response;
  },
  (error) => {
    const text = formatAdcError(error);
    notifyApiError(text);
    return Promise.reject(new Error(text));
  },
);

export async function adcGet<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const { data } = await http.get<AdcCommonResult<T>>(url, { params });
  return data.data;
}

export async function adcPost<T>(url: string, body?: unknown): Promise<T> {
  const { data } = await http.post<AdcCommonResult<T>>(url, body);
  return data.data;
}

export default http;