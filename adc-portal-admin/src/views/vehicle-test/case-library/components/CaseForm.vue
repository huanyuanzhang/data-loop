<template>
  <AppDialog
    v-model="visible"
    :title="formType === 'create' ? '新建用例' : '编辑用例'"
    width="720px"
    :loading="formLoading"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      v-loading="loading"
      :model="formData"
      :rules="formRules"
      label-width="140px"
    >
      <el-form-item label="用例集" prop="setId">
        <el-select
          v-model="formData.setId"
          :disabled="formType === 'update'"
          placeholder="请选择用例集"
          filterable
          @change="handleSetChange"
        >
          <el-option
            v-for="item in setOptions"
            :key="item.id"
            :label="item.name"
            :value="item.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="层级1类别" prop="categoryL1">
        <el-select
          v-model="formData.categoryL1"
          placeholder="不设置表示集下扁平直挂"
          clearable
          :disabled="!formData.setId"
          @change="handleL1Change"
        >
          <el-option
            v-for="item in l1Options"
            :key="item.id"
            :label="`${item.code} ${item.name}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item v-if="formData.categoryL1" label="层级2类别" prop="categoryL2">
        <el-select
          v-model="formData.categoryL2"
          placeholder="不设置表示挂在层级1类别下"
          clearable
          @change="handleL2Change"
        >
          <el-option
            v-for="item in l2Options"
            :key="item.id"
            :label="`${item.code} ${item.name}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="用例编码" prop="caseCode">
        <el-input
          v-model="formData.caseCode"
          placeholder="如 AD-102-001，集内不可重复"
          clearable
        />
      </el-form-item>
      <el-form-item label="用例名称" prop="name">
        <el-input v-model="formData.name" placeholder="如：静态组队" clearable />
      </el-form-item>
      <el-form-item label="状态">
        <el-switch v-model="formData.enabled" active-text="启用" inactive-text="停用" />
      </el-form-item>
      <el-form-item label="功能描述" prop="funcDesc">
        <el-input
          v-model="formData.funcDesc"
          type="textarea"
          :rows="2"
          maxlength="500"
          show-word-limit
          placeholder="填写该用例对应的功能描述"
        />
      </el-form-item>
      <el-form-item label="测试步骤（方法）" prop="steps">
        <el-input
          v-model="formData.steps"
          type="textarea"
          :rows="4"
          maxlength="2000"
          show-word-limit
          placeholder="每行一条，如：1. 领航车辆和跟随车保持静止"
        />
      </el-form-item>
      <el-form-item label="预期结果" prop="expected">
        <el-input
          v-model="formData.expected"
          type="textarea"
          :rows="3"
          maxlength="1000"
          show-word-limit
          placeholder="如：领航车辆和跟随车辆进入编队模式"
        />
      </el-form-item>
      <p v-if="clipCount > 0" class="form-tip">
        该用例已积累 {{ clipCount }} 个 Clip，状态仅可改为「停用」，不可删除。
      </p>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="formLoading" @click="submitForm">保存</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as CaseApi from '@/api/tc/case'
import * as CaseSetApi from '@/api/tc/set'

defineOptions({ name: 'CaseForm' })

const message = useMessage()
const emit = defineEmits<{ success: [] }>()

const visible = ref(false)
const loading = ref(false)
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const caseId = ref<number>()
const clipCount = ref(0)
const formRef = ref()

const setOptions = ref<CaseSetApi.CaseSetVO[]>([])
const l1Options = ref<CaseSetApi.CategoryNode[]>([])
const l2Options = ref<CaseSetApi.CategoryNode[]>([])

const formData = reactive({
  setId: undefined as number | undefined,
  categoryL1: undefined as number | undefined,
  categoryL2: undefined as number | undefined,
  caseCode: '',
  name: '',
  enabled: true,
  funcDesc: '',
  steps: '',
  expected: ''
})

// 测试步骤、预期结果按业务要求为非必填，留空直接提交空串
const formRules = {
  setId: [{ required: true, message: '请选择用例集', trigger: 'change' }],
  caseCode: [{ required: true, message: '请输入用例编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入用例名称', trigger: 'blur' }]
}

