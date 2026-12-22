import type { CatalogCategory } from './catalog'

export const enum VersionStatus {
  DRAFT = 0,
  PENDING = 1,
  PUBLISHED = 2,
  REJECTED = 3,
  DEPRECATED = 4,
}

export interface VersionVO {
  versionCode?: string
  versionName?: string
  status?: number
  isActive?: number
  description?: string
  creator?: string
  createTime?: string
  reviewer?: string
  reviewTime?: string
  publishedTime?: string
  rejectReason?: string
  totalCategories?: number
  totalTags?: number
  [property: string]: any
}

export interface VersionPageParams {
  pageNo: number
  pageSize: number
  versionCode?: string
  versionName?: string
  status?: number
  isActive?: number
}

export interface VersionPageResult {
  records: VersionVO[]
  total: number
}

// 版本审核入参（审核通过 / 驳回 同一接口）
export interface VersionReviewReq {
  versionCode: string
  approved: boolean                  // true=审核通过，false=驳回
  rejectReason?: string              // 驳回原因（通过时传空字符串）
}

export interface VersionDiff {
  added: { tags: DiffTagItem[] }
  modified: { tags: ModifiedDiffItem[] }
  removed: { tags: DiffTagItem[] }
}

interface DiffTagItem {
  tagName: string
  tagCode: string
}

interface ModifiedDiffItem extends DiffTagItem {
  changes: Record<string, { old: string; new: string }>
}

// ── 版本详情接口（GET /infra/tag-version/detail） ──

// modified 差异项（通用：categories / tags 共用结构）
export interface DiffModifiedItem<T = any> {
  tagCode?: string
  categoryCode?: string
  oldValue: T
  newValue: T
}

// 版本差异（publishedDiff）
export interface VersionPublishedDiff {
  baseVersionCode: string
  targetVersionCode: string
  added: {
    categories: CatalogCategory[]
    tags: any[]
  }
  modified: {
    categories: DiffModifiedItem<CatalogCategory>[]
    tags: DiffModifiedItem<any>[]
  }
  removed: {
    categories: CatalogCategory[]
    tags: any[]
  }
}

// 版本详情（VersionVO + 额外字段）
export interface VersionDetail extends VersionVO {
  updater?: string
  updateTime?: number
  publishedDiff?: VersionPublishedDiff | null
}
