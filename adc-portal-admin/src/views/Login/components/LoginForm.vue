<template>
  <el-form
    v-show="getShow"
    ref="formLogin"
    :model="loginData.loginForm"
    :rules="LoginRules"
    class="login-form"
    label-position="top"
    label-width="120px"
    size="large"
  >
    <el-row class="mx-[-10px]">
      <el-col :span="24" class="px-10px">
        <el-form-item>
          <LoginFormTitle class="w-full" />
        </el-form-item>
      </el-col>
      <el-col :span="24" class="px-10px">
        <el-form-item v-if="loginData.tenantEnable === 'true'" prop="tenantName">
          <el-select
            v-model="loginData.loginForm.tenantName"
            :placeholder="t('login.tenantNamePlaceholder')"
            :prefix-icon="iconHouse"
            filterable
            class="w-full"
            :loading="tenantLoading"
          >
            <el-option
              v-for="tenant in tenantOptions"
              :key="tenant.id"
              :label="tenant.name"
              :value="tenant.name"
            />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col :span="24" class="px-10px">
        <el-form-item prop="username">
          <el-input
            v-model="loginData.loginForm.username"
            :placeholder="t('login.usernamePlaceholder')"
            :prefix-icon="iconAvatar"
          />
        </el-form-item>
      </el-col>
      <el-col :span="24" class="px-10px">
        <el-form-item prop="password">
          <el-input
            v-model="loginData.loginForm.password"
            :placeholder="t('login.passwordPlaceholder')"
            :prefix-icon="iconLock"
            show-password
            type="password"
            @keyup.enter="getCode()"
          />
        </el-form-item>
      </el-col>
      <el-col :span="24" class="px-10px mt-[-20px] mb-[-20px]">
        <el-form-item>
          <el-row justify="space-between" style="width: 100%">
            <el-col :span="6">
              <el-checkbox v-model="loginData.loginForm.rememberMe">
                {{ t('login.remember') }}
              </el-checkbox>
            </el-col>
            <el-col :offset="6" :span="12">
              <el-link
                class="float-right"
                type="primary"
                @click="setLoginState(LoginStateEnum.RESET_PASSWORD)"
              >
                {{ t('login.forgetPassword') }}
              </el-link>
            </el-col>
          </el-row>
        </el-form-item>
      </el-col>
      <el-col :span="24" class="px-10px">
        <el-form-item>
          <XButton
            :loading="loginLoading"
            :title="t('login.login')"
            class="w-full"
            type="primary"
            @click="getCode()"
          />
        </el-form-item>
      </el-col>
      <Verify
        v-if="loginData.captchaEnable === 'true'"
        ref="verify"
        :captchaType="captchaType"
        :imgSize="{ width: '400px', height: '200px' }"
        mode="pop"
        @success="handleLogin"
      />
      <el-col :span="24" class="px-10px">
        <el-form-item>
          <XButton
            :title="t('login.btnIhome')"
            class="w-full"
            @click="doIhomeLogin()"
          />
        </el-form-item>
      </el-col>
      <el-divider content-position="center">{{ t('login.otherLogin') }}</el-divider>
      <el-col :span="24" class="px-10px">
        <el-form-item>
          <div class="w-full flex justify-center">
            <Icon
              icon="ant-design:dingtalk-circle-filled"
              :size="30"
              class="anticon cursor-pointer"
              color="var(--app-color-text-tertiary)"
              @click="doSocialLogin()"
            />
          </div>
        </el-form-item>
      </el-col>
    </el-row>
  </el-form>
</template>
<script lang="ts" setup>
import { ElLoading } from 'element-plus'
import LoginFormTitle from './LoginFormTitle.vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'

import { useIcon } from '@/hooks/web/useIcon'

import * as authUtil from '@/utils/auth'
import { usePermissionStore } from '@/store/modules/permission'
import * as LoginApi from '@/api/login'
import * as TenantApi from '@/api/system/tenant'
import { LoginStateEnum, useFormValid, useLoginState } from './useLogin'

defineOptions({ name: 'LoginForm' })

