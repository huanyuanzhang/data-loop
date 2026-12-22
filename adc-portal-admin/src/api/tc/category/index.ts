import request from '@/config/axios'

export interface CategorySaveReqVO {
  setId: number
  /** 父类别 ID；为空表示一级类别 */
  parentId?: number | null
  /** 类别编码（集内唯一） */
  code: string
  name: string
}

export interface CategoryUpdateReqVO {
  code: string
  name: string
}

/** 新建层级类别 */
export const createCategory = (data: CategorySaveReqVO) => {
  return request.post<number>({ url: '/tc/categories', data })
}

/** 类别改名 / 改编码 */
export const updateCategory = (id: number, data: CategoryUpdateReqVO) => {
  return request.put<boolean>({ url: `/tc/categories/${id}`, data })
}

/** 删除层级类别 */
export const deleteCategory = (id: number) => {
  return request.delete<boolean>({ url: `/tc/categories/${id}` })
}