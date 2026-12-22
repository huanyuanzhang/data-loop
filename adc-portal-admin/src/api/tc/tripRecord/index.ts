import request from '@/config/axios'

export type TripRecordType = 'TEST' | 'DATA_COLLECT'
export type TripRecordStatus = 'ONGOING' | 'CLOSED' | 'DISCARDED'

export interface TripPlanRef {
  planNo: string
  /** 计划名称快照；计划已删除时为空 */
  planName: string | null
}

/** 出车记录（一次出车一条） */
export interface TripRecordVO {
  /** 上报记录 ID（测试会话名） */
  recordNo: string
  vehicleNo: string
  /** 出车日期（取 startedAt 当日） */
  tripDate: string
  startedAt: string
  endedAt: string | null
  durationSec: number
  recordType: TripRecordType
  recordStatus: TripRecordStatus
  plans: TripPlanRef[]
  createTime: string
}

export interface TripRecordPageReqVO {
  keyword?: string
  planNo?: string
  recordType?: TripRecordType | ''
  pageNo: number
  pageSize: number
}

export interface TripRecordPageResult {
  total: number
  list: TripRecordVO[]
}

/** 分页查询出车记录 */
export const getTripRecordPage = (params: TripRecordPageReqVO) => {
  return request.get<TripRecordPageResult>({ url: '/tc/trip-records', params })
}