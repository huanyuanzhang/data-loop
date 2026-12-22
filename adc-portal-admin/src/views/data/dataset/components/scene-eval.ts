import type { SceneEvalRow } from '@/api/logsim/scenario'

const CUSTOM_COMMANDS = new Set(['-lateral_shift', '-risk_type'])
const TIME_RE = /^(\d{14})(\d{1,3})?$/

export const createEmptySceneEvalRow = (): SceneEvalRow => ({
  evalCmd: undefined,
  startTime: '',
  endTime: '',
  custom: '',
  lowerInfinite: true,
  lowerOp: 'gte',
  lowerValue: '',
  upperInfinite: false,
  upperOp: 'lt',
  upperValue: '',
  leak: true
})

export const requiresSceneEvalCustom = (command?: string) => CUSTOM_COMMANDS.has(command || '')

const thresholdPreview = (row: SceneEvalRow) => {
  const lowerEmpty = Boolean(row.lowerInfinite) || !row.lowerValue?.trim()
  const upperEmpty = Boolean(row.upperInfinite) || !row.upperValue?.trim()
  if (lowerEmpty && upperEmpty) return '()'
  const left = lowerEmpty ? '[' : `${row.lowerOp === 'gt' ? '(' : '['}${row.lowerValue!.trim()}`
  const right = upperEmpty ? ')' : `${row.upperValue!.trim()}${row.upperOp === 'lte' ? ']' : ')'}`
  return `${left},${right}`
}

export const previewSceneEval = (row: SceneEvalRow) => {
  if (!row.evalCmd) return ''
  const parts = [row.evalCmd, 'all_params']
  if (row.startTime?.trim()) parts.push(row.startTime.trim())
  if (row.endTime?.trim()) parts.push(row.endTime.trim())
  if (row.custom?.trim()) parts.push(row.custom.trim())
  parts.push(thresholdPreview(row), row.leak === false ? 'false' : 'true')
  return parts.join(' ')
}

const parseTime = (raw: string, label: string) => {
  const match = TIME_RE.exec(raw.trim())
  if (!match) throw new Error(`${label}必须是 yyyyMMddHHmmss，可带毫秒`)
  const value = match[1]
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(4, 6))
  const day = Number(value.slice(6, 8))
  const hour = Number(value.slice(8, 10))
  const minute = Number(value.slice(10, 12))
  const second = Number(value.slice(12, 14))
  if (year < 2000 || year > 2050) throw new Error(`${label}年份必须在 2000-2050`)
  const date = new Date(year, month - 1, day, hour, minute, second)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second
  ) {
    throw new Error(`${label}不是有效的年月日时分秒`)
  }
  date.setMilliseconds(match[2] ? Number((match[2] + '000').slice(0, 3)) : 0)
  return date
}

const validateBound = (row: SceneEvalRow) => {
  if (row.lowerInfinite && row.upperInfinite) throw new Error('阈值上下限不能同时为无穷')
  if (!row.lowerInfinite && (!row.lowerValue?.trim() || Number.isNaN(Number(row.lowerValue)))) {
    throw new Error('下限需要填写数值')
  }
  if (!row.upperInfinite && (!row.upperValue?.trim() || Number.isNaN(Number(row.upperValue)))) {
    throw new Error('上限需要填写数值')
  }
}

export const validateSceneEvalRow = (row: SceneEvalRow) => {
  if (!row.evalCmd) throw new Error('请选择评价项')
  const start = parseTime(row.startTime || '', '开始时间')
  const end = parseTime(row.endTime || '', '结束时间')
  if (start.getTime() >= end.getTime()) throw new Error('开始时间必须小于结束时间')
  if (end.getTime() - start.getTime() > 2 * 60 * 1000) {
    throw new Error('开始结束时间间隔必须在 2 分钟以内')
  }
  if (requiresSceneEvalCustom(row.evalCmd) && !/^-?\d+$/.test(row.custom?.trim() || '')) {
    throw new Error(`${row.evalCmd} 的自定义必须填写整数`)
  }
  if (!requiresSceneEvalCustom(row.evalCmd) && row.custom?.trim() && /\s/.test(row.custom)) {
    throw new Error('自定义不能包含空格')
  }
  validateBound(row)
}
