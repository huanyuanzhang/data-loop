import { useCallback, useEffect, useRef, useState } from 'react'
import { buildFileUrl } from '../../../../services/api'
import { basename } from './registry'

export function ImagePreview({ clipRoot, path }: { clipRoot: string; path: string }) {
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(true)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  useEffect(() => {
    setZoom(1)
    setFit(true)
    setOffset({ x: 0, y: 0 })
    setNatural(null)
  }, [path])

  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault()
    setFit(false)
    setZoom((z) => Math.min(8, Math.max(0.1, z * (e.deltaY < 0 ? 1.12 : 0.89))))
  }, [])

  const onPointerDown = (e: React.PointerEvent) => {
    if (fit) return
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return
    setOffset({
      x: drag.current.ox + (e.clientX - drag.current.x),
      y: drag.current.oy + (e.clientY - drag.current.y),
    })
  }

  const onPointerUp = () => {
    drag.current = null
  }

  return (
    <div className="pv-plugin">
      <div className="pv-toolbar">
        <div className="pv-tool-group">
          <button
            type="button"
            className={`pv-chip ${fit ? 'active' : ''}`}
            onClick={() => {
              setFit(true)
              setZoom(1)
              setOffset({ x: 0, y: 0 })
            }}
          >
            适配
          </button>
          <button
            type="button"
            className={`pv-chip ${!fit && zoom === 1 ? 'active' : ''}`}
            onClick={() => {
              setFit(false)
              setZoom(1)
              setOffset({ x: 0, y: 0 })
            }}
          >
            1:1
          </button>
        </div>
        <div className="pv-tool-group grow">
          <span className="pv-tool-label">缩放</span>
          <input
            className="pv-range"
            type="range"
            min={10}
            max={400}
            value={Math.round(zoom * 100)}
            onChange={(e) => {
              setFit(false)
              setZoom(Number(e.target.value) / 100)
            }}
          />
          <span className="pv-tool-value">{Math.round(zoom * 100)}%</span>
        </div>
        {natural && <span className="pv-meta-pill">{natural.w} × {natural.h}</span>}
      </div>

      <div
        className="pv-image-stage"
        ref={stageRef}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="pv-image-grid" aria-hidden />
        <img
          className={`pv-image ${fit ? 'fit' : ''}`}
          src={buildFileUrl(clipRoot, path)}
          alt={basename(path)}
          draggable={false}
          style={
            fit
              ? undefined
              : {
                  transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                  cursor: drag.current ? 'grabbing' : 'grab',
                }
          }
          onLoad={(e) => {
            const img = e.currentTarget
            setNatural({ w: img.naturalWidth, h: img.naturalHeight })
          }}
        />
      </div>
    </div>
  )
}