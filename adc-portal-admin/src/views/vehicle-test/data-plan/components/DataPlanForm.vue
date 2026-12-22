<template>
  <AppDialog
    v-model="visible"
    :title="formType === 'create' ? '新建数采计划' : '编辑数采计划'"
    width="640px"
    :loading="formLoading"
    @closed="handleClosed"
  >
    <el-form
      ref="formRef"
      v-loading="loading"
      :model="formData"
      :rules="formRules"
      label-width="100px"
    >
      <el-form-item label="计划名称" prop="name">
        <el-input
          v-model="formData.name"
          maxlength="50"
          show-word-limit
          placeholder="如：10-27 夜间高速数采"
          clearable
        />
      </el-form-item>
      <el-form-item label="数据需求" prop="demandIds">
        <el-select
          v-model="formData.demandIds"
          multiple
          filterable
          remote
          :remote-method="searchDemands"
          :loading="demandLoading"
          collapse-tags
          collapse-tags-tooltip
          placeholder="按需求名称搜索，至少选择 1 项"
          no-data-text="没有匹配的数据需求"
        >
          <template #tag>
            <el-tag
              v-for="id in formData.demandIds"
              :key="id"
              closable
              @close="formData.demandIds = formData.demandIds.filter((value) => value !== id)"
            >
              {{ id }} {{ demandCache.get(id)?.name || id }}
            </el-tag>
          </template>
          <el-option
            v-for="item in demandOptions"
            :key="item.id"
            :label="`${item.id}  ${item.name}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>
      <p class="form-tip"> 计划 ID 由系统自动生成，生成后可在计划详情中复制 ID 或名称。 </p>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" @click="visible = false">取消</el-button>
      <el-button
        type="primary"
        :loading="formLoading"
        :disabled="loading || !ready"
        @click="submitForm"
      >
        {{ formType === 'create' ? '生成计划' : '保存' }}
      </el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as DataPlanApi from '@/api/tc/dataPlan'
import { getRequirementPage } from '@/api/data-label/requirement'
import type { RequirementRespVO } from '@/api/data-label/requirement'

defineOptions({ name: 'DataPlanForm' })

const message = useMessage()
const emit = defineEmits<{ success: [planNo?: string] }>()

interface DemandOption {
  id: string
  name: string
}

const visible = ref(false)
const loading = ref(false)
const ready = ref(false)
let formSession = 0
watch(
  visible,
  (value) => {
    if (!value) {
      formSession++
      ready.value = false
      loading.value = false
    }
  },
  { flush: 'sync' }
)
onBeforeUnmount(() => {
  formSession++
})
const handleClosed = () => {
  if (!visible.value) resetForm()
}
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const planNo = ref('')
const formRef = ref()
const demandOptions = ref<DemandOption[]>([])
const demandLoading = ref(false)
const demandCache = reactive(new Map<string, DemandOption>())
let demandRequest = 0

const formData = reactive<{ name: string; demandIds: string[] }>({
  name: '',
  demandIds: []
})

const validateDemands = (_rule: unknown, value: string[], callback: (error?: Error) => void) => {
  if (!value || value.length === 0) {
    callback(new Error('请至少关联 1 个数据需求'))
    return
  }
  callback()
}

const formRules = {
  name: [{ required: true, message: '请填写计划名称', trigger: 'blur' }],
  demandIds: [{ required: true, validator: validateDemands, trigger: 'change' }]
}

const mergeOptions = (rows: DemandOption[]) => {
  rows.forEach((row) => demandCache.set(row.id, row))
}

const searchDemands = async (keyword: string) => {
  const request = ++demandRequest
  const session = formSession
  demandLoading.value = true
  try {
    const res = await getRequirementPage({ name: keyword || undefined, pageNo: 1, pageSize: 50 })
    const rows = (res?.data?.list || []) as RequirementRespVO[]
    if (request !== demandRequest || session !== formSession || !visible.value) return
    demandOptions.value = rows.map((row) => ({ id: String(row.id), name: row.name }))
    mergeOptions(demandOptions.value)
  } finally {
    if (request === demandRequest && session === formSession) demandLoading.value = false
  }
}

const open = async (type: 'create' | 'update', targetPlanNo?: string) => {
  const session = ++formSession
  visible.value = true
  ready.value = false
  loading.value = true
  formType.value = type
  planNo.value = targetPlanNo || ''
  resetForm()
  try {
    // 详情不依赖候选搜索，打开后立即加载并锁定提交。
    if (type === 'update' && targetPlanNo) {
      const detail = await DataPlanApi.getDataPlanDetail(targetPlanNo)
      if (session !== formSession || !visible.value) return
      formData.name = detail.name
      formData.demandIds = (detail.demands || []).map((item) => item.demandId)
      mergeOptions(
        (detail.demands || []).map((item) => ({ id: item.demandId, name: item.demandName }))
      )
    }
    if (session !== formSession || !visible.value) return
    await searchDemands('')
    if (session === formSession && visible.value) ready.value = true
  } finally {
    if (session === formSession) loading.value = false
  }
}
defineExpose({ open })

const resetForm = () => {
  formData.name = ''
  formData.demandIds = []
  demandRequest++
  demandLoading.value = false
  demandCache.clear()
  demandOptions.value = []
  formRef.value?.resetFields()
}

const submitForm = async () => {
  if (loading.value || !ready.value || formLoading.value || !visible.value) return
  const session = formSession
  formLoading.value = true
  try {
    const valid = await formRef.value?.validate()
    if (!valid || session !== formSession || !visible.value || !ready.value) return
    if (formType.value === 'create') {
      const createdPlanNo = await DataPlanApi.createDataPlan({
        name: formData.name,
        demandIds: formData.demandIds
      })
      message.success(`已生成数采计划：${createdPlanNo}`)
      visible.value = false
      emit('success', createdPlanNo)
    } else {
      await DataPlanApi.updateDataPlan(planNo.value, {
        name: formData.name,
        demandIds: formData.demandIds
      })
      message.success('保存成功')
      visible.value = false
      emit('success', planNo.value)
    }
  } finally {
    formLoading.value = false
  }
}
</script>

<style lang="scss" scoped>
.form-tip {
  margin: 0 0 0 100px;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
}
</style>
