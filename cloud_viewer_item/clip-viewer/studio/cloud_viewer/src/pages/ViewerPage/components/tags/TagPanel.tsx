/**
 * TagPanel - 右侧「标签结果」面板（真实数据接入）
 *
 * 数据来源：admin API 网关（经后端 /api/admin/* 代理，鉴权在后端注入）：
 *   - 分类树：POST /api/admin/tag-tree/nodes（scope=ACTIVE）
 *   - 标签：POST /api/admin/tag-tree/tags/page（scope=CURRENT_CHANGE）
 *
 * 层级结构：
 *   分类（category，可多级懒加载）→ 标签（tag）→ 具体值（valueConfig 枚举项）
 * 最终勾选最小粒度 = 标签的具体值（valueConfig 项）。
 *
 * 交互：
 *   - 分类节点可展开/折叠，懒加载「子分类」或「标签」
 *   - 标签下有 valueConfig 时，展开枚举值，每个值一个 checkbox 可勾选
 *   - 勾选状态本地维护（selected Set），key = `${tagCode}\0${value}`
 *
 * 遵循 React best practices:
 *   - rerender-functional-setstate: 展开/勾选均用 functional update
 *   - js-early-exit: 加载态 / 错误态 / 空态提前返回
 *   - rendering-horizontal-mapping: 分类 / 标签 / 值用 map 渲染
 *
 * @module pages/ViewerPage/components/tags/TagPanel
 */

import { useCallback, useEffect, useState } from 'react'
import { memo, type ReactNode } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'

import type { TagCategory, TagInfo } from '../../../../types'
import { fetchTagCategories, fetchTagsForCategory } from '../../../../services/api'
import { showToast } from '../../../../components/ui/Toast'

/** 根分类节点的哨兵 key（parentCategoryCode 为空字符串表示顶层） */
const ROOT_KEY = '__root__'

/** 勾选值的唯一 key：`${tagCode}\0${value}` */
function valueKey(tagCode: string, value: string): string {
  return `${tagCode}\u0000${value}`
}

/** 内部数据缓存：按父分类 code 存子分类 / 按分类 code 存标签 */
type CategoryMap = Map<string, TagCategory[]>
type TagMap = Map<string, TagInfo[]>

/**
 * 右侧标签结果面板
 */
function TagPanel() {
  const [categoriesByParent, setCategoriesByParent] = useState<CategoryMap>(new Map())
  const [tagsByCategory, setTagsByCategory] = useState<TagMap>(new Map())
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState<ReadonlySet<string>>(new Set())
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [initialLoading, setInitialLoading] = useState(true)

  // 顶层分类加载（仅一次）
  useEffect(() => {
    let cancelled = false
    fetchTagCategories('')
      .then((result) => {
        if (cancelled) return
        setCategoriesByParent((prev) => {
          const next = new Map(prev)
          next.set(ROOT_KEY, result.categories)
          return next
        })
      })
      .catch((err: unknown) => {
        // 错误统一走顶部居中 Toast（与 PingCode 查询等接口错误展示一致）
        if (!cancelled) showToast(`标签加载失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
      })
      .finally(() => {
        if (!cancelled) setInitialLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  /** 展开/折叠分类，并在首次展开时懒加载子内容 */
  const toggle = useCallback(
    (category: TagCategory) => {
      const code = category.categoryCode
      const willExpand = !expanded.has(code)

      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(code)) next.delete(code)
        else next.add(code)
        return next
      })

      // 仅「展开」动作需要懒加载；折叠不动缓存
      if (!willExpand) return

      // hasChildren=true → 加载子分类；否则 → 加载标签
      const loadChildren = category.hasChildren
      const alreadyLoaded = loadChildren
        ? categoriesByParent.has(code)
        : tagsByCategory.has(code)
      if (alreadyLoaded) return

      setLoading((prev) => new Set(prev).add(code))

      const request = loadChildren
        ? fetchTagCategories(code).then((r) => r.categories)
        : fetchTagsForCategory(code)

      request
        .then((items) => {
          if (loadChildren) {
            setCategoriesByParent((prev) => {
              const next = new Map(prev)
              next.set(code, items as TagCategory[])
              return next
            })
          } else {
            setTagsByCategory((prev) => {
              const next = new Map(prev)
              next.set(code, items as TagInfo[])
              return next
            })
          }
        })
        .catch((err: unknown) => {
          showToast(`标签加载失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
        })
        .finally(() => {
          setLoading((prev) => {
            const next = new Set(prev)
            next.delete(code)
            return next
          })
        })
    },
    [expanded, categoriesByParent, tagsByCategory],
  )

  /** 勾选/取消勾选某个标签的具体值 */
  const toggleValue = useCallback((tagCode: string, value: string) => {
    const key = valueKey(tagCode, value)
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  /** 渲染某父分类下的分类列表（递归展开子分类） */
  const renderCategoryList = (parentCode: string): ReactNode => {
    const cats = categoriesByParent.get(parentCode)
    if (!cats || cats.length === 0) {
      return <div className="tag-empty">暂无分类</div>
    }
    return (
      <ul className="tag-tree-list">
        {cats.map((cat) => {
          const isExpanded = expanded.has(cat.categoryCode)
          const isLoading = loading.has(cat.categoryCode)
          return (
            <li key={cat.categoryCode} className="tag-tree-node">
              <button
                type="button"
                className="tag-cat-row"
                onClick={() => toggle(cat)}
                aria-expanded={isExpanded}
              >
                <ChevronRight
                  className={['tag-caret', isExpanded ? 'open' : ''].filter(Boolean).join(' ')}
                  strokeWidth={2}
                />
                <span className="tag-cat-name">{cat.categoryName}</span>
                {isLoading && <Loader2 className="tag-spin" />}
              </button>
              {isExpanded &&
                (cat.hasChildren
                  ? renderCategoryList(cat.categoryCode)
                  : renderTagList(cat.categoryCode))}
            </li>
          )
        })}
      </ul>
    )
  }

  /** 渲染某分类下的标签列表（含 valueConfig 枚举值勾选） */
  const renderTagList = (categoryCode: string): ReactNode => {
    const tags = tagsByCategory.get(categoryCode)
    if (!tags || tags.length === 0) {
      return <div className="tag-empty">该分类暂无标签</div>
    }
    return (
      <ul className="tag-list">
        {tags.map((tag) => (
          <li key={tag.tagCode} className="tag-item">
            <div className="tag-item-name">{tag.tagName}</div>
            {tag.valueConfig && tag.valueConfig.length > 0 && (
              <ul className="tag-value-list">
                {tag.valueConfig.map((value) => {
                  const checked = selected.has(valueKey(tag.tagCode, value))
                  return (
                    <li key={value} className="tag-value">
                      <label className="tag-value-row">
                        <input
                          type="checkbox"
                          className="tag-checkbox"
                          checked={checked}
                          onChange={() => toggleValue(tag.tagCode, value)}
                        />
                        <span className="tag-value-text">{value}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="tag-panel-inner">
      <div className="tag-panel-head">
        <span className="panel-title">标签结果</span>
        {selected.size > 0 && <span className="tag-selected-count">{selected.size} 已选</span>}
      </div>
      <div className="tag-panel-body">
        {initialLoading ? (
          <div className="tag-loading">
            <Loader2 className="tag-spin" />
            加载标签…
          </div>
        ) : (
          <div className="tag-tree">{renderCategoryList(ROOT_KEY)}</div>
        )}
      </div>
    </div>
  )
}

export default memo(TagPanel)