// @ts-nocheck
/**
 * tag-expression.ts 的可执行 golden case。
 *
 * 运行：node src/views/data/mining/search/utils/__tests__/tag-expression.cases.ts
 * 依赖：只用 node:assert/strict，不引入测试框架。
 *
 * 说明：项目 tsconfig 未开启 allowImportingTsExtensions，这里用 .ts 扩展名是为了让
 * Node 22 直接执行（类型擦除）；因此文件级关闭类型检查，避免 vue-tsc 对该 import 报错。
 */

import assert from 'node:assert/strict'
import {
  OPERATORS_BY_TYPE,
  coalesceExpression,
  coalesceGroup,
  compileLegacyFlat,
  compileNested,
  editableOperatorsForTagType,
  mergeValuesIntoCondition,
  normalize,
  operatorsForTagType,
  removeValueFromCondition,
  subtreeConditions,
  toChips,
  validate
} from '../tag-expression.ts'
import type {
  TagConditionNode,
  TagFilterExpressionV1,
  TagFilterOperator,
  TagFilterType,
  TagGroupNode
} from '../tag-expression.ts'

/* -------------------------------------------------------------------------- */
/* 构造工具                                                                    */
/* -------------------------------------------------------------------------- */

function condition(
  id: string,
  field: string,
  fieldName: string,
  value: TagConditionNode['value'],
  extra: Partial<TagConditionNode> = {}
): TagConditionNode {
  const tagPath = extra.tagPath || `cate_road.${field}`
  return {
    type: 'condition',
    id,
    categoryCode: extra.categoryCode || 'cate_road',
    categoryName: extra.categoryName,
    tagPath,
    field,
    fieldName,
    tagType: (extra.tagType || 'ENUM') as TagFilterType,
    operator: (extra.operator || 'EQ') as TagFilterOperator,
    value,
    ...extra
  }
}

function group(
  id: string,
  op: 'AND' | 'OR',
  children: TagGroupNode['children'],
  relationToPrevious?: 'AND' | 'OR'
): TagGroupNode {
  return { type: 'group', id, op, children, ...(relationToPrevious ? { relationToPrevious } : {}) }
}

function expression(groups: TagGroupNode[]): TagFilterExpressionV1 {
  return { version: 1, groups }
}

function expectError(ast: TagFilterExpressionV1, pattern: RegExp) {
  assertChipInvariants(`validate-boundary ${pattern}`, ast)
  const result = validate(ast)
  assert.equal(result.ok, false, `expected ok=false, got errors: ${result.errors.join(' | ')}`)
  assert.ok(
    result.errors.some((message) => pattern.test(message)),
    `expected error matching ${pattern}, got: ${result.errors.join(' | ')}`
  )
  return result
}

/**
 * 所有 case 共用的 chip token 不变量。
 *
 * 这些断言只消费 toChips() 的公开输出，不依赖组件内部状态：
 * 1. 不存在相邻两个 logic token；
 * 2. 每个 group 内部 logic token 数 === children.length - 1；
 * 3. chip 序列不以 logic 开头/结尾；
 * 4. paren-open / paren-close 的 pairId 一一配对、括号平衡、depth 不为负；
 * 5. 每个 token 的 key 唯一（组件 v-for 的渲染身份必须与 token 一一对应）。
 */
function assertChipInvariants(name: string, ast: TagFilterExpressionV1) {
  const chips = toChips(ast)
  const normalized = normalize(ast)
  const logicTokens = chips.filter((token) => token.kind === 'logic')

  for (let index = 1; index < chips.length; index += 1) {
    assert.ok(
      !(chips[index - 1].kind === 'logic' && chips[index].kind === 'logic'),
      `${name}: 第 ${index} 个位置出现相邻 logic token`
    )
  }
  assert.notEqual(chips[0]?.kind, 'logic', `${name}: chip 序列不能以 logic 开头`)
  assert.notEqual(chips[chips.length - 1]?.kind, 'logic', `${name}: chip 序列不能以 logic 结尾`)

  const tokenKeys = chips.map((token) => token.key)
  assert.equal(
    new Set(tokenKeys).size,
    tokenKeys.length,
    `${name}: 每个 chip token 必须有唯一 key，否则 v-for patch 会复用/残留旧节点`
  )

  const internalLogicCount = new Map<string, number>()
  logicTokens
    .filter((token) => !token.topRelation)
    .forEach((token) => {
      if (!token.groupId) return
      internalLogicCount.set(token.groupId, (internalLogicCount.get(token.groupId) || 0) + 1)
    })
  const visit = (group: TagGroupNode) => {
    assert.equal(
      internalLogicCount.get(group.id) || 0,
      Math.max(group.children.length - 1, 0),
      `${name}: 组 ${group.id} 的组内 logic token 数应等于 children.length - 1`
    )
    group.children.filter((child): child is TagGroupNode => child.type === 'group').forEach(visit)
  }
  normalized.groups.forEach(visit)
  assert.equal(
    logicTokens.filter((token) => token.topRelation).length,
    Math.max(normalized.groups.length - 1, 0),
    `${name}: 顶层组之间必须恰好有 groups.length - 1 个组间 relation token`
  )

  const opens = chips.filter((token) => token.kind === 'paren-open')
  const closes = chips.filter((token) => token.kind === 'paren-close')
  assert.equal(opens.length, closes.length, `${name}: 左右括号数量必须相等`)
  assert.equal(
    new Set(opens.map((token) => token.pairId)).size,
    opens.length,
    `${name}: 每个 paren-open 必须有独立 pairId`
  )

  const stack: string[] = []
  let currentDepth = 0
  for (const token of chips) {
    if (token.kind === 'paren-open') {
      assert.ok(token.pairId, `${name}: paren-open 必须带 pairId`)
      assert.ok((token.depth || 0) >= 1, `${name}: paren-open depth 不能为负`)
      currentDepth += 1
      stack.push(token.pairId as string)
    }
    if (token.kind === 'paren-close') {
      currentDepth -= 1
      assert.ok(currentDepth >= 0, `${name}: 括号闭合后 depth 不能为负`)
      assert.equal(
        stack.pop(),
        token.pairId,
        `${name}: 右括号必须与最近的左括号同 pairId，禁止交叉`
      )
    }
  }
  assert.equal(currentDepth, 0, `${name}: 括号必须全部闭合`)
  assert.equal(stack.length, 0, `${name}: 左括号栈必须清空`)

  for (const open of opens) {
    const close = closes.find((token) => token.pairId === open.pairId)
    assert.ok(close, `${name}: paren-open ${open.pairId} 必须有配对的 paren-close`)
    assert.equal(close?.depth, open.depth, `${name}: 同一对括号的开/闭 depth 必须一致`)
  }

  return chips
}

/* -------------------------------------------------------------------------- */
/* a. 参考截图那条 1 组 · 9 条件表达式                                          */
/* -------------------------------------------------------------------------- */

function referenceAst(): TagFilterExpressionV1 {
  return expression([
    group('g-root', 'AND', [
      group('g-left', 'AND', [
        group('g-road-class', 'OR', [
          condition('c1', 'tag_road_grade', '道路等级', '城市道路', {
            categoryCode: 'cate_road_type',
            tagPath: 'cate_road_type.tag_road_grade'
          }),
          condition('c2', 'tag_road_grade', '道路等级', '高速公路', {
            categoryCode: 'cate_road_type',
            tagPath: 'cate_road_type.tag_road_grade'
          }),
          condition('c3', 'tag_road_grade', '道路等级', '匝道', {
            categoryCode: 'cate_road_type',
            tagPath: 'cate_road_type.tag_road_grade'
          })
        ]),
        group('g-road-level', 'OR', [
          condition('c4', 'road_level', 'road_level', '主干道', {
            categoryCode: 'cate_road_type',
            tagPath: 'cate_road_type.road_level'
          }),
          condition('c5', 'road_level', 'road_level', '次干道', {
            categoryCode: 'cate_road_type',
            tagPath: 'cate_road_type.road_level'
          })
        ])
      ]),
      group('g-surface', 'OR', [
        condition('c6', 'tag_surface', '路面状态', '干燥', {
          categoryCode: 'cate_road_surface',
          tagPath: 'cate_road_surface.tag_surface'
        }),
        condition('c7', 'tag_surface', '路面状态', '潮湿', {
          categoryCode: 'cate_road_surface',
          tagPath: 'cate_road_surface.tag_surface'
        }),
        condition('c8', 'tag_surface', '路面状态', '积水', {
          categoryCode: 'cate_road_surface',
          tagPath: 'cate_road_surface.tag_surface'
        }),
        condition('c9', 'tag_surface', '路面状态', '积雪', {
          categoryCode: 'cate_road_surface',
          tagPath: 'cate_road_surface.tag_surface'
        })
      ])
    ])
  ])
}

