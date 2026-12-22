<template>
  <!-- Step 4：发布方式确认（原 Step 2 中的发布方式区块迁移至此） -->
  <div>
    <div class="ds-form-grid">
      <!-- 发布方式 —— 创建即发布 / 新建草稿（默认值由用途决定：仿真默认发布，其他默认草稿） -->
      <div class="ds-form-item">
        <label><span class="ds-req">*</span>发布方式</label>
        <div class="ds-radio-row" :class="{ 'is-error': basicError?.field === 'publishUseType' }">
          <span
            class="ds-radio-chip"
            :class="{ on: form.publish }"
            @click="onPublishClick(true)"
          >
            新建即发布
          </span>
          <span
            class="ds-radio-chip"
            :class="{ on: !form.publish }"
            @click="onPublishClick(false)"
          >
            新建草稿
          </span>
        </div>
        <div class="ds-hint">
          {{ form.publish
            ? '挖掘导入完成后自动发布，人工圈选创建成功后立即发布'
            : '创建后生成v1草稿，可继续加入或移出数据' }}
        </div>
        <!-- 仿真数据集选择发布时必须选择版本使用类型 -->
        <template v-if="form.publish && form.usage === 'SIMULATION'">
          <label style="margin-top: 2px"><span class="ds-req">*</span>版本使用类型</label>
          <div class="ds-radio-row" :class="{ 'is-error': basicError?.field === 'publishUseType' }">
            <span
              v-for="o in publishUseTypeOptions"
              :key="o.value"
              class="ds-radio-chip"
              :class="{ on: form.publishUseType === o.value }"
              @click="onPublishUseTypeClick(o.value as DatasetVersionUseType)"
            >
              {{ o.label }}
            </span>
          </div>
          <div v-if="basicError?.field === 'publishUseType'" class="ds-err-msg">
            {{ basicError.message }}
          </div>
          <div v-else-if="form.publishUseType === 'SIMULATION'" class="ds-hint">仿真测试可预热数据</div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { DatasetVersionUseType } from '@/api/data/dataset'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import type { CreateBasicForm } from './DatasetCreateStepBasic.vue'

/** 版本使用类型选项走字典 dataset_version_usage_type（仿真测试/回归测试） */
const publishUseTypeOptions = computed(() => getStrDictOptions(DICT_TYPE.DATASET_VERSION_USAGE_TYPE))

const props = defineProps<{
  form: CreateBasicForm
  /** 发布方式校验错误复用 basicError 通道（field=publishUseType） */
  basicError: { field: string; message: string } | null
}>()

const emit = defineEmits<{
  'update:form': [form: CreateBasicForm]
  'clear-basic-error': []
}>()

/** 写入字段（保留 reactivity：先复制再 emit，与 StepBasic 同构） */
const writeField = <K extends keyof CreateBasicForm>(key: K, value: CreateBasicForm[K]) => {
  emit('update:form', { ...props.form, [key]: value })
  // 任意字段改动时清除校验错误（不等点完成创建，实时反馈）
  emit('clear-basic-error')
}

const onPublishClick = (v: boolean) => {
  writeField('publish', v)
}
const onPublishUseTypeClick = (v: DatasetVersionUseType) => {
  writeField('publishUseType', v)
}
</script>

<style scoped>
/* 错误态（与 StepBasic 同构）：radio 行红边 */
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
