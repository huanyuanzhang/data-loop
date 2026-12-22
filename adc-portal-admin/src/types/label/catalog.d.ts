// 目录树查询作用域
export type TagTreeScope = 'CURRENT_CHANGE' | 'ACTIVE' | 'VERSION'

export interface CatalogCategory {
  parentCategoryCode: string               // 父目录编码，根目录为 ''
  categoryCode: string
  categoryName: string
  level: number
  sortOrder: number
  status: number
  description: string
  categoryPath: string
  hasChildren?: boolean
  children?: CatalogCategory[]
  tags?: CatalogTag[]
}

// GET /mining/tag-tree/current-change、published、published/progress 共用的整树响应。
// versionStatus / editable 目前只有 current-change（草稿态）返回；
// published / published/progress 可能不返回，消费方需按可选字段兼容。
export interface PublishedTagTreeResponse {
  versionCode: string
  /** 版本状态：current-change 返回（如 0），published/progress 可能没有。 */
  versionStatus?: number
  /** 是否可编辑：current-change 返回 true/false，published/progress 可能没有。 */
  editable?: boolean
  totalCategories: number
  totalTags: number
  tree: CatalogCategory[]
}

// 目录树接口响应
export interface TagTreeResponse {
  tagTreeVersionCode: string
  tagTreeVersionStatus: number
  editable: boolean
  total: number
  categories: CatalogCategory[]
}

// 目录树查询入参
export interface TagTreeQueryReq {
  pageNo: number
  pageSize: number
  scope: TagTreeScope
  parentCategoryCode: string
}

// 值类型：ENUM 枚举 / NUMBER 数值 / STRING 自由文本 / BOOL 布尔
// STRING / BOOL 无值域配置，valueConfig 不传
export type ValueType = 'ENUM' | 'NUMBER' | 'STRING' | 'BOOL'

// 标签值配置：ENUM 为枚举值数组，NUMBER 为数值范围对象
export type TagValueConfig = string[] | { min?: number; max?: number }

// 标签值打标进度（published/progress 接口在标签上返回）
export interface TagValueProgress {
  tagValue: string
  isTagged: boolean
  taggedClipCnt: number
  taggedValuedClipCnt: number
  taggedFrameCnt: number
}

// 后端返回的标签对象
export interface TagTreeTagRespVO {
  categoryCode?: string
  description?: string
  id?: number
  status?: number
  tagCode?: string
  tagName?: string
  tagPath?: string
  valueConfig?: TagValueConfig
  valueType?: ValueType
  valueUnit?: string
  [property: string]: any
}

export interface CatalogTag {
  id?: number
  tagCode?: string
  tagName?: string
  categoryCode?: string
  valueType?: ValueType
  valueUnit?: string
  status?: number
  description?: string
  tagPath?: string
  valueConfig?: TagValueConfig
  valueProgress?: TagValueProgress[]
  [property: string]: any
}

// 标签分页查询入参
export interface TagPageParams {
  pageNo: number
  pageSize: number
  scope?: TagTreeScope
  categoryCode?: string
  keyword?: string
  valueType?: ValueType | ''
  status?: number
  tagTreeVersionCode?: string
}

// 标签分页查询响应
export interface TagPageResult {
  total: number
  list: CatalogTag[]
}

// 目录新增/编辑入参（同一接口，通过 saveMode 区分）
export interface CategorySaveReq {
  parentCategoryCode: string               // 父目录编码，根目录传 ''
  categoryCode: string                     // 编辑时传原始 categoryCode（不让用户改）
  categoryName: string
  sortOrder?: number
  description?: string
  saveMode: 'CREATE' | 'UPDATE'            // 必填：CREATE=新增，UPDATE=编辑
}

// 标签新增/编辑入参（同一接口，通过 saveMode 区分）
export interface TagSaveReq {
  categoryCode: string
  tagName: string
  tagCode?: string                         // 编辑时传原始 tagCode，新增时不传
  valueType: ValueType
  valueConfig?: TagValueConfig
  valueUnit?: string
  description?: string
  status?: number
  saveMode: 'CREATE' | 'UPDATE'            // 必填：CREATE=新增，UPDATE=编辑
}
