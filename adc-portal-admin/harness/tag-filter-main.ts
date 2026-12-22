import { createApp, defineComponent, h, ref } from 'vue'
import { ElButton, ElLoading, ElTabPane, ElTabs } from 'element-plus'
import { Icon } from '@/components/Icon'
import TagConditionChips from '@/views/data/mining/search/components/TagConditionChips.vue'
import TagTreePanel, {
  TAG_TREE_LOADER_KEY
} from '@/views/data/mining/search/components/TagTreePanel.vue'
import {
  useTagExpression,
  type TagMetaMap,
  type TagTreePickPayload,
  type TagTreeUnpickPayload
} from '@/views/data/mining/search/components/useTagExpression'
import type { TagGroupDraft } from '@/components/TagFilter/tag-filter'
import type { CatalogCategory, CatalogTag } from '@/types/label/catalog'
import type {
  TagConditionNode,
  TagFilterExpressionV1,
  TagFilterNode,
  TagGroupNode
} from '@/views/data/mining/search/utils/tag-expression'

import 'element-plus/theme-chalk/index.css'
import '@/plugins/unocss'
import '@/plugins/svgIcon'
import '@/styles/index.scss'

/**
 * 标签筛选「标签树模式」评审用 dev harness。
 *
 * - 直接挂载 TagConditionChips，初始表达式即原型里的「1 组 · 9 个条件」；
 * - 通过 provide(TAG_TREE_LOADER_KEY) 给内嵌 TagTreePanel 注入 mock 已发布标签树，
 *   不登录、不连后端；
 * - 下方只读区展示「应用」时 buildApplyPayload() 产出的 tagGroups JSON。
 */

interface MockTagDef {
  field: string
  name: string
  values?: string[]
  valueType?: 'ENUM' | 'NUMBER'
  unit?: string
  range?: { min?: number; max?: number }
}

interface MockCategoryDef {
  code: string
  name: string
  tags?: MockTagDef[]
  children?: MockCategoryDef[]
}

/** 与原型 tag-filter-prototype.html 的 mock 树保持一致。 */
const MOCK_TREE_DEF: MockCategoryDef = {
  code: 'cate_root',
  name: '基础道路网',
  children: [
    {
      code: 'cate_road_base',
      name: '道路基础属性',
      tags: [
        {
          field: 'road_element',
          name: '道路要素',
          values: ['城市道路', '高速公路', '匝道', '隧道', '停车场', '十字路口']
        },
        { field: 'road_level', name: '道路等级', values: ['主干道', '次干道', '支路'] },
        { field: 'road_surface', name: '路面状态', values: ['干燥', '潮湿', '积水', '积雪'] }
      ]
    },
    {
      code: 'cate_road_type',
      name: '道路类型',
      tags: [
        {
          field: 'road_type',
          name: '道路类型',
          values: ['直行', '左转', '右转', '掉头', '合流', '分流']
        }
      ]
    },
    {
      code: 'cate_road_surface_kind',
      name: '道路表面',
      tags: [{ field: 'surface_kind', name: '道路表面', values: ['沥青', '水泥', '土路', '砂石'] }]
    },
    {
      code: 'cate_road_side',
      name: '路侧结构',
      tags: [{ field: 'road_side', name: '路侧结构', values: ['护栏', '隔离带', '路缘石'] }]
    },
    {
      code: 'cate_road_temp',
      name: '临时道路变更',
      tags: [{ field: 'road_temp', name: '临时道路变更', values: ['施工', '封闭', '改道'] }]
    },
    {
      code: 'cate_road_number',
      name: '数值型标签',
      tags: [
        {
          field: 'lane_count',
          name: '车道数',
          valueType: 'NUMBER',
          unit: '条',
          range: { min: 1 }
        },
        {
          field: 'speed_limit',
          name: '限速',
          valueType: 'NUMBER',
          unit: 'km/h',
          range: { min: 0 }
        },
        {
          field: 'confidence',
          name: '置信度',
          valueType: 'NUMBER',
          range: { min: 0, max: 1 }
        }
      ]
    }
  ]
}

