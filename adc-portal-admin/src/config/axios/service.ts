import axios, { AxiosError, AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios'

import { ElMessage, ElMessageBox, ElNotification } from 'element-plus'
import qs from 'qs'
import { config } from '@/config/axios/config'
import {
  getAccessToken,
  getRefreshToken,
  getTenantId,
  getVisitTenantId,
  removeToken,
  setTenantId,
  setToken
} from '@/utils/auth'
import errorCode from './errorCode'

import { resetRouter } from '@/router'
import { deleteUserCache } from '@/hooks/web/useCache'
import { ApiEncrypt } from '@/utils/encrypt'
import type { TokenType } from '@/api/login/types'

const tenantEnable = import.meta.env.VITE_APP_TENANT_ENABLE
const { result_code, base_url, request_timeout } = config

// 数据标注模块专用 baseURL（指向本地后端），/dl/ 和 /data-label/ 开头的请求都会重定向到此地址
const labelApiUrl = import.meta.env.VITE_LABEL_API_URL

// Pipeline 平台专用 baseURL，/pipeline/ 开头的请求会重定向到此地址
const pipelineApiUrl = import.meta.env.VITE_PIPELINE_API_URL

// 需要忽略的提示，仅抑制提示，仍向调用方传递具体错误。
const ignoreMsgs = [
  '无效的刷新令牌', // 刷新令牌被删除时，不用提示
  '刷新令牌已过期' // 使用刷新令牌，刷新获取新的访问令牌时，结果因为过期失败，此时需要忽略。否则，会导致继续 401，无法跳转到登出界面
]
// 是否显示重新登录
export const isRelogin = { show: false }
// 同一轮过期请求共用一次刷新；刷新失败只限制当前刷新令牌，不影响重新登录。
let refreshTokenPromise: Promise<string> | undefined
let failedRefreshToken: string | undefined
type AuthRequestConfig = InternalAxiosRequestConfig & { _authRetried?: boolean }
/** 可回退请求使用：静默失败，不弹全局错误提示，由调用方自行回退。 */
type SilentRequestConfig = InternalAxiosRequestConfig & { silent?: boolean }
// 请求白名单，无须 token 的接口。刷新令牌接口需带上 /auth 前缀，避免业务接口
//（例如 /collection/trigger/tasks/refresh-token-by-events）被误判为认证接口。
const whiteList: string[] = ['/login', '/auth/refresh-token']

const requiresAccessToken = (config: InternalAxiosRequestConfig) =>
  config.headers.isToken !== false && !whiteList.some((v) => config.url?.includes(v))

// 创建axios实例
const service: AxiosInstance = axios.create({
  baseURL: base_url, // api 的 base_url
  timeout: request_timeout, // 请求超时时间
  withCredentials: false, // 禁用 Cookie 等信息
  // 自定义参数序列化函数
  paramsSerializer: (params) => {
    return qs.stringify(params, { allowDots: true })
  }
})

// request拦截器
service.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // 数据标注模块（/dl/ 和 /data-label/ 开头的接口）统一重定向到本地后端
    if (labelApiUrl && (config.url?.startsWith('/dl/') || config.url?.startsWith('/data-label/'))) {
      config.baseURL = labelApiUrl
    }
    // Pipeline 平台（/pipeline/ 开头的接口）重定向到 pipeline 服务
    if (pipelineApiUrl && config.url?.startsWith('/pipeline/')) {
      config.baseURL = pipelineApiUrl
    }

    // 是否需要设置 token；命中白名单的接口（如 /login）不带 token
    const isToken = requiresAccessToken(config)
    if (!isToken) {
      config.headers.delete('Authorization')
      config.headers.delete('visit-tenant-id')
    }
    if (getAccessToken() && isToken) {
      config.headers.Authorization = 'Bearer ' + getAccessToken() // 让每个请求携带自定义 token
    }
    // 设置租户
    if (tenantEnable && tenantEnable === 'true') {
      const tenantId = getTenantId()
      if (tenantId) config.headers['tenant-id'] = tenantId
      // 只有登录时，才设置 visit-tenant-id 访问租户
      const visitTenantId = getVisitTenantId()
      if (isToken && config.headers.Authorization && visitTenantId) {
        config.headers['visit-tenant-id'] = visitTenantId
      }
    }
    const method = config.method?.toUpperCase()
    // 防止 GET 请求缓存
    if (method === 'GET') {
      config.headers['Cache-Control'] = 'no-cache'
      config.headers['Pragma'] = 'no-cache'
    }
    // 自定义参数序列化函数
    else if (method === 'POST') {
      const contentType = config.headers['Content-Type'] || config.headers['content-type']
      if (contentType === 'application/x-www-form-urlencoded') {
        if (config.data && typeof config.data !== 'string') {
          config.data = qs.stringify(config.data)
        }
      }
    }
    // 是否 API 加密
    if ((config!.headers || {}).isEncrypt && !(config!.headers || {}).isEncrypted) {
      try {
        // 加密请求数据
        if (config.data) {
          config.data = ApiEncrypt.encryptRequest(config.data)
          // 设置加密标识头
          config.headers[ApiEncrypt.getEncryptHeader()] = 'true'
        }
      } catch (error) {
        console.error('请求数据加密失败:', error)
        throw error
      }
    }
    return config
  },
  (error: AxiosError) => {
    // Do something with request error
    console.log(error) // for debug
    return Promise.reject(error)
  }
)

