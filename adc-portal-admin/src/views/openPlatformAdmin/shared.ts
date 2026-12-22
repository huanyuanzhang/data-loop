import dayjs from 'dayjs'

export const formatOpenDateTime = (value?: string | number | null) => {
  if (value === undefined || value === null || value === '') return '-'
  const numeric = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  const date = typeof numeric === 'number' && numeric < 10_000_000_000 ? numeric * 1000 : numeric
  return dayjs(date).isValid() ? dayjs(date).format('YYYY-MM-DD HH:mm:ss') : '-'
}

export const toIsoDateTime = (value?: string) => {
  if (!value) return undefined
  return dayjs(value, 'YYYY-MM-DD HH:mm:ss').format('YYYY-MM-DDTHH:mm:ss')
}

export const isSchemaRegistered = (value?: string) => {
  if (!value?.trim()) return false
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}

export const compactSchema = (value?: string) => {
  if (!value?.trim()) return ''
  try {
    return JSON.stringify(JSON.parse(value))
  } catch {
    return value.trim()
  }
}

export const prettySchema = (value?: string) => {
  if (!value?.trim()) return ''
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

export const validateSchema = (value?: string) => {
  if (!value?.trim()) return ''
  try {
    JSON.parse(value)
    return ''
  } catch (error) {
    return `JSON 格式错误：${(error as Error).message}`
  }
}
