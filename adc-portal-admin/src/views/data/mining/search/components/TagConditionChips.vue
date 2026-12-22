<template>
  <div class="tag-expression-layout">
    <aside class="tag-tree-column">
      <TagTreePanel
        :selected="treeSelection"
        :disabled="disabled"
        @pick="handleTreePick"
        @unpick="handleTreeUnpick"
      />
    </aside>

    <section class="tag-expression-main" aria-label="条件组">
      <div class="expression-head">
        <div class="expression-title">
          <strong>查询条件</strong>
          <span class="expression-meta">{{ groupCount }} 组 · {{ conditionCount }} 个条件</span>
        </div>
        <div class="expression-tools">
          <span v-if="selectedIds.size" class="selection-tip">已选 {{ selectedIds.size }} 个条件</span>
          <el-button v-if="selectedIds.size" link type="primary" @click="clearSelection">
            清空选择
          </el-button>
          <el-button
            size="small"
            :disabled="selectedIds.size === 0"
            :title="
              selectedIds.size
                ? '将已勾选的条件加为一组括号'
                : '先在条件左侧勾选，再点加括号'
            "
            @click="handleAddBracket"
          >
            {{ selectedIds.size ? `加括号（已选 ${selectedIds.size}）` : '加括号' }}
          </el-button>
        </div>
      </div>

      <div class="expression-alerts" aria-live="polite">
        <el-alert
          v-if="validation.mixedGroups.length"
          type="warning"
          :closable="false"
          show-icon
          class="expression-alert"
        >
          <template #title>
            <span>同一层级同时存在且/或，请加括号明确优先级</span>
            <el-button link type="primary" class="alert-action" @click="handleFixMixed">
              一键加括号
            </el-button>
          </template>
        </el-alert>
        <el-alert
          v-else-if="validation.errors.length"
          type="error"
          :closable="false"
          show-icon
          class="expression-alert"
          :title="validation.errors[0]"
        />
        <el-alert
          v-if="lastApplyError"
          type="error"
          :closable="false"
          show-icon
          class="expression-alert"
          :title="lastApplyError"
        />
      </div>

      <div class="group-scroll">
        <template v-for="(group, groupIndex) in ast.groups" :key="group.id">
          <div v-if="groupIndex > 0" class="group-join">
            <span class="join-line"></span>
            <button
              type="button"
              class="relation-chip"
              :class="group.relationToPrevious === 'AND' ? 'is-and' : 'is-or'"
              :aria-label="`条件组 ${groupIndex} 与条件组 ${groupIndex + 1} 的关系：${relationText(group.relationToPrevious)}，点击切换`"
              @click="handleTopRelationToggle(group)"
            >
              组间 {{ relationText(group.relationToPrevious) }}
            </button>
            <span class="join-line"></span>
          </div>

          <section
            class="tag-group-card"
            :class="{
              'is-active': activeGroupId === group.id,
              'has-error': groupErrors(group.id).length > 0
            }"
            :aria-label="`条件组 ${groupIndex + 1}`"
            :aria-invalid="groupErrors(group.id).length > 0"
            @click="setActiveGroup(group.id)"
          >
            <div class="group-head">
              <span class="group-title">条件组 {{ groupIndex + 1 }}</span>
              <span class="group-meta">{{ groupConditionCount(group) }} 个条件</span>
              <span v-if="groupContainsId(group, activeGroupId)" class="active-badge">
                {{ activeGroupId === group.id ? '当前编辑' : '含当前编辑子组' }}
              </span>
              <el-button
                v-else
                link
                type="primary"
                size="small"
                @click.stop="setActiveGroup(group.id)"
              >
                设为当前组
              </el-button>
              <div class="group-actions">
                <!-- 组内关系固定为「且」，不再提供「或」切换；需要「或」请拆成多个条件组 -->
                <span class="seg-label">组内</span>
                <div class="seg is-single" role="group" :aria-label="`条件组 ${groupIndex + 1} 组内关系`">
                  <button
                    type="button"
                    class="on"
                    :aria-pressed="true"
                    title="组内条件需同时满足；需要「或」请拆成多个条件组"
                    @click.stop="setGroupOp(group.id, 'AND')"
                  >
                    且
                  </button>
                </div>
                <template v-if="groupIndex > 0">
                  <span class="seg-label">与前组</span>
                  <div
                    class="seg"
                    role="group"
                    :aria-label="`条件组 ${groupIndex + 1} 与前一组的关系`"
                  >
                    <button
                      type="button"
                      :class="{ on: group.relationToPrevious === 'AND' }"
                      :aria-pressed="group.relationToPrevious === 'AND'"
                      @click.stop="setTopRelation(group.id, 'AND')"
                    >
                      且
                    </button>
                    <button
                      type="button"
                      :class="{ on: group.relationToPrevious === 'OR' }"
                      :aria-pressed="group.relationToPrevious === 'OR'"
                      @click.stop="setTopRelation(group.id, 'OR')"
                    >
                      或
                    </button>
                  </div>
                </template>
                <el-button link type="primary" @click.stop="handleCopyGroup(group.id)">
                  复制此组
                </el-button>
                <el-button
                  link
                  type="danger"
                  :disabled="ast.groups.length <= 1"
                  :title="ast.groups.length <= 1 ? '至少保留一个条件组' : '删除此组'"
                  @click.stop="handleDeleteGroup(group.id)"
                >
                  删除组
                </el-button>
              </div>
            </div>

            <div class="chip-row" :class="{ 'has-error': groupErrors(group.id).length > 0 }">
              <template v-if="!chipsForGroup(group.id).length">
                <div class="empty-group">在左侧勾选标签值即可添加条件</div>
              </template>
              <template v-for="chip in visibleChips(group.id)" :key="chip.key">
                <el-popover
                  v-if="chip.kind === 'paren-open'"
                  :visible="bracketMenuPairId === chip.pairId"
                  trigger="manual"
                  placement="bottom-start"
                  :width="236"
                  popper-class="tag-bracket-popper"
                >
                  <template #reference>
                    <button
                      type="button"
                      class="paren-chip"
                      :class="{ 'is-pair-active': activePairId === chip.pairId }"
                      :aria-label="parenAria(chip)"
                      @click="handleParenClick(chip)"
                    >
                      (
                    </button>
                  </template>
                  <div class="bracket-menu">
                    <div class="bracket-menu-title">括号操作</div>
                    <button type="button" class="bracket-menu-item" @click="handleUnwrap(chip)">
                      解开括号（提升子节点）
                    </button>
                    <button
                      type="button"
                      class="bracket-menu-item is-danger"
                      @click="handleDeleteNested(chip)"
                    >
                      删除此子组
                    </button>
                  </div>
                </el-popover>
                <button
                  v-else-if="chip.kind === 'paren-close'"
                  type="button"
                  class="paren-chip"
                  :class="{ 'is-pair-active': activePairId === chip.pairId }"
                  :aria-label="parenAria(chip)"
                  @click="handleParenClick(chip)"
                >
                  )
                </button>

                <!--
                  组内关系固定为「且」：只展示「且」，不再出现「或」。
                  「或」的语义交给两处：同名标签自身的「或 / 且」、以及组与组之间的「且 / 或」。
                  历史数据回填出 OR 组时不渲染该 chip，避免误导；
                  条件本身仍按原 AST 展示，不会被静默改写。
                -->
                <span
                  v-else-if="chip.kind === 'logic' && chip.relation === 'AND'"
                  class="relation-chip is-static"
                  title="同组内条件需同时满足；需要「或」请拆成多个条件组"
                  aria-label="组内关系 且，固定不可切换"
                >
                  {{ chip.label }}
                </span>
                <!-- 组内「或」不渲染，但必须显式占位，否则会落进下面的 el-popover 分支 -->
                <span
                  v-else-if="chip.kind === 'logic'"
                  class="relation-chip-hidden"
                  aria-hidden="true"
                />

                <el-popover
                  v-else
                  :visible="editorConditionId === chip.nodeId"
                  trigger="manual"
                  placement="bottom-start"
                  :width="420"
                  popper-class="tag-condition-editor-popper"
                >
                  <template #reference>
                    <div
                      class="condition-chip"
                      :class="{
                        'is-selected': isSelected(chip.nodeId || ''),
                        'has-error': !!conditionError(conditionForToken(chip))
                      }"
                      @click.self="openEditor(chip.nodeId || '')"
                    >
                      <button
                        type="button"
                        class="chip-select"
                        role="checkbox"
                        aria-label="选择该条件用于加括号"
                        :aria-checked="isSelected(chip.nodeId || '')"
                        @click.stop="toggleSelection(chip.nodeId || '', $event)"
                        @keydown.enter.prevent.stop="
                          toggleSelection(chip.nodeId || '', $event)
                        "
                        @keydown.space.prevent.stop="
                          toggleSelection(chip.nodeId || '', $event)
                        "
                      >
                        <span class="chip-select-box" aria-hidden="true">
                          <span class="chip-select-check">✓</span>
                        </span>
                      </button>
                      <span
                        class="chip-label"
                        role="button"
                        tabindex="0"
                        :title="chip.label"
                        :aria-label="`${chip.label}，按回车编辑，Delete 删除`"
                        @click.stop="openEditor(chip.nodeId || '')"
                        @keydown.enter.self.prevent="openEditor(chip.nodeId || '')"
                        @keydown.space.self.prevent="openEditor(chip.nodeId || '')"
                        @keydown.delete.self.prevent="removeCondition(chip.nodeId || '')"
                        @keydown.backspace.self.prevent="removeCondition(chip.nodeId || '')"
                        @keydown.alt.up.self.prevent="moveCondition(chip.nodeId || '', -1)"
                        @keydown.alt.down.self.prevent="moveCondition(chip.nodeId || '', 1)"
                      >
                        {{ chip.label }}
                      </span>
                      <!-- 或/且 直接挂在 chip 上，点一下切换，不再进编辑浮层 -->
                      <div
                        v-if="isEnumCondition(conditionForToken(chip))"
                        class="chip-operator-toggle"
                        role="group"
                        aria-label="枚举值条件运算符"
                        @click.stop
                      >
                        <button
                          v-for="operator in ENUM_TOGGLE_OPERATORS"
                          :key="operator"
                          type="button"
                          :class="{ on: conditionForToken(chip)?.operator === operator }"
                          :aria-pressed="conditionForToken(chip)?.operator === operator"
                          :title="enumOperatorTitle(operator)"
                          @click.stop="handleEnumOperatorChange(conditionForToken(chip), operator)"
                        >
                          {{ enumOperatorText(operator) }}
                        </button>
                      </div>
                      <button
                        type="button"
                        class="chip-remove"
                        aria-label="删除条件"
                        title="删除条件"
                        @click.stop="removeCondition(chip.nodeId || '')"
                      >
                        ×
                      </button>
                    </div>
                  </template>

                  <div v-if="conditionForToken(chip)" class="condition-editor">
                    <div class="editor-head">
                      <span>编辑条件</span>
                      <span class="editor-field">{{ conditionForToken(chip)?.fieldName }}</span>
                    </div>
                    <div class="editor-body">
                      <!-- 枚举条件的 或/且：chip 上有快捷开关，这里也提供一份，进弹窗即可切换 -->
                      <div
                        v-if="isEnumCondition(conditionForToken(chip))"
                        class="editor-row"
                      >
                        <span class="editor-label">运算符</span>
                        <div
                          class="seg enum-operator-toggle"
                          role="group"
                          aria-label="枚举条件运算符"
                        >
                          <button
                            v-for="operator in ENUM_TOGGLE_OPERATORS"
                            :key="operator"
                            type="button"
                            :class="{ on: conditionForToken(chip)?.operator === operator }"
                            :aria-pressed="conditionForToken(chip)?.operator === operator"
                            :title="enumOperatorTitle(operator)"
                            @click.stop="handleEnumOperatorChange(conditionForToken(chip), operator)"
                          >
                            {{ enumOperatorText(operator) }}
                          </button>
                        </div>
                      </div>
                      <!-- 非枚举类型保留完整的运算符下拉 -->
                      <div v-else-if="showOperatorRow(conditionForToken(chip))" class="editor-row">
                        <span class="editor-label">运算符</span>
                        <el-select
                          :model-value="conditionForToken(chip)?.operator"
                          class="editor-control"
                          @update:model-value="handleOperatorChange(conditionForToken(chip), $event)"
                        >
                          <el-option
                            v-for="option in operatorOptions(conditionForToken(chip))"
                            :key="option.value"
                            :label="option.label"
                            :value="option.value"
                          />
                        </el-select>
                      </div>

                      <div
                        v-if="legacyEnumOperatorName(conditionForToken(chip))"
                        class="editor-hint editor-hint-warning"
                      >
                        当前为旧运算符：{{ legacyEnumOperatorName(conditionForToken(chip)) }}；点击上方 或/且 将改写
                      </div>

                      <div v-if="conditionForToken(chip)?.operator === 'EXISTS'" class="editor-hint">
                        该条件只判断标签是否存在，无需填写值。
                      </div>

                      <template
                        v-else-if="
                          conditionForToken(chip)?.tagType === 'ENUM' ||
                            conditionForToken(chip)?.tagType === 'STRING'
                        "
                      >
                        <div class="editor-row">
                          <span class="editor-label">标签值</span>
                          <el-select
                            v-if="isCollectionOperator(conditionForToken(chip)!.operator)"
                            :model-value="getCollectionValue(conditionForToken(chip)!)"
                            multiple
                            filterable
                            :allow-create="conditionForToken(chip)?.tagType === 'STRING'"
                            default-first-option
                            collapse-tags
                            collapse-tags-tooltip
                            class="editor-control"
                            placeholder="请选择标签值"
                            @update:model-value="setCollectionValue(conditionForToken(chip)!, $event)"
                          >
                            <el-option
                              v-for="option in optionsFor(conditionForToken(chip))"
                              :key="option.value"
                              :label="option.label"
                              :value="option.value"
                            />
                          </el-select>
                          <el-select
                            v-else-if="
                              conditionForToken(chip)?.tagType === 'ENUM' &&
                                optionsFor(conditionForToken(chip)).length
                            "
                            :model-value="getScalarValue(conditionForToken(chip)!)"
                            filterable
                            class="editor-control"
                            placeholder="请选择标签值"
                            @update:model-value="setScalarValue(conditionForToken(chip)!, $event)"
                          >
                            <el-option
                              v-for="option in optionsFor(conditionForToken(chip))"
                              :key="option.value"
                              :label="option.label"
                              :value="option.value"
                            />
                          </el-select>
                          <el-input
                            v-else
                            :model-value="String(getScalarValue(conditionForToken(chip)!) ?? '')"
                            class="editor-control"
                            :placeholder="
                              conditionForToken(chip)?.tagType === 'STRING'
                                ? '请输入文本值'
                                : '请输入标签值'
                            "
                            @update:model-value="setScalarValue(conditionForToken(chip)!, $event)"
                          />
                        </div>
                        <div
                          v-if="!legacyEnumOperatorName(conditionForToken(chip))"
                          class="editor-hint"
                        >
                          {{ conditionOperatorHint(conditionForToken(chip)?.operator) }}
                        </div>
                      </template>

                      <template
                        v-else-if="
                          conditionForToken(chip)?.tagType === 'NUMBER' ||
                            conditionForToken(chip)?.tagType === 'TIMESTAMP'
                        "
                      >
                        <div v-if="isRangeOperator(conditionForToken(chip)!.operator)" class="editor-row">
                          <span class="editor-label">区间</span>
                          <div class="range-editor">
                            <div class="range-line">
                              <el-input-number
                                :model-value="rangeMin(conditionForToken(chip))"
                                :controls="false"
                                placeholder="下限"
                                class="range-input"
                                @update:model-value="setRangeBoundary(conditionForToken(chip)!, 'min', $event)"
                              />
                              <span class="range-separator">至</span>
                              <el-input-number
                                :model-value="rangeMax(conditionForToken(chip))"
                                :controls="false"
                                placeholder="上限"
                                class="range-input"
                                @update:model-value="setRangeBoundary(conditionForToken(chip)!, 'max', $event)"
                              />
                              <span v-if="unitFor(conditionForToken(chip))" class="range-unit">
                                {{ unitFor(conditionForToken(chip)) }}
                              </span>
                            </div>
                            <div class="range-switches">
                              <el-switch
                                :model-value="rangeInclusive(conditionForToken(chip), 'minInclusive')"
                                active-text="包含下限"
                                inactive-text="不含下限"
                                @update:model-value="setRangeInclusive(conditionForToken(chip)!, 'minInclusive', $event)"
                              />
                              <el-switch
                                :model-value="rangeInclusive(conditionForToken(chip), 'maxInclusive')"
                                active-text="包含上限"
                                inactive-text="不含上限"
                                @update:model-value="setRangeInclusive(conditionForToken(chip)!, 'maxInclusive', $event)"
                              />
                            </div>
                          </div>
                        </div>
                        <div v-else class="editor-row">
                          <span class="editor-label">数值</span>
                          <el-input-number
                            :model-value="numberValue(conditionForToken(chip))"
                            class="editor-control"
                            controls-position="right"
                            placeholder="请输入数值"
                            @update:model-value="setNumberValue(conditionForToken(chip)!, $event)"
                          />
                          <span v-if="unitFor(conditionForToken(chip))" class="range-unit">
                            {{ unitFor(conditionForToken(chip)) }}
                          </span>
                        </div>
                      </template>

                      <template v-else-if="conditionForToken(chip)?.tagType === 'BOOLEAN'">
                        <div class="editor-row">
                          <span class="editor-label">标签值</span>
                          <el-radio-group
                            :model-value="booleanValue(conditionForToken(chip))"
                            @update:model-value="setBooleanValue(conditionForToken(chip)!, $event)"
                          >
                            <el-radio :value="true">是</el-radio>
                            <el-radio :value="false">否</el-radio>
                          </el-radio-group>
                        </div>
                      </template>

                      <template v-else>
                        <div class="editor-row">
                          <span class="editor-label">文本值</span>
                          <el-input
                            :model-value="String(getScalarValue(conditionForToken(chip)!) ?? '')"
                            class="editor-control"
                            placeholder="请输入文本值"
                            @update:model-value="setScalarValue(conditionForToken(chip)!, $event)"
                          />
                        </div>
                      </template>

                      <div
                        v-if="conditionError(conditionForToken(chip))"
                        class="editor-error"
                        role="alert"
                      >
                        {{ conditionError(conditionForToken(chip)) }}
                      </div>
                      <div v-else class="editor-hint">修改会实时写入条件，点击「应用」后生效。</div>
                    </div>
                    <div class="editor-foot">
                      <el-button size="small" type="primary" @click="closeEditor">完成</el-button>
                    </div>
                  </div>
                </el-popover>
              </template>
            </div>

            <div v-if="hiddenChipCount(group.id) > 0" class="chip-more">
              <el-button link type="primary" @click="toggleGroupExpand(group.id)">
                显示剩余 {{ hiddenChipCount(group.id) }} 个
              </el-button>
            </div>
            <div v-else-if="expandedGroups.has(group.id)" class="chip-more">
              <el-button link type="primary" @click="toggleGroupExpand(group.id)">
                收起多余条件
              </el-button>
            </div>

            <div class="group-foot">
              <span v-if="groupErrors(group.id).length" class="group-error-text">
                {{ groupErrors(group.id)[0] }}
              </span>
              <span v-else class="group-tip">
                括号由嵌套条件生成，最多 {{ TAG_EXPRESSION_MAX_DEPTH }} 层
              </span>
            </div>
          </section>
        </template>

        <div class="add-group-row">
          <el-button
            class="add-group-button"
            plain
            type="primary"
            :disabled="ast.groups.length >= TAG_EXPRESSION_MAX_GROUPS"
            @click="handleAddGroup"
          >
            + 添加条件组
          </el-button>
          <span class="add-group-tip">
            {{ ast.groups.length }} / {{ TAG_EXPRESSION_MAX_GROUPS }} 组
          </span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import TagTreePanel from './TagTreePanel.vue'
