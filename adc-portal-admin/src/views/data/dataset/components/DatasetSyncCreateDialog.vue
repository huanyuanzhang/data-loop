<template>
  <AppDialog
    v-model="store.createVisible.value"
    title="创建同步任务"
    width="480px"
    destroy-on-close
    :loading="store.createSubmitting.value"
  >
    <div class="sync-create-form">
      <div class="sync-create-field">
        <label class="sync-create-label"><span class="required">*</span>版本</label>
        <el-select v-model="store.createVersionId.value" placeholder="请选择版本" style="width: 100%">
          <el-option
            v-for="v in store.creatableVersions.value"
            :key="v.id"
            :label="`${v.versionNo}（${v.itemCount ?? 0} 个 Clip）`"
            :value="v.id"
          />
        </el-select>
        <div class="sync-create-tip">仅已发布版本可同步</div>
      </div>
      <div class="sync-create-field">
        <label class="sync-create-label"><span class="required">*</span>同步目标</label>
        <el-select v-model="store.createTarget.value" placeholder="请选择同步目标" style="width: 100%">
          <el-option
            v-for="target in getSyncTargetOptions()"
            :key="target.value"
            :label="target.label"
            :value="target.value"
          />
        </el-select>
        <div class="sync-create-tip">
          目标保留相同 Clip 目录 layout，已完成的 Clip 自动跳过。
        </div>
      </div>
    </div>
    <template #footer>
      <el-button :disabled="store.createSubmitting.value" @click="store.closeCreate">取消</el-button>
      <el-button
        type="primary"
        :disabled="!store.createVersionId.value || !store.createTarget.value"
        :loading="store.createSubmitting.value"
        @click="store.submitCreate"
      >创建任务</el-button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { getSyncTargetOptions } from '@/api/data/dataset/sync'
import type { DatasetSyncStore } from '../composables/useDatasetSync'

defineOptions({ name: 'DatasetSyncCreateDialog' })

defineProps<{
  /** useDatasetSync 返回的状态集合 */
  store: DatasetSyncStore
}>()
</script>

<style scoped>
.sync-create-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.sync-create-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sync-create-label {
  font-size: 13px;
  color: var(--app-text-primary, #303133);
}
.required {
  color: var(--el-color-danger, #f56c6c);
  margin-right: 2px;
}
.sync-create-tip {
  font-size: 12px;
  color: var(--app-text-secondary, #909399);
}
</style>
