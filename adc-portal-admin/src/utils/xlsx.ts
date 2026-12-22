/**
 * 极简 xlsx 生成器（无第三方依赖）。
 *
 * 后端「导出用例」只回行网格 JSON，文件由前端生成。项目未引入 SheetJS/JSZip，
 * 这里直接按 Office Open XML（SpreadsheetML）写出工作簿：
 * - ZIP 用 STORE（不压缩）避免引入 deflate 实现，Excel/WPS 都能正常打开；
 * - 单元格统一写 inlineStr（用例编码、日期等一律保持文本，不会被 Excel 截断前导零或转成日期）；
 * - 只做导出需要的部分：多 Sheet、列宽、自动换行、顶端对齐，不写公式与样式表全集。
 */

export interface XlsxSheet {
  /** Sheet 名（写盘前会再净化一次：非法字符、31 字符上限、重名加序号） */
  name: string
  /** 行网格：首行为表头，单元格按文本写入 */
  rows: XlsxRowCell[][]
}

export type XlsxRowCell = string | number | boolean | null | undefined

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
})()

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

const writeUint16 = (view: DataView, offset: number, value: number) => {
  view.setUint16(offset, value, true)
}
const writeUint32 = (view: DataView, offset: number, value: number) => {
  view.setUint32(offset, value, true)
}

interface ZipEntry {
  name: string
  data: Uint8Array
  crc: number
  offset: number
}

/** 打一个 STORE 模式的 zip（不压缩）。 */
const zipStore = (files: { name: string; content: string }[]): Uint8Array => {
  const entries: ZipEntry[] = []
  const chunks: Uint8Array[] = []
  let offset = 0

  const pushLocalHeader = (name: Uint8Array, data: Uint8Array, crc: number) => {
    const header = new Uint8Array(30 + name.length)
    const view = new DataView(header.buffer)
    writeUint32(view, 0, 0x04034b50) // local file header signature
    writeUint16(view, 4, 20) // version needed
    writeUint16(view, 6, 0x0800) // UTF-8 文件名标志
    writeUint16(view, 8, 0) // method: store
    writeUint16(view, 10, 0) // mod time
    writeUint16(view, 12, 0) // mod date
    writeUint32(view, 14, crc)
    writeUint32(view, 18, data.length)
    writeUint32(view, 22, data.length)
    writeUint16(view, 26, name.length)
    writeUint16(view, 28, 0) // extra length
    header.set(name, 30)
    return header
  }

  for (const file of files) {
    const nameBytes = utf8(file.name)
    const data = utf8(file.content)
    const crc = crc32(data)
    const header = pushLocalHeader(nameBytes, data, crc)
    chunks.push(header, data)
    entries.push({ name: file.name, data, crc, offset })
    offset += header.length + data.length
  }

  const centralChunks: Uint8Array[] = []
  let centralSize = 0
  for (const entry of entries) {
    const nameBytes = utf8(entry.name)
    const central = new Uint8Array(46 + nameBytes.length)
    const view = new DataView(central.buffer)
    writeUint32(view, 0, 0x02014b50) // central directory signature
    writeUint16(view, 4, 20) // version made by
    writeUint16(view, 6, 20) // version needed
    writeUint16(view, 8, 0x0800)
    writeUint16(view, 10, 0) // method: store
    writeUint16(view, 12, 0)
    writeUint16(view, 14, 0)
    writeUint32(view, 16, entry.crc)
    writeUint32(view, 20, entry.data.length)
    writeUint32(view, 24, entry.data.length)
    writeUint16(view, 28, nameBytes.length)
    writeUint16(view, 30, 0) // extra
    writeUint16(view, 32, 0) // comment
    writeUint16(view, 34, 0) // disk
    writeUint16(view, 36, 0) // internal attrs
    writeUint32(view, 38, 0) // external attrs
    writeUint32(view, 42, entry.offset)
    central.set(nameBytes, 46)
    centralChunks.push(central)
    centralSize += central.length
  }

  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  writeUint32(endView, 0, 0x06054b50) // end of central directory
  writeUint16(endView, 8, entries.length)
  writeUint16(endView, 10, entries.length)
  writeUint32(endView, 12, centralSize)
  writeUint32(endView, 16, offset)

  const total = offset + centralSize + end.length
  const out = new Uint8Array(total)
  let cursor = 0
  for (const chunk of [...chunks, ...centralChunks, end]) {
    out.set(chunk, cursor)
    cursor += chunk.length
  }
  return out
}