function caseA() {
  const ast = referenceAst()
  assertChipInvariants('a. 参考表达式', ast)

  const referenceValidation = validate(ast)
  assert.equal(referenceValidation.ok, true, referenceValidation.errors.join(' | '))
  assert.deepEqual(referenceValidation.errors, [])
  assert.deepEqual(referenceValidation.warnings, [])
  assert.deepEqual(referenceValidation.mixedGroups, [])

  /* toChips：括号数量、pairId 配对、depth 递增递减 */
  const chips = toChips(ast)
  const opens = chips.filter((token) => token.kind === 'paren-open')
  const closes = chips.filter((token) => token.kind === 'paren-close')
  assert.equal(opens.length, 4, '参考表达式应有 4 对括号')
  assert.equal(closes.length, 4, '参考表达式应有 4 对括号')
  assert.deepEqual(
    opens.map((token) => token.depth),
    [2, 3, 3, 2],
    '括号 depth 应按嵌套层级递增再递减'
  )
  assert.equal(new Set(opens.map((token) => token.pairId)).size, 4, '每对括号应有独立 pairId')

  for (const open of opens) {
    const close = closes.find((token) => token.pairId === open.pairId)
    assert.ok(close, `paren-open ${open.pairId} 必须有配对的 paren-close`)
    assert.equal(close.depth, open.depth, '同一对括号的开/闭 depth 必须一致')
  }

  // 顺序扫描：右括号必须与最近的左括号同 pairId，且最终栈为空。
  const stack: Array<string | undefined> = []
  for (const token of chips) {
    if (token.kind === 'paren-open') stack.push(token.pairId)
    if (token.kind === 'paren-close') {
      assert.equal(stack.pop(), token.pairId, '括号必须正确嵌套，不能交叉')
    }
  }
  assert.equal(stack.length, 0, '所有左括号都应闭合')

  const conditionTokens = chips.filter((token) => token.kind === 'condition')
  assert.equal(conditionTokens.length, 9, '参考表达式应有 9 个条件 chip')
  assert.deepEqual(
    conditionTokens.map((token) => token.nodeId),
    ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'],
    '条件 chip 顺序必须与 AST 顺序一致'
  )
  assert.equal(
    chips.filter((token) => token.kind === 'logic').length,
    8,
    '9 个条件在 5 个组内产生 8 个关系 chip'
  )

  /* compileNested：保留嵌套结构，父组 op 决定子组 joiner */
  const nested = compileNested(ast)
  assert.equal(nested.logic, 'AND')
  assert.deepEqual(nested.conditions, [])
  assert.equal(nested.children.length, 1, '表达式根组下只有一个顶层组')

  const top = nested.children[0]
  assert.equal(top.logic, 'AND')
  assert.equal(top.joiner, undefined)
  assert.equal(top.conditions.length, 0)
  assert.equal(top.children.length, 2)

  const left = top.children[0]
  assert.equal(left.logic, 'AND')
  assert.equal(left.joiner, undefined)
  assert.equal(left.children.length, 2)

  const roadClass = left.children[0]
  assert.equal(roadClass.logic, 'OR')
  assert.equal(roadClass.conditions.length, 3)
  assert.deepEqual(
    roadClass.conditions.map((item) => item.value),
    ['城市道路', '高速公路', '匝道']
  )
  assert.ok(roadClass.conditions.every((item) => item.operator === 'EQ'))
  assert.ok(roadClass.conditions.every((item) => item.valueType === 'STRING'))
  assert.equal(roadClass.conditions[0].categoryCode, 'cate_road_type')
  assert.equal(roadClass.conditions[0].tagPath, 'cate_road_type.tag_road_grade')

  const roadLevel = left.children[1]
  assert.equal(roadLevel.logic, 'OR')
  assert.equal(roadLevel.joiner, 'AND', '子组 joiner 由父组 op 决定')
  assert.deepEqual(
    roadLevel.conditions.map((item) => item.value),
    ['主干道', '次干道']
  )

  const surface = top.children[1]
  assert.equal(surface.logic, 'OR')
  assert.equal(surface.joiner, 'AND', '顶层第二个组的 joiner 来自 relationToPrevious')
  assert.equal(surface.conditions.length, 4)

  /* compileLegacyFlat：两个 AND 子句，OR 分支压成 IN，子句间 joiner=AND */
  const legacy = compileLegacyFlat(ast)
  assert.equal(legacy.ok, true, legacy.ok ? '' : legacy.reason)
  if (legacy.ok) {
    assert.equal(legacy.groups.length, 2)
    const [first, second] = legacy.groups
    assert.equal(first.logic, 'AND')
    assert.equal(first.joiner, undefined)
    assert.deepEqual(first.children, [])
    assert.equal(first.conditions.length, 2)
    assert.equal(first.conditions[0].operator, 'IN')
    assert.deepEqual(first.conditions[0].value, ['城市道路', '高速公路', '匝道'])
    assert.equal(first.conditions[0].valueType, 'STRING')
    assert.equal(first.conditions[1].operator, 'IN')
    assert.deepEqual(first.conditions[1].value, ['主干道', '次干道'])

    assert.equal(second.logic, 'AND')
    assert.equal(second.joiner, 'AND', '同一顶层 AND 组拆出的后续子句必须用 AND 连接')
    assert.equal(second.conditions.length, 1)
    assert.equal(second.conditions[0].operator, 'IN')
    assert.deepEqual(second.conditions[0].value, ['干燥', '潮湿', '积水', '积雪'])
  }
}

/* -------------------------------------------------------------------------- */
/* b. NUMBER 的 > 与 between（含开闭区间）                                     */
/* -------------------------------------------------------------------------- */

