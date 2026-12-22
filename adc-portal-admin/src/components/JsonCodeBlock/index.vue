<template>
  <div class="json-code-block" :class="{ 'is-readonly': readonly }">
    <div class="json-toolbar">
      <span class="json-status" :class="{ 'is-error': !readonly && !isValid }">
        {{ readonly ? 'JSON' : isValid ? 'JSON 格式正确' : 'JSON 格式错误' }}
      </span>
      <div class="json-actions">
        <el-button v-if="!readonly" link type="primary" @click="formatContent">
          <Icon icon="ep:magic-stick" />格式化
        </el-button>
        <el-button link type="primary" @click="copyContent">
          <Icon icon="ep:copy-document" />复制
        </el-button>
        <el-button link type="primary" @click="fullscreenVisible = true">
          <Icon icon="ep:full-screen" />放大
        </el-button>
      </div>
    </div>
    <el-input
      v-if="!readonly"
      v-model="content"
      type="textarea"
      :rows="rows"
      :placeholder="placeholder"
      class="json-textarea"
    />
    <pre v-else class="json-pre">{{ displayContent }}</pre>

    <AppDialog
      v-model="fullscreenVisible"
      :title="title || (readonly ? '查看 JSON' : '编辑 JSON')"
      width="88vw"
      top="5vh"
      append-to-body
      destroy-on-close
      class="json-fullscreen-dialog"
    >
      <div class="fullscreen-toolbar">
        <span :class="{ 'is-error': !readonly && !isValid }">
          {{ readonly ? '只读模式' : isValid ? 'JSON 格式正确' : 'JSON 格式错误' }}
        </span>
        <div>
          <el-button v-if="!readonly" @click="formatContent">格式化</el-button>
          <el-button type="primary" plain @click="copyContent">复制</el-button>
        </div>
      </div>
      <el-input
        v-if="!readonly"
        v-model="content"
        type="textarea"
        :rows="28"
        :placeholder="placeholder"
        class="json-textarea json-textarea--fullscreen"
      />
      <pre v-else class="json-pre json-pre--fullscreen">{{ displayContent }}</pre>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
defineOptions({ name: 'JsonCodeBlock' })

const props = withDefaults(
  defineProps<{
    modelValue?: string | Record<string, any> | any[] | null
    readonly?: boolean
    rows?: number
    title?: string
    placeholder?: string
  }>(),
  { modelValue: '', readonly: false, rows: 7, title: '', placeholder: '请输入合法的 JSON' }
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const message = useMessage()
const fullscreenVisible = ref(false)
const content = computed({
  get: () => typeof props.modelValue === 'string' ? props.modelValue : formatValue(props.modelValue),
  set: (value) => emit('update:modelValue', value)
})
const displayContent = computed(() => formatValue(props.modelValue))
const isValid = computed(() => {
  try {
    const value = JSON.parse(content.value || '{}')
    return !!value && typeof value === 'object'
  } catch {
    return false
  }
})

function formatValue(value: unknown) {
  if (typeof value === 'string') {
    try { return JSON.stringify(JSON.parse(value || '{}'), null, 2) } catch { return value || '{}' }
  }
  try { return JSON.stringify(value || {}, null, 2) } catch { return String(value ?? '{}') }
}
const formatContent = () => {
  try {
    emit('update:modelValue', JSON.stringify(JSON.parse(content.value || '{}'), null, 2))
  } catch {
    message.error('JSON 格式错误，无法格式化')
  }
}
const copyContent = async () => {
  try {
    await navigator.clipboard.writeText(props.readonly ? displayContent.value : content.value)
    message.success('JSON 已复制')
  } catch {
    message.error('复制失败，请检查浏览器剪贴板权限')
  }
}
</script>

<style scoped lang="scss">
.json-code-block { overflow: hidden; border: 1px solid var(--app-color-border); border-radius: var(--app-radius); background: var(--app-code-bg); }
.json-toolbar, .fullscreen-toolbar { display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-12); }
.json-toolbar { min-height: 36px; padding: 0 var(--app-space-10) 0 var(--app-space-12); border-bottom: 1px solid var(--app-color-border); background: var(--app-color-bg-container); }
.json-status { color: var(--app-color-success); font-size: var(--app-font-size-sm); }
.json-status.is-error, .is-error { color: var(--app-color-error); }
.json-actions { display: flex; align-items: center; }
.json-actions :deep(.el-button) { margin-left: var(--app-space-8); }
.json-pre { min-height: 96px; max-height: 420px; margin: 0; padding: var(--app-space-12) var(--app-space-16); overflow: auto; color: var(--app-code-text); background: var(--app-code-bg); font: 13px/1.65 Consolas, Monaco, 'Courier New', monospace; white-space: pre; }
.json-textarea :deep(.el-textarea__inner) { border: 0; border-radius: 0; color: var(--app-code-text); background: var(--app-code-bg); box-shadow: none; font: 13px/1.65 Consolas, Monaco, 'Courier New', monospace; }
.fullscreen-toolbar { margin-bottom: var(--app-space-12); }
.json-pre--fullscreen { height: 70vh; max-height: 70vh; }
.json-textarea--fullscreen :deep(.el-textarea__inner) { height: 70vh; resize: none; }
</style>