/** XML 1.0 不允许的控制字符先剔除，再做实体转义。 */
const escapeXml = (value: string): string =>
  value
     
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** Excel 列号：0 基 → A、B … AA */
const columnName = (index: number): string => {
  let name = ''
  let n = index
  while (n >= 0) {
    name = String.fromCharCode((n % 26) + 65) + name
    n = Math.floor(n / 26) - 1
  }
  return name
}

const cellText = (value: XlsxRowCell): string => {
  if (value === null || value === undefined) return ''
  return String(value)
}

const sheetXml = (sheet: XlsxSheet): string => {
  const rows = sheet.rows || []
  const width = rows.reduce((max, row) => Math.max(max, row?.length || 0), 0)
  const cols = width
    ? `<cols>${'<col min="1" max="' + width + '" width="18" customWidth="1"/>'}</cols>`
    : ''
  const body = rows
    .map((row, rowIndex) => {
      const cells = (row || [])
        .map((value, colIndex) => {
          const text = cellText(value)
          const ref = columnName(colIndex) + (rowIndex + 1)
          // s="1" = 自动换行 + 顶端对齐，长文本（步骤/预期）在 Excel 里不会被挤成一行
          return text
            ? `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`
            : `<c r="${ref}" s="1"/>`
        })
        .join('')
      return `<row r="${rowIndex + 1}">${cells}</row>`
    })
    .join('')
  const dimension = width ? `<dimension ref="A1:${columnName(width - 1) + Math.max(rows.length, 1)}"/>` : ''
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    dimension +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    cols +
    `<sheetData>${body}</sheetData>` +
    '</worksheet>'
  )
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border/></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">' +
  '<alignment vertical="top" wrapText="1"/></xf>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

/** Sheet 名净化：去掉 Office 不允许的字符、截断 31 字符、重名加序号。 */
const sanitizeSheetNames = (sheets: XlsxSheet[]): string[] => {
  const used = new Set<string>()
  return sheets.map((sheet, index) => {
     
    let base = String(sheet.name || `Sheet${index + 1}`)
      .replace(/[[\]:*?/\\]/g, ' ')
       
      .replace(/[\u0000-\u001f]/g, '')
      .trim()
    if (!base) base = `Sheet${index + 1}`
    base = base.slice(0, 31)
    let name = base
    let suffix = 2
    while (used.has(name.toLowerCase())) {
      const tail = `(${suffix})`
      name = base.slice(0, 31 - tail.length) + tail
      suffix += 1
    }
    used.add(name.toLowerCase())
    return name
  })
}

/** 把多 Sheet 行网格生成 xlsx Blob。 */
export const buildXlsxBlob = (sheets: XlsxSheet[]): Blob => {
  const list = sheets && sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }]
  const names = sanitizeSheetNames(list)
  const sheetCount = list.length

  const files: { name: string; content: string }[] = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        list
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
          )
          .join('') +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets>' +
        names
          .map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join('') +
        '</sheets>' +
        '</workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        list
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
          )
          .join('') +
        `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        '</Relationships>'
    },
    { name: 'xl/styles.xml', content: STYLES_XML },
    ...list.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(sheet) }))
  ]

  const bytes = zipStore(files)
  // 复制到独立 ArrayBuffer：Uint8Array 的底层缓冲区类型在 TS DOM 定义里不满足 BlobPart
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  })
}

/** 生成并下载 xlsx 文件。 */
export const downloadXlsx = (sheets: XlsxSheet[], fileName: string): void => {
  const name = fileName || '导出数据.xlsx'
  const blob = buildXlsxBlob(sheets)
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name.toLowerCase().endsWith('.xlsx') ? name : `${name}.xlsx`
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.URL.revokeObjectURL(url)
}