<template>
  <WujieVue
    class="micro-app-frame"
    :width="'100%'"
    :height="'100%'"
    :name="appName"
    :url="appUrl"
    :alive="alive"
    :exec="exec"
    :props="wujieProps"
    :loading="wujieLoading"
    :sync="true"
    :before-load="handleBeforeLoad"
    :before-mount="handleBeforeMount"
    :after-mount="handleAfterMount"
    :before-unmount="handleBeforeUnmount"
    :after-unmount="handleAfterUnmount"
    :load-error="handleLoadError"
  />
</template>

<script setup lang="ts">
import WujieVue from 'wujie-vue3'
import { getMicroAppProps, microApps } from '@/micro-apps'

interface Props {
  appName: string
  url?: string
  propsData?: Record<string, any>
}

const props = withDefaults(defineProps<Props>(), {
  propsData: () => ({})
})

const appConfig = computed(() => microApps[props.appName])

const appUrl = computed(() => props.url || appConfig.value?.url || '')
const alive = computed(() => appConfig.value?.alive !== false)
const exec = computed(() => appConfig.value?.exec !== false)

// ================= [DEBUG] loading 实验（排查完成后恢复为默认，即删除本变量与模板上的 :loading） =================
// wujie 默认会在容器内插入一个 SVG loading，子应用加载完成后替换为真实内容。
// 传入一个空的占位元素可禁用默认 loading，验证"第一次闪烁是否来自 loading→内容切换"。
const wujieLoading = (() => {
  const el = document.createElement('div')
  el.setAttribute('data-debug', 'empty-loading')
  return el
})()

const wujieProps = computed(() => ({
  ...getMicroAppProps(),
  ...(props.propsData || {}),
  ...(appConfig.value?.props || {})
}))

// ================= [DEBUG] 闪烁根因追踪（排查完成后删除本段） =================
// 目标：判定"闪两次"是来自 组件重复挂载（多个实例） 还是 同实例二次 startApp（url 变化），
// 以及 wujie 内部是否发生了 完整销毁重建（beforeLoad 次数 > 1 即证明子应用 JS 被完整重执行）。
let loadCount = 0
let mountCount = 0
let unmountCount = 0

onMounted(() => {
  console.log(`[wujie-debug][view-mounted] t=${performance.now().toFixed(0)} app=${props.appName} url=${appUrl.value}`)
  console.log(`[wujie-debug][view-mounted][stack]\n${new Error('view-mounted').stack}`)

  // 监控 wujie 容器内 wujie-app 元素的插入/移除：每次 移除→插入 对应一次视觉闪烁
  const container = (getCurrentInstance()?.proxy as unknown as { $el?: HTMLElement })?.$el
  if (container instanceof HTMLElement) {
    // 监控 shadow DOM 内部：wujie 的子应用 DOM/样式都渲染在 wujie-app 的 shadowRoot 内，
    // 容器层的 innerHTML 看不到里面的变化。这里挂载后深入监听其内部 DOM 与样式注入，
    // 用于还原"第二次闪烁"在 shadow 内的真实时序（如样式异步注入导致的无样式闪烁）。
    const observeShadow = (wujieApp: HTMLElement) => {
      const shadow = (wujieApp as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot
      if (!shadow) {
        console.log(`[wujie-debug][shadow] shadowRoot 尚未就绪，200ms 后重试 t=${performance.now().toFixed(0)}`)
        setTimeout(() => observeShadow(wujieApp), 200)
        return
      }
      console.log(`[wujie-debug][shadow] 开始监听 shadowRoot t=${performance.now().toFixed(0)}`)
      new MutationObserver((mutations) => {
        const summary = mutations
          .map((m) => {
            if (m.type === 'attributes') {
              const el = m.target as HTMLElement
              return `attr(${el.tagName.toLowerCase()} ${m.attributeName})`
            }
            const names: string[] = []
            m.addedNodes.forEach((n) => names.push(`+${n.nodeName.toLowerCase()}`))
            m.removedNodes.forEach((n) => names.push(`-${n.nodeName.toLowerCase()}`))
            return names.join(',')
          })
          .filter(Boolean)
          .slice(0, 12)
          .join(' ')
        console.log(`[wujie-debug][shadow-change] t=${performance.now().toFixed(0)} ${summary}`)
      }).observe(shadow, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'src', 'href']
      })
    }

    new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((n) => {
          if (n instanceof Element && n.tagName.toLowerCase() === 'wujie-app') {
            console.log(`[wujie-debug][el-added] wujie-app 插入容器 t=${performance.now().toFixed(0)}`)
            observeShadow(n as HTMLElement)
          }
        })
        m.removedNodes.forEach((n) => {
          if (n instanceof Element && n.tagName.toLowerCase() === 'wujie-app') {
            console.log(`[wujie-debug][el-removed] wujie-app 移出容器 t=${performance.now().toFixed(0)}`)
          }
        })
      }
    }).observe(container, { childList: true })

    // 逐帧采样：前 3 秒内每次容器视觉状态变化都打一条日志（比 MutationObserver 更可靠），
    // 用于精确还原"闪两次"的帧级时序：空白 → loading → 内容 → ?
    const start = performance.now()
    let lastState = ''
    const sample = () => {
      const firstChild = container.firstElementChild
      const state = `children=${container.childElementCount} first=${firstChild?.tagName ?? 'none'} html=${container.innerHTML.slice(0, 80).replace(/\s+/g, ' ')}`
      if (state !== lastState) {
        lastState = state
        console.log(`[wujie-debug][frame] t=${performance.now().toFixed(0)} ${state}`)
      }
      if (performance.now() - start < 3000) {
        requestAnimationFrame(sample)
      }
    }
    requestAnimationFrame(sample)
  }
})

