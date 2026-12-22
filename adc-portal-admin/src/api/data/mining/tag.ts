import request from '@/config/axios'
import type {
  CatalogCategory,
  CatalogTag,
  PublishedTagTreeResponse,
  TagPageParams,
  TagPageResult,
  TagTreeResponse,
  TagTreeScope
} from '@/types/label/catalog'

/** 获取当前已发布的全量标签树。 */
export async function getMiningPublishedTagTree(silent = false): Promise<PublishedTagTreeResponse> {
  const res = await request.get<PublishedTagTreeResponse>({
    url: '/mining/tag-tree/published',
    silent
  })
  return (
    res ?? {
      versionCode: '',
      totalCategories: 0,
      totalTags: 0,
      tree: []
    }
  )
}

/**
 * 获取当前已发布的全量标签树，并在标签上附带每个值的打标进度。
 * 进度接口可能不可用（例如 test 网关返回 500），失败时静默由调用方回退旧接口。
 */
export async function getMiningPublishedTagTreeProgress(): Promise<PublishedTagTreeResponse> {
  const res = await request.get<PublishedTagTreeResponse>({
    url: '/mining/tag-tree/published/progress',
    silent: true
  })
  return (
    res ?? {
      versionCode: '',
      totalCategories: 0,
      totalTags: 0,
      tree: []
    }
  )
}

/** 数据挖掘相关业务使用的标签目录接口。 */
export async function getMiningCategoryChildren(
  parentCategoryCode: string,
  scope: TagTreeScope = 'ACTIVE',
  versionCode?: string
): Promise<CatalogCategory[]> {
  const res = await request.post<TagTreeResponse>({
    url: '/mining/tag-tree/nodes',
    data: {
      pageNo: 1,
      pageSize: 200,
      scope,
      parentCategoryCode,
      keyword: '',
      tagTreeVersionCode: versionCode ?? ''
    }
  })
  return res?.categories ?? []
}

/** 数据挖掘相关业务使用的标签分页接口。 */
export async function getMiningTagPage(params: TagPageParams): Promise<TagPageResult> {
  const data: Record<string, unknown> = {
    pageNo: params.pageNo,
    pageSize: params.pageSize,
    scope: params.scope ?? 'ACTIVE',
    categoryCode: params.categoryCode ?? '',
    keyword: params.keyword ?? '',
    valueType: params.valueType ?? '',
    status: params.status ?? 0,
    tagTreeVersionCode: params.tagTreeVersionCode ?? ''
  }
  const res = await request.post<{ total: number; list: CatalogTag[] }>({
    url: '/mining/tag-tree/tags/page',
    data
  })
  return { total: res?.total ?? 0, list: res?.list ?? [] }
}
