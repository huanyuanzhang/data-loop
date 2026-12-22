<template>
  <!-- 搜索工作栏 -->
  <DataTablePage>
    <template #filter>
      <el-form
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="100px"
      >
        <el-form-item label="Clip名称" prop="clipName">
          <el-input
            v-model="queryParams.clipName"
            placeholder="请输入"
            clearable
            class="!w-200px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="PingCode" prop="pingcodeNo">
          <el-input
            v-model="queryParams.pingcodeNo"
            placeholder="请输入"
            clearable
            class="!w-160px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="交付日期">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            value-format="YYYY-MM-DD"
            class="!w-280px"
            @change="onDateRangeChange"
          />
        </el-form-item>
        <el-form-item label="供应商" prop="providerCodes">
          <el-select
            v-model="queryParams.providerCodes"
            placeholder="全部"
            clearable
            multiple
            collapse-tags
            collapse-tags-tooltip
            class="!w-200px"
          >
            <el-option
              v-for="p in providerList"
              :key="p.providerCode"
              :label="p.providerName"
              :value="p.providerCode"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="验收状态" prop="acceptStatus">
          <el-select
            v-model="queryParams.acceptStatus"
            placeholder="全部"
            clearable
            class="!w-120px"
          >
            <el-option label="待验收" value="PENDING" />
            <el-option label="已验收" value="ACCEPTED" />
            <el-option label="已拒绝" value="REJECTED" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
          <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-upload
          ref="uploadRef"
          :auto-upload="false"
          :show-file-list="false"
          accept=".csv"
          :on-change="handleFileChange"
        >
          <el-button type="primary" plain>
            <Icon icon="ep:upload" class="mr-5px" /> 导入 CSV
          </el-button>
        </el-upload>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" stripe border>
        <el-table-column label="ID" align="center" prop="id" width="70" />
        <el-table-column
          label="Clip名称"
          align="center"
          prop="clipName"
          min-width="240"
          show-overflow-tooltip
        />
        <el-table-column label="PingCode编号" align="center" prop="pingcodeNo" width="130" />
        <el-table-column label="供应商" align="center" prop="providerCode" width="120" />
        <el-table-column label="交付日期" align="center" prop="deliveryDate" width="120" />
        <el-table-column
          label="车型"
          align="center"
          prop="vehicleId"
          width="150"
          show-overflow-tooltip
        />
        <el-table-column label="总帧数" align="center" prop="frameCount" width="80" />
        <el-table-column
          label="GT路径"
          align="center"
          prop="gtPath"
          min-width="260"
          show-overflow-tooltip
        />
        <el-table-column label="标签" align="center" prop="tagPaths" min-width="200">
          <template #default="{ row }">
            <template v-if="row.tagPaths && row.tagPaths.length > 0">
              <el-tag
                v-for="(tp, idx) in row.tagPaths"
                :key="idx"
                size="small"
                class="mr-4px mb-4px portal-status-chip"
              >{{ tp }}</el-tag
              >
            </template>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="验收状态" align="center" prop="acceptStatus" width="100">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="acceptStatusTagType(row.acceptStatus)">{{
              acceptStatusLabel(row.acceptStatus)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="创建时间"
          align="center"
          prop="createTime"
          width="170"
          :formatter="dateFormatter"
        />
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 导入结果弹窗 -->
  <AppDialog v-model="importResultVisible" title="导入结果" width="520px" destroy-on-close>
    <el-descriptions :column="2" border>
      <el-descriptions-item label="总行数">{{ importResult.totalCount }}</el-descriptions-item>
      <el-descriptions-item label="成功">{{ importResult.successCount }}</el-descriptions-item>
      <el-descriptions-item label="跳过">{{ importResult.skipCount }}</el-descriptions-item>
      <el-descriptions-item label="失败">{{ importResult.failCount }}</el-descriptions-item>
    </el-descriptions>
    <div v-if="importResult.errors && importResult.errors.length > 0" style="margin-top: var(--app-space-16)">
      <el-alert title="错误详情" type="error" :closable="false" show-icon />
      <div
        style="
          max-height: 200px;
          overflow-y: auto;
          margin-top: var(--app-space-8);
          font-size: var(--app-font-size-sm);
          color: var(--app-color-text-tertiary);
        "
      >
        <div v-for="(err, idx) in importResult.errors" :key="idx" style="padding: var(--app-space-2) 0">{{
          err
        }}</div>
      </div>
    </div>
    <template #footer>
      <el-button type="primary" @click="importResultVisible = false">确定</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, onActivated } from 'vue'
import type { UploadFile } from 'element-plus'
import { ElMessage } from 'element-plus'
import * as DeliveryApi from '@/api/label/delivery'
import * as ProviderApi from '@/api/label/provider'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'LabelDelivery' })

