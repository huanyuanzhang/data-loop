<!--
  编辑版本变更说明弹框

  结构：
    - 标题「编辑变更说明」+ 副标题「datasetName · versionNo」
    - textarea，最多 500 字，带字数统计
    - 取消 / 保存 按钮

  通过 descriptionTarget 的 v-if 挂在父级，关闭即销毁，内部输入自动重置。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import './dataset-status-dialog.scss'

const props = defineProps<{
  datasetName?: string
  version: DatasetVersionRespVO
  submitting?: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [description: string]
}>()

const visible = ref(true)
const text = ref(props.version.description || '')

const subtitle = computed(() => {
  const name = props.datasetName || '数据集'
  return `${name} · ${props.version.versionNo}`
})

/** 关闭弹窗：提交中由 Dialog 的 loading 拦截 */
const requestClose = () => {
  if (props.submitting) return
  visible.value = false
  emit('close')
}
const onVisibleChange = (value: boolean) => {
  if (!value) requestClose()
}

const confirm = () => {
  if (props.submitting) return
  emit('confirm', text.value.trim())
}
</script>

<template>
  <Dialog
    class="ds-status-dialog"
    :model-value="visible"
    :loading="submitting"
    title="编辑变更说明"
    width="520px"
    @update:model-value="onVisibleChange"
  >
    <p class="ds-status-dialog__sub">{{ subtitle }}</p>
    <el-input
      v-model="text"
      type="textarea"
      :rows="5"
      maxlength="500"
      show-word-limit
      placeholder="请输入变更说明"
    />
    <template #footer>
      <el-button :disabled="submitting" @click="requestClose">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="confirm">保存</el-button>
    </template>
  </Dialog>
</template>
