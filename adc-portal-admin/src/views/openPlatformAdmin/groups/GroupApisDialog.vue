<template>
  <Dialog
    :loading="adding || removing"
    v-model="visible"
    :title="`管理组内 API · ${group?.name || ''}`"
    width="820px"
    :scroll="true"
    max-height="calc(100vh - 180px)"
  >
    <el-alert
      v-if="group?.enabledStatus === 2"
      class="mb-15px"
      type="warning"
      show-icon
      :closable="false"
      title="该服务组当前为禁用状态，组内 API 对所有应用均不可调用，启用后自动恢复。"
    />
    <div class="mb-15px flex items-center gap-10px"
    ><el-select
      v-model="selectedApiId"
      class="flex-1"
      filterable
      clearable
      placeholder="选择要添加的 API"
    ><el-option
      v-for="api in candidates"
      :key="api.id"
      :label="`${api.name}（${api.method} /open${api.path}）`"
      :value="api.id!" /></el-select
    ><el-button type="primary" :loading="adding" @click="handleAdd">添加</el-button></div
    >
    <el-table v-loading="loading" :data="groupApis" size="small" border>
      <el-table-column label="名称" prop="name" min-width="200" /><el-table-column
        label="路径"
        prop="path"
        min-width="240"
      ><template #default="{ row }"
      ><code>/open{{ row.path }}</code></template
      ></el-table-column
      ><el-table-column label="方法" prop="method" width="90" /><el-table-column
        label="状态"
        width="100"
      ><template #default="{ row }"
      ><el-tag class="portal-status-chip" effect="light" :type="row.publishedStatus === 2 ? 'success' : row.publishedStatus === 3 ? 'danger' : 'warning'">{{
        row.publishedStatus === 2 ? '已发布' : row.publishedStatus === 3 ? '已下架' : '草稿'
      }}</el-tag></template
      ></el-table-column
      ><el-table-column fixed="right" label="操作" width="90"
      ><template #default="{ row }"
      ><el-button link type="danger" :disabled="adding || removing" @click="handleRemove(row)">移除</el-button></template
      ></el-table-column
      >
    </el-table>
    <template #footer><el-button :disabled="adding || removing" @click="visible = false">完成</el-button></template>
  </Dialog>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import type { ApiRespVO } from '@/api/open/api'
import * as ApiApi from '@/api/open/api'
import * as GroupApi from '@/api/open/serviceGroup'

const props = defineProps<{ modelValue: boolean; group?: GroupApi.ServiceGroupRespVO }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const message = useMessage()
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})
const loading = ref(false)
const adding = ref(false)
const removing = ref(false)
const selectedApiId = ref<number>()
const groupApis = ref<ApiRespVO[]>([])
const allApis = ref<ApiRespVO[]>([])
const candidates = computed(() =>
  allApis.value.filter((api) => api.id && !groupApis.value.some((item) => item.id === api.id))
)

const loadData = async () => {
  if (!props.group?.id) return
  loading.value = true
  try {
    const [groupList, apiPage] = await Promise.all([
      GroupApi.listGroupApis(props.group.id),
      ApiApi.getApiPage({ pageNo: 1, pageSize: 200 })
    ])
    groupApis.value = groupList || []
    allApis.value = apiPage.list || []
  } finally {
    loading.value = false
  }
}

const handleAdd = async () => {
  if (!props.group?.id || !selectedApiId.value) {
    message.warning('请先选择 API')
    return
  }
  adding.value = true
  try {
    await GroupApi.addApiToGroup(props.group.id, selectedApiId.value)
    message.success('已添加到服务组，相关应用鉴权缓存已失效')
    selectedApiId.value = undefined
    await loadData()
  } finally {
    adding.value = false
  }
}

const handleRemove = async (row: ApiRespVO) => {
  if (!props.group?.id || !row.id) return
  try {
    await message.confirm('移除后该组已授权应用将无法调用该 API，确定继续吗？')
    removing.value = true
    await GroupApi.removeApiFromGroup(props.group.id, row.id)
    message.success('已从服务组移除，相关应用鉴权缓存已失效')
    await loadData()
  } catch {} finally { removing.value = false }
}

watch(
  () => [props.modelValue, props.group?.id],
  ([open]) => {
    if (open) loadData()
  },
  { immediate: true }
)
</script>