type TagType = 'primary' | 'success' | 'warning' | 'info' | 'danger'

// 查询参数
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  clipName: '',
  pingcodeNo: '',
  deliveryDateStart: '',
  deliveryDateEnd: '',
  providerCodes: [] as string[],
  acceptStatus: ''
})

const dateRange = ref<string[]>([])
const list = ref<any[]>([])
const total = ref(0)
const loading = ref(false)
const queryFormRef = ref()
const uploadRef = ref()
const providerList = ref<any[]>([])

// 导入结果
const importResultVisible = ref(false)
const importResult = ref({
  totalCount: 0,
  successCount: 0,
  skipCount: 0,
  failCount: 0,
  errors: [] as string[]
})

/** 日期范围变化 */
const onDateRangeChange = (val: string[] | null) => {
  if (val && val.length === 2) {
    queryParams.deliveryDateStart = val[0]
    queryParams.deliveryDateEnd = val[1]
  } else {
    queryParams.deliveryDateStart = ''
    queryParams.deliveryDateEnd = ''
  }
}

/** 获取列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, {
  onRestore: () => {
    void getList()
  }
})

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const res: any = await DeliveryApi.getDeliveryPage(queryParams)
    list.value = res?.records || []
    total.value = res?.total || 0
  } finally {
    loading.value = false
  }
}

/** 搜索 */
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  dateRange.value = []
  queryParams.deliveryDateStart = ''
  queryParams.deliveryDateEnd = ''
  queryParams.pageNo = 1
  getList()
}

/** CSV 文件上传 */
const handleFileChange = async (file: UploadFile) => {
  if (!file.raw) return
  if (!file.name.endsWith('.csv')) {
    ElMessage.error('请上传 CSV 文件')
    return
  }

  loading.value = true
  try {
    const formData = new FormData()
    formData.append('file', file.raw)
    const res: any = await DeliveryApi.importDeliveryCsv(formData)
    importResult.value = res || {
      totalCount: 0,
      successCount: 0,
      skipCount: 0,
      failCount: 0,
      errors: []
    }
    importResultVisible.value = true
    getList()
  } catch (e: any) {
    ElMessage.error('导入失败: ' + (e.message || '未知错误'))
  } finally {
    loading.value = false
    // 清空上传组件
    if (uploadRef.value) {
      uploadRef.value.clearFiles()
    }
  }
}

/** 验收状态映射 */
const acceptStatusLabel = (status: string): string => {
  const map: Record<string, string> = { PENDING: '待验收', ACCEPTED: '已验收', REJECTED: '已拒绝' }
  return map[status] || status || '-'
}
const acceptStatusTagType = (status: string): TagType => {
  const map: Record<string, TagType> = { PENDING: 'info', ACCEPTED: 'success', REJECTED: 'danger' }
  return map[status] || 'info'
}

/** 加载供应商列表 */
const loadProviders = async () => {
  try {
    const res: any = await ProviderApi.getEnabledProviders()
    providerList.value = res || []
  } catch (e) {
    console.error('加载供应商失败', e)
  }
}

onMounted(() => {
  loadProviders()
  getList()
})

onActivated(() => {
  getList()
})
</script>
