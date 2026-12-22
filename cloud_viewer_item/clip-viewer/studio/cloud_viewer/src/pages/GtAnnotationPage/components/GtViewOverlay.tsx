/**
 * GtViewOverlay —— 点云右上角悬浮控件（显隐按钮簇 + 属性浮面板）
 *
 * <p>挂 GtMainView relative 根内：按钮簇 absolute 右上角、属性浮面板 absolute 左上角，不改点云布局。
 * 范式参考 lichtblick RendererOverlay（容器 pointer-events:none、按钮 auto）+ Legend 暗色玻璃浮卡。
 *
 * <p>按钮簇（竖排右对齐）：
 * - Info：属性浮面板总开关（store.gt.showInfoPanel，默认关）；
 * - Eye/EyeOff：GT 框显隐（store.gt.showBoxes，仅 objects3d 渲染；lane/avm 无 3D 框）。
 *
 * <p>属性浮面板：showInfoPanel && 有选中 才渲染；数据源 buildGtInfo 按 payload.kind 分发
 * （objects3d 过滤关键属性 / lane·avm 全量去坐标），空击/切帧自动取消选中（既有逻辑）→ 面板随之消失。
 * 标题行右侧复制按钮：导出选中实体「原始完整 raw（含几何/坐标）」pretty JSON 到剪贴板，
 * 成功短暂变 ✓；clipboard 不可用时回退 execCommand。暗色玻璃拟态、限高可滚动、200ms 淡入。
 *
 * @module pages/GtAnnotationPage/components/GtViewOverlay
 */

import { memo, useEffect, useRef, useState } from 'react'

import { Check, Copy, Eye, EyeOff, Info } from 'lucide-react'

import { useViewerStore } from '../../../store/useViewerStore'
import { buildGtInfo } from '../gt/gtInfo'

/** 复制成功 ✓ 反馈时长（ms） */
const COPIED_FEEDBACK_MS = 1500

function GtViewOverlay() {
  // 窄 selector 订阅（store 单一事实源）；payload 供 buildGtInfo 按 kind 分发
  const showBoxes = useViewerStore((s) => s.showBoxes)
  const toggleShow = useViewerStore((s) => s.toggleShow)
  const showInfoPanel = useViewerStore((s) => s.showInfoPanel)
  const toggleInfoPanel = useViewerStore((s) => s.toggleInfoPanel)
  const selectedId = useViewerStore((s) => s.selectedId)
  const payload = useViewerStore((s) => s.gtPayload)
  const imageOnly = useViewerStore((s) => s.imageOnly)

  const info = buildGtInfo(payload, selectedId)
  const is3d = payload.kind === 'objects3d'

  // 复制反馈态 + 定时器（卸载清理，避免卸载后 setState）
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  // 复制原始完整 raw（含几何/坐标）；clipboard 不可用回退 execCommand
  const handleCopy = async () => {
    if (!info) return
    const text = JSON.stringify(info.raw, null, 2)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setCopied(true)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
  }

  return (
    <>
      {/* 右上角按钮簇：属性信息（Info）+ GT框显隐（眼睛，仅 objects3d） */}
      <div className="gt-view-overlay">
        <div className="gt-overlay-btns">
          {/* 属性浮面板总开关（Info）：默认关；ON 且有选中才显示面板 */}
          <button
            type="button"
            className={`gt-overlay-btn${showInfoPanel ? ' active' : ''}`}
            title={showInfoPanel ? '关闭属性面板' : '开启属性面板（选中 GT 对象时显示）'}
            aria-pressed={showInfoPanel}
            onClick={toggleInfoPanel}
          >
            <Info className="size-[15px]" />
          </button>
          {/* GT 框显隐（眼睛）：仅 objects3d 有 3D 框；lane/avm 不渲染；仅图片模式无 3D 视图不渲染 */}
          {is3d && !imageOnly && (
            <button
              type="button"
              className={`gt-overlay-btn${showBoxes ? ' active' : ''}`}
              title={showBoxes ? '隐藏 GT 框' : '显示 GT 框'}
              aria-pressed={showBoxes}
              onClick={() => toggleShow('showBoxes')}
            >
              {showBoxes ? <Eye className="size-[15px]" /> : <EyeOff className="size-[15px]" />}
            </button>
          )}
        </div>
      </div>

      {/* 左上角属性浮面板：showInfoPanel && 有选中 才渲染 */}
      {showInfoPanel && info && (
        <div className="gt-info-overlay">
          <div className="gt-info-panel" role="complementary" aria-label="选中 GT 对象属性">
            <div className="gt-info-head">
              <span className="gt-info-dot" style={{ background: info.color }} aria-hidden="true" />
              <span className="gt-info-title">{info.title}</span>
              {/* 复制原始完整属性（含坐标）：靠右；成功短暂 ✓ */}
              <button
                type="button"
                title={copied ? '已复制' : '复制原始全部属性（含坐标）'}
                aria-label="复制原始全部属性（含坐标）"
                onClick={handleCopy}
                style={{
                  marginLeft: 'auto',
                  flex: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  background: 'transparent',
                  border: 'none',
                  padding: 2,
                  cursor: 'pointer',
                  color: copied ? '#4ade80' : 'rgba(255,255,255,0.7)',
                }}
              >
                {copied ? <Check className="size-[14px]" /> : <Copy className="size-[14px]" />}
              </button>
            </div>
            <div className="gt-info-rows">
              {info.rows.map(([key, value]) => (
                <div className="gt-info-row" key={key}>
                  <span className="gt-info-key">{key}</span>
                  <span className="gt-info-val">{value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default memo(GtViewOverlay)
