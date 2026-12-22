<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import AppDialog from '@/components/AppDialog/index.vue'

const props = defineProps<{
  error: string
}>()

const visible = ref(false)

const open = () => {
  visible.value = true
}

const copyError = async () => {
  await navigator.clipboard.writeText(props.error)
  ElMessage.success('错误信息已复制')
}
</script>

<template>
  <span class="preheat-error">
    <el-tooltip :content="error" placement="top" :show-after="300">
      <button type="button" class="preheat-error__trigger" aria-label="查看预热错误" @click.stop="open">
        <Icon icon="ep:warning-filled" />
      </button>
    </el-tooltip>

    <AppDialog :model-value="visible" title="预热错误信息" width="640px" append-to-body @close="visible = false">
      <pre class="preheat-error__content">{{ error }}</pre>
      <template #footer>
        <el-button @click="visible = false">关闭</el-button>
        <el-button type="primary" @click="copyError">复制错误信息</el-button>
      </template>
    </AppDialog>
  </span>
</template>

<style scoped>
.preheat-error {
  display: inline-flex;
  align-items: center;
}

.preheat-error__trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin-left: 4px;
  color: var(--app-color-error);
  font-size: var(--app-font-size-lg);
  line-height: 1;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.preheat-error__content {
  max-height: 420px;
  padding: 12px;
  margin: 0;
  overflow: auto;
  color: var(--app-color-text);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-description);
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--app-color-bg-layout);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}
</style>
