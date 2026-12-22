<template>
  <div class="cr">
    <el-select
      :model-value="condition.field"
      placeholder="标签/维度"
      class="cr__field"
      filterable
      @update:model-value="handleFieldChange"
    >
      <el-option
        v-for="f in TAG_FIELDS"
        :key="f.field"
        :label="f.label"
        :value="f.field"
      >
        <span class="cr__field-label">{{ f.label }}</span>
        <span class="cr__field-code">{{ f.field }}</span>
      </el-option>
    </el-select>

    <el-select
      :model-value="condition.operator"
      class="cr__op"
      @update:model-value="handleOperatorChange"
    >
      <el-option
        v-for="op in availableOperators"
        :key="op.value"
        :label="op.label"
        :value="op.value"
      >
        <span class="cr__op-symbol">{{ op.symbol }}</span>
        <span class="cr__op-label">{{ op.label }}</span>
      </el-option>
    </el-select>

    <template v-if="currentOp?.needsValue !== false">
      <el-select
        v-if="currentField?.valueType === 'ENUM' && isMultiValue"
        :model-value="Array.isArray(condition.value) ? condition.value : []"
        multiple
        collapse-tags
        collapse-tags-tooltip
        filterable
        placeholder="选择值"
        class="cr__value"
        @update:model-value="(v: string[]) => updateValue(v)"
      >
        <el-option
          v-for="opt in currentField?.options"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>

      <el-select
        v-else-if="currentField?.valueType === 'ENUM'"
        :model-value="condition.value"
        placeholder="选择值"
        class="cr__value"
        filterable
        clearable
        @update:model-value="(v: string) => updateValue(v)"
      >
        <el-option
          v-for="opt in currentField?.options"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>

      <el-select
        v-else-if="currentField?.valueType === 'BOOLEAN'"
        :model-value="condition.value === null ? '' : String(condition.value)"
        placeholder="选择"
        class="cr__value"
        @update:model-value="(v: string) => updateValue(v === '' ? null : v === 'true')"
      >
        <el-option label="是 true" value="true" />
        <el-option label="否 false" value="false" />
      </el-select>

      <el-input-number
        v-else-if="currentField?.valueType === 'NUMBER'"
        :model-value="typeof condition.value === 'number' ? condition.value : null"
        :controls="false"
        :placeholder="currentField.unit ? `数值(${currentField.unit})` : '数值'"
        class="cr__value cr__value--number"
        @update:model-value="(v: number | null) => updateValue(v)"
      />

      <el-input
        v-else
        :model-value="condition.value as string"
        placeholder="输入值"
        class="cr__value"
        clearable
        @update:model-value="(v: string) => updateValue(v || '')"
      />
    </template>

    <div class="cr__actions" v-if="!readonly">
      <el-tooltip content="移除条件" placement="top">
        <el-button :icon="Close" circle size="small" text class="cr__action-btn cr__action-btn--remove" @click="$emit('remove')" />
      </el-tooltip>
      <template v-if="showAddButtons">
        <el-tooltip content="添加条件" placement="top">
          <el-button :icon="Plus" circle size="small" text class="cr__action-btn cr__action-btn--add" @click="$emit('addCondition')" />
        </el-tooltip>
        <el-tooltip content="添加条件组" placement="top">
          <el-button :icon="DocumentAdd" circle size="small" text class="cr__action-btn cr__action-btn--add" :disabled="disableAddGroup" @click="$emit('addGroup')" />
        </el-tooltip>
      </template>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { Close, Plus, DocumentAdd } from '@element-plus/icons-vue'
import type { TagCondition } from '@/types/data/retrieve'
import { TAG_FIELDS, getFieldByCode, getOperatorsForType } from '../config/tag-fields'

defineOptions({ name: 'ConditionRow' })

const props = defineProps<{
  condition: TagCondition
  readonly?: boolean
  showAddButtons?: boolean
  disableAddGroup?: boolean
}>()

const emit = defineEmits<{
  'update:condition': [cond: TagCondition]
  remove: []
  addCondition: []
  addGroup: []
}>()

const currentField = computed(() => {
  if (!props.condition.field) return null
  return getFieldByCode(props.condition.field) || null
})

const availableOperators = computed(() => {
  const vt = currentField.value?.valueType || 'STRING'
  return getOperatorsForType(vt)
})

const currentOp = computed(() => {
  return availableOperators.value.find((op) => op.value === props.condition.operator) || null
})

const isMultiValue = computed(() => {
  return ['IN', 'NOT_IN'].includes(props.condition.operator)
})

function updateValue(val: string | number | boolean | string[] | null) {
  emit('update:condition', { ...props.condition, value: val })
}

function handleFieldChange(fieldCode: string) {
  const field = getFieldByCode(fieldCode)
  const defaultOp = field ? getOperatorsForType(field.valueType)[0]?.value || 'EQ' : 'EQ'
  emit('update:condition', {
    field: fieldCode,
    operator: defaultOp,
    value: field?.valueType === 'BOOLEAN' ? true : null,
    valueType: field?.valueType || 'STRING'
  })
}

function handleOperatorChange(op: string) {
  const opMeta = TAG_OPERATORS_LOCAL.find((o) => o.value === op)
  const newValue = opMeta?.needsValue === false ? null : (currentOp.value?.needsValue === false ? null : props.condition.value)
  emit('update:condition', { ...props.condition, operator: op as TagCondition['operator'], value: newValue })
}

const TAG_OPERATORS_LOCAL = [
  { value: 'EQ', needsValue: true }, { value: 'NE', needsValue: true },
  { value: 'GT', needsValue: true }, { value: 'LT', needsValue: true },
  { value: 'GTE', needsValue: true }, { value: 'LTE', needsValue: true },
  { value: 'IN', needsValue: true }, { value: 'NOT_IN', needsValue: true },
  { value: 'LIKE', needsValue: true },
  { value: 'IS_NULL', needsValue: false }, { value: 'IS_NOT_NULL', needsValue: false }
]
</script>

<style scoped lang="scss">
.cr {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  width: 100%;

  &__field {
    flex: 1 1 200px;
    min-width: 160px;
    max-width: 280px;
  }

  &__op {
    flex: 0 0 110px;
    width: 110px;
    min-width: 110px;
  }

  &__value {
    flex: 1 1 160px;
    min-width: 120px;

    :deep(.el-input__inner),
    :deep(.el-input-number .el-input__inner) {
      text-align: left;
    }

    &--number {
      :deep(.el-input__wrapper) {
        padding-left: var(--app-space-12);
      }
    }
  }

  &__field-label {
    font-size: var(--app-font-size-description);
    color: var(--app-color-text);
  }

  &__field-code {
    float: right;
    font-size: var(--app-font-size-sm);
    color: var(--app-color-primary);
    font-family: var(--app-font-mono);
  }

  &__op-symbol {
    display: inline-block;
    width: 22px;
    font-size: var(--app-font-size-card);
    font-weight: 700;
    color: var(--app-color-primary);
    text-align: center;
  }

  &__op-label {
    font-size: var(--app-font-size-description);
    color: var(--app-color-text);
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: var(--app-space-2);
    flex-shrink: 0;
  }

  &__action-btn {
    padding: var(--app-space-4);
    color: var(--app-color-primary);
    transition: color 0.2s ease;

    &--remove:hover {
      color: var(--app-color-error);
    }

    &--add {
      color: var(--app-color-primary);

      &:hover {
        color: var(--app-color-primary);
      }
    }
  }
}
</style>