const { t } = useI18n()
const message = useMessage()
const iconHouse = useIcon({ icon: 'ep:house' })
const iconAvatar = useIcon({ icon: 'ep:avatar' })
const iconLock = useIcon({ icon: 'ep:lock' })
const formLogin = ref()
const { validForm } = useFormValid(formLogin)
const { setLoginState, getLoginState } = useLoginState()
const { currentRoute, push } = useRouter()
const permissionStore = usePermissionStore()
const redirect = ref<string>('')
const loginLoading = ref(false)
const tenantLoading = ref(false)
const tenantOptions = ref<Array<{ id: number; name: string }>>([])
const verify = ref()
const captchaType = ref('blockPuzzle') // blockPuzzle 滑块 clickWord 点击文字 pictureWord 文字验证码
const openLoginOrigin = import.meta.env.VITE_APP_DINGTALK_CALLBACK_ORIGIN
const ihomeLoginOrigin = import.meta.env.VITE_APP_IHOME_CALLBACK_ORIGIN
const ihomeAppCode = import.meta.env.VITE_APP_IHOME_APP_CODE
const ihomePoolCode = import.meta.env.VITE_APP_IHOME_POOL_CODE
const basePath = import.meta.env.VITE_BASE_PATH || '/'
const dingTalkAppCode = import.meta.env.VITE_APP_DINGTALK_APP_CODE
const dingTalkPoolCode = import.meta.env.VITE_APP_DINGTALK_POOL_CODE
const dingTalkClientId = import.meta.env.VITE_APP_DINGTALK_CLIENT_ID
const dingTalkUniqueId = import.meta.env.VITE_APP_DINGTALK_UNIQUE_ID
const dingTalkLoginType = import.meta.env.VITE_APP_DINGTALK_LOGIN_TYPE || '1001'

const getShow = computed(() => unref(getLoginState) === LoginStateEnum.LOGIN)

const LoginRules = {
  tenantName: [required],
  username: [required],
  password: [required]
}
const loginData = reactive({
  isShowPassword: false,
  captchaEnable: import.meta.env.VITE_APP_CAPTCHA_ENABLE,
  tenantEnable: import.meta.env.VITE_APP_TENANT_ENABLE,
  loginForm: {
    tenantName: import.meta.env.VITE_APP_DEFAULT_LOGIN_TENANT || '',
    username: import.meta.env.VITE_APP_DEFAULT_LOGIN_USERNAME || '',
    password: import.meta.env.VITE_APP_DEFAULT_LOGIN_PASSWORD || '',
    captchaVerification: '',
    rememberMe: true // 默认记录我。如果不需要，可手动修改
  }
})

// 获取验证码
const getCode = async () => {
  // 情况一，未开启：则直接登录
  if (loginData.captchaEnable === 'false') {
    await handleLogin({})
  } else {
    // 情况二，已开启：则展示验证码；只有完成验证码的情况，才进行登录
    // 弹出验证码
    verify.value.show()
  }
}
// 获取租户 ID
const getTenantId = async () => {
  if (loginData.tenantEnable === 'true') {
    const tenant = tenantOptions.value.find((t) => t.name === loginData.loginForm.tenantName)
    if (tenant) {
      authUtil.setTenantId(tenant.id)
    }
  }
}
// 记住我
const getLoginFormCache = () => {
  const loginForm = authUtil.getLoginForm()
  if (loginForm) {
    loginData.loginForm = {
      ...loginData.loginForm,
      username: loginForm.username ? loginForm.username : loginData.loginForm.username,
      password: loginForm.password ? loginForm.password : loginData.loginForm.password,
      rememberMe: loginForm.rememberMe,
      tenantName: loginForm.tenantName ? loginForm.tenantName : loginData.loginForm.tenantName
    }
  }
}
// 根据域名，获得租户信息
const getTenantByWebsite = async () => {
  if (loginData.tenantEnable === 'true') {
    const website = location.host
    const res = await LoginApi.getTenantByWebsite(website)
    if (res) {
      loginData.loginForm.tenantName = res.name
      authUtil.setTenantId(res.id)
    }
  }
}

// 获取租户列表
const fetchTenantList = async () => {
  if (loginData.tenantEnable !== 'true') return
  tenantLoading.value = true
  try {
    const list = await TenantApi.getTenantList()
    tenantOptions.value = (list || []).map((item: any) => ({
      id: item.id,
      name: item.name
    }))
  } catch {
    // 获取租户列表失败，静默处理
  } finally {
    tenantLoading.value = false
  }
}
// 登录
const handleLogin = async (params: any) => {
  let loading: ReturnType<typeof ElLoading.service> | undefined
  loginLoading.value = true
  try {
    await getTenantId()
    const data = await validForm()
    if (!data) {
      return
    }
    const loginDataLoginForm = { ...loginData.loginForm }
    loginDataLoginForm.captchaVerification = params.captchaVerification
    const res = await LoginApi.login(loginDataLoginForm)
    if (!res) {
      return
    }
    loading = ElLoading.service({
      lock: true,
      text: '正在加载系统中...',
      background: 'var(--app-color-overlay)'
    })
    if (loginDataLoginForm.rememberMe) {
      authUtil.setLoginForm(loginDataLoginForm)
    } else {
      authUtil.removeLoginForm()
    }
    authUtil.setToken(res)
    if (!redirect.value) {
      redirect.value = '/'
    }
    // 判断是否为SSO登录
    if (redirect.value.indexOf('sso') !== -1) {
      window.location.href = window.location.href.replace('/login?redirect=', '')
    } else if (/^https?:\/\//i.test(redirect.value)) {
      // 外部 URL（如可视化工程回跳）：直接跳转并携带 token
      const targetUrl = new URL(redirect.value)
      targetUrl.searchParams.set('accessToken', res.accessToken)
      const tenantId = authUtil.getTenantId()
      if (tenantId) {
        targetUrl.searchParams.set('tenantId', String(tenantId))
      }
      if (res.refreshToken) {
        targetUrl.searchParams.set('refreshToken', res.refreshToken)
      }
      window.location.href = targetUrl.toString()
    } else {
      await push({ path: redirect.value || permissionStore.addRouters[0].path })
    }
  } finally {
    loginLoading.value = false
    loading?.close()
  }
}