function caseB() {
  const ast = expression([
    group('g-number', 'AND', [
      condition('n1', 'tag_speed', '车速', 60, {
        categoryCode: 'cate_road_base',
        tagPath: 'cate_road_base.tag_speed',
        tagType: 'NUMBER',
        operator: 'GT',
        valueUnit: 'km/h'
      }),
      condition(
        'n2',
        'tag_confidence',
        '置信度',
        { min: 0.8, max: 0.95, minInclusive: true, maxInclusive: true },
        {
          categoryCode: 'cate_quality',
          tagPath: 'cate_quality.tag_confidence',
          tagType: 'NUMBER',
          operator: 'BETWEEN'
        }
      ),
      condition(
        'n3',
        'tag_score',
        '评分',
        { min: 1, max: 10, minInclusive: false, maxInclusive: false },
        {
          categoryCode: 'cate_quality',
          tagPath: 'cate_quality.tag_score',
          tagType: 'NUMBER',
          operator: 'BETWEEN'
        }
      )
    ])
  ])

  assertChipInvariants('b. NUMBER 主表达式', ast)
  const nested = compileNested(ast)
  const compiledGroup = nested.children[0]
  assert.equal(compiledGroup.logic, 'AND')
  assert.equal(compiledGroup.conditions.length, 3)
  assert.equal(compiledGroup.conditions[0].operator, 'GT')
  assert.equal(compiledGroup.conditions[0].value, 60)
  assert.equal(compiledGroup.conditions[0].valueType, 'NUMBER')
  assert.deepEqual(compiledGroup.conditions[1].value, {
    min: 0.8,
    max: 0.95,
    minInclusive: true,
    maxInclusive: true
  })
  assert.deepEqual(compiledGroup.conditions[2].value, {
    min: 1,
    max: 10,
    minInclusive: false,
    maxInclusive: false
  })

  const legacy = compileLegacyFlat(ast)
  assert.equal(legacy.ok, true, legacy.ok ? '' : legacy.reason)
  if (legacy.ok) {
    assert.equal(legacy.groups.length, 1)
    const conditions = legacy.groups[0].conditions
    assert.equal(conditions.length, 3)
    assert.equal(conditions[0].operator, 'GT')
    assert.equal(conditions[0].value, 60)
    assert.deepEqual(conditions[1].value, {
      min: 0.8,
      max: 0.95,
      minInclusive: true,
      maxInclusive: true
    })
    assert.equal(conditions[2].value.minInclusive, false)
    assert.equal(conditions[2].value.maxInclusive, false)
  }

  const result = validate(ast)
  assert.equal(result.ok, true, result.errors.join(' | '))
  assert.deepEqual(result.errors, [])

  // NUMBER 用 IN 且值都是数字：按 warning 接受，不是 error。
  const warningAst = expression([
    group('g-warning', 'AND', [
      condition('w1', 'tag_lane_count', '车道数', [1, 2], {
        tagPath: 'cate_road_number.tag_lane_count',
        tagType: 'NUMBER',
        operator: 'IN'
      })
    ])
  ])
  assertChipInvariants('b. NUMBER 多值 warning', warningAst)
  const warningResult = validate(warningAst)
  assert.equal(warningResult.ok, true)
  assert.equal(warningResult.errors.length, 0)
  assert.equal(warningResult.warnings.length, 1)
  assert.match(warningResult.warnings[0], /NUMBER/)
  assert.match(warningResult.warnings[0], /IN/)

  // IN 的数组值必须原样传给 nested 与 legacy。
  const inAst = expression([
    group('g-in', 'AND', [
      condition('i1', 'tag_enum', '枚举', ['a', 'b'], {
        tagPath: 'cate.tag_enum',
        operator: 'IN'
      })
    ])
  ])
  assertChipInvariants('b. ENUM IN', inAst)
  const inNested = compileNested(inAst).children[0].conditions[0]
  assert.equal(inNested.operator, 'IN')
  assert.deepEqual(inNested.value, ['a', 'b'])
  const inLegacy = compileLegacyFlat(inAst)
  assert.equal(inLegacy.ok, true, inLegacy.ok ? '' : inLegacy.reason)
  if (inLegacy.ok) {
    assert.equal(inLegacy.groups[0].conditions[0].operator, 'IN')
    assert.deepEqual(inLegacy.groups[0].conditions[0].value, ['a', 'b'])
  }
}

/* -------------------------------------------------------------------------- */
/* c. 纯 OR 组 + relationToPrevious:'OR' 的组间语义                            */
/* -------------------------------------------------------------------------- */

function caseC() {
  const ast = expression([
    group('g-a', 'OR', [
      condition('o1', 'tag_weather', '天气', '雨', {
        categoryCode: 'cate_environment',
        tagPath: 'cate_environment.tag_weather'
      }),
      condition('o2', 'tag_weather', '天气', '雪', {
        categoryCode: 'cate_environment',
        tagPath: 'cate_environment.tag_weather'
      })
    ]),
    group(
      'g-b',
      'OR',
      [
        condition('o3', 'tag_surface', '路面状态', '积水', {
          categoryCode: 'cate_road_surface',
          tagPath: 'cate_road_surface.tag_surface'
        })
      ],
      'OR'
    )
  ])

  assertChipInvariants('c. 两个顶层 OR 组', ast)
  const nested = compileNested(ast)
  assert.equal(nested.children.length, 2)
  assert.equal(nested.children[0].logic, 'OR')
  assert.equal(nested.children[0].joiner, undefined)
  assert.equal(nested.children[1].logic, 'OR')
  assert.equal(nested.children[1].joiner, 'OR', 'relationToPrevious 应落到第二个顶层组的 joiner')

  const chips = toChips(ast)
  const topLevelLogic = chips.find((token) => token.kind === 'logic' && token.groupId === 'g-b')
  assert.ok(topLevelLogic, '两个顶层组之间应有关系 chip')
  assert.equal(topLevelLogic.relation, 'OR')
  assert.equal(topLevelLogic.label, '或')
  assert.equal(chips.filter((token) => token.kind === 'condition').length, 3)
  assert.equal(chips.filter((token) => token.kind === 'paren-open').length, 0)

  const legacy = compileLegacyFlat(ast)
  assert.equal(legacy.ok, true, legacy.ok ? '' : legacy.reason)
  if (legacy.ok) {
    assert.equal(legacy.groups.length, 3, '两个 OR 分支 + 第二个组应拆成 3 个 AND 组')
    assert.deepEqual(
      legacy.groups.map((item) => item.joiner),
      [undefined, 'OR', 'OR'],
      '组内 OR 分支和组间 OR 都必须用 joiner 表达'
    )
    assert.ok(legacy.groups.every((item) => item.logic === 'AND'))
    assert.deepEqual(
      legacy.groups.map((item) => item.conditions.length),
      [1, 1, 1]
    )
  }

  // 顶层 OR 内是不可合并的比较条件时，仍可安全摊成多个 OR 子句。
  const nonMergeableOr = expression([
    group('g-or-number', 'OR', [
      condition('q1', 'tag_a', 'A', 1, {
        tagType: 'NUMBER',
        operator: 'GT',
        tagPath: 'cate.tag_a'
      }),
      condition('q2', 'tag_b', 'B', 2, {
        tagType: 'NUMBER',
        operator: 'GT',
        tagPath: 'cate.tag_b'
      })
    ])
  ])
  assertChipInvariants('c. 不可合并的顶层 OR', nonMergeableOr)
  const nonMergeableLegacy = compileLegacyFlat(nonMergeableOr)
  assert.equal(nonMergeableLegacy.ok, true, nonMergeableLegacy.ok ? '' : nonMergeableLegacy.reason)
  if (nonMergeableLegacy.ok) {
    assert.equal(nonMergeableLegacy.groups.length, 2)
    assert.deepEqual(
      nonMergeableLegacy.groups.map((item) => item.joiner),
      [undefined, 'OR']
    )
  }
}

/* -------------------------------------------------------------------------- */
/* d. 同层混用且/或：mixedGroups 命中且 ok=false                               */
/* -------------------------------------------------------------------------- */