import {
  createEmptyExpression,
  TAG_EXPRESSION_MAX_DEPTH,
  TAG_EXPRESSION_MAX_GROUPS,
  TAG_EXPRESSION_CHIP_COLLAPSE_THRESHOLD,
  useTagExpression,
  type TagMetaMap,
  type TagTreePickPayload,
  type TagTreeUnpickPayload
} from './useTagExpression'
import { ENUM_TOGGLE_OPERATORS } from '../utils/tag-expression'
import type {
  ChipToken,
  TagConditionNode,
  TagFilterExpressionV1,
  TagFilterOperator,
  TagFilterNode,
  TagGroupNode
} from '../utils/tag-expression'

defineOptions({ name: 'TagConditionChips' })

const props = withDefaults(
  defineProps<{
    tagMeta?: TagMetaMap
    disabled?: boolean
  }>(),
  {
    tagMeta: () => ({}),
    disabled: false
  }
)

const model = defineModel<TagFilterExpressionV1>({ required: true })
const expr = useTagExpression(model)
const {
  ast,
  selectedIds,
  activeGroupId,
  activePairId,
  bracketMenuPairId,
  editorConditionId,
  conditionCount,
  groupCount,
  validation,
  groupErrors,
  treeSelection,
  reset,
  setActiveGroup,
  openEditor,
  closeEditor,
  toggleSelection,
  clearSelection,
  isSelected,
  setGroupOp,
  setTopRelation,
  addGroup,
  copyGroup,
  deleteGroup,
  removeCondition,
  moveCondition,
  addConditionFromTree,
  unpickFromTree,
  operatorOptions,
  isCollectionOperator,
  isRangeOperator,
  getScalarValue,
  getCollectionValue,
  setScalarValue,
  setCollectionValue,
  getRangeValue,
  setRangeBoundary,
  setRangeInclusive,
  changeOperator,
  addBracket,
  unwrapGroup,
  deleteNestedGroup,
  fixMixed
} = expr