let mockSortOrder = 0
let mockTagId = 0

const buildCategory = (
  def: MockCategoryDef,
  parentCategoryCode: string,
  parentPath: string,
  level: number
): CatalogCategory => {
  mockSortOrder += 1
  const categoryPath = parentPath ? `${parentPath} / ${def.name}` : def.name
  const tags: CatalogTag[] = (def.tags || []).map((tag) => {
    mockTagId += 1
    return {
      id: mockTagId,
      tagCode: tag.field,
      tagName: tag.name,
      categoryCode: def.code,
      valueType: tag.valueType ?? 'ENUM',
      valueUnit: tag.unit,
      status: 1,
      description: '',
      tagPath: `${def.code}.${tag.field}`,
      valueConfig: tag.values ?? tag.range ?? []
    }
  })
  return {
    parentCategoryCode,
    categoryCode: def.code,
    categoryName: def.name,
    level,
    sortOrder: mockSortOrder,
    status: 1,
    description: '',
    categoryPath,
    hasChildren: Boolean(def.children?.length),
    children: (def.children || []).map((child) =>
      buildCategory(child, def.code, categoryPath, level + 1)
    ),
    tags
  }
}

const MOCK_TREE = buildCategory(MOCK_TREE_DEF, '', '', 1)

const countCategories = (category: CatalogCategory): number =>
  1 + (category.children || []).reduce((total, child) => total + countCategories(child), 0)

const countTags = (category: CatalogCategory): number =>
  (category.tags || []).length +
  (category.children || []).reduce((total, child) => total + countTags(child), 0)

const MOCK_TREE_RESPONSE = {
  versionCode: 'mock-tag-tree-v1',
  totalCategories: countCategories(MOCK_TREE),
  totalTags: countTags(MOCK_TREE),
  tree: [MOCK_TREE]
}

const loadMockTree = async () => MOCK_TREE_RESPONSE

const TAG_META: TagMetaMap = {}

const indexMockTree = (category: CatalogCategory) => {
  ;(category.tags || []).forEach((tag) => {
    const tagPath = tag.tagPath || `${category.categoryCode}.${tag.tagCode}`
    const options = Array.isArray(tag.valueConfig)
      ? tag.valueConfig.map((value) => ({ label: String(value), value: String(value) }))
      : undefined
    const meta = {
      tagPath,
      field: tag.tagCode || '',
      fieldName: tag.tagName || tag.tagCode || '',
      tagType: tag.valueType === 'NUMBER' ? ('NUMBER' as const) : ('ENUM' as const),
      valueUnit: tag.valueUnit,
      options
    }
    TAG_META[tagPath] = meta
    if (tag.tagCode && !TAG_META[tag.tagCode]) TAG_META[tag.tagCode] = meta
  })
  ;(category.children || []).forEach(indexMockTree)
}

indexMockTree(MOCK_TREE)

const INITIAL_TAGS = {
  road_element: {
    categoryCode: 'cate_road_base',
    categoryName: '道路基础属性',
    tagPath: 'cate_road_base.road_element',
    field: 'road_element',
    fieldName: '道路要素'
  },
  road_level: {
    categoryCode: 'cate_road_base',
    categoryName: '道路基础属性',
    tagPath: 'cate_road_base.road_level',
    field: 'road_level',
    fieldName: '道路等级'
  },
  road_surface: {
    categoryCode: 'cate_road_base',
    categoryName: '道路基础属性',
    tagPath: 'cate_road_base.road_surface',
    field: 'road_surface',
    fieldName: '路面状态'
  }
} as const

type InitialTagKey = keyof typeof INITIAL_TAGS

const makeCondition = (key: InitialTagKey, value: string, id: string): TagConditionNode => {
  const meta = INITIAL_TAGS[key]
  return {
    type: 'condition',
    id,
    categoryCode: meta.categoryCode,
    categoryName: meta.categoryName,
    tagPath: meta.tagPath,
    field: meta.field,
    fieldName: meta.fieldName,
    tagType: 'ENUM',
    operator: 'EQ',
    value,
    source: 'TREE'
  }
}

