/**
 * MainLayout - 应用全局布局
 *
 * 职责：
 *   提供内容区出口（通过 children 注入页面）
 *
 * 设计说明：
 *   - 当前用 children 注入页面内容，避免引入 react-router-dom
 *   - 后续若需 URL 路由，将 children 替换为 <Outlet /> 即可
 *   - 后续若需顶部导航，可在本组件内追加 header
 *
 * @module layouts/MainLayout
 */

import type { ReactNode } from 'react'
import { isInWujie } from '../micro/wujie'

interface MainLayoutProps {
  /** 页面内容 */
  children: ReactNode
}

/**
 * 全局布局组件
 */
export default function MainLayout({ children }: MainLayoutProps) {
  // 嵌入主应用（wujie）时：100vh/100vw 仍指向整个浏览器视口，会超出宿主内容区导致
  // 右侧被裁切、高度溢出产生滚动条；改用 100% 填满宿主容器（高度链由主应用承载样式保证）。
  // 独立运行时保持原视口布局，行为不变。
  const sizeClass = isInWujie() ? 'h-full w-full' : 'h-screen w-screen'
  return (
    <div className={`${sizeClass} overflow-hidden bg-background text-foreground`}>
      {children}
    </div>
  )
}
