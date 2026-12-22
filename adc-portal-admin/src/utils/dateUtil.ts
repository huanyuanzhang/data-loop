/**
 * Independent time operation tool to facilitate subsequent switch to dayjs
 */
// TODO dev：【锁屏】可能后面删除掉
import dayjs from 'dayjs'

const DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss'
const DATE_FORMAT = 'YYYY-MM-DD'

export function formatToDateTime(date?: dayjs.ConfigType, format = DATE_TIME_FORMAT): string {
  return dayjs(date).format(format)
}

export function formatToDate(date?: dayjs.ConfigType, format = DATE_FORMAT): string {
  return dayjs(date).format(format)
}

/**
 * 生成近 N 年的时间范围（本地时间），格式 YYYY-MM-DD HH:mm:ss
 * @param years 年数，默认 1
 * @returns [起始时间, 结束时间]
 */
export function getRecentYearsRange(years = 1): [string, string] {
  const now = dayjs()
  return [
    formatToDateTime(now.subtract(years, 'year')),
    formatToDateTime(now)
  ]
}

/**
 * 生成近 N 天的时间范围（本地时间），格式 YYYY-MM-DD HH:mm:ss
 * @param days 天数，默认 7
 * @returns [起始时间, 结束时间]
 */
export function getRecentDaysRange(days = 7): [string, string] {
  const now = dayjs()
  return [formatToDateTime(now.subtract(days, 'day')), formatToDateTime(now)]
}

export const dateUtil = dayjs
