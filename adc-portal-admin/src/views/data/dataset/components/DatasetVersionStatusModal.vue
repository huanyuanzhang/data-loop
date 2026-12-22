<!--
  变更版本状态弹框

  结构：
    - 标题「变更版本状态」+ 副标题「datasetName · versionNo」
    - radio-row：三个状态 chip，当前状态标「（当前）」，仅下一状态可选
    - 仿真用途在 BUILDING 状态可选使用类型
    - alert info：状态单向流转说明
    - 取消 / 确认 按钮

  本组件无外部业务依赖，仅依赖 constants 中的状态顺序与流转映射。
  通过 statusTarget 的 v-if 挂在父级，关闭即销毁，内部 picked 状态自动重置。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import { DICT_TYPE, getDictLabel, getStrDictOptions } from '@/utils/dict'
import { VERSION_STATUS_NEXT, VERSION_STATUS_ORDER, VERSION_STATUS_TEXT } from '../constants'
import './dataset-status-dialog.scss'

const props = defineProps<{
  datasetName?: string
  version: DatasetVersionRespVO
  /** 只有“仿真”用途在发布版本时需要选择使用类型 */
  simulation?: boolean
  submitting?: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [nextStatus?: string, useType?: string]
}>()

const visible = ref(true)

/** 当前状态 → 唯一可选的下一状态 */
const nextStatus = computed(() => VERSION_STATUS_NEXT[props.version.status])

const picked = ref<string>()
const pickedUseType = ref(props.version.useType || '')
const useTypeOptions = computed(() => getStrDictOptions(DICT_TYPE.DATASET_VERSION_USAGE_TYPE))
const showUseType = computed(() => !!props.simulation)
const useTypeEditable = computed(() => (props.version.status || '').toUpperCase() === 'BUILDING')
const useTypeChanged = computed(() => pickedUseType.value !== (props.version.useType || ''))
const canConfirm = computed(() => {
  if (props.submitting) return false
  if (showUseType.value && useTypeEditable.value && !pickedUseType.value) return false
  return !!picked.value || (useTypeEditable.value && useTypeChanged.value)
})

const isCurrent = (s: string) => s === props.version.status
const isPickable = (s: string) => s === nextStatus.value && !isCurrent(s)
const statusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.DATASET_VERSION_STATUS, value) ||
  VERSION_STATUS_TEXT[value || ''] ||
  value ||
  '-'

const chipStyle = (s: string) => {
  if (isCurrent(s) || s === nextStatus.value) return undefined
  return { opacity: '0.4', cursor: 'not-allowed' }
}

const pick = (s: string) => {
  if (!isPickable(s)) return
  picked.value = s
}

/** 关闭弹窗：提交中由 Dialog 的 loading 拦截，其余情况交回父级销毁 */
const requestClose = () => {
  if (props.submitting) return
  visible.value = false
  emit('close')
}
const onVisibleChange = (value: boolean) => {
  if (!value) requestClose()
}

const confirm = () => {
  if (!canConfirm.value) return
  emit('confirm', picked.value, showUseType.value ? pickedUseType.value : undefined)
}

const subtitle = computed(() => {
  const name = props.datasetName || '数据集'
  return `${name} · ${props.version.versionNo}`
})
</script>

<template>
  <Dialog
    class="ds-status-dialog"
    :model-value="visible"
    :loading="submitting"
    title="变更版本状态"
    width="460px"
    @update:model-value="onVisibleChange"
  >
    <p class="ds-status-dialog__sub">{{ subtitle }}</p>
    <div class="ds-radio-row">
      <span
        v-for="s in VERSION_STATUS_ORDER"
        :key="s"
        class="ds-radio-chip"
        :class="{ on: isCurrent(s) || picked === s }"
        :style="chipStyle(s)"
        @click="pick(s)"
      >
        {{ statusLabel(s) }}<template v-if="isCurrent(s)">（当前）</template>
      </span>
    </div>
    <div v-if="showUseType" class="ds-use-type-field">
      <div class="ds-use-type-label">
        使用类型<span>*</span>
        <small>仅 BUILDING 状态可修改，发布后不可变更</small>
      </div>
      <el-radio-group
        v-model="pickedUseType"
        class="ds-use-type-options"
        :disabled="!useTypeEditable"
      >
        <el-radio-button v-for="item in useTypeOptions" :key="item.value" :value="item.value">
          {{ item.label }}
        </el-radio-button>
      </el-radio-group>
      <div class="ds-use-type-help">仿真测试的数据会执行预热流程。</div>
    </div>
    <div class="ds-alert info">状态单向流转：构建中 → 已发布 → 已废弃，仅可选择下一状态。</div>
    <template #footer>
      <el-button :disabled="submitting" @click="requestClose">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="!canConfirm" @click="confirm">
        确认
      </el-button>
    </template>
  </Dialog>
</template>

<style scoped>
.ds-use-type-field {
  margin-top: var(--app-space-20);
}

.ds-use-type-label {
  margin-bottom: var(--app-space-10);
  color: var(--app-color-text);
  font-size: var(--app-font-size-sm);
  font-weight: 400;
  line-height: 20px;
}

.ds-use-type-label span {
  margin-left: var(--app-space-4);
  color: var(--app-color-error);
}

.ds-use-type-label small {
  margin-left: var(--app-space-8);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  font-weight: 400;
}

.ds-use-type-options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  margin-bottom: var(--app-space-8);
}

.ds-use-type-options :deep(.el-radio-button__inner) {
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  box-shadow: none;
}

.ds-use-type-options :deep(.el-radio-button:first-child .el-radio-button__inner),
.ds-use-type-options :deep(.el-radio-button:last-child .el-radio-button__inner) {
  border-radius: var(--app-radius);
}

.ds-use-type-help {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
  line-height: 20px;
}
</style>
