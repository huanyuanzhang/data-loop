<template>
  <DataTablePage title="数据集管理" description="统一管理数据集及其版本、来源和生命周期">
    <template #filter>
      <DatasetListFilter :query-params="queryParams" @query="handleQuery" @reset="resetQuery" />
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" @click="openCreate"><Icon icon="ep:plus" class="mr-5px" />新建数据集</el-button>
      </div>
    </template>
    <DatasetTable
      :list="list"
      :loading="loading"
      @row-click="openDetail"
      @create-task="createTaskForDataset"
      @delete="deleteDataset"
    />
    <!-- 新建送标任务弹窗（公共组件，原地创建不跳转任务页） -->
    <CreateTaskDialog ref="createTaskDialogRef" @success="goTaskList" />
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="fetchList"
      />
    </template>
  </DataTablePage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useRouter } from 'vue-router'
import type { DatasetRespVO } from '@/api/data/dataset'
import { useDatasetList } from '../composables/useDatasetList'
import DatasetListFilter from './DatasetListFilter.vue'
import DatasetTable from './DatasetTable.vue'
import CreateTaskDialog from '@/views/data-label/task/CreateTaskDialog.vue'

const router = useRouter()

const { list, loading, total, queryParams, fetchList, handleQuery, resetQuery, remove } =
  useDatasetList()

// 首次进入列表页自动拉取数据，避免需手动点击「查询」才有数据
onMounted(() => fetchList())

const openCreate = () => router.push({ path: '/dataset', query: { view: 'create' } })
const openDetail = (row: DatasetRespVO) =>
  router.push({ path: '/dataset', query: { view: 'detail', id: row.id } })
/** 新建送标任务弹窗（公共组件，原地创建不跳转任务页） */
const createTaskDialogRef = ref<InstanceType<typeof CreateTaskDialog>>()

/** 新建送标任务：原地打开创建弹窗（回填数据集+最新版本，数据集锁定只读） */
const createTaskForDataset = (row: DatasetRespVO) =>
  createTaskDialogRef.value?.openCreate({
    datasetNo: row.datasetNo,
    datasetVersion: row.latestVersionNo
  })

/** 任务创建成功：跳转任务列表查看（列表页 onActivated/onMounted 会自动刷新） */
const goTaskList = () => router.push({ path: '/data-labeling/taskManage' })

/** 删除数据集（仅送标数据集展示入口；composable 内含二次确认，成功后自动刷新列表） */
const deleteDataset = (row: DatasetRespVO) => {
  void remove(row)
}
</script>
