import { buildFileUrl } from '../../../../services/api'
import { basename, extOf, formatBytes } from './registry'

export function BinaryPreview({
  clipRoot,
  path,
  size,
}: {
  clipRoot: string
  path: string
  size?: number | null
}) {
  const ext = extOf(path) || 'bin'

  return (
    <div className="pv-plugin">
      <div className="pv-binary">
        <div className="pv-binary-card">
          <div className="pv-binary-icon" aria-hidden>
            <span>{ext.slice(0, 4).toUpperCase()}</span>
          </div>
          <h3>{basename(path)}</h3>
          <p>此文件类型暂无专用可视化插件。可下载后用外部工具打开，或在新窗口查看原始响应。</p>
          <div className="pv-binary-meta">
            <span>扩展名 · .{ext}</span>
            <span>大小 · {formatBytes(size)}</span>
          </div>
          <div className="pv-binary-actions">
            <a className="btn-page primary" href={buildFileUrl(clipRoot, path, true)} download>
              下载文件
            </a>
            <a
              className="btn-page"
              href={buildFileUrl(clipRoot, path)}
              target="_blank"
              rel="noreferrer"
            >
              新窗口打开
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}