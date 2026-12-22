import { useMemo } from 'react'

/** 轻量 CSV 解析器 — 支持带引号字段（含逗号/换行） */
function parseCsv(raw: string, maxRows = 500): { headers: string[]; rows: string[][] } {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let i = 0
  let inQuotes = false

  const pushField = () => {
    row.push(field)
    field = ''
  }
  const pushRow = () => {
    pushField()
    if (row.length === 1 && row[0] === '' && rows.length > 0) {
      row = []
      return
    }
    rows.push(row)
    row = []
  }

  while (i < raw.length && rows.length < maxRows + 1) {
    const ch = raw[i]
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      field += ch
      i += 1
      continue
    }
    if (ch === '"') {
      inQuotes = true
      i += 1
      continue
    }
    if (ch === ',') {
      pushField()
      i += 1
      continue
    }
    if (ch === '\n') {
      pushRow()
      i += 1
      continue
    }
    if (ch === '\r') {
      i += 1
      continue
    }
    field += ch
    i += 1
  }
  if (field.length || row.length) pushRow()

  if (rows.length === 0) return { headers: [], rows: [] }
  const headers = rows[0]
  return { headers, rows: rows.slice(1) }
}

export function CsvPreview({ text, truncated }: { text: string; truncated: boolean }) {
  const { headers, rows } = useMemo(() => parseCsv(text), [text])

  return (
    <div className="pv-plugin">
      <div className="pv-toolbar">
        <span className="pv-meta-pill">
          {rows.length.toLocaleString()} 行 · {headers.length} 列
        </span>
        {truncated && <span className="pv-meta-pill warn">内容已截断</span>}
        <span className="pv-tool-hint">最多预览前 500 行</span>
      </div>
      <div className="pv-scroll pv-table-wrap">
        {headers.length === 0 ? (
          <div className="pv-empty">空 CSV</div>
        ) : (
          <table className="pv-table">
            <thead>
              <tr>
                <th className="pv-rownum">#</th>
                {headers.map((h, i) => (
                  <th key={`${h}-${i}`}>{h || `col_${i}`}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  <td className="pv-rownum">{ri + 1}</td>
                  {headers.map((_, ci) => (
                    <td key={ci}>{r[ci] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}