const expandedGroups = ref<Set<string>>(new Set())
const lastApplyError = ref('')

watch(
  model,
  (value) => {
    if (!value) return
    if (value !== expr.ast.value) {
      reset(value)
      return
    }
    // 父级直接替换 model（新 AST）时，expr.ast 已经同步成同一个对象，上面的分支不会命中；
    // 这里仍要把失效的 activeGroupId 收敛到第一个顶层组，保证组卡高亮与左树作用域一致。
    if (!expr.locateGroup(activeGroupId.value)) {
      setActiveGroup(value.groups[0]?.id || '')
    }
  },
  { deep: false }
)

const isGroup = (node: TagFilterNode | null | undefined): node is TagGroupNode =>
  !!node && node.type === 'group'

const relationText = (relation?: 'AND' | 'OR') => (relation === 'AND' ? '且' : '或')

const conditionMap = computed(() => {
  const map = new Map<string, TagConditionNode>()
  expr.allConditions.value.forEach((condition) => map.set(condition.id, condition))
  return map
})

const conditionForToken = (token: ChipToken): TagConditionNode | undefined =>
  token.nodeId ? conditionMap.value.get(token.nodeId) : undefined

const groupConditionCount = (group: TagGroupNode): number =>
  group.children.reduce(
    (count, child) => count + (isGroup(child) ? groupConditionCount(child) : 1),
    0
  )

