import request from '@/config/axios'
import { service } from '@/config/axios/service'

/**
 * 测试用例导入（Excel）。
 *
 * 三步向导完全由后端驱动：parse 只做表头行/列角色识别并原样回传压缩网格，
 * classify 按用户选择的映射建层级树（不写库），confirm 才落库并回明细。
 * 状态目录见 docs/features/vehicle-test/impl-api.md。
 */

/**
 * 导入相关接口的超时时间。
 *
 * 上传不再限制文件大小后，parse 要把整个网格回传、classify/confirm 还要按映射逐行归类落库，
 * 默认 30s 对大表必然超时；只对 /tc/imports* 放宽，其它接口仍走全局 30s。
 * 上传（parse）5 分钟，归类（classify）与落库（confirm）各 3 分钟。
 */
const IMPORT_UPLOAD_TIMEOUT = 5 * 60 * 1000
const IMPORT_TIMEOUT = 3 * 60 * 1000

/** 系统字段名（mapping 的键），与后端 roles 的键一致 */
export type ImportFieldKey =
  | 'categoryLevel1Code'
  | 'categoryLevel2Code'
  | 'caseCode'
  | 'funcDesc'
  | 'steps'
  | 'expected'
  | 'enabled'

/** 系统字段名 → 0 基列号；未映射不出现或为 null */
export type ImportMapping = Partial<Record<ImportFieldKey, number | null>>

export interface ImportColumnMeta {
  /** 0 基列号（压缩空列后） */
  index: number
  /** 表头文本 */
  title: string
}

/** 单个 Sheet 的解析结果 */
export interface SheetParse {
  /** Sheet 名（默认用例集名） */
  name: string
  /** 识别出的表头行（0 基） */
  headerRowIndex: number
  /** 已识别的列角色：系统字段名 → 0 基列号，未识别不出现 */
  roles: ImportMapping
  /** 表头列清单 */
  columns: ImportColumnMeta[]
  /** 压缩空列后的完整网格（含表头行，单元格已转字符串） */
  rows: string[][]
}

export interface ImportParseRespVO {
  /** 源文件名 */
  fileName: string
  sheets: SheetParse[]
}

/** 归类后的层级节点 */
export interface ImportNodeVO {
  /** 层级（1 基，= 树中深度） */
  level: number
  /** 编码（类别编码或用例编码） */
  code: string
  /** 名称（类别名称或用例名称） */
  name: string
  funcDesc?: string
  steps?: string
  expected?: string
  /** 是否启用（用例级节点，空默认 true） */
  enabled?: boolean
  /** 源表行号（0 基） */
  rowIndex?: number
  /** 文件内编码+名称重复（用例级）：导入时跳过 */
  fileDup?: boolean | null
  /** 当前用例集内重复（用例级）：导入时跳过 */
  setDup?: boolean | null
  /** 用例库（其他集）重复但当前集不重复（用例级）：仅提示，仍导入 */
  libraryDup?: boolean | null
  children?: ImportNodeVO[]
}

export interface ImportClassifyReqVO {
  /** 完整网格（压缩空列后、含表头行，parse 返回值原样回传） */
  rows: string[][]
  /** 表头行下标（0 基，parse 返回值原样回传） */
  headerRowIndex?: number
  /** 用户选定的映射：系统字段名 → 0 基列号 */
  mapping: ImportMapping
  /** 目标用例集名（= Sheet 名）：非空时后端按同名集查库判重 */
  setName?: string
}

export interface ImportClassifyRespVO {
  /** 归类树最大深度（即最深层级，前端默认用例级） */
  maxLevel: number
  tree: ImportNodeVO[]
}

/** 单个 Sheet 的导入载荷 */
export interface SheetImport {
  /** 用例集名（默认取 Sheet 名，可改） */
  setName: string
  /** 用例级（1 基）：该级节点写用例、更浅写类别；空默认取归类树的最大深度 */
  caseLevel?: number | null
  /** 表头行下标（0 基，parse 返回值原样回传） */
  headerRowIndex?: number
  mapping: ImportMapping
  rows: string[][]
}

export interface ImportConfirmReqVO {
  sheets: SheetImport[]
}

/** 单个用例集导入结果 */
export interface ImportSetResult {
  setName: string
  setId: number
  /** 是否复用已有集（false = 本次新建） */
  reused: boolean
  imported: number
}

/** 跳过行明细 */
export interface ImportSkipItem {
  sheetName: string
  /** 行索引（在提交 rows 中的位置，0 基） */
  rowIndex: number
  caseCode: string
  reason: string
}

export interface ImportConfirmRespVO {
  /** 提交的总行数（全部 Sheet 合计） */
  totalRows: number
  /** 成功新建用例数 */
  created: number
  /** 跳过行数（编码冲突/缺少编码/空行） */
  skipped: number
  /** 新建用例集数（命中同名复用不计入） */
  setCreated: number
  sets: ImportSetResult[]
  skippedDetail: ImportSkipItem[]
}

/**
 * 上传 Excel 解析（multipart，字段名 file）。
 *
 * 这里直接走 axios 实例而不套 `request.post`：后者默认注入 `Content-Type: application/json`，
 * axios 会把 FormData 序列化成 JSON。不设该头时浏览器才会写出带 boundary 的 multipart。
 */
export const parseCaseImportFile = async (file: File): Promise<ImportParseRespVO> => {
  const formData = new FormData()
  formData.append('file', file)
  const res = await service({
    method: 'POST',
    url: '/tc/imports',
    data: formData,
    timeout: IMPORT_UPLOAD_TIMEOUT
  })
  return res.data as unknown as ImportParseRespVO
}

/** 按用户选定的映射归类出层级树（预览不写库） */
export const classifyCaseImport = (data: ImportClassifyReqVO) => {
  return request.post<ImportClassifyRespVO>({
    url: '/tc/imports/classify',
    data,
    timeout: IMPORT_TIMEOUT
  })
}

/** 确认导入（提交映射 + 数据行，后端归类后同步落库并返回成功/跳过明细） */
export const confirmCaseImport = (data: ImportConfirmReqVO) => {
  return request.post<ImportConfirmRespVO>({
    url: '/tc/imports/confirm',
    data,
    timeout: IMPORT_TIMEOUT
  })
}