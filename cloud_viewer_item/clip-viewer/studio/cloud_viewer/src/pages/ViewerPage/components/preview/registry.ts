/**
 * 文件预览注册表
 *
 * 按扩展名把物理文件映射到「预览类型 + 类型徽章 tone + 说明文案」，
 * 供 FileTree（类型徽章）与 FilePreviewModal（选择渲染器）复用。
 *
 * 注意：物理文件树不展开 payload.tar，散落的 .pcd 极少见；kind='pcd' 暂不
 * 提供独立三维预览器，渲染时回退到 Binary 预览（仅展示元信息 + 下载）。
 */

export type PreviewKind = 'image' | 'json' | 'csv' | 'text' | 'pcd' | 'binary'

export type PreviewTone = 'blue' | 'violet' | 'teal' | 'amber' | 'slate' | 'rose'

export interface PreviewPluginMeta {
  kind: PreviewKind
  label: string
  /** 弹窗头部简介 */
  blurb: string
  /** 类型徽章 / 弹窗 pill 的强调色 */
  tone: PreviewTone
}

const REGISTRY: Array<{ exts: string[]; meta: PreviewPluginMeta }> = [
  {
    exts: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'],
    meta: { kind: 'image', label: '图像查看器', blurb: '缩放 · 拖拽平移 · 适配窗口', tone: 'teal' },
  },
  {
    exts: ['json'],
    meta: { kind: 'json', label: 'JSON 浏览器', blurb: '树形折叠 · 原文 · 一键复制', tone: 'violet' },
  },
  {
    exts: ['csv'],
    meta: { kind: 'csv', label: '表格预览', blurb: '表头固定 · 行列统计', tone: 'amber' },
  },
  {
    exts: ['pcd'],
    meta: { kind: 'pcd', label: '点云文件', blurb: '二进制点云 · 如需查看请下载后打开', tone: 'blue' },
  },
  {
    exts: ['txt', 'yaml', 'yml', 'md', 'markdown', 'log', 'xml', 'conf', 'ini', 'jsonl'],
    meta: { kind: 'text', label: '文本编辑器', blurb: '行号 · 等宽字体', tone: 'slate' },
  },
]

export function extOf(path: string): string {
  const base = path.split('/').pop() ?? path
  const i = base.lastIndexOf('.')
  return i >= 0 ? base.slice(i + 1).toLowerCase() : ''
}

export function basename(path: string): string {
  const parts = path.split('/')
  return parts[parts.length - 1] || path
}

export function resolvePlugin(path: string): PreviewPluginMeta {
  const ext = extOf(path)
  for (const entry of REGISTRY) {
    if (entry.exts.includes(ext)) return entry.meta
  }
  return { kind: 'binary', label: '二进制文件', blurb: '暂不支持内联预览', tone: 'rose' }
}

export function formatBytes(n?: number | null): string {
  if (n == null || Number.isNaN(n)) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}