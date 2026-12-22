/**
 * wujie 宿主上下文适配
 *
 * 职责：
 *   收敛所有与主应用（adc-portal-admin，wujie 宿主）相关的运行环境判断，
 *   独立运行时全部降级为默认值，业务代码无感知。
 *
 * 主应用通过 wujie props 下发（见主应用 `getMicroAppProps()`）：
 *   embedded / token / getAccessToken / refreshAccessToken / tenantId / baseUrl
 *
 * @module micro/wujie
 */

/** 主应用下发的会话相关 props（见主应用 src/micro-apps.ts getMicroAppProps） */
export interface HostProps {
  /** 是否处于嵌入态（主应用固定下发 true） */
  embedded?: boolean
  /** 启动时刻的 token 快照（会话刷新后可能过期，优先用 getAccessToken） */
  token?: string
  /** 读取当前有效 token（主应用内部走 localStorage 缓存） */
  getAccessToken?: () => string
  /** 主动刷新会话并返回新 token */
  refreshAccessToken?: () => Promise<string>
  tenantId?: string
  visitTenantId?: string
  /** 主应用接口网关 base */
  baseUrl?: string
}

interface WujieWindow extends Window {
  /** wujie 注入的嵌入态标记 */
  __POWERED_BY_WUJIE__?: boolean
  /** wujie 沙箱实例，props 为宿主下发的数据 */
  $wujie?: { props?: Partial<HostProps> }
}

/** 是否运行在 wujie 宿主内 */
export function isInWujie(): boolean {
  return Boolean((window as WujieWindow).__POWERED_BY_WUJIE__)
}

/** 读取宿主下发的 props（独立运行返回空对象） */
export function getHostProps(): Partial<HostProps> {
  return (window as WujieWindow).$wujie?.props ?? {}
}

/** 获取当前有效宿主 token（嵌入态且有 token 时返回，否则返回空串） */
export function getHostToken(): string {
  if (!isInWujie()) return ''
  const { getAccessToken, token } = getHostProps()
  return getAccessToken?.() || token || ''
}

/** 获取宿主下发的租户 id（嵌入态且有值时返回，否则返回空串；镜像 getHostToken） */
export function getHostTenantId(): string {
  if (!isInWujie()) return ''
  return getHostProps().tenantId ?? ''
}
