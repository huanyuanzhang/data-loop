import axios, { type AxiosError } from 'axios';
import { notifyApiError } from './apiNotify';
import type { ApiResponse } from './types';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/logsim';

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

export function buildApiUrl(path: string) {
  const base = API_BASE_URL.replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
}

const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

http.interceptors.request.use((config) => {
  const accessToken = resolveAccessToken();
  if (accessToken) {
    config.headers.Authorization = accessToken;
  }
  return config;
});

function backendDownHint(detail?: string) {
  const suffix = detail ? `（${detail}）` : '';
  return `后端服务不可用或未启动${suffix}。请确认接口地址：${API_BASE_URL}，本机可检查 7100：bash bash_script/start_backend.sh start`;
}

export function formatHttpError(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    if (error instanceof Error && error.message) return error.message;
    return '请求失败';
  }

  const ax = error as AxiosError<ApiResponse<unknown>>;
  const status = ax.response?.status;
  const bodyMessage =
    typeof ax.response?.data?.message === 'string' ? ax.response.data.message : undefined;
  const url = ax.config?.url ? String(ax.config.url) : '';

  if (ax.code === 'ECONNABORTED' || /timeout/i.test(ax.message)) {
    return backendDownHint('请求超时');
  }
  if (ax.code === 'ERR_NETWORK' || ax.message === 'Network Error') {
    return backendDownHint('无法连接');
  }
  if (!ax.response) {
    return backendDownHint('无响应');
  }

  if (status === 502 || status === 503 || status === 504) {
    return backendDownHint(`网关 ${status}`);
  }

  if (status === 404 || (bodyMessage && /No static resource/i.test(bodyMessage))) {
    const path = bodyMessage?.replace(/^No static resource\s*/i, '').trim() || url || '接口';
    return `后端接口不存在或未部署：${path}。若刚改过后端，请重启：bash bash_script/start_backend.sh restart`;
  }

  if (bodyMessage) return bodyMessage;

  if (status === 500) {
    return backendDownHint('HTTP 500');
  }

  if (status) return `请求失败（HTTP ${status}）`;
  return ax.message || '请求失败';
}

/** Toast API / connectivity failures unless the caller opts out via skipErrorToast. */
function shouldAutoToast(error: AxiosError): boolean {
  if (error.config && (error.config as { skipErrorToast?: boolean }).skipErrorToast) {
    return false;
  }
  return true;
}

http.interceptors.response.use(
  (response) => {
    const body = response.data as ApiResponse<unknown>;
    if (body && typeof body.success === 'boolean' && !body.success) {
      const text = body.message || body.code || '请求失败';
      notifyApiError(text);
      return Promise.reject(new Error(text));
    }
    return response;
  },
  (error) => {
    const text = formatHttpError(error);
    if (axios.isAxiosError(error)) {
      if (shouldAutoToast(error)) {
        notifyApiError(text);
      }
    } else {
      notifyApiError(text);
    }
    return Promise.reject(new Error(text));
  },
);

export async function getData<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const { data } = await http.get<ApiResponse<T>>(url, { params });
  return data.data;
}

export async function postData<T>(url: string, body?: unknown): Promise<T> {
  const { data } = await http.post<ApiResponse<T>>(url, body);
  return data.data;
}

export default http;
