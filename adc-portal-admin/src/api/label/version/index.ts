import request from '@/config/axios'
import type { VersionPageParams, VersionPageResult, VersionDiff, VersionVO, VersionReviewReq, VersionDetail } from '@/types/label/version'

// ── 真实接口：分页查询版本列表 ──

/**
 * 分页查询版本列表
 * POST /mining/tag-version/page
 * 入参：{ pageNo, pageSize, versionCode?, versionName?, status?, isActive? }
 * 不传 status / isActive 表示查询全部
 */
export const getVersionPage = async (params: VersionPageParams): Promise<VersionPageResult> => {
  const data: Record<string, any> = {
    pageNo: params.pageNo,
    pageSize: params.pageSize
  }
  if (params.versionCode) data.versionCode = params.versionCode
  if (params.versionName) data.versionName = params.versionName
  if (params.status !== undefined && params.status !== null) data.status = params.status
  if (params.isActive !== undefined && params.isActive !== null) data.isActive = params.isActive

  const res = await request.post<{ total: number; list: VersionVO[] }>({
    url: '/mining/tag-version/page',
    data
  })
  // 字段映射：接口返回 list，前端统一用 records
  return { records: res.list || [], total: res.total || 0 }
}

// ── Mock 数据（CRUD + 状态流转 + diff，接口未就绪，后续替换） ──

const delay = (ms = 300) => new Promise((r) => setTimeout(r, ms))

let nextId = 100

const mockVersions: VersionVO[] = [
  { id: 1, versionCode: 'v2.0', versionName: '感知标签体系 v2.0', status: 2, isActive: 1, description: '新增路口类型标签，完善交通标志分类', creator: '管理员', createTime: '2026-07-15 10:00:00', reviewer: '李四', reviewTime: '2026-07-16 14:30:00', publishedTime: '2026-07-16 14:30:00', rejectReason: null, totalCategories: 12, totalTags: 189 },
  { id: 2, versionCode: 'v2.1', versionName: '感知标签体系 v2.1', status: 4, isActive: 0, description: '优化标签层级结构，合并部分细分标签', creator: '管理员', createTime: '2026-07-17 09:00:00', reviewer: '李四', reviewTime: '2026-07-18 11:00:00', publishedTime: '2026-07-18 11:00:00', rejectReason: null, totalCategories: 10, totalTags: 198 },
  { id: 3, versionCode: 'v3.0', versionName: '感知标签体系 v3.0', status: 1, isActive: 0, description: '新增路侧单元标签体系，重构交通参与者分类', creator: '管理员', createTime: '2026-07-19 08:30:00', reviewer: null, reviewTime: null, publishedTime: null, rejectReason: null, totalCategories: 15, totalTags: 256 },
  { id: 4, versionCode: 'v2.2-beta', versionName: 'v2.2 测试版', status: 0, isActive: 0, description: '新增夜间场景标签，待完善后合并入主线', creator: '张三', createTime: '2026-07-20 14:00:00', reviewer: null, reviewTime: null, publishedTime: null, rejectReason: null, totalCategories: 13, totalTags: 212 },
  { id: 5, versionCode: 'v1.9', versionName: '感知标签体系 v1.9', status: 3, isActive: 0, description: '道路结构标签优化', creator: '管理员', createTime: '2026-07-10 10:00:00', reviewer: '李四', reviewTime: '2026-07-12 16:00:00', publishedTime: null, rejectReason: '标签命名不规范，请修改后重新提交', totalCategories: 8, totalTags: 156 },
  { id: 6, versionCode: 'v2.0-hotfix', versionName: 'v2.0 紧急修复', status: 4, isActive: 0, description: '修复路面状况标签错误', creator: '王五', createTime: '2026-07-17 19:00:00', reviewer: '管理员', reviewTime: '2026-07-17 22:00:00', publishedTime: '2026-07-17 22:00:00', rejectReason: null, totalCategories: 12, totalTags: 190 },
  { id: 7, versionCode: 'v3.1-dev', versionName: 'v3.1 开发中', status: 0, isActive: 0, description: '新增自车状态标签维度', creator: '张三', createTime: '2026-07-21 09:00:00', reviewer: null, reviewTime: null, publishedTime: null, rejectReason: null, totalCategories: 16, totalTags: 278 },
  { id: 8, versionCode: 'v1.8', versionName: '感知标签体系 v1.8', status: 2, isActive: 0, description: '基础道路网标签第一版', creator: '李四', createTime: '2026-07-05 10:00:00', reviewer: '管理员', reviewTime: '2026-07-06 15:00:00', publishedTime: '2026-07-06 15:00:00', rejectReason: null, totalCategories: 6, totalTags: 98 },
]

