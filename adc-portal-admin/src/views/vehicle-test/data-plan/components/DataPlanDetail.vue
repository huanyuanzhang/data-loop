<template>
  <AppDialog v-model="visible" title="数采计划详情" width="720px">
    <div v-loading="loading" class="plan-detail">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="计划 ID">
          <div class="copy-line">
            <span class="copy-line__text">{{ detail?.planNo || '-' }}</span>
            <el-button link type="primary" @click="copyText(detail?.planNo)">复制</el-button>
          </div>
        </el-descriptions-item>
        <el-descriptions-item label="计划名称">
          <div class="copy-line">
            <span class="copy-line__text">{{ detail?.name || '-' }}</span>
            <el-button link type="primary" @click="copyText(detail?.name)">复制</el-button>
          </div>
        </el-descriptions-item>
        <el-descriptions-item label="数据需求">
          {{ detail?.demandCount ?? 0 }} 项
        </el-descriptions-item>
        <el-descriptions-item label="创建人">{{ detail?.creator || '-' }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ detail?.createTime ? formatDate(detail.createTime) : '-' }}</el-descriptions-item>
        <el-descriptions-item label="更新人">{{ detail?.updater || '-' }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{ detail?.updateTime ? formatDate(detail.updateTime) : '-' }}</el-descriptions-item>
      </el-descriptions>

      <h3 class="detail-title">关联数据需求（{{ detail?.demands?.length ?? 0 }}）</h3>
      <el-table :data="detail?.demands || []" border max-height="320">
        <el-table-column label="需求 ID" prop="demandId" width="180" show-overflow-tooltip />
        <el-table-column label="需求名称" prop="demandName" min-width="240" show-overflow-tooltip />
      </el-table>
    </div>
    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as DataPlanApi from '@/api/tc/dataPlan'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'DataPlanDetail' })

const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const detail = ref<DataPlanApi.DataPlanDetailVO>()

const open = async (planNo: string) => {
  visible.value = true
  loading.value = true
  detail.value = undefined
  try {
    detail.value = await DataPlanApi.getDataPlanDetail(planNo)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })

const copyText = async (text?: string) => {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制：' + text)
  } catch {
    message.error('复制失败，请手动选择文本')
  }
}
</script>

<style lang="scss" scoped>
.plan-detail {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16);
}

.detail-title {
  margin: 0;
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}

.copy-line {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-width: 0;
}

.copy-line__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>