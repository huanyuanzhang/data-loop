<template>
  <AppDialog
    v-model="visible"
    :title="formType === 'create' ? '新建测试计划' : '编辑测试计划'"
    width="760px"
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
          placeholder="如：L4编队-天津高速-1027"
          clearable
        />
      </el-form-item>
      <el-form-item label="选择用例" prop="caseIds">
        <CasePickerTree
          v-if="visible"
          :key="pickerVersion"
          v-model="formData.caseIds"
          :disable-disabled="formType === 'create'"
        />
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
import * as CaseApi from '@/api/tc/case'
import * as TestPlanApi from '@/api/tc/testPlan'
import CasePickerTree from './CasePickerTree.vue'

defineOptions({ name: 'TestPlanForm' })

const message = useMessage()
const emit = defineEmits<{ success: [planNo?: string] }>()

const visible = ref(false)
const pickerVersion = ref(0)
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

const formData = reactive<{ name: string; caseIds: number[] }>({
  name: '',
  caseIds: []
})

const validateCases = (_rule: unknown, value: number[], callback: (error?: Error) => void) => {
  if (!value || value.length === 0) {
    callback(new Error('请至少选择 1 条用例'))
    return
  }
  callback()
}

const formRules = {
  name: [{ required: true, message: '请填写计划名称', trigger: 'blur' }],
  caseIds: [{ required: true, validator: validateCases, trigger: 'change' }]
}

const open = async (type: 'create' | 'update', targetPlanNo?: string) => {
  pickerVersion.value++
  const session = ++formSession
  visible.value = true
  ready.value = false
  loading.value = true
  formType.value = type
  planNo.value = targetPlanNo || ''
  resetForm()
  try {
    if (type === 'update' && targetPlanNo) {
      const detail = await TestPlanApi.getTestPlanDetail(targetPlanNo)
      if (session !== formSession || !visible.value) return
      formData.name = detail.name
      formData.caseIds = (detail.cases || []).map((item) => item.id)
    }
    if (session === formSession && visible.value) ready.value = true
  } finally {
    if (session === formSession) loading.value = false
  }
}

/** 从用例库带选中用例直接打开新建 */
const openWithCases = async (caseIds: number[]) => {
  void open('create')
  const session = formSession
  ready.value = false
  loading.value = true
  try {
    const cases = await Promise.all([...new Set(caseIds)].map((id) => CaseApi.getCase(id)))
    if (session !== formSession || !visible.value) return
    formData.caseIds = cases.filter((item) => item.enabled).map((item) => item.id)
    if (formData.caseIds.length < cases.length) message.warning('已排除停用用例，请确认所选用例')
    ready.value = true
  } finally {
    if (session === formSession) loading.value = false
  }
}
defineExpose({ open, openWithCases })

const resetForm = () => {
  formData.name = ''
  formData.caseIds = []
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
      const ids = [...formData.caseIds]
      const cases = await Promise.all(ids.map((id) => CaseApi.getCase(id)))
      if (session !== formSession || !visible.value) return
      if (cases.some((item) => !item.enabled)) {
        message.warning('所选用例包含停用用例，请移除后重新提交')
        return
      }
      const createdPlanNo = await TestPlanApi.createTestPlan({
        name: formData.name,
        caseIds: ids
      })
      message.success(`已生成测试计划：${createdPlanNo}`)
      visible.value = false
      emit('success', createdPlanNo)
    } else {
      await TestPlanApi.updateTestPlan(planNo.value, {
        name: formData.name,
        caseIds: formData.caseIds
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
