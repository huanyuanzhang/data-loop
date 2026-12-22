<template>
  <DataTablePage title="数采计划" description="关联数据需求生成数采计划">
    <template #filter>
      <el-form ref="queryFormRef" :model="queryParams" inline label-width="88px">
        <el-form-item label="关键字" prop="keyword">
          <el-input
            v-model="queryParams.keyword"
            placeholder="搜索计划 ID / 名称"
            clearable
            @input="handleKeywordInput"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button @click="resetQuery">重置</el-button>
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" /> 搜索
          </el-button>
        </el-form-item>
      </el-form>
    </template>

    <template #toolbar>
      <div class="table-actions">
        <el-button
          v-hasPermi="['tc:data-plan:create']"
          type="primary"
          plain
          @click="formRef?.open('create')"
        >
          <Icon icon="ep:plus" class="mr-5px" /> 新建数采计划
        </el-button>
      </div>
    </template>

    <template #default="{ tableHeight }">
      <el-table v-loading="loading" :data="list" :height="tableHeight" border row-key="planNo">
        <el-table-column label="计划 ID" prop="planNo" width="190" show-overflow-tooltip />
        <el-table-column label="计划名称" prop="name" min-width="220" show-overflow-tooltip />
        <el-table-column label="数据需求" min-width="240">
          <template #default="{ row }">
            <span v-if="!row.demandCount" class="text-secondary">-</span>
            <span v-else :title="row.demandNames">
              {{ firstDemandName(row.demandNames) }}
              <span v-if="row.demandCount > 1" class="text-secondary">
                等 {{ row.demandCount }} 项
              </span>
            </span>
          </template>
        </el-table-column>
        <el-table-column label="创建人" prop="creator" width="110" show-overflow-tooltip />
        <el-table-column label="创建时间" prop="createTime" width="170" :formatter="dateFormatter" />
        <el-table-column label="更新人" prop="updater" width="110" show-overflow-tooltip />
        <el-table-column label="更新时间" prop="updateTime" width="170" :formatter="dateFormatter" />
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="detailRef?.open(row.planNo)">查看</el-button>
            <el-button
              v-hasPermi="['tc:data-plan:update']"
              link
              type="primary"
              @click="formRef?.open('update', row.planNo)"
            >
              编辑
            </el-button>
            <el-button
              v-hasPermi="['tc:data-plan:delete']"
              link
              type="danger"
              @click="handleDelete(row)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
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

  <DataPlanForm ref="formRef" @success="handleSuccess" />
  <DataPlanDetail ref="detailRef" />
</template>

<script lang="ts" setup>
import * as DataPlanApi from '@/api/tc/dataPlan'
import { dateFormatter } from '@/utils/formatTime'
import DataPlanForm from './components/DataPlanForm.vue'
import DataPlanDetail from './components/DataPlanDetail.vue'

defineOptions({ name: 'VehicleTestDataPlan' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref<DataPlanApi.DataPlanVO[]>([])
const queryFormRef = ref()
const formRef = ref<InstanceType<typeof DataPlanForm>>()
const detailRef = ref<InstanceType<typeof DataPlanDetail>>()

const queryParams = reactive<DataPlanApi.DataPlanPageReqVO>({
  keyword: '',
  pageNo: 1,
  pageSize: 10
})

let listRequest = 0
const getList = async () => {
  const request = ++listRequest
  loading.value = true
  try {
    const data = await DataPlanApi.getDataPlanPage(queryParams)
    if (request !== listRequest) return
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    if (request === listRequest) loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

let keywordTimer: ReturnType<typeof setTimeout> | undefined
const handleKeywordInput = () => {
  listRequest++
  clearTimeout(keywordTimer)
  keywordTimer = setTimeout(handleQuery, 300)
}
onBeforeUnmount(() => clearTimeout(keywordTimer))

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  queryParams.keyword = ''
  handleQuery()
}

const handleSuccess = (planNo?: string) => {
  getList()
  if (planNo) detailRef.value?.open(planNo)
}

const handleDelete = async (row: DataPlanApi.DataPlanVO) => {
  try {
    await message.delConfirm(`确认删除数采计划「${row.name}」吗？`)
    await DataPlanApi.deleteDataPlan(row.planNo)
    message.success('删除成功')
    await getList()
  } catch {}
}

const firstDemandName = (names: string) => {
  if (!names) return '-'
  return names.split('、')[0]
}

onMounted(getList)
</script>

<style lang="scss" scoped>
.text-secondary {
  color: var(--app-color-text-secondary);
}
</style>