const chipsForGroup = (groupId: string) => expr.chipsByTopGroup.value.get(groupId) || []

const hasPairedParens = (groupId: string) =>
  chipsForGroup(groupId).some(
    (token) => token.kind === 'paren-open' || token.kind === 'paren-close'
  )

const visibleChips = (groupId: string) => {
  const chips = chipsForGroup(groupId)
  if (
    chips.length <= TAG_EXPRESSION_CHIP_COLLAPSE_THRESHOLD ||
    expandedGroups.value.has(groupId) ||
    hasPairedParens(groupId)
  ) {
    return chips
  }
  return chips.slice(0, TAG_EXPRESSION_CHIP_COLLAPSE_THRESHOLD)
}

const hiddenChipCount = (groupId: string) => {
  const chips = chipsForGroup(groupId)
  if (chips.length <= TAG_EXPRESSION_CHIP_COLLAPSE_THRESHOLD || hasPairedParens(groupId)) return 0
  if (expandedGroups.value.has(groupId)) return 0
  return chips.length - TAG_EXPRESSION_CHIP_COLLAPSE_THRESHOLD
}

const toggleGroupExpand = (groupId: string) => {
  const next = new Set(expandedGroups.value)
  if (next.has(groupId)) next.delete(groupId)
  else next.add(groupId)
  expandedGroups.value = next
}

