/**
 * 打标记录接口（admin-api · adc-data-mining）
 *
 * 后端已实现（2026-11-13），默认走真实接口（MOCK = false）。
 * 接口路径 / 出入参 / 响应结构严格按
 *   《标签修改后端设计方案》（docs/tag-modify-backend-design.md）v5.1：
 *   - POST /admin-api/mining/tag-modify/submit（批量，单事务整批回滚）
 *   - GET  /admin-api/mining/tag-modify/page?clipNo=&recordStatus=&operationType=&pageNo=&pageSize=
 *   - POST /admin-api/mining/tag-modify/confirm?id=（单条确认，写回结果表）
 *   - POST /admin-api/mining/tag-modify/confirm/batch（批量确认，逐条独立事务）
 * 后端就绪后将 MOCK 置 false 即切换真实接口。
 *
 * 时间戳约定：起止时间为纳秒，前端以字符串形式传输
 * （纳秒超出 JS Number 安全整数上限，防精度丢失）。
 *
 * @module services/tagModifyApi
 */

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api`

/** mock 模式：后端接口已就绪（2026-11-13），如需回退演示可置 true */
const MOCK = false

/** mock 模拟网络延迟（毫秒） */
const MOCK_DELAY = 300

// ===== 公共类型 =====

/** CommonResult 包装（与后端 CommonResult 同构） */
interface CommonResult<T> {
  code: number
  msg?: string
  data?: T
}

/** 记录状态：1=待确认（已入库） 2=已生效 3=已撤销 4=已废弃（被同目标更晚提交覆盖） */
export type RecordStatus = 1 | 2 | 3 | 4

/** 操作类型：1=新增 2=修改 3=删除 */
export type OperationType = 1 | 2 | 3

/** /submit 单条记录（纳秒为字符串） */
export interface TagModifySubmitItem {
  clipNo: string
  tagCode: string
  tagValue: string
  /** 修改/删除前旧值（op2/3 必传；NUMBER/BOOL 可空串；op1 忽略） */
  tagValueOld?: string
  /** ENUM / NUMBER / BOOL（BOOL 的 tagValue 为 "true"/"false"） */
  valueType: string
  /** 起始时间（纳秒字符串；DELETE 传被删除目标的原区间） */
  startTime: string
  /** 结束时间（纳秒字符串；DELETE 传被删除目标的原区间） */
  endTime: string
  /** 帧级目标标识（帧级标签携带；CLIP 级可空） */
  targetId?: string
  operationType: OperationType
  remark?: string
}

/** /page 响应行 */
export interface TagModifyRecord {
  id: number
  clipNo: string
  tagCode: string
  tagName: string
  tagValue: string
  /** 修改/删除前旧值（CREATE 为 null） */
  tagValueOld?: string
  valueType: string
  startTime: string
  endTime: string
  /** 帧级目标标识（帧级标签携带；CLIP 级为空） */
  targetId?: string
  operationType: OperationType
  recordStatus: RecordStatus
  operatorName: string
  /** 最近一次变更该记录的操作人姓名（当前仅覆盖废弃写入） */
  updaterName?: string
  createTime: string
}

// ===== 批量提交 =====

/** /submit 请求体（records 数组；一条即数组长度 1 的特例） */
export interface TagModifySubmitBody {
  records: TagModifySubmitItem[]
}

/** 批量提交：后端单事务保证整批回滚（任一失败全部不落库） */
export async function submitTagModifyBatch(
  body: TagModifySubmitBody,
  signal?: AbortSignal,
): Promise<TagModifyRecord[]> {
  if (MOCK) return mockSubmit(body)
  const url = `${API_BASE}/mining/tag-modify/submit`
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const json = (await resp.json().catch(() => ({}))) as CommonResult<TagModifyRecord[]>
  if (!resp.ok || json.code !== 0) {
    throw new Error(json.msg || `保存打标记录失败: ${resp.status}`)
  }
  return json.data ?? []
}

// ===== 分页查询 =====

/** /page 查询参数 */
export interface TagModifyPageParams {
  clipNo: string
  recordStatus?: RecordStatus
  operationType?: OperationType
  pageNo: number
  pageSize: number
}

/** /page 响应 */
export interface TagModifyPageResult {
  total: number
  list: TagModifyRecord[]
}

/** 分页查询打标记录（按创建时间倒序） */
export async function fetchTagModifyPage(
  params: TagModifyPageParams,
  signal?: AbortSignal,
): Promise<TagModifyPageResult> {
  if (MOCK) return mockPage(params)
  const qs = new URLSearchParams({
    clipNo: params.clipNo,
    pageNo: String(params.pageNo),
    pageSize: String(params.pageSize),
  })
  if (params.recordStatus != null) qs.set('recordStatus', String(params.recordStatus))
  if (params.operationType != null) qs.set('operationType', String(params.operationType))
  const url = `${API_BASE}/mining/tag-modify/page?${qs.toString()}`
  const resp = await fetch(url, { method: 'GET', signal })
  const json = (await resp.json().catch(() => ({}))) as CommonResult<TagModifyPageResult>
  if (!resp.ok || json.code !== 0) {
    throw new Error(json.msg || `查询打标记录失败: ${resp.status}`)
  }
  return json.data ?? { total: 0, list: [] }
}

// ===== 确认（写回结果表） =====

/** /confirm/batch 失败明细（逐条独立事务的失败项） */
export interface TagModifyConfirmFailure {
  id: number
  /** 标签编码（记录不存在时为 null） */
  tagCode?: string
  /** 标签新值（DELETE 或记录不存在时为 null） */
  tagValue?: string
  /** 失败原因 */
  reason: string
}

/** /confirm/batch 响应（成功/失败明细） */
export interface TagModifyConfirmBatchResult {
  /** 确认成功的记录（已生效） */
  successList: TagModifyRecord[]
  /** 确认失败明细（含原因） */
  failureList: TagModifyConfirmFailure[]
}

/** 单条确认：写回结果表，记录置已生效（status=2） */
export async function confirmTagModify(
  id: number,
  signal?: AbortSignal,
): Promise<TagModifyRecord> {
  if (MOCK) return mockConfirm(id)
  const url = `${API_BASE}/mining/tag-modify/confirm?id=${id}`
  const resp = await fetch(url, { method: 'POST', signal })
  const json = (await resp.json().catch(() => ({}))) as CommonResult<TagModifyRecord>
  if (!resp.ok || json.code !== 0 || !json.data) {
    throw new Error(json.msg || `确认打标记录失败: ${resp.status}`)
  }
  return json.data
}

/** 批量确认：逐条独立事务，一条失败不阻塞其余 */
export async function confirmTagModifyBatch(
  ids: number[],
  signal?: AbortSignal,
): Promise<TagModifyConfirmBatchResult> {
  if (MOCK) return mockConfirmBatch(ids)
  const url = `${API_BASE}/mining/tag-modify/confirm/batch`
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
    signal,
  })
  const json = (await resp.json().catch(() => ({}))) as CommonResult<TagModifyConfirmBatchResult>
  if (!resp.ok || json.code !== 0) {
    throw new Error(json.msg || `批量确认打标记录失败: ${resp.status}`)
  }
  return json.data ?? { successList: [], failureList: [] }
}

// ===== mock 实现 =====

/** mock 存储（模块级：提交与查询共享） */
const mockStore: TagModifyRecord[] = []
let mockIdSeq = 1000

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function localTime(): string {
  return new Date().toLocaleString('zh-CN', { hour12: false }).replaceAll('/', '-')
}

/** mock 提交：逐条校验后整批写入（模拟后端单事务语义） */
async function mockSubmit(body: TagModifySubmitBody): Promise<TagModifyRecord[]> {
  await delay(MOCK_DELAY)
  const created: TagModifyRecord[] = []
  for (const item of body.records) {
    // 最新优先（对齐后端）：新增时同 clip + 同标签的在途（待确认）记录
    // 区间重叠（含共端点）→ 旧记录整条置废弃（状态 4），新记录落库。
    if (item.operationType === 1) {
      for (const existing of mockStore) {
        if (
          existing.clipNo === item.clipNo &&
          existing.tagCode === item.tagCode &&
          existing.recordStatus === 1 &&
          BigInt(existing.startTime) <= BigInt(item.endTime) &&
          BigInt(item.startTime) <= BigInt(existing.endTime)
        ) {
          existing.recordStatus = 4
          existing.updaterName = '张三'
        }
      }
    }
    created.push({
      id: ++mockIdSeq,
      clipNo: item.clipNo,
      tagCode: item.tagCode,
      tagName: item.tagCode,
      tagValue: item.tagValue,
      tagValueOld: item.tagValueOld,
      valueType: item.valueType,
      startTime: item.startTime,
      endTime: item.endTime,
      operationType: item.operationType,
      recordStatus: 1,
      operatorName: '张三',
      updaterName: '张三',
      createTime: localTime(),
    })
  }
  mockStore.push(...created)
  return created
}

/** mock 查询：按 clipNo 过滤（倒序） */
async function mockPage(params: TagModifyPageParams): Promise<TagModifyPageResult> {
  await delay(MOCK_DELAY)
  const rows = mockStore
    .filter((r) => r.clipNo === params.clipNo)
    .filter((r) => params.recordStatus == null || r.recordStatus === params.recordStatus)
    .filter((r) => params.operationType == null || r.operationType === params.operationType)
    .sort((a, b) => b.id - a.id)
  const start = (params.pageNo - 1) * params.pageSize
  return { total: rows.length, list: rows.slice(start, start + params.pageSize) }
}

/** mock 单条确认：置已生效（模拟后端状态校验） */
async function mockConfirm(id: number): Promise<TagModifyRecord> {
  await delay(MOCK_DELAY)
  const row = mockStore.find((r) => r.id === id)
  if (!row) throw new Error(`修改记录不存在或已删除：${id}`)
  if (row.recordStatus !== 1) {
    throw new Error('该记录已处理（非待确认状态），请勿重复操作')
  }
  row.recordStatus = 2
  return row
}

/** mock 批量确认：逐条独立处理，收集成功/失败明细 */
async function mockConfirmBatch(ids: number[]): Promise<TagModifyConfirmBatchResult> {
  const successList: TagModifyRecord[] = []
  const failureList: TagModifyConfirmFailure[] = []
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    try {
      successList.push(await mockConfirm(id))
    } catch (err) {
      const row = mockStore.find((r) => r.id === id)
      failureList.push({
        id,
        tagCode: row?.tagCode,
        tagValue: row?.tagValue,
        reason: err instanceof Error ? err.message : '未知错误',
      })
    }
  }
  return { successList, failureList }
}
