<script setup lang="ts">
import { computed, ref } from 'vue'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'
import { DATASET_STATUS_NEXT, DATASET_STATUS_ORDER, DATASET_STATUS_TEXT } from '../constants'
import './dataset-status-dialog.scss'

const props = defineProps<{
  datasetName?: string
  status: string
  submitting?: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [nextStatus: string]
}>()

const visible = ref(true)
const datasetLabel = computed(() => props.datasetName || '数据集')

const nextStatus = computed(() => DATASET_STATUS_NEXT[props.status])
const picked = ref<string>()

const statusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.DATASET_STATUS, value) || DATASET_STATUS_TEXT[value || ''] || value || '-'
const isCurrent = (status: string) => status === props.status
const isPickable = (status: string) => status === nextStatus.value && !isCurrent(status)
const chipStyle = (status: string) => {
  if (isCurrent(status) || isPickable(status)) return undefined
  return { opacity: '0.4', cursor: 'not-allowed' }
}
const pick = (status: string) => {
  if (isPickable(status)) picked.value = status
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
  if (picked.value) emit('confirm', picked.value)
}
</script>

<template>
  <Dialog
    class="ds-status-dialog"
    :model-value="visible"
    :loading="submitting"
    title="修改状态"
    width="460px"
    @update:model-value="onVisibleChange"
  >
    <p class="ds-status-dialog__sub">{{ datasetLabel }}</p>
    <div class="ds-radio-row">
      <span
        v-for="item in DATASET_STATUS_ORDER"
        :key="item"
        class="ds-radio-chip"
        :class="{ on: isCurrent(item) || picked === item }"
        :style="chipStyle(item)"
        @click="pick(item)"
      >
        {{ statusLabel(item) }}<template v-if="isCurrent(item)">（当前）</template>
      </span>
    </div>
    <div class="ds-alert info">状态单向流转：活跃 → 已冻结 → 已归档，仅可选择下一状态。</div>
    <template #footer>
      <el-button :disabled="submitting" @click="requestClose">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="!picked" @click="confirm">
        确认
      </el-button>
    </template>
  </Dialog>
</template>
