<template>
  <ContentWrap>
    <!-- 返回按钮 -->
    <el-page-header @back="goBack" title="返回" content="数据集详情" style="margin-bottom: var(--app-space-20)" />

    <!-- 数据集基本信息 -->
    <el-descriptions :column="3" border v-loading="infoLoading">
      <el-descriptions-item label="数据集名称">{{ datasetInfo.datasetName }}</el-descriptions-item>
      <el-descriptions-item label="数据类型">
        <el-tag class="portal-status-chip" :type="datasetInfo.sourceType === 'CLIP' ? 'primary' : 'success'">
          {{ datasetInfo.sourceType === 'CLIP' ? '切片数据' : '数采数据' }}
        </el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="数据量">{{ datasetInfo.dataCount }}</el-descriptions-item>
      <el-descriptions-item label="创建人">{{ datasetInfo.creator || '-' }}</el-descriptions-item>
      <el-descriptions-item label="创建时间">{{ datasetInfo.createTime || '-' }}</el-descriptions-item>
    </el-descriptions>
  </ContentWrap>

  <!-- 数据详情列表 -->
  <DataTablePage>
    <template #toolbar><el-divider content-position="left">
                         数据详情列表
                         <el-tag type="info" class="ml-10px portal-status-chip">共 {{ total }} 条</el-tag>
                       </el-divider>
      <el-form :inline="true" label-width="80px" style="margin-bottom: var(--app-space-16)">
        <el-form-item label="数据编号">
          <el-input v-model="queryParams.dataNo" placeholder="请输入数据编号" clearable class="!w-200px" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleQuery">搜索</el-button>
          <el-button @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form></template>
    <template #default="{ tableHeight }"><el-table :height="tableHeight" :data="detailList" stripe border v-loading="detailLoading">
      <el-table-column type="index" label="#" width="60" align="center" />
      <el-table-column label="数据编号" align="center" prop="dataNo" min-width="160" />
      <el-table-column label="数据包名称" align="center" prop="bagName" min-width="180" />
      <el-table-column label="数据包地址" align="center" prop="bagAddress" min-width="220" show-overflow-tooltip />
      <el-table-column label="车辆ID" align="center" prop="vehicleId" width="120" />
      <el-table-column label="采集时间" align="center" prop="collectionTime" width="170" />
      <el-table-column label="切片时间" align="center" prop="sliceTime" width="170" />
      <el-table-column label="路线" align="center" prop="route" width="120" />
      <el-table-column label="PingCode" align="center" prop="pingcodeId" width="120" />
    </el-table></template>
    <template #pagination><Pagination :total="total" v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize" @pagination="loadDetails" /></template>
  </DataTablePage>
</template>

<script lang="ts" setup>
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useRoute, useRouter } from 'vue-router'
import * as DatasetApi from '@/api/label/dataset'

defineOptions({ name: 'LabelDatasetDetail' })

const route = useRoute()
const router = useRouter()
const datasetId = Number(route.params.id)

const infoLoading = ref(false)
const detailLoading = ref(false)
const datasetInfo = ref<any>({})
const detailList = ref<any[]>([])
const total = ref(0)
const queryParams = reactive({
  datasetId: datasetId,
  dataNo: '',
  pageNo: 1,
  pageSize: 10
})

const goBack = () => {
  router.push('/data-labeling/task/dataset')
}

const handleQuery = () => {
  queryParams.pageNo = 1
  loadDetails()
}

const resetQuery = () => {
  queryParams.dataNo = ''
  handleQuery()
}

const loadDatasetInfo = async () => {
  infoLoading.value = true
  try {
    datasetInfo.value = (await DatasetApi.getDataset(datasetId)) || {}
  } finally {
    infoLoading.value = false
  }
}

const loadDetails = async () => {
  detailLoading.value = true
  try {
    const res: any = await DatasetApi.getDatasetDetailPage(queryParams)
    const records = res?.records || res?.list || []
    total.value = res?.total || 0
    detailList.value = records.map((item: any, index: number) => ({
      ...item,
      bagName: item.bagName || `bag-${item.dataNo}`,
      bagAddress: item.bagAddress || `bos://adc-data/bags/${item.dataNo}/`,
      vehicleId: item.vehicleId || `VEH-${(index % 5) + 1}`,
      collectionTime: item.collectionTime || '',
      sliceTime: item.sliceTime || '',
      route: item.route || '',
      pingcodeId: item.pingcodeId || ''
    }))
  } finally {
    detailLoading.value = false
  }
}

onMounted(() => {
  loadDatasetInfo()
  loadDetails()
})
</script>
