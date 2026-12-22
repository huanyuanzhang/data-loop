<template>
  <Dialog
    :loading="formLoading"
    v-model="visible"
    :title="formType === 'create' ? '创建服务组' : '编辑服务组'"
    width="620px"
  >
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="88px"
    >
      <el-form-item label="名称" prop="name"
      ><el-input v-model="formData.name" placeholder="请输入服务组名称"
      /></el-form-item>
      <el-form-item label="描述" prop="description"
      ><el-input
        v-model="formData.description"
        type="textarea"
        :rows="4"
        placeholder="请输入描述"
      /></el-form-item>
    </el-form>
    <template #footer
    ><el-button :loading="formLoading" :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button
    ><el-button :disabled="formLoading" @click="visible = false">取 消</el-button></template
    >
  </Dialog>
</template>

<script lang="ts" setup>
import { reactive, ref } from 'vue'
import * as GroupApi from '@/api/open/serviceGroup'

const emit = defineEmits<{ success: [] }>()
const visible = ref(false)
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref()
const formData = reactive<GroupApi.ServiceGroupSaveReqVO>({ name: '', description: '' })
const formRules = reactive({
  name: [{ required: true, message: '服务组名称不能为空', trigger: 'blur' }]
})

const resetForm = () => {
  Object.assign(formData, { id: undefined, name: '', description: '' })
  formRef.value?.resetFields()
}

const open = async (type: 'create' | 'update', row?: GroupApi.ServiceGroupRespVO) => {
  visible.value = true
  formType.value = type
  resetForm()
  if (type === 'update' && row?.id) {
    formLoading.value = true
    try {
      Object.assign(formData, await GroupApi.getServiceGroup(row.id))
    } finally {
      formLoading.value = false
    }
  }
}

const submitForm = async () => {
  if (!(await formRef.value?.validate())) return
  formLoading.value = true
  try {
    if (formType.value === 'create') await GroupApi.createServiceGroup(formData)
    else await GroupApi.updateServiceGroup(formData)
    emit('success')
    visible.value = false
  } finally {
    formLoading.value = false
  }
}

defineExpose({ open })
</script>