// response 拦截器
service.interceptors.response.use(
  async (response: AxiosResponse<any>) => {
    let { data } = response
    const config = response.config
    if (!data) {
      // 返回“[HTTP]请求没有返回值”;
      throw new Error()
    }

    // 检查是否需要解密响应数据
    const encryptHeader = ApiEncrypt.getEncryptHeader()
    const isEncryptResponse =
      response.headers[encryptHeader] === 'true' ||
      response.headers[encryptHeader.toLowerCase()] === 'true'
    if (isEncryptResponse && typeof data === 'string') {
      try {
        // 解密响应数据
        data = ApiEncrypt.decryptResponse(data)
      } catch (error) {
        console.error('响应数据解密失败:', error)
        throw new Error('响应数据解密失败: ' + (error as Error).message)
      }
    }

    const { t } = useI18n()
    // 未设置状态码则默认成功状态
    // 二进制数据则直接返回，例如说 Excel 导出
    if (
      response.request.responseType === 'blob' ||
      response.request.responseType === 'arraybuffer'
    ) {
      // 注意：如果导出的响应为 json，说明可能失败了，不直接返回进行下载
      if (response.data.type !== 'application/json') {
        return response.data
      }
      data = await new Response(response.data).json()
    }
    const code = data.code ?? result_code
    // 获取错误信息
    const msg = data.msg || errorCode[code] || errorCode['default']
    const silent = Boolean((config as SilentRequestConfig).silent)
    if (ignoreMsgs.indexOf(msg) !== -1) {
      // 如果是忽略的错误码，直接返回 msg 异常
      return Promise.reject(new Error(msg))
    } else if (code === 401) {
      // 登录失败不属于旧会话过期，不能刷新并重复消费社交登录授权码。
      if (!requiresAccessToken(config)) {
        return Promise.reject(new Error(msg))
      }
      return retryAuthorizedRequest(config)
    } else if (code === 500) {
      if (!silent) ElMessage.error(t('sys.api.errMsg500'))
      return Promise.reject(new Error(msg))
    } else if (code === 901) {
      if (!silent) {
        ElMessage.error({
          offset: 300,
          dangerouslyUseHTMLString: true,
          message:
            '<div>' +
            t('sys.api.errMsg901') +
            '</div>' +
            '<div> &nbsp; </div>' +
            '<div>请联系系统管理员</div>' +
            '<div> &nbsp; </div>' +
            '<div>5 分钟搭建本地环境</div>'
        })
      }
      return Promise.reject(new Error(msg))
    } else if (code !== 0 && code !== 200) {
      if (msg === '无效的刷新令牌') {
        // hard coding：忽略这个提示，直接登出
        console.log(msg)
        return handleAuthorized()
      } else if (!silent) {
        ElNotification.error({ title: msg })
      }
      return Promise.reject(new Error(msg))
    } else {
      return data
    }
  },
  (error: AxiosError) => {
    // 网关直接返回 HTTP 401 时也要刷新，不能只处理 HTTP 200 中的业务码 401。
    if (error.response?.status === 401 && error.config && requiresAccessToken(error.config)) {
      return retryAuthorizedRequest(error.config)
    }
    console.log('err' + error) // for debug
    let { message } = error
    const { t } = useI18n()
    if (message === 'Network Error') {
      message = t('sys.api.errorMessage')
    } else if (message.includes('timeout')) {
      message = t('sys.api.apiTimeoutMessage')
    } else if (message.includes('Request failed with status code')) {
      message = t('sys.api.apiRequestFailed') + message.substr(message.length - 3)
    }
    if (!(error.config as SilentRequestConfig | undefined)?.silent) {
      ElMessage.error(message)
    }
    return Promise.reject(error)
  }
)

/**
 * 刷新令牌请求的租户标识：优先 localStorage 缓存；缓存丢失时回退共享 Cookie
 * （登录时 setTenantId 会同步写 TENANT_ID Cookie，跨子域共享），避免刷新因
 * 缺少租户头被后端 400 拒绝导致登录超时。
 */