const loadSetOptions = async () => {
  const data = await CaseSetApi.getCaseSetTree({ pageNo: 1, pageSize: 200 })
  setOptions.value = data.list || []
}

const handleSetChange = () => {
  const set = setOptions.value.find((item) => item.id === formData.setId)
  l1Options.value = set?.categories || []
  formData.categoryL1 = undefined
  formData.categoryL2 = undefined
  l2Options.value = []
}

const handleL1Change = () => {
  const l1 = l1Options.value.find((item) => item.id === formData.categoryL1)
  l2Options.value = l1?.children || []
  formData.categoryL2 = undefined
}

/** 新建时按「二级类别编码 + 三位序号」自动生成用例编码（编码为空时） */
const handleL2Change = async () => {
  if (formType.value !== 'create' || !formData.categoryL2 || formData.caseCode.trim()) return
  const l2 = l2Options.value.find((item) => item.id === formData.categoryL2)
  if (!l2 || !formData.setId) return
  const base = `${l2.code}-`
  const data = await CaseApi.getCasePage({ setId: formData.setId, pageNo: 1, pageSize: 200 })
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^${escaped}(\\d+)$`)
  let max = 0
  ;(data.list || []).forEach((item) => {
    const matched = pattern.exec(item.caseCode)
    if (matched) max = Math.max(max, Number(matched[1]))
  })
  formData.caseCode = base + String(max + 1).padStart(3, '0')
}

const open = async (type: 'create' | 'update', id?: number, presetSetId?: number) => {
  visible.value = true
  formType.value = type
  caseId.value = id
  resetForm()
  await loadSetOptions()
  if (presetSetId) {
    formData.setId = presetSetId
    handleSetChange()
  }
  if (type === 'update' && id) {
    loading.value = true
    try {
      const detail = await CaseApi.getCase(id)
      clipCount.value = detail.clipCount || 0
      formData.setId = detail.setId
      handleSetChange()
      formData.caseCode = detail.caseCode
      formData.name = detail.name
      formData.enabled = detail.enabled
      formData.funcDesc = detail.funcDesc || ''
      formData.steps = detail.steps || ''
      formData.expected = detail.expected || ''
      applyCategory(detail.categoryId)
    } finally {
      loading.value = false
    }
  }
}
defineExpose({ open })

/** 按类别 ID 反推一级 / 二级下拉 */
const applyCategory = (categoryId: number | null) => {
  if (!categoryId) return
  const l1 = l1Options.value.find((item) => item.id === categoryId)
  if (l1) {
    formData.categoryL1 = l1.id
    l2Options.value = l1.children || []
    return
  }
  for (const candidate of l1Options.value) {
    const l2 = (candidate.children || []).find((item) => item.id === categoryId)
    if (l2) {
      formData.categoryL1 = candidate.id
      l2Options.value = candidate.children || []
      formData.categoryL2 = l2.id
      return
    }
  }
}

const resetForm = () => {
  formData.setId = undefined
  formData.categoryL1 = undefined
  formData.categoryL2 = undefined
  formData.caseCode = ''
  formData.name = ''
  formData.enabled = true
  formData.funcDesc = ''
  formData.steps = ''
  formData.expected = ''
  l1Options.value = []
  l2Options.value = []
  clipCount.value = 0
  formRef.value?.resetFields()
}

const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  const categoryId = formData.categoryL2 || formData.categoryL1 || null
  formLoading.value = true
  try {
    if (formType.value === 'create') {
      await CaseApi.createCase({
        setId: formData.setId!,
        categoryId,
        caseCode: formData.caseCode,
        name: formData.name,
        enabled: formData.enabled,
        funcDesc: formData.funcDesc,
        steps: formData.steps,
        expected: formData.expected
      })
      message.success('新建成功')
    } else {
      await CaseApi.updateCase(caseId.value!, {
        categoryId,
        caseCode: formData.caseCode,
        name: formData.name,
        enabled: formData.enabled,
        funcDesc: formData.funcDesc,
        steps: formData.steps,
        expected: formData.expected
      })
      message.success('保存成功')
    }
    visible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>

<style lang="scss" scoped>
.form-tip {
  margin: 0 0 0 140px;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
}
</style>