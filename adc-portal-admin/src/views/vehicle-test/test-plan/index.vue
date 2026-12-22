<template>
  <DataTablePage
    title="测试计划"
    description="选择用例生成测试计划；车端测试工具开始测试前可关联一个或多个测试计划"
  >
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
          v-hasPermi="['tc:test-plan:create']"
          type="primary"
          plain
          @click="formRef?.open('create')"
        >
          <Icon icon="ep:plus" class="mr-5px" /> 新建测试计划
        </el-button>
      </div>
    </template>

    <template #default="{ tableHeight }">
      <el-table v-loading="loading" :data="list" :height="tableHeight" border row-key="planNo">
        <el-table-column label="计划 ID" prop="planNo" width="190" show-overflow-tooltip />
        <el-table-column label="计划名称" prop="name" min-width="240" show-overflow-tooltip />
        <el-table-column label="用例数" width="90">
          <template #default="{ row }">{{ row.caseCount }} 条</template>
        </el-table-column>
        <el-table-column label="创建人" prop="creator" width="110" show-overflow-tooltip />
        <el-table-column label="创建时间" prop="createTime" width="170" :formatter="dateFormatter" />
        <el-table-column label="更新人" prop="updater" width="110" show-overflow-tooltip />
        <el-table-column label="更新时间" prop="updateTime" width="170" :formatter="dateFormatter" />
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="detailRef?.open(row.planNo)">查看</el-button>
            <el-button
              v-hasPermi="['tc:test-plan:update']"
              link
              type="primary"
              @click="formRef?.open('update', row.planNo)"
            >
              编辑
            </el-button>
            <el-button
              v-hasPermi="['tc:test-plan:delete']"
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

  <TestPlanForm ref="formRef" @success="handleSuccess" />
  <TestPlanDetail ref="detailRef" />
</template>

<script lang="ts" setup>
import * as TestPlanApi from '@/api/tc/testPlan'
import { dateFormatter } from '@/utils/formatTime'
import TestPlanForm from './components/TestPlanForm.vue'
import TestPlanDetail from './components/TestPlanDetail.vue'

defineOptions({ name: 'VehicleTestTestPlan' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref<TestPlanApi.TestPlanVO[]>([])
const queryFormRef = ref()
const formRef = ref<InstanceType<typeof TestPlanForm>>()
const detailRef = ref<InstanceType<typeof TestPlanDetail>>()

const queryParams = reactive<TestPlanApi.TestPlanPageReqVO>({
  keyword: '',
  pageNo: 1,
  pageSize: 10
})

let listRequest = 0
const getList = async () => {
  const request = ++listRequest
  loading.value = true
  try {
    const data = await TestPlanApi.getTestPlanPage(queryParams)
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

const handleDelete = async (row: TestPlanApi.TestPlanVO) => {
  try {
    await message.delConfirm(`确认删除测试计划「${row.name}」吗？`)
    await TestPlanApi.deleteTestPlan(row.planNo)
    message.success('删除成功')
    await getList()
  } catch {}
}

onMounted(getList)
</script>