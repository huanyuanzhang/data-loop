import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { libraryTokens, legacyTokens } from './lib/ui-tokens.mjs'
const require = createRequire(import.meta.url)
const scss = require('postcss-scss')
const { parse } = require('vue/compiler-sfc')
const ts = require('typescript')
const themeFiles = new Set([
  'src/styles/theme.scss',
  'src/styles/semantic.scss',
  'src/styles/var.css',
  'src/config/theme.ts'
])
const failures = []
let files = 0,
  blocks = 0
const definedTokens = new Set()
for (const file of themeFiles) {
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/(--app-[\w-]+)\s*:/g))
    definedTokens.add(m[1])
}
const utilityPattern =
  /(?<![\w-])(?:(?:bg|text|color|border)-(?:white|black|(?:gray|blue|red|green|orange|yellow|purple|slate|zinc)(?:-\d+)?|#[\da-fA-F]{3,8}|\[#[^\]]+\])|text-\d+px|(?:border-)?rounded-(?:\d+px|\[\d+%\]))(?![\w-])/g
function checkUtilities(value, file, line) {
  for (const m of value.matchAll(utilityPattern)) report(file, line, 'literal-utility', m[0])
}
function checkVariables(value, file, line) {
  for (const m of value.matchAll(/var\(\s*(--app-[\w-]+)/g))
    if (!definedTokens.has(m[1])) report(file, line, 'undefined-token', m[1])
}
function checkScript(source, file, offset = 0) {
  const ast = ts.createSourceFile(
    file.endsWith('.vue') ? 'component.ts' : file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  function walk(n) {
    const line = offset + ast.getLineAndCharacterOfPosition(n.getStart(ast)).line + 1
    if (ts.isStringLiteralLike(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      checkVariables(n.text, file, line)
      checkUtilities(n.text, file, line)
    }
    if (ts.isPropertyAssignment(n) && ts.isStringLiteralLike(n.initializer)) {
      const name = n.name.getText(ast).replace(/['"]/g, '')
      if (
        /^(?:color|background(?:Color)?|border(?:Color)?|fill|stroke|boxShadow|fontFamily|fontSize)$/.test(
          name
        ) &&
        literalColor.test(n.initializer.text)
      )
        report(file, line, 'script-color', `${name}: ${n.initializer.text}`)
    }
    ts.forEachChild(n, walk)
  }
  walk(ast)
}
const exceptions = JSON.parse(
  fs.readFileSync(new URL('./ui-exceptions.json', import.meta.url), 'utf8')
)
for (const e of exceptions)
  if (!e.reason || !e.values?.length)
    throw new Error('UI exception needs an exact value and reason')
const report = (file, line, rule, value) => {
  if (!exceptions.some((e) => e.file === file && e.rule === rule && e.values.includes(value)))
    failures.push({ file, line, rule, value })
}
const literalColor =
  /(?:#[\da-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(|(?<![-\w])(?:white|black|red|blue|gray|grey)(?![-\w]))/i
function checkCSS(css, file, offset = 0) {
  blocks++
  let root
  try {
    root = scss.parse(css)
  } catch (e) {
    report(file, offset + (e.line || 1), 'css-parse', e.reason)
    return
  }
  root.walkDecls((d) => {
    const line = offset + (d.source?.start?.line || 1),
      p = d.prop,
      v = d.value
    if (
      ['-webkit-font-smoothing', '-moz-osx-font-smoothing'].includes(p) &&
      !['auto', 'inherit', 'initial', 'unset', 'revert', 'revert-layer'].includes(v)
    )
      report(file, line, 'font-rendering-override', `${p}: ${v}`)
    // Theme entry points may define tokens, but must not force different text rasterization.
    if (themeFiles.has(file)) return
    checkVariables(v, file, line)
    if (p.startsWith('--app-')) report(file, line, 'local-theme-definition', p)
    if (literalColor.test(v) && !v.includes('data:'))
      report(file, line, 'literal-color', `${p}: ${v}`)
    if (/^(?:border-radius|border-[\w-]+-radius)$/.test(p) && /\d(?:px|%|rem)/.test(v))
      report(file, line, 'literal-radius', `${p}: ${v}`)
    if (p === 'font-family' && !/^(?:var\(--app-|inherit|initial|unset)/.test(v))
      report(file, line, 'literal-font', v)
    if (p === 'font-size' && /^\d+(?:\.\d+)?px$/.test(v)) report(file, line, 'literal-font-size', v)
    if (/shadow/.test(p) && v !== 'none' && !v.includes('var(--app-'))
      report(file, line, 'literal-shadow', `${p}: ${v}`)
    if (legacyTokens[p]) report(file, line, 'legacy-definition', p)
    for (const m of v.matchAll(/var\(\s*(--[\w-]+)/g))
      if (libraryTokens[m[1]] || legacyTokens[m[1]]) report(file, line, 'legacy-reference', m[1])
  })
}
// Element 标签固定 12px 右内边距，宽度不够时汉字会折行掉到第二行（见 portal-table skill）。
// 这里按字符估算文本宽度：14px 汉字实测约 14.3px，ASCII 约 7.8px，空格约 4px。
function labelTextWidth(text) {
  let width = 0
  for (const ch of text) {
    if (ch === ' ') width += 4
    else if (ch.codePointAt(0) >= 0x2e80) width += 14.3
    else width += 7.8
  }
  return width
}
function checkLabelWidth(node, file, line, getPlain) {
  const labelWidth = getPlain(node, 'label-width')
  const match = labelWidth?.type === 6 && labelWidth.value?.content.match(/^(\d+)px$/)
  if (!match || Number(match[1]) === 0) return
  const width = Number(match[1])
  let worst = null
  const collect = (x, insideForm) => {
    if (x.type !== 1) {
      ;(x.children || []).forEach((c) => collect(c, insideForm))
      return
    }
    if (x.tag === 'el-form' && insideForm) return
    if (x.tag === 'el-form-item') {
      const label = getPlain(x, 'label')
      const text = label?.type === 6 ? label.value?.content : ''
      if (text && !text.includes('{{')) {
        const need = Math.ceil(labelTextWidth(text)) + 12
        if (need > width + 0.5 && (!worst || need > worst.need)) worst = { text, need }
      }
    }
    for (const c of x.children || []) collect(c, true)
  }
  for (const c of node.children || []) collect(c, true)
  if (worst)
    report(
      file,
      line,
      'filter-label-width',
      `label-width=${width}px 放不下「${worst.text}」，至少 ${worst.need}px`
    )
}
function visit(file) {
  if (themeFiles.has(file)) {
    if (/\.(css|scss)$/.test(file)) checkCSS(fs.readFileSync(file, 'utf8'), file)
    return
  }
  files++
  const source = fs.readFileSync(file, 'utf8')
  if (/\.tsx?$/.test(file)) {
    checkScript(source, file)
    return
  }
  if (!file.endsWith('.vue')) {
    checkCSS(source, file)
    return
  }
  const { descriptor, errors } = parse(source)
  for (const e of errors) report(file, 1, 'sfc-parse', String(e))
  for (const style of descriptor.styles) checkCSS(style.content, file, style.loc.start.line - 1)
  for (const script of [descriptor.script, descriptor.scriptSetup].filter(Boolean))
    checkScript(script.content, file, script.loc.start.line - 1)
  const t = descriptor.template
  if (!t?.ast) return
  const hasSlot = (node, name) =>
    (node.props || []).some(
      (p) => p.type === 7 && p.name === 'slot' && p.arg?.content === name
    )
  const classOf = (node) => {
    const plain = (node.props || []).find((p) => p.type === 6 && p.name === 'class')
    if (plain?.value) return plain.value.content
    const bound = (node.props || []).find(
      (p) => p.type === 7 && p.name === 'bind' && p.arg?.content === 'class'
    )
    return bound?.exp?.content || ''
  }
  const getPlain = (node, name) => (node.props || []).find((p) => p.type === 6 && p.name === name)
  const isInlineForm = (node) => {
    const prop = (node.props || []).find(
      (p) =>
        (p.type === 6 && p.name === 'inline') ||
        (p.type === 7 && p.name === 'bind' && p.arg?.content === 'inline')
    )
    if (!prop) return false
    if (prop.type === 7) return prop.exp?.content.trim() !== 'false'
    return prop.value?.content !== 'false'
  }
  const textOf = (node) => {
    let out = ''
    const collect = (x) => {
      if (x.type === 2) out += x.content
      if (x.type === 5) out += ` ${x.content.content} `
      ;(x.children || []).forEach(collect)
    }
    collect(node)
    return out.replace(/\s+/g, ' ').trim()
  }
  function walk(n, inDataPanel = false, inFilter = false, inFilterActions = false, inActions = false) {
    inDataPanel ||= n.type === 1 && n.tag === 'DataTablePage'
    inFilter ||= n.type === 1 && n.tag === 'template' && hasSlot(n, 'filter')
    inActions ||= n.type === 1 && n.tag === 'template' && hasSlot(n, 'actions')
    inFilterActions ||=
      n.type === 1 && n.tag === 'el-form-item' && classOf(n).includes('portal-filter-actions')
    if (n.type === 1) {
      if (inDataPanel && inFilter && n.tag === 'el-button' && !inFilterActions) {
        report(
          file,
          t.loc.start.line + n.loc.start.line - 1,
          'filter-button-placement',
          textOf(n) || 'el-button'
        )
      }
      if (inDataPanel && inActions && n.tag === 'el-button') {
        const label = textOf(n)
        if (/新建|新增|导入|导出|批量|上传/.test(label))
          report(
            file,
            t.loc.start.line + n.loc.start.line - 1,
            'actions-table-button',
            label || 'el-button'
          )
      }
      if (inDataPanel && inFilterActions && n.tag === 'el-button') {
        const label = textOf(n)
        const isPrimary = (n.props || []).some(
          (p) => p.type === 6 && p.name === 'type' && p.value?.content === 'primary'
        )
        if (/搜索|查询|确认|btnSearch|btnQuery/.test(label) && !isPrimary)
          report(
            file,
            t.loc.start.line + n.loc.start.line - 1,
            'filter-search-primary',
            label || 'el-button'
          )
        if (/重置|btnReset/.test(label) && isPrimary)
          report(
            file,
            t.loc.start.line + n.loc.start.line - 1,
            'filter-reset-default',
            label || 'el-button'
          )
      }
      if (n.tag === 'el-form' && isInlineForm(n))
        checkLabelWidth(n, file, t.loc.start.line + n.loc.start.line - 1, getPlain)
      if (inDataPanel && n.tag === 'el-table') {
        const border = n.props.find(
          (p) =>
            (p.type === 6 && p.name === 'border') ||
            (p.type === 7 && p.name === 'bind' && p.arg?.content === 'border')
        )
        if (!border || (border.type === 7 && border.exp?.content.trim() === 'false'))
          report(file, t.loc.start.line + n.loc.start.line - 1, 'table-resize-border', 'el-table border')
      }
      if (
        ['el-dialog', 'ElDialog'].includes(n.tag) &&
        !['src/components/Dialog/src/Dialog.vue', 'src/components/AppDialog/index.vue'].includes(
          file
        )
      )
        report(file, t.loc.start.line + n.loc.start.line - 1, 'native-dialog', n.tag)
      for (const p of n.props || []) {
        const line = t.loc.start.line + p.loc.start.line - 1
        if (p.type === 6 && p.value) {
          checkVariables(p.value.content, file, line)
          if (p.name === 'class') checkUtilities(p.value.content, file, line)
        }
        if (p.type === 7 && p.exp) {
          checkVariables(p.exp.content, file, line)
          if (p.name === 'bind' && p.arg?.content === 'class')
            checkUtilities(p.exp.content, file, line)
        }
        if (p.type === 6 && p.name === 'style' && p.value)
          checkCSS(`x{${p.value.content}}`, file, t.loc.start.line + p.loc.start.line - 2)
        if (
          p.type === 7 &&
          p.name === 'bind' &&
          p.arg?.content === 'style' &&
          p.exp &&
          literalColor.test(p.exp.content)
        )
          report(file, t.loc.start.line + p.loc.start.line - 1, 'inline-color', p.exp.content)
      }
    }
    for (const c of n.children || []) walk(c, inDataPanel, inFilter, inFilterActions, inActions)
  }
  walk(t.ast)
}
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.posix.join(dir, entry.name)
    if (entry.isDirectory()) walk(f)
    else if (/\.(vue|scss|css|ts|tsx)$/.test(f)) visit(f)
  }
}
for (const dir of ['src/views', 'src/components', 'src/layout', 'src/styles']) walk(dir)
if (process.argv.includes('--json'))
  console.log(JSON.stringify({ files, blocks, failures }, null, 2))
else {
  for (const f of failures) console.error(`${f.file}:${f.line} [${f.rule}] ${f.value}`)
  console.log(`UI contract: ${files} files, ${blocks} style blocks, ${failures.length} violations.`)
}
process.exitCode = failures.length ? 1 : 0
