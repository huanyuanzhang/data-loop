import { useMemo, useState } from 'react'

export function TextPreview({
  text,
  truncated,
  language,
}: {
  text: string
  truncated: boolean
  language: string
}) {
  const [wrap, setWrap] = useState(true)
  const lines = useMemo(() => text.split('\n'), [text])

  return (
    <div className="pv-plugin">
      <div className="pv-toolbar">
        <span className="pv-meta-pill">{language.toUpperCase()}</span>
        <span className="pv-meta-pill">{lines.length.toLocaleString()} 行</span>
        {truncated && <span className="pv-meta-pill warn">内容已截断</span>}
        <button
          type="button"
          className={`pv-chip ${wrap ? 'active' : ''}`}
          onClick={() => setWrap((w) => !w)}
        >
          自动换行
        </button>
      </div>
      <div className={`pv-scroll pv-text-pane ${wrap ? 'wrap' : 'nowrap'}`}>
        <div className="pv-gutter" aria-hidden>
          {lines.map((_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
        <pre className="pv-code lined">{text}</pre>
      </div>
    </div>
  )
}