<template>
  <Dialog :loading="formLoading" v-model="visible" :title="formType === 'create' ? '创建应用' : '编辑应用'" width="560px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="88px"
    >
      <el-form-item v-if="formType === 'update'" label="业务标识" prop="appCode"
      ><el-input
        v-model="formData.appCode"
        :disabled="formType === 'update'"
        placeholder="如 tms-partner-a"
      /></el-form-item>
      <el-form-item label="应用名称" prop="appName"
      ><el-input v-model="formData.appName" placeholder="请输入应用名称"
      /></el-form-item>
      <el-form-item label="描述" prop="description"
      ><el-input
        v-model="formData.description"
        type="textarea"
        :rows="3"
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
import * as AppApi from '@/api/open/application'

const emit = defineEmits<{ success: []; secret: [data: AppApi.AppSecretRespVO] }>()
const visible = ref(false)
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref()
const formData = reactive<AppApi.AppSaveReqVO>({ appCode: '', appName: '', description: '' })
const formRules = computed(() => ({
  ...(formType.value === 'update'
    ? { appCode: [{ required: true, message: '业务标识不能为空', trigger: 'blur' }] }
    : {}),
  appName: [{ required: true, message: '应用名称不能为空', trigger: 'blur' }]
}))

const resetForm = () => {
  formData.id = undefined
  formData.appCode = ''
  formData.appName = ''
  formData.description = ''
  formRef.value?.resetFields()
}

const open = async (type: 'create' | 'update', row?: AppApi.AppRespVO) => {
  visible.value = true
  formType.value = type
  resetForm()
  if (type === 'update' && row?.id) {
    formLoading.value = true
    try {
      const detail = await AppApi.getApp(row.id)
      Object.assign(formData, detail)
    } finally {
      formLoading.value = false
    }
  }
}

const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  formLoading.value = true
  try {
    if (formType.value === 'create') {
      const data = await AppApi.createApp({
        appName: formData.appName,
        description: formData.description
      })
      emit('secret', data)
    } else {
      await AppApi.updateApp({
        id: formData.id,
        appCode: formData.appCode,
        appName: formData.appName,
        description: formData.description
      })
    }
    emit('success')
    visible.value = false
  } finally {
    formLoading.value = false
  }
}

defineExpose({ open })
</script>