function caseD() {
  const mixedAst = expression([
    group('g-mixed', 'AND', [
      condition('m1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
      group(
        'g-or-child',
        'OR',
        [
          condition('m2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' }),
          condition('m3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
        ],
        'OR'
      )
    ])
  ])

  assertChipInvariants('d. 同层混用', mixedAst)
  const result = validate(mixedAst)
  assert.equal(result.ok, false)
  assert.ok(result.mixedGroups.includes('g-mixed'), 'mixedGroups 必须给出父组 groupId')
  assert.ok(
    result.errors.some((message) => message.includes('混用')),
    `应报告且/或混用，实际：${result.errors.join(' | ')}`
  )

  // 混用 AST 不允许被 legacy-flat 静默按父组 op 改语义。
  const mixedLegacy = compileLegacyFlat(mixedAst)
  assert.equal(mixedLegacy.ok, false)
  if (!mixedLegacy.ok) {
    assert.ok(mixedLegacy.reason.length > 0)
    assert.match(mixedLegacy.reason, /混用/)
  }

  // 兼容原型/外部 JSON 的 mixed + relations 扩展。
  const legacyMixedAst = expression([
    {
      type: 'group',
      id: 'g-legacy-mixed',
      op: 'AND',
      relations: ['AND', 'OR'],
      children: [
        condition('l1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
        condition('l2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' }),
        condition('l3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
      ]
    } as TagGroupNode
  ])
  assertChipInvariants('d. legacy mixed/relations 扩展', legacyMixedAst)
  const legacyResult = validate(legacyMixedAst)
  assert.equal(legacyResult.ok, false)
  assert.ok(legacyResult.mixedGroups.includes('g-legacy-mixed'))
}

/* -------------------------------------------------------------------------- */
/* e. normalize 的空组 / 单子组塌陷 / 单条件组塌陷 / 补 id                     */
/* -------------------------------------------------------------------------- */

function caseE() {
  const input = expression([
    group('g-first', 'AND', [condition('c0', 'tag_first', '首个条件', 'v0')]),
    group('g-empty', 'AND', []),
    group(
      'g-outer',
      'AND',
      [
        group('g-inner', 'OR', [
          group('g-single', 'AND', [condition('c1', 'tag_single', '单条件组', 'v1')]),
          condition('', 'tag_generated', '待补 id', 'v2')
        ])
      ],
      'OR'
    )
  ])

  assertChipInvariants('e. 含空组/单子组的原始 AST', input)
  const normalized = normalize(input)
  assertChipInvariants('e. normalize 后的 AST', normalized)
  assert.equal(normalized.version, 1)
  assert.equal(normalized.groups.length, 2, '空组应删除，单子组应提升')
  assert.equal(normalized.groups[0].id, 'g-first')
  assert.equal(
    normalized.groups[0].relationToPrevious,
    undefined,
    '第一个组必须没有 relationToPrevious'
  )

  const promoted = normalized.groups[1]
  assert.equal(promoted.id, 'g-inner', '单子组应提升为顶层组')
  assert.equal(promoted.op, 'OR')
  assert.equal(promoted.relationToPrevious, 'OR', '提升后应承接原顶层组的 relationToPrevious')
  assert.equal(promoted.children.length, 2)
  assert.equal(promoted.children[0].type, 'condition', '单条件组应塌陷成条件')
  assert.equal(promoted.children[0].id, 'c1')
  assert.equal(promoted.children[1].type, 'condition')
  assert.ok(promoted.children[1].id.length > 0, '缺失 id 应补齐')

  // 不修改入参
  assert.equal(input.groups[2].relationToPrevious, 'OR')
  assert.equal(input.groups[2].children[0].id, 'g-inner')

  // 嵌套组上未使用的 relationToPrevious 应被清除。
  const nestedRelation = normalize(
    expression([
      group('g-top', 'AND', [
        condition('r1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
        group(
          'g-child',
          'OR',
          [
            condition('r2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' }),
            condition('r3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
          ],
          'OR'
        )
      ])
    ])
  )
  assertChipInvariants('e. 嵌套组 relationToPrevious', nestedRelation)
  const nestedChild = nestedRelation.groups[0].children[1]
  assert.equal(nestedChild.type, 'group')
  assert.equal(nestedChild.relationToPrevious, undefined)

  // 规范化后的表达式应可校验通过。
  const validation = validate(normalized)
  assert.equal(validation.ok, true, validation.errors.join(' | '))
}

/* -------------------------------------------------------------------------- */
/* f. 无法扁平化：compileLegacyFlat 返回 ok:false 且 reason 非空               */
/* -------------------------------------------------------------------------- */

function caseF() {
  const ast = expression([
    group('g-root', 'AND', [
      group('g-or', 'OR', [
        condition('f1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
        condition('f2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' })
      ]),
      condition('f3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
    ])
  ])

  assertChipInvariants('f. 不可扁平化嵌套', ast)
  const legacy = compileLegacyFlat(ast)
  assert.equal(legacy.ok, false, '不同 tagPath 的 OR 子组被 AND 包住时不能安全扁平化')
  if (!legacy.ok) {
    assert.equal(typeof legacy.reason, 'string')
    assert.ok(legacy.reason.length > 0, 'reason 不能为空')
    assert.match(legacy.reason, /无法|嵌套|nested/)
  }

  // nested 模式仍能保留该结构。
  const nested = compileNested(ast)
  const top = nested.children[0]
  assert.equal(top.children.length, 1)
  assert.equal(top.children[0].logic, 'OR')
  assert.equal(top.children[0].conditions.length, 2)
}

/* -------------------------------------------------------------------------- */
/* g. 真机复现 AST：顶层 AND › 2 个 OR 子组 › 每组 2 个多值 IN 条件               */
/* -------------------------------------------------------------------------- */

function reproAst(): TagFilterExpressionV1 {
  return expression([
    group('g1', 'AND', [
      group('g2', 'OR', [
        condition(
          'c1',
          'tag_traffic_facility',
          '交通设施-测试编辑',
          ['信号灯', '标识牌', '收费站', '减速带'],
          {
            categoryCode: 'cate_traffic',
            tagPath: 'cate_traffic.tag_traffic_facility',
            operator: 'IN'
          }
        ),
        condition('c2', 'tag_road_geometry', '道路几何', ['横坡', '弯道', '直道'], {
          categoryCode: 'cate_geo',
          tagPath: 'cate_geo.tag_road_geometry',
          operator: 'IN'
        })
      ]),
      group('g3', 'OR', [
        condition('c3', 'tag_road_mark', '道路标记', ['单虚线', '双实线'], {
          categoryCode: 'cate_mark',
          tagPath: 'cate_mark.tag_road_mark',
          operator: 'IN'
        }),
        condition('c4', 'tag_road_type', '公路', ['非高速公路', '高速公路'], {
          categoryCode: 'cate_road',
          tagPath: 'cate_road.tag_road_type',
          operator: 'IN'
        })
      ])
    ])
  ])
}

function caseRepro() {
  const ast = reproAst()
  const chips = assertChipInvariants('g. 真机复现 AST', ast)
  const logic = chips.filter((token) => token.kind === 'logic')

  // 正确契约是 3 个 logic chip：或 / 且 / 或，其中「且」只来自顶层组内部。
  // 用户现象里的「或」是 3 个，多出来的那个是重复 key 遗留的旧 DOM，不是 toChips 输出。
  assert.equal(logic.length, 3, '复现 AST 应恰好有 3 个 relation chip')
  assert.deepEqual(
    logic.map((token) => token.label),
    ['或', '且', '或']
  )
  assert.equal(logic.filter((token) => token.relation === 'OR').length, 2)
  assert.equal(logic.filter((token) => token.relation === 'AND').length, 1)
  assert.equal(logic.filter((token) => token.topRelation).length, 0, '单顶层组没有组间 relation')

  // 子组上残留的 relationToPrevious 不得改变输出（也不能额外产出 relation chip）。
  for (const relation of ['AND', 'OR'] as const) {
    const variant = JSON.parse(JSON.stringify(ast)) as TagFilterExpressionV1
    const firstChild = variant.groups[0].children[0]
    const secondChild = variant.groups[0].children[1]
    if (firstChild.type === 'group') firstChild.relationToPrevious = relation
    if (secondChild.type === 'group') secondChild.relationToPrevious = relation
    const variantChips = assertChipInvariants(`g. 子组 relationToPrevious=${relation}`, variant)
    assert.deepEqual(
      variantChips.filter((token) => token.kind === 'logic').map((token) => token.label),
      ['或', '且', '或']
    )
  }

  // 触发序列 ①「勾 4 个值 → 加括号 → 再加条件」：
  // 无选中加括号会把当前组包成单子组（视觉塌陷），随后新增条件落在外层组。
  const pathOne = expression([
    group('g1', 'AND', [
      group('g2', 'AND', [reproAst().groups[0].children[0].children[0] as TagFilterNode]),
      condition('c2', 'tag_road_geometry', '道路几何', ['横坡', '弯道', '直道'], {
        categoryCode: 'cate_geo',
        tagPath: 'cate_geo.tag_road_geometry',
        operator: 'IN'
      })
    ])
  ])
  assertChipInvariants('g. 路径① 勾值→加括号→加条件', pathOne)

  // 触发序列 ②「新增条件组后往回加条件」：顶层组各自保持 relationToPrevious，
  // 往回添加条件只改变组内 child 数，不得产生相邻 relation chip。
  const pathTwo = expression([
    group(
      'g-a',
      'AND',
      [
        condition('p1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
        condition('p2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' })
      ],
      'OR'
    ),
    group('g-b', 'AND', [condition('p3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })], 'OR'),
    group('g-c', 'AND', [condition('p4', 'tag_d', 'D', 'w', { tagPath: 'cate.tag_d' })], 'OR')
  ])
  const pathTwoChips = assertChipInvariants('g. 路径② 新增组后往回加条件', pathTwo)
  assert.equal(
    pathTwoChips.filter((token) => token.kind === 'logic' && token.topRelation).length,
    2,
    '两个组间 relation chip 必须被标记为 topRelation，供组件分段消费'
  )

  // 真机触发点：组内曾有 3 个 child（2 个同 groupId 的 relation token），
  // 删除一个 child 后归一为 2 个；每个 token 的 key 仍必须唯一。
  const beforeRemove = JSON.parse(JSON.stringify(ast)) as TagFilterExpressionV1
  const beforeGroup = beforeRemove.groups[0].children[0]
  if (beforeGroup.type === 'group') {
    beforeGroup.children.push(
      condition('cx', 'tag_temporary', '临时条件', ['v1'], {
        categoryCode: 'cate_temp',
        tagPath: 'cate_temp.tag_temporary',
        operator: 'IN'
      })
    )
  }
  assertChipInvariants('g. 删除前 3 条件 OR 子组', beforeRemove)
  if (beforeGroup.type === 'group') beforeGroup.children.splice(2, 1)
  assertChipInvariants('g. 删除后 2 条件 OR 子组', beforeRemove)
}

/* -------------------------------------------------------------------------- */
/* 额外：validate 边界 + 运算符矩阵                                            */
/* -------------------------------------------------------------------------- */

function caseValidateBoundaries() {
  expectError(expression([group('g-empty-validate', 'AND', [])]), /为空/)

  expectError(
    expression([
      group('g-range', 'AND', [
        condition(
          'v1',
          'tag_score',
          '评分',
          { min: 10, max: 1, minInclusive: true, maxInclusive: true },
          { tagType: 'NUMBER', operator: 'BETWEEN', tagPath: 'cate.tag_score' }
        )
      ])
    ]),
    /下限不能大于上限/
  )

  expectError(
    expression([
      group('g-non-number', 'AND', [
        condition('v2', 'tag_score', '评分', 'not-a-number', {
          tagType: 'NUMBER',
          operator: 'EQ',
          tagPath: 'cate.tag_score'
        })
      ])
    ]),
    /请输入数值/
  )

  expectError(
    expression([
      group('g-missing-range', 'AND', [
        condition(
          'v3',
          'tag_score',
          '评分',
          { min: 1, minInclusive: true, maxInclusive: true },
          { tagType: 'NUMBER', operator: 'BETWEEN', tagPath: 'cate.tag_score' }
        )
      ])
    ]),
    /缺少 min\/max/
  )

  expectError(
    expression([
      group('g-illegal-op', 'AND', [
        condition('v4', 'tag_enum', '枚举', 'x', {
          tagType: 'ENUM',
          operator: 'GT',
          tagPath: 'cate.tag_enum'
        })
      ])
    ]),
    /不适用于/
  )

  const numberOperators = operatorsForTagType('NUMBER')
  assert.ok(numberOperators.includes('GT'))
  assert.ok(numberOperators.includes('BETWEEN'))
  assert.ok(!numberOperators.includes('IN'))
  numberOperators.push('IN')
  assert.ok(!OPERATORS_BY_TYPE.NUMBER.includes('IN'), 'operatorsForTagType 必须返回副本')

  assert.ok(operatorsForTagType('ENUM').includes('IN'))
  assert.ok(operatorsForTagType('BOOLEAN').includes('EQ'))
  assert.ok(operatorsForTagType('STRING').includes('LIKE'))
  assert.ok(operatorsForTagType('TIMESTAMP').includes('BETWEEN'))
}

/* -------------------------------------------------------------------------- */
/* i. subtreeConditions：只在传入组子树内递归收条件                            */
/* -------------------------------------------------------------------------- */

function caseSubtreeConditions() {
  const single = group('g-sub-single', 'AND', [
    condition('sub1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
    condition('sub2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' })
  ])
  assert.deepEqual(
    subtreeConditions(single).map((item) => item.id),
    ['sub1', 'sub2'],
    '单组：按 children 顺序收集直属条件'
  )

  const twoLevel = group('g-sub-two', 'AND', [
    condition('two1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
    group('g-sub-two-child', 'OR', [
      condition('two2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' }),
      condition('two3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
    ])
  ])
  assert.deepEqual(
    subtreeConditions(twoLevel).map((item) => item.id),
    ['two1', 'two2', 'two3'],
    '两层嵌套：先直属条件，再按深度优先收集子组条件'
  )

  const threeLevel = group('g-sub-three', 'AND', [
    group('g-sub-three-mid', 'OR', [
      condition('deep1', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' }),
      group('g-sub-three-leaf', 'AND', [
        condition('deep2', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' }),
        condition('deep3', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
      ])
    ]),
    condition('deep4', 'tag_d', 'D', 'w', { tagPath: 'cate.tag_d' })
  ])
  assert.deepEqual(
    subtreeConditions(threeLevel).map((item) => item.id),
    ['deep1', 'deep2', 'deep3', 'deep4'],
    '三层嵌套：必须递归到最深层，且保持深度优先顺序'
  )

  assert.deepEqual(subtreeConditions(group('g-sub-empty', 'AND', [])), [], '空组：返回空数组')

  // 多顶层组时只收传入的那个组，不越界到兄弟组；且不修改入参。
  const ast = expression([
    group('g-sub-top-a', 'AND', [condition('topA', 'tag_a', 'A', 'x', { tagPath: 'cate.tag_a' })]),
    group('g-sub-top-b', 'AND', [
      condition('topB', 'tag_b', 'B', 'y', { tagPath: 'cate.tag_b' }),
      group('g-sub-top-b-child', 'OR', [
        condition('topC', 'tag_c', 'C', 'z', { tagPath: 'cate.tag_c' })
      ])
    ])
  ])
  const snapshot = JSON.stringify(ast)
  assert.deepEqual(
    subtreeConditions(ast.groups[1]).map((item) => item.id),
    ['topB', 'topC'],
    '多顶层组：只收集传入组子树，另一个顶层组不能混入'
  )
  assert.equal(JSON.stringify(ast), snapshot, 'subtreeConditions 不得修改入参 AST')
}

/* -------------------------------------------------------------------------- */
/* j. ENUM 两态文案：或 / 且；旧运算符 label 不丢失                              */
/* -------------------------------------------------------------------------- */

function singleConditionChipLabel(node: TagConditionNode): string {
  const chips = toChips(expression([group('g-label', 'AND', [node])]))
  const conditionChip = chips.find((token) => token.kind === 'condition')
  assert.ok(conditionChip, '单条件表达式必须产生一个 condition chip')
  return conditionChip?.label || ''
}

function caseEnumChipLabels() {
  // ENUM 多值 IN：显示「或」，不得出现 in / 属于任一。
  const multiIn = condition('label-in', 'road_element', '道路要素', ['城市道路', '高速公路'], {
    tagPath: 'cate_road_base.road_element',
    operator: 'IN'
  })
  const inLabel = singleConditionChipLabel(multiIn)
  assert.equal(inLabel, '道路要素 城市道路 或 高速公路')
  assert.ok(!inLabel.includes('in'), `IN label 不能包含 in，实际：${inLabel}`)
  assert.ok(inLabel.includes(' 或 '), `IN label 必须包含「 或 」，实际：${inLabel}`)

  // ENUM 多值 IN_ALL：显示「且」，不得出现「包含全部」。
  const multiAll = condition('label-in-all', 'road_element', '道路要素', ['城市道路', '高速公路'], {
    tagPath: 'cate_road_base.road_element',
    operator: 'IN_ALL'
  })
  const allLabel = singleConditionChipLabel(multiAll)
  assert.equal(allLabel, '道路要素 城市道路 且 高速公路')
  assert.ok(allLabel.includes(' 且 '), `IN_ALL label 必须包含「 且 」，实际：${allLabel}`)
  assert.ok(!allLabel.includes('包含全部'), `IN_ALL label 不能包含「包含全部」，实际：${allLabel}`)

  // 单值（EQ 与单元素 IN / IN_ALL）只保留「标签名 + 值」，不出现运算符词。
  const singleEq = condition('label-eq', 'road_element', '道路要素', '城市道路', {
    tagPath: 'cate_road_base.road_element',
    operator: 'EQ'
  })
  const singleIn = condition('label-single-in', 'road_element', '道路要素', ['城市道路'], {
    tagPath: 'cate_road_base.road_element',
    operator: 'IN'
  })
  const singleAll = condition('label-single-all', 'road_element', '道路要素', ['城市道路'], {
    tagPath: 'cate_road_base.road_element',
    operator: 'IN_ALL'
  })
  for (const node of [singleEq, singleIn, singleAll]) {
    const label = singleConditionChipLabel(node)
    assert.equal(label, '道路要素 城市道路')
    assert.ok(
      !['in', '或', '且', '等于', '≠', 'not in', '存在', '包含全部'].some((word) =>
        label.includes(word)
      ),
      `单值 label 不能含运算符词，实际：${label}`
    )
  }

  // 旧任务回填的运算符仍然可读且保留值，不得为空或丢值。
  const legacyNe = condition('label-ne', 'road_element', '道路要素', '城市道路', {
    tagPath: 'cate_road_base.road_element',
    operator: 'NE'
  })
  const neLabel = singleConditionChipLabel(legacyNe)
  assert.ok(neLabel.length > 0, 'NE label 不能为空')
  assert.ok(neLabel.includes('城市道路'), `NE label 必须保留值，实际：${neLabel}`)

  const legacyNotIn = condition(
    'label-not-in',
    'road_element',
    '道路要素',
    ['城市道路', '高速公路'],
    {
      tagPath: 'cate_road_base.road_element',
      operator: 'NOT_IN'
    }
  )
  const notInLabel = singleConditionChipLabel(legacyNotIn)
  assert.ok(notInLabel.length > 0, 'NOT_IN label 不能为空')
  assert.ok(notInLabel.includes('城市道路'), `NOT_IN label 必须保留值，实际：${notInLabel}`)
  assert.ok(notInLabel.includes('高速公路'), `NOT_IN label 必须保留值，实际：${notInLabel}`)

  const legacyExists = condition('label-exists', 'road_element', '道路要素', null, {
    tagPath: 'cate_road_base.road_element',
    operator: 'EXISTS'
  })
  const existsLabel = singleConditionChipLabel(legacyExists)
  assert.ok(existsLabel.length > 0, 'EXISTS label 不能为空')
  assert.ok(existsLabel.includes('道路要素'), `EXISTS label 必须保留标签名，实际：${existsLabel}`)

  const legacyBetween = condition(
    'label-between',
    'tag_speed',
    '车速',
    { min: 60, max: 120, minInclusive: true, maxInclusive: false },
    {
      tagPath: 'cate_road_base.tag_speed',
      tagType: 'NUMBER',
      operator: 'BETWEEN'
    }
  )
  const betweenLabel = singleConditionChipLabel(legacyBetween)
  assert.ok(betweenLabel.length > 0, 'BETWEEN label 不能为空')
  assert.ok(betweenLabel.includes('60'), `BETWEEN label 必须保留下限，实际：${betweenLabel}`)
  assert.ok(betweenLabel.includes('120'), `BETWEEN label 必须保留上限，实际：${betweenLabel}`)

  // 只有 ENUM 收窄成「或 / 且」两态；其余类型编辑器保持原样。校验矩阵始终保留完整运算符。
  assert.deepEqual(editableOperatorsForTagType('ENUM'), ['IN', 'IN_ALL'])
  for (const hidden of ['EQ', 'NE', 'NOT_IN', 'EXISTS'] as const) {
    assert.ok(
      !editableOperatorsForTagType('ENUM').includes(hidden),
      `ENUM 编辑选项不应包含 ${hidden}`
    )
    assert.ok(
      operatorsForTagType('ENUM').includes(hidden),
      `ENUM 校验矩阵仍应接受旧运算符 ${hidden}`
    )
  }
  for (const type of ['NUMBER', 'BOOLEAN', 'STRING', 'TIMESTAMP'] as const) {
    assert.deepEqual(
      editableOperatorsForTagType(type),
      operatorsForTagType(type),
      `${type} 编辑选项必须保持原样`
    )
  }

  // 编译不变：IN / IN_ALL 原样下发。
  const multiInAst = expression([group('g-compile-in', 'AND', [multiIn])])
  assert.equal(compileNested(multiInAst).children[0].conditions[0].operator, 'IN')
  assert.deepEqual(compileNested(multiInAst).children[0].conditions[0].value, [
    '城市道路',
    '高速公路'
  ])
  const multiAllAst = expression([group('g-compile-all', 'AND', [multiAll])])
  assert.equal(compileNested(multiAllAst).children[0].conditions[0].operator, 'IN_ALL')
  const allLegacy = compileLegacyFlat(multiAllAst)
  assert.equal(allLegacy.ok, true, allLegacy.ok ? '' : allLegacy.reason)
  if (allLegacy.ok) {
    assert.equal(allLegacy.groups[0].conditions[0].operator, 'IN_ALL')
    assert.deepEqual(allLegacy.groups[0].conditions[0].value, ['城市道路', '高速公路'])
  }
}

/* -------------------------------------------------------------------------- */
/* k. 同组同标签连续勾选：合并 IN / 追加 / 降级 EQ / 删除 / 跨组隔离            */
/* -------------------------------------------------------------------------- */

const MERGE_TAG_PATH = 'cate_road_base.road_element'

function makePickedCondition(value: string, id: string): TagConditionNode {
  return condition(id, 'road_element', '道路要素', value, {
    tagPath: MERGE_TAG_PATH,
    operator: 'EQ'
  })
}

function pickIntoGroup(target: TagGroupNode, value: string, id: string): TagConditionNode {
  const merged = mergeValuesIntoCondition(target, MERGE_TAG_PATH, value)
  if (merged) return merged.condition
  const created = makePickedCondition(value, id)
  target.children.push(created)
  return created
}

function conditionChipsOf(ast: TagFilterExpressionV1) {
  return toChips(ast).filter((token) => token.kind === 'condition')
}

function caseMergeSameTagPicks() {
  const target = group('g-merge-same', 'AND', [])
  const ast = expression([target])

  // 1. 同组同标签连续 pick 两个值：条件数 +1（不是 +2），operator 变 IN，value 长度 2。
  pickIntoGroup(target, '城市道路', 'merge-1')
  assert.equal(conditionChipsOf(ast).length, 1, '第 1 个值应只产生 1 条条件')
  pickIntoGroup(target, '高速公路', 'merge-2')
  assert.equal(target.children.length, 1, '第 2 个同标签值不能新增条件')
  assert.equal(conditionChipsOf(ast).length, 1, '两个值合并后条件总数仍为 1')
  const merged = target.children[0] as TagConditionNode
  assert.equal(merged.operator, 'IN', '两个值必须合并成 IN')
  assert.deepEqual(merged.value, ['城市道路', '高速公路'], 'IN 值数组必须按勾选顺序保存')

  // 2. 再 pick 第三个值：条件数不变，value 长度 3。
  pickIntoGroup(target, '匝道', 'merge-3')
  assert.equal(target.children.length, 1, '第 3 个值仍不能新增条件')
  assert.equal(conditionChipsOf(ast).length, 1, '三个值合并后条件总数仍为 1')
  assert.deepEqual(merged.value, ['城市道路', '高速公路', '匝道'], '第三个值必须追加到同一数组')

  // 3. unpick 一个值：value 长度 2，仍为 IN。
  const firstRemoval = removeValueFromCondition(target, MERGE_TAG_PATH, '高速公路')
  assert.equal(firstRemoval.changed, true, 'unpick 已存在的值必须报告 changed')
  assert.equal(firstRemoval.deleted, false, '还剩两个值时不能删除条件')
  assert.equal(merged.operator, 'IN', '两个值仍保持 IN')
  assert.deepEqual(merged.value, ['城市道路', '匝道'], 'unpick 只移除命中的值')

  // 4. unpick 到只剩 1 个值：operator 降级 EQ，value 变单值。
  const secondRemoval = removeValueFromCondition(target, MERGE_TAG_PATH, '匝道')
  assert.equal(secondRemoval.deleted, false)
  assert.equal(merged.operator, 'EQ', '只剩一个值必须降级为 EQ')
  assert.equal(merged.value, '城市道路', '降级后 value 必须是单值而不是数组')
  assert.equal(Array.isArray(merged.value), false, 'EQ 的 value 不能是数组')
  assert.equal(conditionChipsOf(ast).length, 1, '降级后条件仍存在')

  // 5. unpick 最后一个值：删除该条件。
  const lastRemoval = removeValueFromCondition(target, MERGE_TAG_PATH, '城市道路')
  assert.equal(lastRemoval.changed, true)
  assert.equal(lastRemoval.deleted, true, '最后一个值移除后必须删除条件')
  assert.equal(target.children.length, 0, '条件数组必须清空')
  assert.equal(conditionChipsOf(ast).length, 0, 'AST 中不能残留该条件')

  // 重复勾选同值不应改写 / 追加数组。
  const dupTarget = group('g-merge-dup', 'AND', [makePickedCondition('城市道路', 'merge-dup-1')])
  const dup = mergeValuesIntoCondition(dupTarget, MERGE_TAG_PATH, '城市道路')
  assert.ok(dup, '已有同标签条件时必须命中')
  assert.equal(dup?.duplicate, true, '重复值必须标记 duplicate')
  assert.equal(dup?.changed, false, '重复值不能改写条件')
  assert.equal((dupTarget.children[0] as TagConditionNode).operator, 'EQ')
}

function caseMergeIsolatedAcrossGroups() {
  const g1 = group('g-merge-iso-1', 'AND', [])
  const g2 = group('g-merge-iso-2', 'AND', [])

  pickIntoGroup(g1, '城市道路', 'iso-1-1')
  pickIntoGroup(g1, '高速公路', 'iso-1-2')
  pickIntoGroup(g2, '匝道', 'iso-2-1')
  pickIntoGroup(g2, '隧道', 'iso-2-2')

  const ast = expression([g1, g2])
  assert.equal(conditionChipsOf(ast).length, 2, '两个组各 1 条条件，不能跨组合并成 1 条')
  assert.equal(g1.children.length, 1, '组 1 内同标签值仍应合并')
  assert.equal(g2.children.length, 1, '组 2 内同标签值仍应合并')

  const first = g1.children[0] as TagConditionNode
  const second = g2.children[0] as TagConditionNode
  assert.notEqual(first.id, second.id, '跨组条件必须是两个独立节点')
  assert.equal(first.operator, 'IN')
  assert.equal(second.operator, 'IN')
  assert.deepEqual(first.value, ['城市道路', '高速公路'], '组 1 的值数组必须正确')
  assert.deepEqual(second.value, ['匝道', '隧道'], '组 2 的值数组必须正确')

  // 在组 1 继续 pick 不得触碰组 2 的同 tagPath 条件。
  const snapshot = JSON.stringify(g2)
  pickIntoGroup(g1, '停车场', 'iso-1-3')
  assert.equal(JSON.stringify(g2), snapshot, '组 1 的合并不能修改组 2')
  assert.deepEqual(second.value, ['匝道', '隧道'], '组 2 的值数组必须保持原样')
  assert.deepEqual(first.value, ['城市道路', '高速公路', '停车场'])
}

/* -------------------------------------------------------------------------- */
/* l. 合并后的 chip label：IN 用「或」、IN_ALL 用「且」、单值只有名 + 值        */
/* -------------------------------------------------------------------------- */

function caseMergedChipLabels() {
  const inCondition = condition(
    'merged-label-in',
    'road_element',
    '道路要素',
    ['城市道路', '高速公路'],
    { tagPath: MERGE_TAG_PATH, operator: 'IN' }
  )
  const inLabel = singleConditionChipLabel(inCondition)
  assert.equal(inLabel, '道路要素 城市道路 或 高速公路')
  assert.ok(!inLabel.toLowerCase().includes('in'), `IN 多值 label 不能含 in，实际：${inLabel}`)
  assert.ok(inLabel.includes(' 或 '), `IN 多值 label 必须含「 或 」，实际：${inLabel}`)

  const allCondition = condition(
    'merged-label-in-all',
    'road_element',
    '道路要素',
    ['城市道路', '高速公路'],
    { tagPath: MERGE_TAG_PATH, operator: 'IN_ALL' }
  )
  const allLabel = singleConditionChipLabel(allCondition)
  assert.equal(allLabel, '道路要素 城市道路 且 高速公路')
  assert.ok(allLabel.includes(' 且 '), `IN_ALL 多值 label 必须含「 且 」，实际：${allLabel}`)

  for (const single of [
    condition('merged-label-eq', 'road_element', '道路要素', '城市道路', {
      tagPath: MERGE_TAG_PATH,
      operator: 'EQ'
    }),
    condition('merged-label-single-in', 'road_element', '道路要素', ['城市道路'], {
      tagPath: MERGE_TAG_PATH,
      operator: 'IN'
    })
  ]) {
    const label = singleConditionChipLabel(single)
    assert.equal(label, '道路要素 城市道路', `单值 label 只能有名 + 值，实际：${label}`)
    assert.ok(!label.includes(' 或 '), `单值 label 不能含「 或 」，实际：${label}`)
    assert.ok(!label.includes(' 且 '), `单值 label 不能含「 且 」，实际：${label}`)
  }
}

/* -------------------------------------------------------------------------- */
/* m. 载入期 coalesce：只在 OR 组内合并同标签的 EQ / IN 兄弟条件                 */
/* -------------------------------------------------------------------------- */

function caseCoalesceLoad() {
  const tagPath = 'cate_road_base.road_element'
  const make = (id: string, value: TagConditionNode['value'], extra: Partial<TagConditionNode> = {}) =>
    condition(id, 'road_element', '道路要素', value, { tagPath, ...extra })

  // 1. OR 组内 3 条同标签 EQ → 1 条 IN，值顺序保持出现顺序，条件数 3→1。
  const orThree = group('g-coalesce-or-three', 'OR', [
    make('co1', '城市道路'),
    make('co2', '高速公路'),
    make('co3', '匝道')
  ])
  const coalescedThree = coalesceGroup(orThree)
  assert.equal(orThree.children.length, 3, 'coalesceGroup 不得修改入参')
  assert.equal(coalescedThree.children.length, 1, 'OR 组内 3 条同标签 EQ 必须合并成 1 条')
  const mergedThree = coalescedThree.children[0] as TagConditionNode
  assert.equal(mergedThree.type, 'condition')
  assert.equal(mergedThree.operator, 'IN')
  assert.deepEqual(mergedThree.value, ['城市道路', '高速公路', '匝道'], '值顺序必须保持出现顺序')
  assert.equal(mergedThree.id, 'co1', '合并结果应保留第一条条件的 id 与位置')

  // 2. AND 组内 2 条同标签 EQ → 不合并（A=1 且 A=2 与 A IN [1,2] 语义不同）。
  const andTwo = group('g-coalesce-and-two', 'AND', [make('ca1', '城市道路'), make('ca2', '高速公路')])
  const coalescedAnd = coalesceGroup(andTwo)
  assert.equal(coalescedAnd.children.length, 2, 'AND 组内同标签 EQ 不得合并')
  assert.deepEqual(
    coalescedAnd.children.map((child) => (child as TagConditionNode).operator),
    ['EQ', 'EQ']
  )
  assert.deepEqual(
    coalescedAnd.children.map((child) => (child as TagConditionNode).value),
    ['城市道路', '高速公路']
  )

  // 3. OR 组内 1 条 EQ + 1 条 IN（同标签）→ 1 条 IN，值去重且保持顺序。
  const orEqIn = group('g-coalesce-eq-in', 'OR', [
    make('ci1', '城市道路'),
    make('ci2', ['城市道路', '高速公路'], { operator: 'IN' })
  ])
  const coalescedEqIn = coalesceGroup(orEqIn)
  assert.equal(coalescedEqIn.children.length, 1)
  const mergedEqIn = coalescedEqIn.children[0] as TagConditionNode
  assert.equal(mergedEqIn.operator, 'IN')
  assert.deepEqual(mergedEqIn.value, ['城市道路', '高速公路'], '重复值必须去掉且保留首次出现顺序')

  // 4. OR 组内不同标签 → 不合并；IN_ALL 等不可合并运算符同样不参与。
  const orDifferentTags = group('g-coalesce-different', 'OR', [
    make('cd1', '城市道路'),
    condition('cd2', 'road_level', '道路等级', '主干道', {
      tagPath: 'cate_road_base.road_level'
    }),
    make('cd3', ['高速公路', '匝道'], { operator: 'IN_ALL' })
  ])
  const coalescedDifferent = coalesceGroup(orDifferentTags)
  assert.equal(coalescedDifferent.children.length, 3, '不同标签或不可合并运算符不得合并')
  assert.equal((coalescedDifferent.children[0] as TagConditionNode).operator, 'EQ')
  assert.equal((coalescedDifferent.children[2] as TagConditionNode).operator, 'IN_ALL')

  // 同标签但运算符是 IN_ALL / NE / NOT_IN / BETWEEN 时也不参与合并。
  const orNonMergeable = group('g-coalesce-non-mergeable', 'OR', [
    make('cx1', '城市道路'),
    make('cx2', ['高速公路'], { operator: 'IN_ALL' }),
    make('cx3', '匝道', { operator: 'NE' }),
    make('cx4', ['隧道'], { operator: 'NOT_IN' }),
    make('cx5', { min: 1, max: 2, minInclusive: true, maxInclusive: true }, {
      operator: 'BETWEEN',
      tagType: 'NUMBER'
    })
  ])
  assert.equal(
    coalesceGroup(orNonMergeable).children.length,
    5,
    'IN_ALL / NE / NOT_IN / BETWEEN 一律不参与合并'
  )

  // 5. 嵌套子组：只在同一 children 列表内合并，不跨层。
  //    父 OR 组只有 1 条直属 A 条件，子组内的 2 条 A 条件只能在自己的组内合并。
  const nested = group('g-coalesce-nested', 'OR', [
    make('cn1', '城市道路'),
    group('g-coalesce-nested-child', 'OR', [make('cn2', '高速公路'), make('cn3', '匝道')])
  ])
  const coalescedNested = coalesceGroup(nested)
  assert.equal(coalescedNested.children.length, 2, '父组只剩 1 条直属同标签条件，不应与子组跨层合并')
  assert.equal((coalescedNested.children[0] as TagConditionNode).operator, 'EQ')
  const nestedChild = coalescedNested.children[1] as TagGroupNode
  assert.equal(nestedChild.type, 'group')
  assert.equal(nestedChild.children.length, 1, '子组内部 2 条同标签条件应合并为 1 条')
  assert.deepEqual((nestedChild.children[0] as TagConditionNode).value, ['高速公路', '匝道'])

  // 6. coalesceExpression 递归生效；合并后 toChips 的组内 logic token 数 = children.length - 1。
  const expressionAst = expression([
    group('g-coalesce-top', 'OR', [
      make('ce1', '城市道路'),
      make('ce2', '高速公路'),
      make('ce3', '匝道'),
      condition('ce4', 'road_level', '道路等级', '主干道', {
        tagPath: 'cate_road_base.road_level'
      })
    ])
  ])
  const snapshot = JSON.stringify(expressionAst)
  const coalescedExpression = coalesceExpression(expressionAst)
  assert.equal(JSON.stringify(expressionAst), snapshot, 'coalesceExpression 不得修改入参 AST')
  const topGroup = coalescedExpression.groups[0]
  assert.equal(topGroup.children.length, 2, '3 条同标签 EQ 合并后与另一个标签并列，共 2 个 child')
  assert.equal((topGroup.children[0] as TagConditionNode).operator, 'IN')
  assert.deepEqual((topGroup.children[0] as TagConditionNode).value, [
    '城市道路',
    '高速公路',
    '匝道'
  ])
  assert.ok(validate(coalescedExpression).ok, validate(coalescedExpression).errors.join(' | '))

  const chips = assertChipInvariants('m. coalesce 后的表达式', coalescedExpression)
  const internalLogic = chips.filter((token) => token.kind === 'logic' && !token.topRelation)
  assert.equal(
    internalLogic.length,
    topGroup.children.length - 1,
    'toChips 的组内 logic token 数必须等于合并后 children.length - 1'
  )

  // 7. pick 路径：OR 组内已有多条同标签兄弟条件时，与新值一起合并成一条 IN。
  const pickGroup = group('g-coalesce-pick', 'OR', [
    make('cp1', '城市道路'),
    make('cp2', '高速公路'),
    condition('cp3', 'road_level', '道路等级', '主干道', {
      tagPath: 'cate_road_base.road_level'
    })
  ])
  const pickResult = mergeValuesIntoCondition(pickGroup, tagPath, '匝道')
  assert.ok(pickResult, 'OR 组内存在同标签条件时必须命中')
  assert.equal(pickResult?.duplicate, false)
  assert.equal(pickResult?.changed, true)
  assert.equal(pickGroup.children.length, 2, '两条同标签兄弟条件应与新值合并，不能新增第三条')
  assert.equal(pickResult?.condition.operator, 'IN')
  assert.deepEqual(pickResult?.condition.value, ['城市道路', '高速公路', '匝道'])
  assert.equal(pickGroup.children[0], pickResult?.condition, '合并结果应留在第一条兄弟条件的位置')

  // 重复勾选已存在的值时，仍应把多条兄弟条件收敛成一条，但不再追加重复值。
  const duplicatePickGroup = group('g-coalesce-pick-duplicate', 'OR', [
    make('cp4', '城市道路'),
    make('cp5', '高速公路')
  ])
  const duplicatePick = mergeValuesIntoCondition(duplicatePickGroup, tagPath, '城市道路')
  assert.equal(duplicatePick?.duplicate, true)
  assert.equal(duplicatePick?.changed, true)
  assert.equal(duplicatePickGroup.children.length, 1)
  assert.deepEqual(duplicatePick?.condition.value, ['城市道路', '高速公路'])
}

/* -------------------------------------------------------------------------- */
/* 执行                                                                        */
/* -------------------------------------------------------------------------- */

let passed = 0

function run(name: string, fn: () => void) {
  try {
    fn()
    passed += 1
    console.log(`PASS ${name}`)
  } catch (error) {
    console.error(`FAIL ${name}`)
    console.error(error)
    process.exit(1)
  }
}

run('a. 参考截图 9 条件表达式', caseA)
run('b. NUMBER > 与 between（含开闭区间）', caseB)
run('c. 纯 OR 组 + relationToPrevious OR', caseC)
run('d. 同层且/或混用告警', caseD)
run('e. normalize 空组/单子组塌陷', caseE)
run('f. 无法扁平化返回 ok:false', caseF)
run('g. 真机复现 AST + 两条触发路径', caseRepro)
run('h. validate 边界与运算符矩阵', caseValidateBoundaries)
run('i. subtreeConditions 组子树递归收集', caseSubtreeConditions)
run('j. ENUM 两态文案与旧运算符兼容', caseEnumChipLabels)
run('k. 同组同标签合并 IN / 追加 / 降级 EQ / 删除 / 跨组隔离', caseMergeSameTagPicks)
run('k2. 跨组同标签条件隔离', caseMergeIsolatedAcrossGroups)
run('l. 合并后 chip label 的 或 / 且 / 单值文案', caseMergedChipLabels)
run('m. 载入期 OR 组同标签 EQ/IN 合并', caseCoalesceLoad)

console.log(`\n${passed} golden cases passed`)
console.log('ALL_CASES_PASS')
