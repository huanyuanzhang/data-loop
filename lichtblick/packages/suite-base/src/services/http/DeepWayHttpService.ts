import { APP_CONFIG } from "@lichtblick/suite-base/constants/config";
import { formatToken, getAccessToken, removeToken } from "@lichtblick/suite-base/utils/auth";

/** 新 API 统一响应格式 */
interface ApiResponse<T> {
  code: number;
  msg?: string;
  data: T;
}

export class DeepWayHttpService {
  private readonly baseUrl: string;

  public constructor() {
    this.baseUrl = `${APP_CONFIG.dataVisualApiUrl ?? ""}/admin-api/data/visual/layout`;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const token = getAccessToken();
    if (token) {
      headers["Authorization"] = formatToken(token);
    }
    return headers;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;

    const response = await fetch(url, {
      ...options,
      headers: {
        ...this.headers(),
        ...(options.headers as Record<string, string>),
      },
      credentials: "omit",
    });

    // 401 未认证：清除 token 并跳转到门户登录页
    if (response.status === 401) {
      removeToken();
      const openLoginDomain = APP_CONFIG.openLoginDomain ?? "";
      if (openLoginDomain) {
        window.location.href = `${openLoginDomain}/login`;
      }
      throw new Error("Unauthorized");
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const json: ApiResponse<T> = await response.json();

    if (json.code !== 0 && json.code !== 200) {
      throw new Error(`API error: ${json.code} - ${json.msg ?? "unknown error"}`);
    }

    return json.data;
  }

  public async post<T>(endpoint: string, body?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "POST",
      body: body != undefined ? JSON.stringify(body) : undefined,
    });
  }
}