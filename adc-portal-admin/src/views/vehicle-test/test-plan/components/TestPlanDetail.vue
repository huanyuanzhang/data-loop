<template>
  <AppDialog v-model="visible" title="测试计划详情" width="820px">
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
        <el-descriptions-item label="用例数">{{ detail?.caseCount ?? 0 }} 条</el-descriptions-item>
        <el-descriptions-item label="创建人">{{ detail?.creator || '-' }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ detail?.createTime ? formatDate(detail.createTime) : '-' }}</el-descriptions-item>
        <el-descriptions-item label="更新人">{{ detail?.updater || '-' }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{ detail?.updateTime ? formatDate(detail.updateTime) : '-' }}</el-descriptions-item>
      </el-descriptions>

      <h3 class="detail-title">包含用例（{{ detail?.cases?.length ?? 0 }}）</h3>
      <el-table :data="detail?.cases || []" border max-height="360">
        <el-table-column label="用例编码" prop="caseCode" width="150" show-overflow-tooltip />
        <el-table-column label="用例名称" prop="name" min-width="220" show-overflow-tooltip />
        <el-table-column label="所属用例集" prop="setName" width="150" show-overflow-tooltip />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
              {{ row.enabled ? '启用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
    </div>
    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as TestPlanApi from '@/api/tc/testPlan'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'TestPlanDetail' })

const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const detail = ref<TestPlanApi.TestPlanDetailVO>()

const open = async (planNo: string) => {
  visible.value = true
  loading.value = true
  detail.value = undefined
  try {
    detail.value = await TestPlanApi.getTestPlanDetail(planNo)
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