interface WorkerCategory {
  code: string
  name: string
  parentCode: string
  order: number
}

interface WorkerValueEntry {
  id: string
  value: string
  label: string
  categoryCode: string
  tagCode: string
  tagName: string
  tagPath: string
  searchText: string
  taggedClipCnt?: number
  taggedValuedClipCnt?: number
  order: number
}

interface TreeNode {
  value: string
  label: string
  disabled?: boolean
  taggedClipCnt?: number
  taggedValuedClipCnt?: number
  children?: TreeNode[]
}

type WorkerRequest =
  | { type: 'init'; categories: WorkerCategory[]; entries: WorkerValueEntry[] }
  | {
      type: 'build'
      requestId: number
      conditionId: string
      categoryCode: string
      tagPath: string
      keyword: string
      selectedIds: string[]
      expandAll: boolean
    }

let categories: WorkerCategory[] = []
let entries: WorkerValueEntry[] = []
let categoryByCode = new Map<string, WorkerCategory>()
let childrenByParent = new Map<string, WorkerCategory[]>()
let entriesByCategory = new Map<string, WorkerValueEntry[]>()
let entriesByTagPath = new Map<string, WorkerValueEntry[]>()

const addToMapList = <T>(map: Map<string, T[]>, key: string, value: T) => {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const initialize = (nextCategories: WorkerCategory[], nextEntries: WorkerValueEntry[]) => {
  categories = nextCategories
  entries = nextEntries
  categoryByCode = new Map(categories.map((category) => [category.code, category]))
  childrenByParent = new Map()
  entriesByCategory = new Map()
  entriesByTagPath = new Map()
  categories.forEach((category) => addToMapList(childrenByParent, category.parentCode, category))
  entries.forEach((entry) => {
    addToMapList(entriesByCategory, entry.categoryCode, entry)
    addToMapList(entriesByTagPath, entry.tagPath, entry)
  })
  childrenByParent.forEach((list) => list.sort((a, b) => a.order - b.order))
}

const getScopedEntries = (categoryCode: string, tagPath: string) => {
  if (tagPath) return entriesByTagPath.get(tagPath) || []
  if (categoryCode) return entriesByCategory.get(categoryCode) || []
  return entries
}

const buildTree = (
  scopedEntries: WorkerValueEntry[],
  keyword: string,
  selectedIds: Set<string>,
  expandAll: boolean
) => {
  const matchedEntries = keyword
    ? scopedEntries.filter(
        (entry) => entry.searchText.includes(keyword) || selectedIds.has(entry.id)
      )
    : scopedEntries
  const entriesByCategoryAndTag = new Map<string, Map<string, WorkerValueEntry[]>>()
  const includedCategoryCodes = new Set<string>()

  matchedEntries.forEach((entry) => {
    let tagGroups = entriesByCategoryAndTag.get(entry.categoryCode)
    if (!tagGroups) {
      tagGroups = new Map()
      entriesByCategoryAndTag.set(entry.categoryCode, tagGroups)
    }
    addToMapList(tagGroups, entry.tagCode, entry)
    let code = entry.categoryCode
    while (code) {
      includedCategoryCodes.add(code)
      code = categoryByCode.get(code)?.parentCode || ''
    }
  })

  const expandedKeys: string[] = []
  const mapCategories = (parentCode: string, ancestorCodes = new Set<string>()): TreeNode[] =>
    (childrenByParent.get(parentCode) || []).flatMap((category) => {
      // 后端脏数据一旦出现自引用/环形父子关系，递归会让 Worker 永远无法回包。
      if (ancestorCodes.has(category.code)) return []
      const nextAncestorCodes = new Set(ancestorCodes)
      nextAncestorCodes.add(category.code)
      if (!includedCategoryCodes.has(category.code)) return []
      const childCategories = mapCategories(category.code, nextAncestorCodes)
      const tagNodes = [...(entriesByCategoryAndTag.get(category.code) || new Map())]
        .sort(([, left], [, right]) => (left[0]?.order || 0) - (right[0]?.order || 0))
        .map(([tagCode, tagEntries]) => {
          const tagNodeValue = `tag:${category.code}:${tagCode}`
          if (keyword || expandAll) expandedKeys.push(tagNodeValue)
          return {
            value: tagNodeValue,
            label: tagEntries[0]?.tagName || tagCode,
            disabled: true,
            children: tagEntries.map((entry) => ({
              value: entry.id,
              label: entry.label,
              ...(typeof entry.taggedClipCnt === 'number'
                ? { taggedClipCnt: entry.taggedClipCnt }
                : {}),
              ...(typeof entry.taggedValuedClipCnt === 'number'
                ? { taggedValuedClipCnt: entry.taggedValuedClipCnt }
                : {})
            }))
          }
        })
      const children = [...childCategories, ...tagNodes]
      if (!children.length) return []
      const categoryNodeValue = `category:${category.code}`
      if (keyword || expandAll) expandedKeys.push(categoryNodeValue)
      return [
        {
          value: categoryNodeValue,
          label: category.name || category.code,
          disabled: true,
          children
        }
      ]
    })

  const rootCodes = new Set(categories.map((category) => category.code))
  categories.forEach((category) => {
    if (category.parentCode) rootCodes.delete(category.code)
  })
  const rootParents = new Set(
    categories
      .filter((category) => rootCodes.has(category.code))
      .map((category) => category.parentCode)
  )
  const data = [...rootParents].flatMap((parentCode) => mapCategories(parentCode))
  return { data, expandedKeys }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  try {
    if (request.type === 'init') {
      initialize(request.categories, request.entries)
      self.postMessage({ type: 'ready' })
      return
    }
    const keyword = request.keyword.trim().toLocaleLowerCase()
    const result = buildTree(
      getScopedEntries(request.categoryCode, request.tagPath),
      keyword,
      new Set(request.selectedIds),
      request.expandAll
    )
    self.postMessage({
      type: 'result',
      requestId: request.requestId,
      conditionId: request.conditionId,
      keyword,
      ...result
    })
  } catch (error) {
    self.postMessage({
      type: 'error',
      requestId: request.type === 'build' ? request.requestId : undefined,
      conditionId: request.type === 'build' ? request.conditionId : undefined,
      message: error instanceof Error ? error.message : String(error)
    })
  }
}

export {}