const resolveTenantId = (): string | number | undefined => {
  const tenantId = getTenantId()
  if (tenantId !== null && tenantId !== undefined && tenantId !== '') {
    return tenantId
  }
  const match = document.cookie.match(/(?:^|;\s*)TENANT_ID=([^;]*)/)
  const fromCookie = match ? decodeURIComponent(match[1]) : ''
  if (fromCookie) {
    // 顺手恢复 localStorage 缓存，保持后续读取一致
    const numeric = Number(fromCookie)
    if (Number.isFinite(numeric) && String(numeric) === fromCookie) {
      setTenantId(numeric)
    }
    return fromCookie
  }
  return undefined
}

const refreshToken = (refreshTokenValue: string): Promise<string> => {
  if (!refreshTokenPromise) {
    refreshTokenPromise = axios
      .post<{ code: number; data: TokenType; msg?: string }>(
        base_url + '/system/auth/refresh-token',
        undefined,
        {
          params: { refreshToken: refreshTokenValue },
          headers: { 'tenant-id': resolveTenantId() },
          timeout: request_timeout
        }
      )
      .then(({ data: result }) => {
        const token = result?.data
        if (
          (result?.code !== 0 && result?.code !== 200) ||
          !token ||
          typeof token.accessToken !== 'string' ||
          !token.accessToken ||
          typeof token.refreshToken !== 'string' ||
          !token.refreshToken
        ) {
          throw new Error(result?.msg || '刷新令牌失败')
        }
        // 刷新期间退出或重新登录时，不能用旧会话的结果覆盖当前会话。
        if (getRefreshToken() !== refreshTokenValue) {
          throw new Error('登录状态已变更')
        }
        setToken(token)
        failedRefreshToken = undefined
        return token.accessToken
      })
      .catch((error) => {
        failedRefreshToken = refreshTokenValue
        throw error
      })
      .finally(() => {
        refreshTokenPromise = undefined
      })
  }
  return refreshTokenPromise
}

/** 供嵌入子应用共用门户的刷新请求及登录失效提示。 */
export const refreshAccessToken = async (): Promise<string> => {
  const refreshTokenValue = getRefreshToken()
  if (!refreshTokenValue || failedRefreshToken === refreshTokenValue) return handleAuthorized()
  try {
    return await refreshToken(refreshTokenValue)
  } catch {
    if (getRefreshToken() !== refreshTokenValue && getAccessToken()) return getAccessToken()
    return handleAuthorized()
  }
}

const retryAuthorizedRequest = async (requestConfig: AuthRequestConfig) => {
  // 每个请求至多重试一次，防止新 token 仍被拒绝时反复刷新。
  if (requestConfig._authRetried) return handleAuthorized()

  const accessToken = getAccessToken()
  // 旧 token 的迟到响应直接用已刷新的 token 重试，避免再次刷新。
  if (!accessToken || requestConfig.headers.Authorization === 'Bearer ' + accessToken) {
    const refreshTokenValue = getRefreshToken()
    if (!refreshTokenValue || failedRefreshToken === refreshTokenValue) {
      return handleAuthorized()
    }
    try {
      await refreshToken(refreshTokenValue)
    } catch {
      // 等待期间已经切换到新会话时，使用新会话重试，不弹出旧会话的过期提示。
      if (getRefreshToken() === refreshTokenValue || !getAccessToken()) {
        return handleAuthorized()
      }
    }
  }

  requestConfig._authRetried = true
  requestConfig.headers.Authorization = 'Bearer ' + getAccessToken()
  // 请求体已在首次发送时加密，包含并发等待的请求都不能重复加密。
  if (requestConfig.headers.isEncrypt) requestConfig.headers.isEncrypted = true
  return service(requestConfig)
}
const handleAuthorized = () => {
  const { t } = useI18n()
  if (!isRelogin.show) {
    // 如果已经到登录页面则不进行弹窗提示
    if (window.location.href.includes('login')) {
      return Promise.reject(new Error(t('sys.api.timeoutMessage')))
    }
    isRelogin.show = true
    ElMessageBox.confirm(t('sys.api.timeoutMessage'), t('common.confirmTitle'), {
      showCancelButton: false,
      closeOnClickModal: false,
      showClose: false,
      closeOnPressEscape: false,
      confirmButtonText: t('login.relogin'),
      type: 'warning'
    }).then(() => {
      resetRouter() // 重置静态路由表
      deleteUserCache() // 删除用户缓存
      removeToken()
      isRelogin.show = false
      // 干掉token后再走一次路由让它过router.beforeEach的校验
      window.location.href = window.location.href
    })
  }
  return Promise.reject(new Error(t('sys.api.timeoutMessage')))
}
export { service }