const makeGroup = (id: string, op: 'AND' | 'OR', children: TagFilterNode[]): TagGroupNode => ({
  type: 'group',
  id,
  op,
  children
})

/** 原型初始态：1 个顶层组 / 9 个条件 / 10 个成对括号 chip。 */
const createInitialExpression = (): TagFilterExpressionV1 => ({
  version: 1,
  groups: [
    makeGroup('g-root', 'AND', [
      makeGroup('g-left', 'AND', [
        makeGroup('g-element', 'OR', [
          makeCondition('road_element', '城市道路', 'c1'),
          makeCondition('road_element', '高速公路', 'c2'),
          makeCondition('road_element', '匝道', 'c3')
        ]),
        makeGroup('g-level', 'OR', [
          makeCondition('road_level', '主干道', 'c4'),
          makeCondition('road_level', '次干道', 'c5')
        ])
      ]),
      makeGroup('g-surface', 'OR', [
        makeCondition('road_surface', '干燥', 'c6'),
        makeCondition('road_surface', '潮湿', 'c7'),
        makeCondition('road_surface', '积水', 'c8'),
        makeCondition('road_surface', '积雪', 'c9')
      ])
    ])
  ]
})

/**
 * 双组同值验收场景：
 * - 组 1 只含「高速公路」；
 * - 组 2 含「高速公路」+「匝道」；
 * 同一个值同时在两个组里，用于验证左树勾选态/计数只反映当前编辑组。
 */
const createDualGroupExpression = (): TagFilterExpressionV1 => {
  const second = makeGroup('g-scope-b', 'AND', [
    makeCondition('road_element', '高速公路', 'c-scope-b1'),
    makeCondition('road_element', '匝道', 'c-scope-b2')
  ])
  second.relationToPrevious = 'OR'
  return {
    version: 1,
    groups: [
      makeGroup('g-scope-a', 'AND', [makeCondition('road_element', '高速公路', 'c-scope-a1')]),
      second
    ]
  }
}

type ApplyResult =
  | { ok: true; groups: TagGroupDraft[]; empty: boolean }
  | { ok: false; reason: string }

type TagConditionChipsExposed = {
  buildApplyPayload: () => ApplyResult
  reset: (next?: TagFilterExpressionV1) => void
}