const doSocialLogin = async () => {
  loginLoading.value = true
  try {
    if (
      !openLoginOrigin ||
      !dingTalkAppCode ||
      !dingTalkPoolCode ||
      !dingTalkClientId ||
      !dingTalkUniqueId
    ) {
      message.error('统一登录配置缺失')
      return
    }

    const normalizedBasePath = basePath.endsWith('/') ? basePath : `${basePath}/`
    const portalCallbackPath = `${normalizedBasePath}open-login-callback`
    const portalCallbackUrl = new URL(portalCallbackPath, location.origin)
    portalCallbackUrl.searchParams.set('redirect', redirect.value || '/')
    authUtil.removeTenantId()

    const openLoginUrl = new URL('/open/login', openLoginOrigin)
    openLoginUrl.searchParams.set('poolCode', dingTalkPoolCode)
    openLoginUrl.searchParams.set('appCode', dingTalkAppCode)
    openLoginUrl.searchParams.set('loginBy3rdType', dingTalkLoginType)
    openLoginUrl.searchParams.set('uniqueId', dingTalkUniqueId)
    openLoginUrl.searchParams.set('redirect', portalCallbackUrl.toString())

    const dingtalkUrl = new URL('https://login.dingtalk.com/oauth2/auth')
    dingtalkUrl.searchParams.set('redirect_uri', openLoginUrl.toString())
    dingtalkUrl.searchParams.set('response_type', 'code')
    dingtalkUrl.searchParams.set('client_id', dingTalkClientId)
    dingtalkUrl.searchParams.set('scope', 'openid')
    dingtalkUrl.searchParams.set('prompt', 'consent')

    window.location.href = dingtalkUrl.toString()
  } finally {
    loginLoading.value = false
  }
}

const doIhomeLogin = async () => {
  loginLoading.value = true
  try {
    if (!ihomeLoginOrigin || !ihomeAppCode || !ihomePoolCode) {
      message.error('ihome 登录配置缺失')
      return
    }

    const normalizedBasePath = basePath.endsWith('/') ? basePath : `${basePath}/`
    const portalCallbackPath = `${normalizedBasePath}open-login-callback`
    const portalCallbackUrl = new URL(portalCallbackPath, location.origin)
    portalCallbackUrl.searchParams.set('redirect', redirect.value || '/')

    authUtil.removeTenantId()

    const ihomeLoginUrl = new URL('/open/login/', ihomeLoginOrigin)
    ihomeLoginUrl.searchParams.set('appCode', ihomeAppCode)
    ihomeLoginUrl.searchParams.set('poolCode', ihomePoolCode)
    ihomeLoginUrl.searchParams.set('isAutoLogin', '1')
    ihomeLoginUrl.searchParams.set('redirect', portalCallbackUrl.toString())

    window.location.href = ihomeLoginUrl.toString()
  } finally {
    loginLoading.value = false
  }
}

watch(
  () => currentRoute.value,
  (route: RouteLocationNormalizedLoaded) => {
    redirect.value = route?.query?.redirect as string
  },
  {
    immediate: true
  }
)
onMounted(async () => {
  await fetchTenantList()
  getLoginFormCache()
  await getTenantByWebsite()
  // 如果当前租户名称不在列表中，默认选中第一个租户
  if (loginData.tenantEnable === 'true' && tenantOptions.value.length > 0) {
    const currentName = loginData.loginForm.tenantName
    const exists = tenantOptions.value.some((t) => t.name === currentName)
    if (!currentName || !exists) {
      loginData.loginForm.tenantName = tenantOptions.value[0].name
      authUtil.setTenantId(tenantOptions.value[0].id)
    }
  }
})
</script>

<style lang="scss" scoped>
:deep(.anticon) {
  &:hover {
    color: var(--app-color-primary) !important;
  }
}

.login-code {
  float: right;
  width: 100%;
  height: 38px;

  img {
    width: 100%;
    height: auto;
    max-width: 100px;
    vertical-align: middle;
    cursor: pointer;
  }
}
</style>
