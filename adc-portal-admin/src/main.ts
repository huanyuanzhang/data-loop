// 引入unocss css
import '@/plugins/unocss'

// 导入全局的svg图标
import '@/plugins/svgIcon'

// 初始化多语言
import { setupI18n } from '@/plugins/vueI18n'

// 引入状态管理
import { setupStore } from '@/store'

// 全局组件
import { setupGlobCom } from '@/components'

// 引入 element-plus
import { setupElementPlus } from '@/plugins/elementPlus'

// 引入全局样式
import '@/styles/index.scss'

// 引入动画
import '@/plugins/animate.css'

// 路由
import router, { setupRouter } from '@/router'

// 指令
import { setupAuth, setupMountedFocus, setupShowPicker } from '@/directives'

import { createApp } from 'vue'

import App from './App.vue'

import './permission'

import '@/plugins/tongji' // 百度统计
import Logger from '@/utils/Logger'

import VueDOMPurifyHTML from 'vue-dompurify-html' // 解决v-html 的安全隐患

import WujieVue from 'wujie-vue3'
import print from 'vue3-print-nb' // 打印插件

// 处理 Vite 预加载模块失败（如重新构建后 chunk 哈希变化），自动刷新页面
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  window.location.reload()
})

// 创建实例
const setupAll = async () => {
  const app = createApp(App)

  await setupI18n(app)

  setupStore(app)

  setupGlobCom(app)

  setupElementPlus(app)

  setupRouter(app)

  // directives 指令
  setupAuth(app)
  setupMountedFocus(app)
  setupShowPicker(app)

  await router.isReady()

  // 子应用 → 主应用跨应用导航。仅放行明确支持的门户内部页面，
  // 避免子应用传入任意地址；仿真平台可跳转数据集详情或数据搜索。
  const microNavigationPaths = new Set(['/dataset', '/data-mining/search'])
  WujieVue.bus.$on('micro:navigate', (payload: { path?: string; query?: Record<string, any> }) => {
    if (!payload?.path || !microNavigationPaths.has(payload.path)) return
    void router.push({ path: payload.path, query: payload.query })
  })

  app.use(VueDOMPurifyHTML)

  // 打印
  app.use(print)

  // wujie 微前端
  app.use(WujieVue)

  app.mount('#app')
}

setupAll()

Logger.prettyPrimary(`欢迎使用`, import.meta.env.VITE_APP_TITLE)
