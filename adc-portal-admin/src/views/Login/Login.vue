<template>
  <div :class="prefixCls" class="portal-login">
    <header class="portal-login__header">
      <div class="portal-login__brand">
        <img src="@/assets/imgs/logo.png" alt="" />
        <span>{{ underlineToHump(appStore.getTitle) }}</span>
      </div>
      <div class="portal-login__tools"><ThemeSwitch /><LocaleDropdown /></div>
    </header>
    <main class="portal-login__main">
      <section class="portal-login__surface">
        <p class="portal-login__welcome">{{ t('login.welcome') }}</p>
        <LoginForm />
        <MobileForm />
        <SSOLoginVue />
        <ForgetPasswordForm />
      </section>
    </main>
  </div>
</template>
<script lang="ts" setup>
import { onMounted } from 'vue'
import { underlineToHump } from '@/utils'

import { useDesign } from '@/hooks/web/useDesign'
import { useAppStore } from '@/store/modules/app'
import { ThemeSwitch } from '@/layout/components/ThemeSwitch'
import { LocaleDropdown } from '@/layout/components/LocaleDropdown'
import { getAccessToken, getRefreshToken, getTenantId } from '@/utils/auth'

import {
  LoginForm,
  MobileForm,
  SSOLoginVue,
  ForgetPasswordForm
} from './components'

defineOptions({ name: 'Login' })

const { t } = useI18n()
const appStore = useAppStore()
const { getPrefixCls } = useDesign()
const prefixCls = getPrefixCls('login')

const route = useRoute()
const { replace } = useRouter()

// 已登录用户访问登录页：内部路径直接跳转；外部子应用（如 logsim）带 token 回跳，
// 这样“跳到门户登录再跳回来”时不会因为门户已有会话而卡在登录页。
onMounted(() => {
  const token = getAccessToken()
  if (!token) return

  const redirect = (route.query.redirect as string) || ''
  if (/^https?:\/\//i.test(redirect)) {
    const targetUrl = new URL(redirect)
    targetUrl.searchParams.set('accessToken', token)
    const refreshToken = getRefreshToken()
    if (refreshToken) {
      targetUrl.searchParams.set('refreshToken', refreshToken)
    }
    const tenantId = getTenantId()
    if (tenantId) {
      targetUrl.searchParams.set('tenantId', String(tenantId))
    }
    window.location.href = targetUrl.toString()
    return
  }

  if (redirect) {
    replace(redirect)
  } else {
    replace('/')
  }
})
</script>

<style lang="scss" scoped>
.portal-login {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  height: 100%;
  overflow: auto;
  color: var(--app-color-text);
  background: var(--app-color-bg-layout);
}
.portal-login__header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  min-height: 56px;
  padding: 0 var(--app-space-24);
  background: var(--app-color-bg-elevated);
  border-bottom: 1px solid var(--app-color-border);
}
.portal-login__brand,
.portal-login__tools {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
  height: 48px;
}
.portal-login__brand {
  font-size: var(--app-font-size-lg);
  font-weight: 600;
  img { width: 24px; height: 24px; filter: var(--app-logo-filter); }
}
.portal-login__main {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: var(--app-space-32) var(--app-space-16);
}
.portal-login__surface {
  width: 100%;
  max-width: 440px;
  padding: var(--app-space-32);
  background: var(--app-color-bg-elevated);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-surface-radius);
}
.portal-login__welcome {
  margin-bottom: var(--app-space-24);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}
@media (max-width: 768px) {
  .portal-login__surface { padding: var(--app-space-24) var(--app-space-20); }
  .portal-login__header { padding: 0 var(--app-space-16); }
}
</style>
