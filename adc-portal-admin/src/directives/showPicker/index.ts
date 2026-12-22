import type { App, Directive } from 'vue'

/**
 * v-show-picker
 * 点击原生 <input type="date/time/month/..."> 输入框的任意位置即可弹出系统选择器，
 * 解决 Safari 等浏览器只有点右侧日历图标才会弹出的问题。
 *
 * 用法：<input v-model="date" type="date" class="ds-input" v-show-picker />
 */
const onClick = (event: Event) => {
  const el = event.currentTarget as HTMLInputElement
  if (typeof el.showPicker === 'function') {
    try {
      el.showPicker()
    } catch {
      // 选择器已打开、浏览器不允许程序化唤起、或输入类型不支持时忽略
    }
  }
}

const showPicker: Directive<HTMLInputElement> = {
  mounted(el) {
    el.addEventListener('click', onClick)
  },
  unmounted(el) {
    el.removeEventListener('click', onClick)
  }
}

export const setupShowPicker = (app: App<Element>) => {
  app.directive('showPicker', showPicker)
}