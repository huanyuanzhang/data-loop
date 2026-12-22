<template>
  <div class="open-login-callback">
    <div v-if="!errorMessage && stage === 'loading'" class="open-login-callback__loading">
      <div class="open-login-callback__spinner"></div>
      <div class="open-login-callback__text">正在完成统一登录，请稍候...</div>
    </div>
    <div v-else-if="!errorMessage && stage === 'select-tenant'" class="open-login-callback__panel">
      <div class="open-login-callback__title">选择租户</div>
      <div class="open-login-callback__text">统一登录已完成，请选择要进入的门户租户。</div>
      <el-form label-position="top" @submit.prevent>
        <el-form-item label="租户名称">
          <el-select
            v-model="selectedTenantId"
            filterable
            class="w-full"
            placeholder="请选择租户"
            :loading="tenantLoading"
          >
            <el-option
              v-for="tenant in tenantOptions"
              :key="tenant.id"
              :label="tenant.name"
              :value="tenant.id"
            />
          </el-select>
        </el-form-item>
        <div class="open-login-callback__actions">
          <el-button @click="backToLogin">返回登录页</el-button>
          <el-button type="primary" :loading="submitLoading" @click="confirmTenantLogin">
            进入系统
          </el-button>
        </div>
      </el-form>
    </div>
    <div v-else class="open-login-callback__error">
      <div class="open-login-callback__title">统一登录失败</div>
      <div class="open-login-callback__text">{{ errorMessage }}</div>
      <el-button type="primary" @click="backToLogin">返回登录页</el-button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import * as LoginApi from '@/api/login'
import * as TenantApi from '@/api/system/tenant'
import * as authUtil from '@/utils/auth'
import { deleteUserCache } from '@/hooks/web/useCache'
import { useUserStore } from '@/store/modules/user'

defineOptions({ name: 'OpenLoginCallback' })

const message = useMessage()
const route = useRoute()
const { replace } = useRouter()
const userStore = useUserStore()
const tenantEnable = import.meta.env.VITE_APP_TENANT_ENABLE === 'true'
const unifiedSocialType = '50'
const errorMessage = ref('')
const tenantLoading = ref(false)
const submitLoading = ref(false)
const stage = ref<'loading' | 'select-tenant'>('loading')
const selectedTenantId = ref<number>()
const tenantOptions = ref<Array<{ id: number; name: string }>>([])
const executedRef = ref(false) // 防止重复调用 socialLogin

const getQueryValue = (key: string) => {
  const value = route.query[key]
  return Array.isArray(value) ? value[0] || '' : ((value as string) || '')
}

/** 从 hash 片段中解析参数（SSO 回调可能把 token 放在 # 之后） */
const getHashParams = (): Record<string, string> => {
  const hash = window.location.hash
  if (!hash) return {}
  const queryPart = hash.includes("?") ? hash.split("?")[1] : hash.slice(1)
  return Object.fromEntries(new URLSearchParams(queryPart))
}

const getUnifiedToken = () => {
  const candidateKeys = ['dw-open-token', 'token', 'accessToken']
  // 优先从 query string 读取
  for (const key of candidateKeys) {
    const value = getQueryValue(key)
    if (value) return value
  }
  // 回退到 hash 片段读取（SSO 回调可能把 token 放在 # 之后）
  const hashParams = getHashParams()
  for (const key of candidateKeys) {
    const value = hashParams[key]
    if (value) return value
  }
  return ''
}