const parenAria = (chip: ChipToken) => {
  const side = chip.kind === 'paren-open' ? '左' : '右'
  const pairNumber = chip.pairId ? expr.pairNumbers.value.get(chip.pairId) || 1 : 1
  return `${side}括号，第 ${chip.depth || 1} 层，与第 ${pairNumber} 对括号配对`
}

const handleParenClick = (chip: ChipToken) => {
  if (!chip.pairId) return
  if (activePairId.value !== chip.pairId) {
    activePairId.value = chip.pairId
    bracketMenuPairId.value = ''
    return
  }
  bracketMenuPairId.value = bracketMenuPairId.value === chip.pairId ? '' : chip.pairId
}

const handleTopRelationToggle = (group: TagGroupNode) => {
  const next = group.relationToPrevious === 'AND' ? 'OR' : 'AND'
  setTopRelation(group.id, next)
  ElMessage.success(`组间关系已改为「${relationText(next)}」`)
}

const handleAddBracket = () => {
  const message = addBracket()
  if (message) ElMessage.warning(message)
}

const handleFixMixed = () => {
  const message = fixMixed()
  if (message) ElMessage.warning(message)
  else ElMessage.success('已按原关系重新加括号')
}

const handleUnwrap = (chip: ChipToken) => {
  if (!chip.groupId) return
  const message = unwrapGroup(chip.groupId)
  if (message) ElMessage.warning(message)
  else ElMessage.success('已解开括号，子节点已提升到父组')
}

const handleDeleteNested = (chip: ChipToken) => {
  if (!chip.groupId) return
  const message = deleteNestedGroup(chip.groupId)
  if (message) ElMessage.warning(message)
  else ElMessage.success('已删除子组')
}

const handleCopyGroup = (groupId: string) => {
  const message = copyGroup(groupId)
  if (message) ElMessage.warning(message)
  else ElMessage.success('已复制条件组')
}

const handleDeleteGroup = (groupId: string) => {
  const message = deleteGroup(groupId)
  if (message) ElMessage.warning(message)
  else ElMessage.success('已删除条件组')
}

const handleAddGroup = () => {
  const message = addGroup()
  if (message) ElMessage.warning(message)
}

const handleTreePick = (payload: TagTreePickPayload) => {
  const result = addConditionFromTree(payload)
  if (result.duplicate) {
    ElMessage.info('该条件已存在于当前条件组')
    return
  }
  if (result.blocked) ElMessage.warning(expr.lastMessage.value)
}

const handleTreeUnpick = (payload: TagTreeUnpickPayload) => {
  const changed = unpickFromTree(payload)
  if (changed) ElMessage.success('已移除该值对应的条件')
}