onBeforeUnmount(() => {
  console.log(`[wujie-debug][view-unmounted] t=${performance.now().toFixed(0)} app=${props.appName} url=${appUrl.value}`)
  console.log(`[wujie-debug][view-unmounted][stack]\n${new Error('view-unmounted').stack}`)
})

// [DEBUG] 追踪 url 变化：每次变化都会触发 wujie 重新 startApp（可能造成销毁重建闪烁）
// stack 用于定位是哪个 computed 依赖（entryUrl/innerPath/fullPath）引起的变化
watch(appUrl, (newUrl, oldUrl) => {
  console.log(`[wujie-debug][url-change] t=${performance.now().toFixed(0)} old=${oldUrl} new=${newUrl}`)
  console.log(`[wujie-debug][url-change][stack]\n${new Error('url-change').stack}`)
})

// 注意：生命周期必须以 prop 形式（:before-load）传入 startApp 才会生效；
// @before-load 事件绑定不会被 wujie 调用。
function handleBeforeLoad() {
  loadCount++
  console.log(`[wujie-debug][lifecycle] ${props.appName} beforeLoad #${loadCount} t=${performance.now().toFixed(0)}`)
}

function handleBeforeMount() {
  mountCount++
  console.log(`[wujie-debug][lifecycle] ${props.appName} beforeMount #${mountCount} t=${performance.now().toFixed(0)}`)
}

function handleAfterMount() {
  console.log(`[wujie-debug][lifecycle] ${props.appName} afterMount #${mountCount} t=${performance.now().toFixed(0)}`)
}

function handleBeforeUnmount() {
  unmountCount++
  console.log(`[wujie-debug][lifecycle] ${props.appName} beforeUnmount #${unmountCount} t=${performance.now().toFixed(0)}`)
}

function handleAfterUnmount() {
  console.log(`[wujie-debug][lifecycle] ${props.appName} afterUnmount #${unmountCount} t=${performance.now().toFixed(0)}`)
}

function handleLoadError(url: string, err: Error) {
  console.error(`[wujie] ${props.appName} loadError:`, url, err)
}
</script>

<style scoped>
.micro-app-frame {
  min-height: 0;
  overflow: hidden;
}

:deep(wujie-app) {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

:deep(iframe) {
  display: block;
  border: 0;
}
</style>
