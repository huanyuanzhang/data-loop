/**
 * NavBar - 顶部导航栏（clip-viewer 1:1 实现）
 *
 * 结构（与 clip-viewer App.tsx 完全一致）：
 *   <header class="nav">
 *     <div class="brand">
 *       <div class="brand-mark" />
 *       <div class="brand-text">
 *         <span class="brand-name">Clip Studio</span>
 *         <span class="brand-sub">Perception Data</span>
 *       </div>
 *     </div>
 *     <div class="nav-meta">
 *       <span class="nav-dot" />
 *       <span>本地服务已连接</span>
 *       <span class="nav-calib">标定已加载</span>
 *     </div>
 *   </header>
 *
 * 所有样式由 global.css 的 .nav / .brand / .brand-mark / .brand-text /
 * .brand-name / .brand-sub / .nav-meta / .nav-dot / .nav-calib 提供。
 */

import { memo } from 'react'

interface NavBarProps {
  /** 后端服务是否已连接 */
  connected?: boolean
  /** 标定数据是否已加载 */
  calibrationLoaded?: boolean
}

function NavBar({
  connected = true,
  calibrationLoaded = false,
}: NavBarProps) {
  return (
    <header className="nav">
      <div className="brand">
        <div className="brand-mark" aria-hidden />
        <div className="brand-text">
          <span className="brand-name">Clip Studio</span>
          <span className="brand-sub">Perception Data</span>
        </div>
      </div>
      <div className="nav-meta">
        <span className={`nav-dot ${connected ? '' : 'error'}`} aria-hidden />
        <span>{connected ? '本地服务已连接' : '服务未连接'}</span>
        {calibrationLoaded && <span className="nav-calib">标定已加载</span>}
      </div>
    </header>
  )
}

export default memo(NavBar)