const backToLogin = () => {
  const redirect = getQueryValue('redirect')
  replace(redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login')
}

const completeLogin = async () => {
  if (executedRef.value) return // 防止同一实例内重复调用
  executedRef.value = true

  const openToken = getUnifiedToken()
  const redirect = getQueryValue('redirect') || '/'
  if (!openToken) {
    errorMessage.value = '缺少统一登录令牌'
    return
  }

  // 立即从 URL 中移除 token，防止页面刷新/重载导致重复消费
  const url = new URL(window.location.href)
  url.searchParams.delete("dw-open-token")
  url.searchParams.delete("token")
  url.searchParams.delete("accessToken")
  window.history.replaceState(window.history.state, '', url.toString())

  submitLoading.value = true
  try {
    const result = await LoginApi.socialLogin(unifiedSocialType, openToken, 'open-login')
    if (!result?.accessToken) {
      throw new Error('统一登录未返回有效的登录令牌，请重新登录')
    }
    authUtil.setToken(result)
    // 外部 URL（如可视化工程回跳）：直接跳转并携带 token
    if (/^https?:\/\//i.test(redirect)) {
      const targetUrl = new URL(redirect)
      targetUrl.searchParams.set('accessToken', result.accessToken)
      const tenantId = authUtil.getTenantId()
      if (tenantId) {
        targetUrl.searchParams.set('tenantId', String(tenantId))
      }
      if (result.refreshToken) {
        targetUrl.searchParams.set('refreshToken', result.refreshToken)
      }
      window.location.href = targetUrl.toString()
    } else {
      replace(redirect)
    }
  } catch (error: any) {
    errorMessage.value = error?.message || '统一登录回调失败，请重试'
  } finally {
    submitLoading.value = false
  }
}

const confirmTenantLogin = async () => {
  if (!selectedTenantId.value) {
    message.warning('请选择租户')
    return
  }
  authUtil.setTenantId(selectedTenantId.value)
  authUtil.setUnifiedLoginTenantId(selectedTenantId.value)
  await completeLogin()
}

const prepareTenantSelection = async () => {
  if (!tenantEnable) {
    await completeLogin()
    return
  }

  const websiteTenant = await LoginApi.getTenantByWebsite(location.host).catch(() => undefined)
  if (websiteTenant?.id) {
    authUtil.setTenantId(websiteTenant.id)
    authUtil.setUnifiedLoginTenantId(websiteTenant.id)
    await completeLogin()
    return
  }

  tenantLoading.value = true
  try {
    const list = await TenantApi.getTenantList()
    tenantOptions.value = (list || []).map((item: any) => ({
      id: item.id,
      name: item.name
    }))
    if (!tenantOptions.value.length) {
      errorMessage.value = '未获取到可用租户列表'
      return
    }

    const rememberedTenantId = Number(authUtil.getUnifiedLoginTenantId()) || 0
    const rememberedTenant = tenantOptions.value.find((tenant) => tenant.id === rememberedTenantId)
    if (rememberedTenant) {
      selectedTenantId.value = rememberedTenant.id
      authUtil.setTenantId(rememberedTenant.id)
      await completeLogin()
      return
    }

    // 首次选择时默认选中第一个租户，但仍展示供用户确认
    selectedTenantId.value = tenantOptions.value[0].id
    stage.value = 'select-tenant'
  } catch (error: any) {
    errorMessage.value = error?.message || '获取租户列表失败，请重试'
  } finally {
    tenantLoading.value = false
  }
}

const handleCallbackLogin = async () => {
  if (executedRef.value) return // 防止重复触发
  if (!getUnifiedToken()) {
    errorMessage.value = '缺少统一登录令牌'
    return
  }
  // 回调令牌存在后清理旧会话及权限缓存，租户由后续选择流程重新设置。
  authUtil.removeToken()
  authUtil.removeTenantId()
  deleteUserCache()
  userStore.resetState()
  await prepareTenantSelection()
}

onMounted(() => {
  handleCallbackLogin()
})
</script>

<style lang="scss" scoped>
.open-login-callback {
  display: flex;
  min-height: 100%;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(circle at top, color-mix(in srgb, var(--app-color-primary) 12%, transparent), transparent 38%),
    linear-gradient(180deg, var(--app-color-bg-container) 0%, var(--app-color-primary-bg) 100%);
  padding: var(--app-space-24);

  &__loading,
  &__panel,
  &__error {
    width: min(420px, 100%);
    border-radius: var(--app-radius);
    background: color-mix(in srgb, var(--app-color-bg-container) 92%, transparent);
    box-shadow: none;
    padding: var(--app-space-40) var(--app-space-32);
    text-align: center;
  }

  &__spinner {
    width: 48px;
    height: 48px;
    margin: 0 auto var(--app-space-20);
    border: 4px solid color-mix(in srgb, var(--app-color-primary-border) 12%, transparent);
    border-top-color: var(--app-color-primary-border);
    border-radius: var(--app-radius-circle);
    animation: spin 0.8s linear infinite;
  }

  &__title {
    font-size: var(--app-font-size-heading-3);
    font-weight: 600;
    color: var(--app-color-primary);
    margin-bottom: var(--app-space-12);
  }

  &__text {
    color: var(--app-color-primary);
    line-height: var(--app-line-height);
    margin-bottom: var(--app-space-20);
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--app-space-12);
  }
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}
</style>
<style lang="scss">
.open-login-callback {
  .el-form-item__label {
    color: var(--app-color-text);
    font-weight: 600;
  }
}
</style>
