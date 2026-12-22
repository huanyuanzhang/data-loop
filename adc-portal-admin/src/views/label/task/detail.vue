<template>
  <ContentWrap>
    <!-- 返回按钮 -->
    <el-page-header @back="goBack" title="返回" content="送标任务详情" style="margin-bottom: var(--app-space-20)" />

    <!-- 基本信息 -->
    <el-descriptions :column="3" border v-loading="loading">
      <el-descriptions-item label="任务 ID">{{ task.id }}</el-descriptions-item>
      <el-descriptions-item label="任务名称">{{ task.taskName }}</el-descriptions-item>
      <el-descriptions-item label="送标类型">
        <el-tag class="portal-status-chip" :type="task.deliveryType === 'collect' ? 'warning' : 'primary'">
          {{ task.deliveryType === 'collect' ? '采集送标' : 'PingCode' }}
        </el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="状态">
        <el-tag class="portal-status-chip" :type="statusTagType(task.status)">{{ statusLabel(task.status) }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="项目名称">{{ task.projectName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="供应商">{{ task.providerName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="数据集">{{ task.datasetName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="送标Pipeline">{{ task.pipelineId || '-' }}</el-descriptions-item>
      <el-descriptions-item label="Pipeline名称">{{ task.pipelineName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="送标json地址">
        <span v-if="task.sendLabelJson" style="word-break: break-all;">{{ task.sendLabelJson }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item label="预期 Clip 数">{{ task.totalClipCount }}</el-descriptions-item>
      <el-descriptions-item label="已解析 Clip 数">{{ task.parsedClipCount }}</el-descriptions-item>
      <el-descriptions-item label="创建人">{{ task.creator || '-' }}</el-descriptions-item>
      <el-descriptions-item label="创建时间">{{ task.createTime || '-' }}</el-descriptions-item>
      <el-descriptions-item label="更新时间">{{ task.updateTime || '-' }}</el-descriptions-item>
    </el-descriptions>

    <!-- 送标文件 -->
    <div style="margin-top: var(--app-space-16)" v-if="task.sendLabelJson">
      <el-button type="primary" link @click="sendLabelDialogVisible = true">
        <Icon icon="ep:document" class="mr-5px" />查看送标文件
      </el-button>
    </div>
    <AppDialog v-model="sendLabelDialogVisible" title="送标文件" width="700px" destroy-on-close>
      <pre style="max-height: 500px; overflow: auto; background: var(--app-color-bg-container); padding: var(--app-space-16); border-radius: var(--app-radius); font-size: var(--app-font-size-description); white-space: pre-wrap; word-break: break-all;">{{ formatJson(task.sendLabelJson) }}</pre>
    </AppDialog>
  </ContentWrap>

  <!-- Clip 列表 -->
  <DataTablePage>
    <template #toolbar><el-divider content-position="left">Clip 列表</el-divider></template>
    <template #default="{ tableHeight }"><el-table :height="tableHeight" :data="clipList" stripe border v-loading="clipLoading">
      <el-table-column label="Clip ID" align="center" prop="id" width="80" />
      <el-table-column label="Clip 序号" align="center" prop="clipIndex" width="90" />
      <el-table-column label="Clip 名称" align="center" prop="clipName" min-width="160" />
      <el-table-column label="数据编号" align="center" prop="dataNo" min-width="140" show-overflow-tooltip />
      <el-table-column label="开始时间" align="center" prop="startTime" width="170" />
      <el-table-column label="结束时间" align="center" prop="endTime" width="170" />
      <el-table-column label="帧数" align="center" prop="frameCount" width="80" />
      <el-table-column label="Clip地址" align="center" prop="clipAddr" min-width="200" show-overflow-tooltip />
      <el-table-column label="DB3地址" align="center" prop="mapperDb3Addr" min-width="200" show-overflow-tooltip />
      <el-table-column label="原始数据地址" align="center" prop="rawDataAddr" min-width="200" show-overflow-tooltip />
      <el-table-column label="状态" align="center" prop="status" width="100">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="clipStatusTagType(row.status)">{{ clipStatusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="备注" align="center" prop="remark" min-width="160" show-overflow-tooltip />
      <el-table-column label="帧信息" align="center" prop="frameInfoJson" min-width="260" show-overflow-tooltip />
    </el-table></template>
    <template #pagination><Pagination :total="clipTotal" v-model:page="clipPageNo" v-model:limit="clipPageSize" @pagination="fetchClips" /></template>
  </DataTablePage>
</template>

<script lang="ts" setup>
import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import { useRoute, useRouter } from 'vue-router'
import * as TaskApi from '@/api/label/task'

defineOptions({ name: 'LabelTaskDetail' })

const message = useMessage()
const route = useRoute()
const router = useRouter()
const taskId = Number(route.params.id)

const loading = ref(false)
const task = ref<any>({})

const clipLoading = ref(false)
const clipList = ref<any[]>([])
const clipTotal = ref(0)
const clipPageNo = ref(1)
const clipPageSize = ref(10)

// 送标文件弹窗
const sendLabelDialogVisible = ref(false)
const formatJson = (jsonStr: string): string => {
  if (!jsonStr) return '-'
  try {
    return JSON.stringify(JSON.parse(jsonStr), null, 2)
  } catch {
    return jsonStr
  }
}

// 状态映射
const statusLabel = (status: string): string => {
  const map: Record<string, string> = { PENDING: '待解析', PARSING: '解析中', READY: '解析完成', FAILED: '解析失败' }
  return map[status] || status || '-'
}
type TagType = 'primary' | 'success' | 'warning' | 'info' | 'danger'
const statusTagType = (status: string): TagType => {
  const map: Record<string, TagType> = { PENDING: 'info', PARSING: 'warning', READY: 'success', FAILED: 'danger' }
  return map[status] || 'info'
}
const clipStatusLabel = (status: string): string => {
  const map: Record<string, string> = { PARSING: '解析中', READY: '解析完成', FAILED: '解析失败' }
  return map[status] || status || '-'
}
const clipStatusTagType = (status: string): TagType => {
  const map: Record<string, TagType> = { PARSING: 'warning', READY: 'success', FAILED: 'danger' }
  return map[status] || 'info'
}

const goBack = () => {
  router.push('/data-labeling/task/list')
}

const fetchDetail = async () => {
  if (!taskId) return
  loading.value = true
  try {
    task.value = (await TaskApi.getTask(taskId)) || {}
  } finally {
    loading.value = false
  }
}

const fetchClips = async () => {
  if (!taskId) return
  clipLoading.value = true
  try {
    const res: any = await TaskApi.getClipPage({
      taskId: taskId,
      pageNo: clipPageNo.value,
      pageSize: clipPageSize.value
    })
    clipList.value = res?.records || []
    clipTotal.value = res?.total || 0
  } finally {
    clipLoading.value = false
  }
}

onMounted(() => {
  fetchDetail()
  fetchClips()
})
</script>
