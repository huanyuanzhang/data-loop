<template>
  <!-- Step 2：基本信息（结构与设计稿 1442-1480 行一致） -->
  <div>
    <div class="ds-form-grid">
      <!-- 数据集名称 -->
      <div class="ds-form-item">
        <label>
          <span class="ds-req">*</span>数据集名称
        </label>
        <input
          ref="nameInputRef"
          class="ds-input"
          :class="{ 'is-error': basicError?.field === 'datasetName' }"
          :value="form.datasetName"
          placeholder="如：cutin_rainy_mining_0821"
          maxlength="64"
          @input="onNameInput"
        />
        <div v-if="basicError?.field === 'datasetName'" class="ds-err-msg">
          {{ basicError.message }}
        </div>
      </div>

      <!-- 数据类型（创建后不可变）—— 自定义 seg -->
      <div class="ds-form-item">
        <label>
          <span class="ds-req">*</span>数据类型（创建后不可变）
        </label>
        <div class="ds-seg" :class="{ 'is-error': basicError?.field === 'dataType' }">
          <span
            v-for="o in dataTypeOptions"
            :key="o.value"
            class="ds-sg"
            :class="form.dataType === o.value ? 'on' : ''"
            @click="onDataTypeClick(o.value)"
          >
            {{ o.label }}
          </span>
        </div>
        <div v-if="basicError?.field === 'dataType'" class="ds-err-msg">
          {{ basicError.message }}
        </div>
        <div v-else class="ds-hint">
          Clip=30s 标准化段（主链路）；SLICE_DATA=2min 事件切片（问题回查）
        </div>
      </div>

      <!-- 用途 —— 自定义 radio-chip -->
      <div class="ds-form-item">
        <label>
          <span class="ds-req">*</span>用途
        </label>
        <div class="ds-radio-row" :class="{ 'is-error': basicError?.field === 'usage' }">
          <span
            v-for="o in usageOptions"
            :key="o.value"
            class="ds-radio-chip"
            :class="{
              on: form.usage === o.value,
              'is-disabled': isUsageLocked && form.usage !== o.value
            }"
            @click="onUsageClick(o.value)"
          >
            {{ o.label }}
          </span>
        </div>
        <div v-if="basicError?.field === 'usage'" class="ds-err-msg">
          {{ basicError.message }}
        </div>
      </div>

      <!-- 创建人（禁用，灰底） -->
      <div class="ds-form-item">
        <label>创建人</label>
        <input class="ds-input" :value="creator" disabled />
      </div>

      <!-- dataset_no（自动生成，等宽字体） -->
      <div class="ds-form-item">
        <label>dataset_no（内部不可变编号，自动生成）</label>
        <input
          class="ds-input ds-mono"
          :value="datasetNo"
          readonly
          :placeholder="datasetNoLoading ? '生成中…' : ''"
        />
      </div>

      <!-- 描述（跨 2 列） -->
      <div class="ds-form-item full">
        <label>描述（数据集卡片展示）</label>
        <textarea
          class="ds-input"
          :class="{ 'is-error': basicError?.field === 'description' }"
          rows="3"
          :value="form.description"
          maxlength="500"
          placeholder="数据构成、挖掘口径、适用任务、注意事项…"
          @input="onDescInput"
        ></textarea>
        <div v-if="basicError?.field === 'description'" class="ds-err-msg">
          {{ basicError.message }}
        </div>
        <div v-else class="ds-hint">{{ (form.description || '').length }} / 500</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import type { DatasetType, DatasetUsageType, DatasetVersionUseType } from '@/api/data/dataset'

export interface CreateBasicForm {
  datasetName: string
  dataType: DatasetType
  usage: DatasetUsageType
  description: string
  /** 发布方式在第 4 步确认（DatasetCreateStepPublish），基本信息步不展示 */
  publish: boolean
  publishUseType: '' | DatasetVersionUseType
}

const props = defineProps<{
  form: CreateBasicForm
  /** 来自 composable 的校验错误（首个错误字段 + 错误描述） */
  basicError: { field: string; message: string } | null
  datasetNo: string
  datasetNoLoading: boolean
  creator: string
  usageOptions: Array<{ label: string; value: DatasetUsageType }>
  isUsageLocked: boolean
  dataTypeOptions: Array<{ label: string; value: DatasetType }>
}>()

const emit = defineEmits<{
  'update:form': [form: CreateBasicForm]
  'preview-no': []
  'clear-basic-error': []
}>()

const nameInputRef = ref<HTMLInputElement | null>(null)

/** 写入字段（保留 reactivity：先复制再 emit） */
const writeField = <K extends keyof CreateBasicForm>(key: K, value: CreateBasicForm[K]) => {
  emit('update:form', { ...props.form, [key]: value })
  // 任意字段改动时清除 basicError（不等点下一步，实时反馈）
  emit('clear-basic-error')
}

const onNameInput = (e: Event) => {
  writeField('datasetName', (e.target as HTMLInputElement).value)
}
const onDescInput = (e: Event) => {
  writeField('description', (e.target as HTMLTextAreaElement).value)
}
const onDataTypeClick = (v: DatasetType) => {
  writeField('dataType', v)
  emit('preview-no')
}
const onUsageClick = (v: DatasetUsageType) => {
  if (props.isUsageLocked) return
  writeField('usage', v)
  emit('preview-no')
}
/** 错误字段变化时，聚焦首个错误字段 */
watch(
  () => props.basicError?.field,
  async (val) => {
    if (val === 'datasetName') {
      await nextTick()
      nameInputRef.value?.focus()
    }
  }
)
</script>

<style scoped>
/* 用途锁定（子应用跳入）时，非选中项禁用 */
.ds-radio-chip.is-disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

/* dataset_no 等宽字体 + 灰底（设计稿 #f2-no 样式） */
.ds-mono {
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  background: var(--app-color-bg-layout);
  color: var(--app-color-text);
}

/* 错误态：input 红边 + 红字 */
.ds-input.is-error {
  border-color: var(--app-color-error);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-color-error) 8%, transparent);
}
.ds-input.is-error:focus {
  border-color: var(--app-color-error);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-color-error) 15%, transparent);
}

.ds-seg.is-error,
.ds-radio-row.is-error {
  outline: 1px dashed var(--app-color-error);
  outline-offset: 2px;
  border-radius: var(--app-radius);
}

.ds-err-msg {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-error);
  line-height: var(--app-line-height);
}
</style>
