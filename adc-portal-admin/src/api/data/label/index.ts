import request from '@/config/axios'

/** 标注项目状态 */
export type DataLabelProjectStatus = 'ENABLED' | 'DISABLED'

/** 「未标注」固定选项编码：后端约定值，不来自 /data-label/project/page，用于筛选无标注项目的 Clip */
export const NO_LABEL_PROJECT_CODE = 'no_label'

/** 「未标注」固定选项展示名 */
export const NO_LABEL_PROJECT_NAME = '未标注'

/** 标注项目列表项（/data-label/project/page） */
export interface DataLabelProjectVO {
  id: number
  /** 项目编码（对应后端 task_type / taskType 的存储值） */
  code: string
  /** 项目名称 */
  name: string
  specVersion?: string
  description?: string
  status: DataLabelProjectStatus
  createBy?: string
  createTime?: string
  updateBy?: string
  updateTime?: string
}

/** 标注项目分页查询参数 */
export interface DataLabelProjectPageReq extends PageParam {
  /** 项目编码（模糊匹配），最大 64 字符 */
  code?: string
  /** 项目名称（模糊匹配），最大 128 字符 */
  name?: string
  /** 状态筛选：ENABLED / DISABLED，不传则不过滤 */
  status?: DataLabelProjectStatus | ''
}

/** 标注项目分页查询 */
export const getDataLabelProjectPage = (data: DataLabelProjectPageReq) =>
  request.post<PageResult<DataLabelProjectVO[]>>({
    url: '/data-label/project/page',
    data
  })

/**
 * 仿真快速标注项目（fz_quick_label）。
 * 该项目产物归档在 gt/fz_quick_label/v1/ 下，项目表未登记时前端兜底展示；
 * 接口已返回同 code 时以接口数据为准，不会重复。
 */
export const FZ_QUICK_LABEL_PROJECT: DataLabelProjectVO = {
  id: -1,
  code: 'fz_quick_label',
  name: '仿真快速标注',
  status: 'ENABLED'
}

/** 在接口返回的标注项目列表中补齐 fz_quick_label（按 code 去重） */
export const withFzQuickLabel = (list?: DataLabelProjectVO[]): DataLabelProjectVO[] => {
  const projects = list ? [...list] : []
  if (projects.some((item) => item.code === FZ_QUICK_LABEL_PROJECT.code)) return projects
  return [...projects, FZ_QUICK_LABEL_PROJECT]
}