const optionsFor = (condition?: TagConditionNode) => {
  if (!condition) return []
  const meta =
    props.tagMeta[condition.tagPath] ||
    props.tagMeta[condition.field] ||
    ({} as { options?: Array<{ label: string; value: string }> })
  const options = new Map<string, { label: string; value: string }>()
  ;(meta.options || []).forEach((option) => options.set(String(option.value), option))
  // 历史值/自定义值不在已发布选项里时也要回显，避免编辑时看不到当前值。
  const currentValues = [
    ...getCollectionValue(condition),
    ...(typeof condition.value === 'string' || typeof condition.value === 'number'
      ? [condition.value]
      : [])
  ]
  currentValues.forEach((value) => {
    const key = String(value)
    if (!options.has(key)) options.set(key, { label: key, value: key })
  })
  return [...options.values()]
}

const unitFor = (condition?: TagConditionNode) => {
  if (!condition) return ''
  return (
    props.tagMeta[condition.tagPath]?.valueUnit ||
    props.tagMeta[condition.field]?.valueUnit ||
    condition.valueUnit ||
    ''
  )
}

const operatorHintText: Partial<Record<TagFilterOperator, string>> = {
  EQ: '等于所选值',
  NE: '不等于所选值（明确显示为 ≠ / 不等于）',
  IN: '或：命中所选值中的任意一个',
  NOT_IN: '不属于所选值中的任意一个',
  IN_ALL: '且：同时包含所选的每一个值',
  EXISTS: '只判断标签是否存在'
}

const conditionOperatorHint = (operator?: TagFilterOperator) =>
  (operator && operatorHintText[operator]) || ''

const ENUM_OPERATOR_TEXT: Partial<Record<TagFilterOperator, string>> = {
  IN: '或',
  IN_ALL: '且'
}

const ENUM_OPERATOR_TITLE: Partial<Record<TagFilterOperator, string>> = {
  IN: '或：命中所选值中的任意一个',
  IN_ALL: '且：同时包含所选的每一个值'
}

/** 旧任务回填的 ENUM 运算符（不在 或/且 两态里）；仅用于提示，不参与两态开关的高亮。 */
const LEGACY_ENUM_OPERATOR_NAME: Partial<Record<TagFilterOperator, string>> = {
  EQ: '等于',
  NE: '不等于',
  NOT_IN: '不属于',
  EXISTS: '存在'
}

const isEnumCondition = (condition?: TagConditionNode) => condition?.tagType === 'ENUM'

/** 枚举的运算符已挪到 chip 上；浮层里的运算符下拉只给非枚举类型。 */
const showOperatorRow = (condition?: TagConditionNode) => !isEnumCondition(condition)

const enumOperatorText = (operator: TagFilterOperator) => ENUM_OPERATOR_TEXT[operator] || ''

const enumOperatorTitle = (operator: TagFilterOperator) => ENUM_OPERATOR_TITLE[operator] || ''

/**
 * 只有 ENUM 的旧运算符（EQ / NE / NOT_IN / EXISTS）才提示；IN / IN_ALL 已是两态开关本身。
 * 提示存在时开关不高亮，避免把旧语义误显示成「或」或「且」。
 */
const legacyEnumOperatorName = (condition?: TagConditionNode) => {
  if (!isEnumCondition(condition) || !condition) return ''
  if (condition.operator === 'IN' || condition.operator === 'IN_ALL') return ''
  return LEGACY_ENUM_OPERATOR_NAME[condition.operator] || condition.operator
}

/**
 * 点击 或/且 才改写旧运算符；打开浮层、切换标签值都不会自动把旧运算符改成 IN。
 */
const handleEnumOperatorChange = (
  condition: TagConditionNode | undefined,
  operator: TagFilterOperator
) => {
  if (!condition || condition.operator === operator) return
  changeOperator(condition, operator)
}

const groupContainsId = (group: TagGroupNode, groupId: string): boolean =>
  group.id === groupId ||
  group.children.some((child) => isGroup(child) && groupContainsId(child, groupId))

const conditionError = (condition?: TagConditionNode) => {
  if (!condition) return ''
  const location = expr.locateCondition(condition.id)
  if (!location) return ''
  const topGroup = ast.value.groups.find((group) => groupContainsId(group, location.group.id))
  if (!topGroup) return ''
  return (
    groupErrors(topGroup.id).find(
      (message) =>
        message.includes(condition.id) ||
        (!!condition.fieldName && message.includes(condition.fieldName)) ||
        (!!condition.field && message.includes(condition.field))
    ) || ''
  )
}

const rangeMin = (condition?: TagConditionNode) =>
  condition ? getRangeValue(condition).min : undefined
const rangeMax = (condition?: TagConditionNode) =>
  condition ? getRangeValue(condition).max : undefined
const rangeInclusive = (
  condition: TagConditionNode | undefined,
  key: 'minInclusive' | 'maxInclusive'
) => (condition ? getRangeValue(condition)[key] !== false : true)

const numberValue = (condition?: TagConditionNode) =>
  condition && typeof condition.value === 'number' ? condition.value : undefined

const setNumberValue = (condition: TagConditionNode, value: number | undefined) => {
  setScalarValue(condition, value)
}

const booleanValue = (condition?: TagConditionNode) =>
  condition && typeof condition.value === 'boolean' ? condition.value : false

const setBooleanValue = (condition: TagConditionNode, value: string | number | boolean) => {
  condition.value = value === true || value === 'true'
  expr.markDirty()
}

const handleOperatorChange = (
  condition: TagConditionNode | undefined,
  operator: TagFilterOperator
) => {
  if (!condition) return
  changeOperator(condition, operator)
}

