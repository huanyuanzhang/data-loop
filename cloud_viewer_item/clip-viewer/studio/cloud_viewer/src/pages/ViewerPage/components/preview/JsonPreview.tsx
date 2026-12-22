import { useMemo, useState, type ReactNode } from 'react'

type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue }

function isPlainObject(v: unknown): v is Record<string, JsonValue> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function typeOf(v: JsonValue): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v
}

function summary(v: JsonValue): string {
  if (v === null) return 'null'
  if (typeof v === 'boolean') return String(v)
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') {
    const s = v.length > 48 ? `${v.slice(0, 48)}…` : v
    return `"${s}"`
  }
  if (Array.isArray(v)) return `Array(${v.length})`
  return `Object(${Object.keys(v).length})`
}

function JsonNode({
  name,
  value,
  depth,
  defaultOpen,
}: {
  name?: string
  value: JsonValue
  depth: number
  defaultOpen: boolean
}) {
  const compound = Array.isArray(value) || isPlainObject(value)
  const [open, setOpen] = useState(defaultOpen && depth < 2)

  if (!compound) {
    return (
      <div className="json-row" style={{ paddingLeft: depth * 14 }}>
        {name != null && <span className="json-key">{name}</span>}
        {name != null && <span className="json-colon">:</span>}
        <span className={`json-val t-${typeOf(value)}`}>{summary(value)}</span>
      </div>
    )
  }

  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value)

  return (
    <div className="json-block">
      <button
        type="button"
        className="json-row json-toggle"
        style={{ paddingLeft: depth * 14 }}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="json-caret">{open ? '▾' : '▸'}</span>
        {name != null && <span className="json-key">{name}</span>}
        {name != null && <span className="json-colon">:</span>}
        <span className="json-summary">{summary(value)}</span>
      </button>
      {open &&
        entries.map(([k, v]) => (
          <JsonNode
            key={`${depth}-${k}`}
            name={k}
            value={v}
            depth={depth + 1}
            defaultOpen={depth < 1}
          />
        ))}
    </div>
  )
}

export function JsonPreview({ text, truncated }: { text: string; truncated: boolean }) {
  const [mode, setMode] = useState<'tree' | 'raw'>('tree')
  const [copied, setCopied] = useState(false)

  const parsed = useMemo(() => {
    try {
      return { ok: true as const, data: JSON.parse(text) as JsonValue }
    } catch (e) {
      return { ok: false as const, error: String(e) }
    }
  }, [text])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      /* ignore */
    }
  }

  let body: ReactNode
  if (mode === 'raw' || !parsed.ok) {
    body = <pre className="pv-code">{text}</pre>
  } else {
    body = (
      <div className="json-tree">
        <JsonNode value={parsed.data} depth={0} defaultOpen />
      </div>
    )
  }

  return (
    <div className="pv-plugin">
      <div className="pv-toolbar">
        <div className="pv-tool-group">
          <button
            type="button"
            className={`pv-chip ${mode === 'tree' ? 'active' : ''}`}
            onClick={() => setMode('tree')}
            disabled={!parsed.ok}
          >
            树视图
          </button>
          <button
            type="button"
            className={`pv-chip ${mode === 'raw' ? 'active' : ''}`}
            onClick={() => setMode('raw')}
          >
            原文
          </button>
        </div>
        <button type="button" className="pv-chip" onClick={copy}>
          {copied ? '已复制' : '复制 JSON'}
        </button>
        {!parsed.ok && <span className="pv-meta-pill warn">解析失败，显示原文</span>}
        {truncated && <span className="pv-meta-pill warn">内容已截断</span>}
      </div>
      <div className="pv-scroll pv-json-pane">{body}</div>
    </div>
  )
}