const Harness = defineComponent({
  name: 'TagFilterDevHarness',
  setup() {
    const activeTab = ref('condition')
    const expression = ref<TagFilterExpressionV1>(createInitialExpression())
    const chipsRef = ref<TagConditionChipsExposed | null>(null)
    const applyOutput = ref('')
    const applyMeta = ref('')

    const expr = useTagExpression(expression)
    const groupCount = expr.groupCount
    const conditionCount = expr.conditionCount
    const treeSelection = expr.treeSelection

    const handleApply = () => {
      const result = chipsRef.value?.buildApplyPayload()
      if (!result) {
        applyMeta.value = '条件组面板尚未就绪'
        return
      }
      if (!result.ok) {
        applyOutput.value = JSON.stringify({ ok: false, reason: result.reason }, null, 2)
        applyMeta.value = result.reason
        return
      }
      const total = result.groups.reduce((sum, group) => sum + group.conditions.length, 0)
      applyOutput.value = JSON.stringify(result.groups, null, 2)
      applyMeta.value = `已应用 · ${result.groups.length} 组 · ${total} 个条件${
        result.empty ? '（空表达式）' : ''
      }`
    }

    const handleReset = () => {
      const next = createInitialExpression()
      if (chipsRef.value) chipsRef.value.reset(next)
      else expression.value = next
      applyOutput.value = ''
      applyMeta.value = ''
    }

    const handleDualScene = () => {
      // 只更新 model，让 TagConditionChips 的 model watcher 统一 reset；
      // 直接调用 exposed reset 会在 props 尚未刷新时按旧 AST 计算 activeGroupId。
      expression.value = createDualGroupExpression()
      applyOutput.value = ''
      applyMeta.value = ''
    }

    const handleTreePick = (payload: TagTreePickPayload) => {
      expr.addConditionFromTree(payload)
    }

    const handleTreeUnpick = (payload: TagTreeUnpickPayload) => {
      expr.unpickFromTree(payload)
    }

    const focusTreeSearch = () => {
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLInputElement>(
          '.tag-tree-panel .tag-tree-search input'
        )
        input?.focus()
      })
    }

    return () =>
      h('div', { class: 'harness-page' }, [
        h('header', { class: 'harness-header' }, [
          h('div', { class: 'harness-title' }, [
            h('h1', '标签筛选 · 标签树模式 dev harness'),
            h('p', '无需登录、不连后端；内嵌标签树通过 treeLoader 注入 mock 已发布数据。')
          ]),
          h(
            'span',
            { class: 'harness-badge' },
            `mock · ${groupCount.value} 组 · ${conditionCount.value} 个条件`
          )
        ]),
        h(
          ElTabs,
          {
            class: 'harness-tabs',
            modelValue: activeTab.value,
            'onUpdate:modelValue': (value: string) => {
              activeTab.value = value
            }
          },
          {
            default: () => [
              h(
                ElTabPane,
                { label: '标签树模式', name: 'condition' },
                {
                  default: () => [
                    h('div', { class: 'harness-toolbar' }, [
                      h('div', { class: 'harness-counts' }, [
                        h('strong', '评审操作'),
                        h(
                          'span',
                          `初始为原型表达式，当前 ${groupCount.value} 组 · ${conditionCount.value} 个条件`
                        )
                      ]),
                      h('div', { class: 'harness-actions' }, [
                        h(ElButton, { onClick: handleReset }, () => '重置初始表达式'),
                        h(
                          ElButton,
                          {
                            'data-testid': 'scene-dual',
                            onClick: handleDualScene
                          },
                          () => '双组同值场景'
                        ),
                        h(
                          ElButton,
                          {
                            type: 'primary',
                            'data-testid': 'apply',
                            onClick: handleApply
                          },
                          () => '应用'
                        )
                      ])
                    ]),
                    h(TagConditionChips, {
                      ref: chipsRef,
                      modelValue: expression.value,
                      'onUpdate:modelValue': (value: TagFilterExpressionV1) => {
                        expression.value = value
                      },
                      tagMeta: TAG_META,
                      'onFocus-search': focusTreeSearch
                    })
                  ]
                }
              ),
              h(
                ElTabPane,
                { label: '条件组模式', name: 'tree' },
                {
                  default: () =>
                    h('div', { class: 'harness-tree-pane' }, [
                      h(
                        'p',
                        { class: 'harness-note' },
                        'mock 已发布树：基础道路网 › 道路基础属性（道路要素 / 道路等级 / 路面状态），另有道路类型、道路表面、路侧结构、临时道路变更，以及 NUMBER 标签 车道数 / 限速 / 置信度。'
                      ),
                      h(TagTreePanel, {
                        selected: treeSelection.value,
                        treeLoader: loadMockTree,
                        onPick: handleTreePick,
                        onUnpick: handleTreeUnpick
                      })
                    ])
                }
              )
            ]
          }
        ),
        h('section', { class: 'harness-output' }, [
          h('div', { class: 'output-head' }, [
            h('h2', '应用输出（只读）'),
            h(
              'span',
              { class: 'output-meta' },
              applyMeta.value || '点击「应用」后展示 tagGroups JSON'
            )
          ]),
          h(
            'pre',
            { id: 'apply-output', class: 'apply-output', 'data-testid': 'apply-output' },
            applyOutput.value || '点击「应用」后，这里显示 emit 的 tagGroups 参数 JSON。'
          )
        ])
      ])
  }
})

const app = createApp(Harness)
app.use(ElLoading)
app.component('Icon', Icon)
app.provide(TAG_TREE_LOADER_KEY, loadMockTree)
app.mount('#harness-app')
