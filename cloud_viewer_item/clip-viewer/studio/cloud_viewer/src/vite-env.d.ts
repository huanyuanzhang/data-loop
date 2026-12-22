/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE: string
  readonly VITE_BOS_DIRECT_MEMBERS: string
  readonly VITE_BOS_DIRECT_TOPICS: string
  /** 开放平台域名（/open 接口），如 https://adc-open-test.deepway.com */
  readonly VITE_OPEN_API_BASE: string
  /** 开放平台应用凭证标识（X-App-Key） */
  readonly VITE_OPEN_APP_KEY: string
  /** 开放平台应用密钥（仅用于前端签名，不出现在请求中） */
  readonly VITE_OPEN_APP_SECRET: string
  /** 主应用（门户）地址，独立运行态未登录兜底页的跳转链接；本地开发留空 */
  readonly VITE_PORTAL_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
