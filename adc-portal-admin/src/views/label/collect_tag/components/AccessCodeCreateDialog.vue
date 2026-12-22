<template>
  <AppDialog
    v-model="visible"
    class="ds-detail"
    :title="edit ? '编辑人员访问码' : '生成人员访问码'"
    width="620px"
    destroy-on-close
    :close-on-click-modal="false"
    @open="onOpen"
    :loading="(submitting)">
    <div class="plan-field">
      <label>打标人员</label>
      <input v-model="tagger" class="ds-input" maxlength="64" placeholder="请输入姓名" />
    </div>
    <div class="plan-field">
      <label>过期时间</label>
      <el-date-picker
        v-model="expireTime"
        type="datetime"
        value-format="YYYY-MM-DD HH:mm:ss"
        placeholder="选择过期时间"
        style="width: 100%"
      />
    </div>
    <p class="ds-muted code-note">访问码生成后可复用于多个计划，请通过安全渠道发送给对应人员。</p>
    <div v-if="error" class="code-error" role="alert">{{ error }}</div>

    <template #footer>
      <button :disabled="(submitting)" class="ds-btn" type="button" @click="close">取消</button>
      <button class="ds-btn primary" type="button" :disabled="((submitting)) || (submitting)" @click="submit">
        {{ edit ? '保存修改' : '生成访问码' }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { computed, ref } from 'vue'
import '../collect-tag.scss'

defineOptions({ name: 'AccessCodeCreateDialog' })

interface EditPayload {
  id: number
  tagger: string
  expireTime: string
}

const props = defineProps<{ modelValue: boolean; submitting?: boolean; edit?: EditPayload | null }>()
const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'submit', payload: { id?: number; tagger: string; expireTime: string }): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v)
})

const tagger = ref('')
const expireTime = ref('')
const error = ref('')

const pad2 = (n: number) => String(n).padStart(2, '0')
const toDateStr = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

const onOpen = () => {
  tagger.value = ''
  error.value = ''
  if (props.edit) {
    tagger.value = props.edit.tagger ?? ''
    expireTime.value = props.edit.expireTime ?? ''
    return
  }
  const d = new Date(Date.now() + 7 * 86400000)
  expireTime.value = `${toDateStr(d)} 23:59:00`
}

const close = () => emit('update:modelValue', false)

const submit = () => {
  error.value = ''
  if (!tagger.value.trim()) {
    error.value = '请填写打标人员'
    return
  }
  if (!expireTime.value || new Date(expireTime.value.replace(' ', 'T')).getTime() <= Date.now()) {
    error.value = '过期时间必须晚于服务器当前时间'
    return
  }
  emit('submit', {
    id: props.edit?.id,
    tagger: tagger.value.trim(),
    expireTime: expireTime.value
  })
}
</script>

<style scoped>
.plan-field {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-6);
  margin-bottom: var(--app-space-12);
}
.plan-field > label {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
}
.code-note {
  margin: var(--app-space-4) 0 0;
  line-height: var(--app-line-height);
}
.code-error {
  margin-top: var(--app-space-10);
  color: var(--app-color-error);
  font-size: var(--app-font-size-sm);
  background: var(--app-color-error-bg);
  padding: var(--app-space-8) var(--app-space-10);
  border-radius: var(--app-radius);
}
</style>