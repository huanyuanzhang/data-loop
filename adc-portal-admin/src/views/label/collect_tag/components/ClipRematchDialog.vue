<template>
  <AppDialog
    v-model="visible"
    class="ds-detail"
    title="重算 CLIP 匹配"
    width="680px"
    destroy-on-close
    :close-on-click-modal="false"
    @open="onOpen"
  >
    <p class="ds-muted rm-note">
      重算会先删除这些 CLIP 由 TAG_STATION 产出的打标结果，再按当前「已筛选」的打标记录重新比对写入；其他来源（RULE / em_obstacles / AI / IMPORT）的结果不受影响。抢占失败（正在重算中）的 CLIP 不会报错，而是逐条跳过。
    </p>
    <div v-if="error" class="rm-error" role="alert">{{ error }}</div>

    <template #footer>
      <button class="ds-btn" type="button" @click="close">取消</button>
      <button class="ds-btn primary" type="button" @click="submit">提交重算</button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { computed, ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import '../collect-tag.scss'

defineOptions({ name: 'ClipRematchDialog' })

const props = defineProps<{ modelValue: boolean; count: number }>()
const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'submit'): void
}>()

const message = useMessage()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v)
})

const error = ref('')

const onOpen = () => {
  error.value = ''
}

const close = () => emit('update:modelValue', false)

const submit = async () => {
  error.value = ''
  try {
    await message.confirm(
      `确认重算选中的 ${props.count} 个 CLIP 的 TAG_STATION 打标结果？`,
      '确认重算'
    )
  } catch {
    return
  }
  emit('submit')
}
</script>

<style scoped>
.rm-note {
  margin: 0;
  line-height: var(--app-line-height);
}
.rm-error {
  margin-top: var(--app-space-10);
  color: var(--app-color-error);
  font-size: var(--app-font-size-sm);
  background: var(--app-color-error-bg);
  padding: var(--app-space-8) var(--app-space-10);
  border-radius: var(--app-radius);
}
</style>