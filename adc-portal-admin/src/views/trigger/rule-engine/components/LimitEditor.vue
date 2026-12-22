<template>
  <div class="limit-editor">
    <div v-for="(limit, index) in modelValue" :key="limit.id || index" class="limit-row">
      <div class="limit-conditions">
        <el-checkbox
          :model-value="hasCondition(limit, 'count')"
          :disabled="disabled"
          @change="toggleCondition(limit, 'count', Boolean($event))"
        >次数</el-checkbox
        >
        <el-input-number
          v-if="hasCondition(limit, 'count')"
          :model-value="conditionValue(limit, 'count')"
          :min="1"
          :disabled="disabled"
          controls-position="right"
          @update:model-value="setConditionValue(limit, 'count', Number($event))"
        />
        <span v-if="hasCondition(limit, 'count')" class="unit">次</span>
        <el-radio-group
          v-if="limit.conditions.length > 1"
          v-model="limit.logic"
          size="small"
          :disabled="disabled"
        >
          <el-radio-button value="and">且</el-radio-button>
          <el-radio-button value="or">或</el-radio-button>
        </el-radio-group>
        <el-checkbox
          :model-value="hasCondition(limit, 'size')"
          :disabled="disabled"
          @change="toggleCondition(limit, 'size', Boolean($event))"
        >大小</el-checkbox
        >
        <el-input-number
          v-if="hasCondition(limit, 'size')"
          :model-value="conditionValue(limit, 'size')"
          :min="1"
          :disabled="disabled"
          controls-position="right"
          @update:model-value="setConditionValue(limit, 'size', Number($event))"
        />
        <span v-if="hasCondition(limit, 'size')" class="unit">GB</span>
        <el-button
          text
          type="danger"
          aria-label="删除上传限制"
          :disabled="disabled"
          @click="remove(index)"
        >
          <Icon icon="ep:delete" />
        </el-button>
      </div>
      <div class="limit-meta">
        <span>统计周期</span>
        <el-radio-group v-model="limit.period" size="small" :disabled="disabled">
          <el-radio-button value="day">天</el-radio-button>
          <el-radio-button value="week">周</el-radio-button>
          <el-radio-button value="month">月</el-radio-button>
        </el-radio-group>
        <span>超限处理</span>
        <el-select v-model="limit.onExceed" class="limit-exceed" :disabled="disabled">
          <el-option label="拒绝回传" value="reject" />
          <el-option label="降级为必要文件" value="degrade" />
        </el-select>
      </div>
    </div>
    <div v-if="!modelValue.length" class="empty-limit">未设置限制，将按默认策略回传</div>
    <el-button plain size="small" :disabled="disabled" @click="add">添加限制</el-button>
  </div>
</template>

<script setup lang="ts">
import type { UploadRuleConditionVO, UploadRuleLimitVO } from '@/api/trigger/ruleEngine'

const props = withDefaults(defineProps<{ modelValue: UploadRuleLimitVO[]; disabled?: boolean }>(), {
  disabled: false
})
const emit = defineEmits<{ 'update:modelValue': [value: UploadRuleLimitVO[]] }>()

const hasCondition = (limit: UploadRuleLimitVO, type: UploadRuleConditionVO['type']) =>
  limit.conditions.some((item) => item.type === type)
const conditionValue = (limit: UploadRuleLimitVO, type: UploadRuleConditionVO['type']) =>
  limit.conditions.find((item) => item.type === type)?.value || 1
const change = () => emit('update:modelValue', [...props.modelValue])
const setConditionValue = (
  limit: UploadRuleLimitVO,
  type: UploadRuleConditionVO['type'],
  value: number
) => {
  const condition = limit.conditions.find((item) => item.type === type)
  if (condition) condition.value = Math.max(1, value || 1)
  change()
}
const toggleCondition = (
  limit: UploadRuleLimitVO,
  type: UploadRuleConditionVO['type'],
  checked: boolean
) => {
  if (checked && !hasCondition(limit, type)) {
    limit.conditions.push({
      type,
      value: type === 'count' ? 100 : 1,
      unit: type === 'count' ? '次' : 'GB'
    })
  } else if (!checked && limit.conditions.length > 1) {
    limit.conditions = limit.conditions.filter((item) => item.type !== type)
  }
  change()
}
const add = () =>
  emit('update:modelValue', [
    ...props.modelValue,
    {
      id: `limit-${Date.now()}`,
      logic: 'and',
      conditions: [{ type: 'count', value: 100, unit: '次' }],
      period: 'day',
      onExceed: 'reject'
    }
  ])
const remove = (index: number) =>
  emit(
    'update:modelValue',
    props.modelValue.filter((_, itemIndex) => itemIndex !== index)
  )
</script>
