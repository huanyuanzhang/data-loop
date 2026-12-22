<template>
  <AppDialog
    :model-value="visible"
    :title="mode === 'create' ? '新增目录' : '编辑目录'"
    width="520px"
    @close="handleClose"
    :loading="(submitting)">
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="100px"
      label-position="right"
    >
      <el-form-item v-if="mode === 'create' && parentName" label="上级目录">
        <el-input :model-value="parentName" disabled />
      </el-form-item>
      <el-form-item label="目录名称" prop="categoryName">
        <el-input v-model="form.categoryName" placeholder="请输入目录名称" maxlength="50" />
      </el-form-item>
      <el-form-item v-if="mode === 'create'" label="目录编码" prop="categoryCode">
        <el-input v-model="form.categoryCode" placeholder="请输入目录编码，如 cate_xxx" maxlength="30" />
      </el-form-item>
      <el-form-item label="排序号" prop="sortOrder">
        <el-input-number v-model="form.sortOrder" :min="0" :max="9999" controls-position="right" placeholder="可选" />
      </el-form-item>
      <el-form-item label="描述" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          placeholder="可选，请输入目录描述"
          maxlength="200"
          show-word-limit
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(submitting)" @click="handleClose">取消</el-button>
      <el-button :disabled="(submitting)" type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, reactive, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import type { CatalogCategory, CategorySaveReq } from '@/types/label/catalog'

defineOptions({ name: 'CategoryDialog' })

const props = withDefaults(defineProps<{
  visible: boolean
  mode: 'create' | 'edit'
  parentCode?: string
  parentName?: string
  category?: CatalogCategory | null
}>(), {
  parentCode: '',
  parentName: '',
  category: null
})

const emit = defineEmits<{
  submit: [data: CategorySaveReq, done: () => void]
  close: []
}>()

const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = reactive({
  categoryName: '',
  categoryCode: '',
  sortOrder: undefined as number | undefined,
  description: ''
})

const rules: FormRules = {
  categoryName: [
    { required: true, message: '请输入目录名称', trigger: 'blur' },
    { max: 50, message: '目录名称不超过 50 个字符', trigger: 'blur' }
  ],
  categoryCode: [
    { required: true, message: '请输入目录编码', trigger: 'blur' },
    { pattern: /^cate_[a-z0-9_]+$/, message: '必须以cate_ 开头，且只能为小写字母、数字、下划线', trigger: 'blur' }
  ]
}

watch(() => props.visible, (val) => {
  if (!val) return
  if (props.mode === 'edit' && props.category) {
    form.categoryName = props.category.categoryName
    form.sortOrder = props.category.sortOrder
    form.description = props.category.description || ''
  } else {
    form.categoryName = ''
    form.categoryCode = ''
    form.sortOrder = undefined
    form.description = ''
  }
})

function handleClose() {
  formRef.value?.resetFields()
  emit('close')
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  const done = () => {
    submitting.value = false
  }
  const payload: CategorySaveReq = {
    parentCategoryCode: props.mode === 'create' ? props.parentCode : (props.category?.parentCategoryCode ?? ''),
    categoryCode: props.mode === 'create' ? form.categoryCode : (props.category?.categoryCode ?? ''),
    categoryName: form.categoryName,
    sortOrder: form.sortOrder,
    description: form.description || undefined,
    saveMode: props.mode === 'create' ? 'CREATE' : 'UPDATE'
  }
  emit('submit', payload, done)
}
</script>