const handleDocumentPointerDown = (event: MouseEvent) => {
  const target = event.target as HTMLElement | null
  if (!target || target.closest('.el-popper')) return
  if (!target.closest('.condition-chip')) closeEditor()
  if (!target.closest('.paren-chip')) bracketMenuPairId.value = ''
}

onMounted(() => document.addEventListener('mousedown', handleDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('mousedown', handleDocumentPointerDown))

const resetPanel = (next?: TagFilterExpressionV1) => {
  reset(next || createEmptyExpression())
  lastApplyError.value = ''
  expandedGroups.value = new Set()
}

const clearPanel = () => {
  expr.clear()
  lastApplyError.value = ''
  expandedGroups.value = new Set()
}

const buildApplyPayload = () => {
  const result = expr.buildApplyPayload()
  lastApplyError.value = result.ok ? '' : result.reason
  return result
}

defineExpose({
  buildApplyPayload,
  clear: clearPanel,
  reset: resetPanel,
  hasContent: expr.hasContent,
  dirty: expr.dirty,
  fixMixed: handleFixMixed
})
</script>

<style scoped>
.tag-expression-layout {
  display: flex;
  gap: var(--app-space-12);
  height: clamp(360px, calc(100dvh - 330px), 640px);
  min-height: 0;
}

.tag-tree-column {
  flex: none;
  width: 320px;
  min-width: 0;
  min-height: 0;
}

.tag-tree-column :deep(.tag-tree-panel) {
  height: 100%;
}

.tag-expression-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
}

.expression-head {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
  padding: var(--app-space-8) var(--app-space-12);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.expression-title {
  display: inline-flex;
  align-items: baseline;
  gap: var(--app-space-8);
}

.expression-title strong {
  color: var(--app-color-text);
}

.expression-meta {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.expression-tools {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-8);
}

.selection-tip {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}

.expression-alerts {
  flex: none;
  padding: 0 var(--app-space-12);
}

.expression-alert {
  margin-top: var(--app-space-8);
}

.alert-action {
  margin-left: var(--app-space-8);
}

.group-scroll {
  flex: 1;
  min-height: 0;
  padding: var(--app-space-8) var(--app-space-12) var(--app-space-12);
  overflow-y: auto;
}

.group-join {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-6) 0;
}

.join-line {
  flex: 1;
  height: 1px;
  background: var(--app-color-border-secondary);
}

.tag-group-card {
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  transition:
    border-color var(--app-motion-fast) ease,
    background-color var(--app-motion-fast) ease;
}

.tag-group-card.is-active {
  border-color: var(--app-color-primary-border);
}

.tag-group-card.has-error {
  background: var(--app-color-error-bg);
  border-color: var(--app-color-error-border);
}

.group-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-8);
}

.group-title {
  color: var(--app-color-text);
  font-weight: var(--app-font-weight-strong);
}

.group-meta {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.active-badge {
  padding: 0 var(--app-space-6);
  color: var(--app-color-primary);
  font-size: var(--app-font-size-sm);
  background: var(--app-color-primary-bg);
  border-radius: var(--app-radius);
}

.group-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-6);
  margin-left: auto;
}

.seg-label {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.seg {
  display: inline-flex;
  overflow: hidden;
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
}

.seg button {
  min-width: 30px;
  padding: var(--app-space-2) var(--app-space-8);
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: 0;
}

.seg button + button {
  border-left: 1px solid var(--app-color-border);
}

/* 只剩一个选项的分段控件（组内固定「且」）：不可点，按只读态呈现 */
.seg.is-single button {
  cursor: default;
  color: var(--app-color-text-secondary);
}

/* 编辑条件弹窗里的 或/且 分段 */
.enum-operator-toggle {
  flex: none;
}

.enum-operator-toggle button {
  min-width: 44px;
}

.seg button.on {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

/* chip 内联的 或/且 切换：贴着条件文字，点击即改，不打开浮层 */
.chip-operator-toggle {
  display: inline-flex;
  flex: none;
  overflow: hidden;
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
}

.chip-operator-toggle button {
  min-width: 28px;
  padding: 0 var(--app-space-6);
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  line-height: 20px;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.chip-operator-toggle button + button {
  border-left: 1px solid var(--app-color-border);
}

.chip-operator-toggle button.on {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.chip-operator-toggle button:hover:not(.on) {
  color: var(--app-color-primary);
}

.seg button:focus-visible,
.relation-chip:focus-visible,
.paren-chip:focus-visible,
.condition-chip:focus-visible,
.chip-label:focus-visible,
.chip-select:focus-visible,
.chip-remove:focus-visible,
.chip-operator-toggle button:focus-visible {
  outline: 2px solid var(--app-color-primary);
  outline-offset: 1px;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-6);
  min-height: 40px;
  padding: var(--app-space-6) 0;
}

.empty-group {
  width: 100%;
  padding: var(--app-space-16);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
  text-align: center;
  border: 1px dashed var(--app-color-border);
  border-radius: var(--app-radius);
}

.condition-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-2);
  min-height: 28px;
  max-width: 100%;
  padding: 0 var(--app-space-4) 0 0;
  cursor: pointer;
  background: var(--app-color-fill-quaternary);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  transition:
    border-color var(--app-motion-fast) ease,
    background-color var(--app-motion-fast) ease;
}

.condition-chip:hover {
  border-color: var(--app-color-primary-border);
}

.condition-chip.is-selected {
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
}

.condition-chip.has-error {
  border-color: var(--app-color-error-border);
}

.chip-select,
.chip-remove {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 24px;
  padding: 0;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);
}

