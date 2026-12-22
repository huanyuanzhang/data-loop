/**
 * 采集车打标模块 API（对齐 collection 真实接口）
 *
 * 接口返回 CommonResult 包装，复用全局默认 axios（自动解包 data）。
 * 接口路径统一走 /collection/tagging/* （直接主网关，不经过 /dl/ 重定向）。
 */
import request from '@/config/axios'
import { getPublishedTagTree } from './catalog'
import type { PublishedTagTreeResponse } from '@/types/label/catalog'
import type {
  AccessCode,
  AccessCodeQuery,
  AccessCodeSaveReq,
  ClipQuery,
  ClipRematchReq,
  CollectClip,
  CollectPlan,
  CollectPlanDetail,
  CollectRecord,
  CollectTagPageResult,
  PlanPageQuery,
  PlanSaveReq,
  RecordAction,
  RecordQuery,
  VehicleCandidate,
  VehicleSaveReq
} from '@/types/label/collect-tag'

// ── 打标计划 ────────────────────────────────────────────────

/** 打标计划分页查询 */
export const getPlanPage = (data: PlanPageQuery) =>
  request.get<CollectTagPageResult<CollectPlan>>({
    url: '/collection/tagging/plan/page',
    params: data
  })

/** 打标计划详情（含明细） */
export const getPlanDetail = (id: number) =>
  request.get<CollectPlanDetail>({ url: `/collection/tagging/plan/detail/${id}` })

/** 创建打标计划（返回计划 ID） */
export const createPlan = (data: PlanSaveReq) =>
  request.post<number>({ url: '/collection/tagging/plan/create', data })

/** 修改打标计划（含重新圈选明细） */
export const updatePlan = (data: PlanSaveReq) =>
  request.put<boolean>({ url: '/collection/tagging/plan/update', data })

/** 重置计划共享链接（旧链接立即失效，返回新计划号） */
export const resetPlanLink = (id: number) =>
  request.put<string>({ url: `/collection/tagging/plan/reset-link/${id}` })

/** 获取当前上线可用的完整标签树（含版本号，圈选标签用） */
export const getCollectTagTree = (): Promise<PublishedTagTreeResponse> => getPublishedTagTree()

/** 查询全部车辆候选 */
export const listVehicleCandidates = () =>
  request.get<VehicleCandidate[]>({ url: '/collection/tagging/vehicle/candidates' })

/** 新增车辆候选 */
export const createVehicle = (data: VehicleSaveReq) =>
  request.post<number>({ url: '/collection/tagging/vehicle/create', data })

// ── 人员访问码 ──────────────────────────────────────────────

/** 人员访问码分页查询 */
export const getAccessCodePage = (data: AccessCodeQuery) =>
  request.get<CollectTagPageResult<AccessCode>>({
    url: '/collection/tagging/access-code/page',
    params: data
  })

/** 生成人员访问码（返回访问码 ID） */
export const createAccessCode = (data: AccessCodeSaveReq) =>
  request.post<number>({ url: '/collection/tagging/access-code/create', data })

/** 修改人员访问码 */
export const updateAccessCode = (data: AccessCodeSaveReq) =>
  request.put<boolean>({ url: '/collection/tagging/access-code/update', data })

/** 停用人员访问码 */
export const disableAccessCode = (id: number) =>
  request.put<boolean>({ url: `/collection/tagging/access-code/disable/${id}` })

// ── 打标记录 ────────────────────────────────────────────────

/** 打标记录分页查询 */
export const getRecordPage = (data: RecordQuery) =>
  request.get<CollectTagPageResult<CollectRecord>>({
    url: '/collection/tagging/record/page',
    params: {
      ...data,
      // recordStatusList 为多选，按代码库约定逗号拼接传给后端
      recordStatusList: data.recordStatusList?.length ? data.recordStatusList.join(',') : undefined
    }
  })

/** 打标记录批量操作（confirm / withdraw / invalidate） */
export const actRecords = (ids: number[], action: RecordAction) =>
  request.post<number>({ url: '/collection/tagging/record/batch-act', data: { ids, action } })

// ── CLIP 台账 ──────────────────────────────────────────────

/** CLIP 台账分页查询 */
export const getClipPage = (data: ClipQuery) =>
  request.get<CollectTagPageResult<CollectClip>>({
    url: '/collection/tagging/clip/page',
    params: data
  })

/** CLIP 台账详情 */
export const getClip = (id: number) =>
  request.get<CollectClip>({ url: `/collection/tagging/clip/detail/${id}` })

/** CLIP 批量重算匹配（返回成功条数） */
export const rematchClips = (ids: number[]) =>
  request.post<number>({ url: '/collection/tagging/clip/rematch', data: { ids } as ClipRematchReq })