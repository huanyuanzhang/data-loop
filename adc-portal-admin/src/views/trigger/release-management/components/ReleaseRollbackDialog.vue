<template>
  <Dialog v-model="visible" title="回滚发布" width="900px" @closed="reset" :loading="(submitting)">
    <el-alert
      title="回滚是最终操作"
      description="将恢复本阶段车辆在发布前记录的配置版本。确认后，本发布 ID 不能继续推进，也不能结束发布。"
      type="warning"
      :closable="false"
      show-icon
      class="mb-16px"
    />
    <el-table v-loading="loading" :data="rows" max-height="420px" border>
      <el-table-column prop="vehicleId" label="车辆 ID" min-width="190" show-overflow-tooltip />
      <el-table-column label="本次发布配置" min-width="170">
        <template #default="{ row }">
          <span>{{ row.configId || '-' }}</span>
          <el-tag v-if="row.version != null" size="small" class="ml-8px portal-status-chip">V{{ row.version }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="待回滚配置" min-width="190">
        <template #default="{ row }">
          <span>{{ row.rollbackConfigId || '-' }}</span>
          <el-tag v-if="row.rollbackVersion != null" size="small" type="warning" class="ml-8px portal-status-chip">
            V{{ row.rollbackVersion }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="deliveryStatus" label="当前下发状态" width="130">
        <template #default="{ row }">
          <DictTag
            v-if="row.deliveryStatus"
            :type="DICT_TYPE.TRIGGER_DELIVERY_STATUS"
            :value="row.deliveryStatus"
          />
          <span v-else>-</span>
        </template>
      </el-table-column>
    </el-table>
    <div class="rollback-summary">共 {{ rows.length }} 辆车，将按发布快照中的配置逐车回滚</div>
    <template #footer>
      <el-button :disabled="(submitting)" @click="visible = false">取消</el-button>
      <el-button type="danger" :loading="submitting" :disabled="((submitting)) || (loading || !rows.length)" @click="submit">
        确认回滚
      </el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import * as Api from '@/api/trigger/config'
import type { TriggerConfigDeliveryVO } from '@/api/trigger/config'
import { DICT_TYPE } from '@/utils/dict'

defineOptions({ name: 'TriggerReleaseRollbackDialog' })
const props = defineProps<{ releaseBatch: string; releasePhase: 'gray' | 'formal' }>()
const emit = defineEmits<{ success: [] }>()
const message = useMessage()

const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)
const rows = ref<TriggerConfigDeliveryVO[]>([])

const loadRows = async () => {
  loading.value = true
  try {
    const first = await Api.getReleaseDeliveryPage(props.releaseBatch, {
      pageNo: 1,
      pageSize: 200,
      releasePhase: props.releasePhase
    })
    const result = [...(first.list || [])]
    const pageCount = Math.ceil((first.total || 0) / 200)
    if (pageCount > 1) {
      const pages = await Promise.all(
        Array.from({ length: pageCount - 1 }, (_, index) =>
          Api.getReleaseDeliveryPage(props.releaseBatch, {
            pageNo: index + 2,
            pageSize: 200,
            releasePhase: props.releasePhase
          })
        )
      )
      pages.forEach((page) => result.push(...(page.list || [])))
    }
    rows.value = result
  } finally {
    loading.value = false
  }
}

const open = async () => {
  visible.value = true
  await loadRows()
}

const submit = async () => {
  const vehicleIds = Array.from(
    new Set(rows.value.map((item) => item.vehicleId || '').filter(Boolean))
  )
  submitting.value = true
  try {
    await Api.rollbackConfigRelease(props.releaseBatch, { vehicleIds })
    message.success('已发起回滚，当前发布 ID 不再允许继续推进')
    visible.value = false
    emit('success')
  } finally {
    submitting.value = false
  }
}

const reset = () => {
  rows.value = []
  loading.value = false
  submitting.value = false
}

defineExpose({ open })
</script>

<style scoped>
.rollback-summary {
  margin-top: var(--app-space-12);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
  text-align: right;
}
</style>