.chip-select {
  --chip-select-box-radius: 3px;

  position: relative;
  width: 24px;
  min-width: 24px;
  height: 28px;
  color: var(--app-color-text-tertiary);
  line-height: 1;
  background: transparent;
  border-color: transparent;
  border-right: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius) 0 0 var(--app-radius);
  transition:
    color var(--app-motion-fast) ease,
    background-color var(--app-motion-fast) ease,
    border-color var(--app-motion-fast) ease;
}

.chip-select-box {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 14px;
  height: 14px;
  overflow: hidden;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--chip-select-box-radius);
  transition:
    border-color var(--app-motion-fast) ease,
    background-color var(--app-motion-fast) ease;
}

.chip-select-check {
  color: var(--app-color-white);
  font-size: var(--app-font-size-sm);
  font-weight: var(--app-font-weight-strong);
  line-height: 1;
  opacity: 0;
  transform: scale(0.6);
  transition:
    opacity var(--app-motion-fast) ease,
    transform var(--app-motion-fast) ease;
}

.condition-chip:hover .chip-select,
.chip-select:hover {
  color: var(--app-color-primary);
  background: var(--app-color-fill-quaternary);
  border-color: var(--app-color-primary-border);
  border-right-color: var(--app-color-primary-border);
}

.condition-chip:hover .chip-select-box {
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
}

.condition-chip.is-selected .chip-select,
.chip-select[aria-checked='true'] {
  color: var(--app-color-primary-active);
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
  border-right-color: var(--app-color-primary);
}

.condition-chip.is-selected .chip-select-box,
.chip-select[aria-checked='true'] .chip-select-box {
  background: var(--app-color-primary);
  border-color: var(--app-color-primary);
}

.condition-chip.is-selected .chip-select-check,
.chip-select[aria-checked='true'] .chip-select-check {
  opacity: 1;
  transform: scale(1);
}

.chip-select:focus-visible {
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
  outline: 2px solid var(--app-color-primary);
  outline-offset: 1px;
}

.chip-remove:hover {
  color: var(--app-color-error);
  background: var(--app-color-error-bg);
}

.chip-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  cursor: pointer;
  color: var(--app-color-text);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-body);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paren-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 28px;
  padding: 0 var(--app-space-2);
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-lg);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);
}

.paren-chip:hover,
.paren-chip.is-pair-active {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.relation-chip {
  min-height: 24px;
  padding: 0 var(--app-space-8);
  font-size: var(--app-font-size-sm);
  cursor: pointer;
  border: 1px solid transparent;
  border-radius: var(--app-radius);
}

/* 组内关系固定为「且」，只读展示，不表现得像可点 */
.relation-chip.is-static {
  cursor: default;
  user-select: none;
}

/* 组内「或」的占位节点：只用于截断 v-else 链，不占位、不参与布局 */
.relation-chip-hidden {
  display: none;
}

.relation-chip.is-and {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary-border);
}

.relation-chip.is-or {
  color: var(--app-color-warning);
  background: var(--app-color-warning-bg);
  border-color: var(--app-color-warning-border);
}

.chip-more {
  padding-left: var(--app-space-4);
}

.group-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-8);
  padding-top: var(--app-space-4);
}

.group-tip {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.group-error-text {
  color: var(--app-color-error);
  font-size: var(--app-font-size-sm);
}

.add-group-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding-top: var(--app-space-12);
}

.add-group-button {
  flex: 1;
  border-style: dashed;
}

.add-group-tip {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.bracket-menu {
  padding: var(--app-space-4);
}

.bracket-menu-title {
  padding: var(--app-space-4) var(--app-space-8);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.bracket-menu-item {
  display: block;
  width: 100%;
  padding: var(--app-space-8);
  color: var(--app-color-text);
  font-size: var(--app-font-size-description);
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);
}

.bracket-menu-item:hover {
  background: var(--app-color-fill-quaternary);
}

.bracket-menu-item.is-danger {
  color: var(--app-color-error);
}

.condition-editor {
  min-width: 0;
}

.editor-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--app-space-8);
  padding-bottom: var(--app-space-8);
  color: var(--app-color-text);
  font-weight: var(--app-font-weight-strong);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.editor-field {
  overflow: hidden;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  font-weight: normal;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-body {
  padding-top: var(--app-space-8);
}

.editor-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  margin-bottom: var(--app-space-8);
}

.editor-label {
  flex: none;
  width: 52px;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
}

.editor-control {
  flex: 1;
  min-width: 0;
}

.editor-hint {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height-description);
}

.editor-hint-warning {
  margin: calc(-1 * var(--app-space-2)) 0 var(--app-space-8);
  color: var(--app-color-warning);
}

.editor-error {
  color: var(--app-color-error);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height-description);
}

.range-editor {
  flex: 1;
  min-width: 0;
}

.range-line {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
}

.range-input {
  flex: 1;
  min-width: 0;
}

.range-separator {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.range-unit {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  white-space: nowrap;
}

.range-switches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  margin-top: var(--app-space-8);
}

.editor-foot {
  display: flex;
  justify-content: flex-end;
  padding-top: var(--app-space-8);
}

@media (width <= 960px) {
  .tag-expression-layout {
    flex-direction: column;
    height: auto;
  }

  .tag-tree-column {
    width: 100%;
    height: 260px;
  }

  .tag-expression-main {
    height: 460px;
  }
}

@media (height <= 800px) {
  .tag-expression-layout {
    height: clamp(320px, calc(100dvh - 300px), 560px);
  }
}
</style>
