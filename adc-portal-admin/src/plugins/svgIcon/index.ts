import 'virtual:svg-icons-register'

import { addCollection } from '@iconify/vue'
import epIcons from '@iconify/json/json/ep.json'

addCollection(epIcons)

// fa / fa-solid 图标数据约 1MB，仅图标选择器使用，改为按需懒注册，避免进入首屏入口
let faIconsPromise: Promise<void> | null = null

export function registerFaIcons(): Promise<void> {
  if (!faIconsPromise) {
    faIconsPromise = Promise.all([
      import('@iconify/json/json/fa.json'),
      import('@iconify/json/json/fa-solid.json')
    ])
      .then(([fa, faSolid]) => {
        addCollection(fa.default)
        addCollection(faSolid.default)
      })
      .catch((err) => {
        // 加载失败时重置，允许下次重试
        faIconsPromise = null
        throw err
      })
  }
  return faIconsPromise
}
