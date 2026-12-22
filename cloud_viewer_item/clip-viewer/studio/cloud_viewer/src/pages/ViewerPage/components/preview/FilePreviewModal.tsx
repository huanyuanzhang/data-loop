import { useEffect, useState } from 'react'
import { buildFileUrl } from '../../../../services/api'
import { BinaryPreview } from './BinaryPreview'
import { CsvPreview } from './CsvPreview'
import { ImagePreview } from './ImagePreview'
import { JsonPreview } from './JsonPreview'
import { basename, extOf, formatBytes, resolvePlugin } from './registry'
import { TextPreview } from './TextPreview'

/** 文本类内联预览上限（避免超长文本卡顿） */
const TEXT_MAX = 2 * 1024 * 1024

function crumbParts(path: string): string[] {
  return path.split('/').filter(Boolean)
}

export function FilePreviewModal({
  clipRoot,
  path,
  onClose,
}: {
  clipRoot: string
  path: string
  onClose: () => void
}) {
  const plugin = resolvePlugin(path)
  const [text, setText] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [size, setSize] = useState<number | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    setText(null)
    setTruncated(false)
    setError(null)
    setSize(null)

    const needsText = plugin.kind === 'json' || plugin.kind === 'csv' || plugin.kind === 'text'

    let cancelled = false
    const url = buildFileUrl(clipRoot, path)

    fetch(url, { method: 'HEAD' })
      .then((r) => {
        const len = r.headers.get('content-length')
        if (len && !cancelled) setSize(Number(len))
      })
      .catch(() => {
        /* optional */
      })

    if (!needsText) return

    setLoading(true)
    fetch(url)
      .then(async (res) => {
        if (!res.ok) {
          let message = `HTTP ${res.status}`
          try {
            const detail = (await res.json()) as { error?: string }
            if (detail.error) message = detail.error
          } catch {
            /* fall back to HTTP status */
          }
          throw new Error(message)
        }
        const len = res.headers.get('content-length')
        if (len) setSize(Number(len))
        let body = await res.text()
        if (body.length > TEXT_MAX) {
          body = body.slice(0, TEXT_MAX)
          setTruncated(true)
        }
        if (!cancelled) setText(body)
      })
      .catch((e) => {
        if (!cancelled) setError(String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [path, clipRoot, plugin.kind])

  const crumbs = crumbParts(path)
  const name = basename(path)
  const ext = extOf(path)
  // pcd 无独立三维预览器，回退到二进制（仅展示元信息 + 下载）
  const kindForRender = plugin.kind === 'pcd' ? 'binary' : plugin.kind

  return (
    // 点击遮罩不关闭：仅通过关闭按钮 / Esc 退出，避免误触丢失预览上下文
    <div className="pv-backdrop" role="presentation">
      <div
        className="pv-shell"
        role="dialog"
        aria-modal="true"
        aria-label="文件预览"
      >
        <header className="pv-chrome">
          <div className="pv-chrome-main">
            <span className={`pv-type-pill tone-${plugin.tone}`}>{plugin.label}</span>
            <div className="pv-chrome-titles">
              <div className="pv-filename">{name}</div>
              <div className="pv-crumbs" title={path}>
                {crumbs.map((c, i) => (
                  <span key={`${c}-${i}`} className="pv-crumb">
                    {i > 0 && <span className="pv-crumb-sep">/</span>}
                    <span className={i === crumbs.length - 1 ? 'current' : ''}>{c}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="pv-chrome-side">
            <div className="pv-chrome-stats">
              <span>{ext ? `.${ext}` : '无扩展名'}</span>
              <span>{formatBytes(size)}</span>
              <span className="pv-blurb">{plugin.blurb}</span>
            </div>
            <div className="pv-chrome-actions">
              <a
                className="btn-page"
                href={buildFileUrl(clipRoot, path)}
                target="_blank"
                rel="noreferrer"
              >
                新窗口
              </a>
              <a className="btn-page primary" href={buildFileUrl(clipRoot, path, true)} download>
                下载
              </a>
              <button type="button" className="btn-page" onClick={onClose} title="Esc">
                关闭
              </button>
            </div>
          </div>
        </header>

        <div className={`pv-body kind-${kindForRender}`}>
          {loading && (
            <div className="pv-center">
              <div className="pv-spinner" />
              <span>正在加载预览…</span>
            </div>
          )}
          {error && (
            <div className="pv-center error">
              <strong>预览失败</strong>
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && kindForRender === 'image' && (
            <ImagePreview clipRoot={clipRoot} path={path} />
          )}
          {!loading && !error && kindForRender === 'json' && text != null && (
            <JsonPreview text={text} truncated={truncated} />
          )}
          {!loading && !error && kindForRender === 'csv' && text != null && (
            <CsvPreview text={text} truncated={truncated} />
          )}
          {!loading && !error && kindForRender === 'text' && text != null && (
            <TextPreview text={text} truncated={truncated} language={ext || 'text'} />
          )}
          {!loading && !error && kindForRender === 'binary' && (
            <BinaryPreview clipRoot={clipRoot} path={path} size={size} />
          )}
        </div>
      </div>
    </div>
  )
}