const mockDiffs: Record<string, VersionDiff> = {
  'v2.0': {
    added: {
      tags: [
        { tagName: '十字路口', tagCode: 'tag_junction_cross' },
        { tagName: '环岛', tagCode: 'tag_junction_roundabout' },
        { tagName: '匝道', tagCode: 'tag_ramp' },
      ]
    },
    modified: {
      tags: [
        { tagName: '高速公路', tagCode: 'tag_road_type_express', changes: { '层级': { old: '1', new: '2' }, '父目录': { old: '道路结构', new: '基础道路网' } } },
        { tagName: '限速标志', tagCode: 'tag_sign_speed', changes: { '值类型': { old: 'STRING', new: 'NUMBER' }, '值单位': { old: '无', new: 'km/h' } } },
      ]
    },
    removed: {
      tags: [
        { tagName: '旧版道路类型', tagCode: 'tag_old_road_type' },
      ]
    }
  },
  'v3.0': {
    added: {
      tags: [
        { tagName: 'RSU设备', tagCode: 'tag_rsu' },
        { tagName: '路侧摄像头', tagCode: 'tag_roadside_camera' },
        { tagName: '行人', tagCode: 'tag_pedestrian' },
        { tagName: '非机动车', tagCode: 'tag_bicycle' },
        { tagName: '动物', tagCode: 'tag_animal' },
      ]
    },
    modified: {
      tags: [
        { tagName: '乘用车', tagCode: 'tag_vehicle_car', changes: { '描述': { old: '四轮及以上乘用车', new: '9座及以下载客车辆' } } },
        { tagName: '卡车', tagCode: 'tag_vehicle_truck', changes: { '值类型': { old: 'ENUM', new: 'STRING' } } },
      ]
    },
    removed: {
      tags: [
        { tagName: '摩托车', tagCode: 'tag_motorcycle' },
      ]
    }
  },
  'v2.1': {
    added: { tags: [] },
    modified: {
      tags: [
        { tagName: '路面材质', tagCode: 'tag_surface_material', changes: { '排序号': { old: '5', new: '3' } } },
      ]
    },
    removed: { tags: [] }
  }
}

// ── Mock 接口实现（CRUD + 状态流转 + diff） ──

export const createVersion = async (data: { versionCode: string; versionName: string; description?: string }) => {
  await delay(300)
  const newVersion: VersionVO = {
    id: nextId++,
    versionCode: data.versionCode,
    versionName: data.versionName,
    description: data.description || '',
    status: 0,
    isActive: 0,
    creator: '管理员',
    createTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    reviewer: null,
    reviewTime: null,
    publishedTime: null,
    rejectReason: null,
    totalCategories: 0,
    totalTags: 0,
  }
  mockVersions.unshift(newVersion)
  return newVersion
  // 后续替换为: return request.post({ url: '/label/version/create', data })
}

export const updateVersion = async (id: number, data: { versionCode: string; versionName: string; description?: string }) => {
  await delay(300)
  const v = mockVersions.find(v => v.id === id)
  if (v) {
    v.versionName = data.versionName
    v.description = data.description ?? v.description
  }
  // 后续替换为: return request.put({ url: `/label/version/update?id=${id}`, data })
}

/**
 * 提交审核
 * POST /mining/tag-version/submit-review?versionCode=XXX
 */
export const submitReview = async (versionCode: string): Promise<boolean> => {
  const res = await request.post<boolean>({ url: '/mining/tag-version/submit-review', params: { versionCode } })
  return res ?? false
}

/**
 * 版本审核（审核通过 / 驳回 同一接口）
 * POST /mining/tag-version/review
 * 入参：{ id, approved, rejectReason? }
 *   - approved=true  审核通过
 *   - approved=false 驳回（rejectReason 可选）
 */
export const reviewVersion = async (data: VersionReviewReq): Promise<boolean> => {
  const res = await request.post<boolean>({
    url: '/mining/tag-version/review',
    data
  })
  return res ?? false
}

/**
 * 废弃版本
 * PUT /mining/tag-version/abandon?versionCode=XXX
 */
export const deprecateVersion = async (versionCode: string): Promise<boolean> => {
  return await request.put({ url: '/mining/tag-version/abandon', params: { versionCode } })
}

/**
 * 申请下线版本（当前生效状态 → 申请下线）
 * POST /mining/tag-version/request-offline?versionCode=XXX
 */
export const requestOffline = async (versionCode: string): Promise<boolean> => {
  const res = await request.post<boolean>({
    url: '/mining/tag-version/request-offline',
    params: { versionCode }
  })
  return res ?? false
}

/**
 * 回滚版本（废弃状态 → 草稿状态）
 * POST /mining/tag-version/rollback
 * 入参：{ targetVersionCode }
 * 返回：回滚后的版本对象
 */
export const rollbackVersion = async (targetVersionCode: string): Promise<VersionVO> => {
  const res = await request.post<VersionVO>({
    url: '/mining/tag-version/rollback',
    data: { targetVersionCode }
  })
  return res ?? {}
}

export const getVersionDiff = async (id: number): Promise<VersionDiff> => {
  await delay(300)
  const v = mockVersions.find(x => x.id === id)
  const diff = v ? mockDiffs[v.versionCode!] : null
  return diff ?? { added: { tags: [] }, modified: { tags: [] }, removed: { tags: [] } }
  // 后续替换为: return request.get({ url: `/label/version/diff?id=${id}` })
}

/**
 * 获取版本详情
 * GET /mining/tag-version/detail?versionCode=xxx
 * 返回版本基本信息 + publishedDiff（版本变更差异）
 */
export const getVersionDetail = async (versionCode: string): Promise<VersionDetail> => {
  return await request.get({ url: '/mining/tag-version/detail', params: { versionCode } })
}
