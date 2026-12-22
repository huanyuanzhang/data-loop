<template>
  <Dialog
    :loading="formLoading"
    v-model="visible"
    :title="formType === 'create' ? '创建 API' : '编辑 API'"
    width="820px"
    :scroll="true"
    max-height="calc(80vh - 180px)"
  >
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="120px"
    >
      <el-form-item v-if="formType === 'update'" label="业务标识" prop="apiCode"
      ><el-input
        v-model="formData.apiCode"
        :disabled="formType === 'update'"
        placeholder="如 order.list.query"
      /></el-form-item>
      <el-form-item label="API 名称" prop="name"
      ><el-input v-model="formData.name" placeholder="如订单列表查询"
      /></el-form-item>
      <el-row :gutter="16"
      ><el-col :span="16"
      ><el-form-item label="请求路径" prop="path"
      ><el-input v-model="formData.path" placeholder="/order/list" /></el-form-item></el-col
      ><el-col :span="8"
      ><el-form-item label="方法" prop="method"
      ><el-select v-model="formData.method" class="w-full" placeholder="请选择"
      ><el-option
        v-for="method in methodOptions"
        :key="method"
        :label="method"
        :value="method" /></el-select></el-form-item></el-col
      ></el-row>
      <el-form-item label="调用类型" prop="invokeType"
      ><el-radio-group v-model="formData.invokeType"
      ><el-radio-button label="HTTP">HTTP 直连</el-radio-button
      ><el-radio-button label="FEIGN">FEIGN 服务发现</el-radio-button></el-radio-group
      ></el-form-item
      >
      <el-form-item v-if="formData.invokeType === 'HTTP'" label="后端地址" prop="serviceUrl"
      ><el-input v-model="formData.serviceUrl" placeholder="host:port，如 order-service:8080"
      /></el-form-item>
      <el-form-item v-else label="Nacos 服务名" prop="serviceName"
      ><el-input v-model="formData.serviceName" placeholder="如 order-service"
      /></el-form-item>
      <el-row :gutter="16"
      ><el-col :span="8"
      ><el-form-item label="超时毫秒" prop="timeoutMs"
      ><el-input-number
        v-model="formData.timeoutMs"
        class="w-full"
        :min="1"
        :max="300000" /></el-form-item></el-col
      ><el-col :span="16"
      ><el-form-item label="租户校验" prop="tenantCheck"
      ><el-radio-group v-model="formData.tenantCheck"
      ><el-radio :value="1">需要租户</el-radio
      ><el-radio :value="2">无需租户</el-radio></el-radio-group
      ></el-form-item
      ></el-col
      ></el-row
      >
      <el-form-item label="描述"
      ><el-input v-model="formData.description" type="textarea" :rows="2"
      /></el-form-item>
      <el-form-item label="入参定义" prop="requestSchema"
      ><el-input
        v-model="formData.requestSchema"
        type="textarea"
        :rows="7"
        spellcheck="false"
        placeholder="例如 {&quot;orderId&quot;:&quot;123&quot;}"
      /><div class="mt-5px"
      ><el-button size="small" @click="formatSchema('requestSchema')">格式化并校验</el-button
      ><span
        v-if="schemaMessages.requestSchema"
        class="ml-10px text-[var(--app-font-size-sm)]"
        :class="schemaMessages.requestSchema.bad ? 'text-danger' : 'text-success'"
      >{{ schemaMessages.requestSchema.text }}</span
      ></div
      ></el-form-item
      >
      <el-form-item label="出参定义" prop="responseSchema"
      ><el-input
        v-model="formData.responseSchema"
        type="textarea"
        :rows="7"
        spellcheck="false"
        placeholder="例如 {&quot;code&quot;:0,&quot;data&quot;:[]}"
      /><div class="mt-5px"
      ><el-button size="small" @click="formatSchema('responseSchema')">格式化并校验</el-button
      ><span
        v-if="schemaMessages.responseSchema"
        class="ml-10px text-[var(--app-font-size-sm)]"
        :class="schemaMessages.responseSchema.bad ? 'text-danger' : 'text-success'"
      >{{ schemaMessages.responseSchema.text }}</span
      ></div
      ></el-form-item
      >
    </el-form>
    <template #footer
    ><el-button :loading="formLoading" :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button
    ><el-button :disabled="formLoading" @click="visible = false">取 消</el-button></template
    >
  </Dialog>
</template>

<script lang="ts" setup>
import { reactive, ref } from 'vue'
import * as ApiApi from '@/api/open/api'
import { compactSchema, prettySchema, validateSchema } from '../shared'

const emit = defineEmits<{ success: [] }>()
const visible = ref(false)
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref()
const methodOptions = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']
const formData = reactive<ApiApi.ApiSaveReqVO>({
  apiCode: '',
  name: '',
  path: '',
  method: 'GET',
  invokeType: 'HTTP',
  serviceUrl: '',
  serviceName: '',
  timeoutMs: 5000,
  tenantCheck: 2,
  requestSchema: '',
  responseSchema: '',
  description: ''
})
const schemaMessages = reactive<Record<string, { text: string; bad?: boolean } | undefined>>({
  requestSchema: undefined,
  responseSchema: undefined
})
const formRules = computed(() => ({
  ...(formType.value === 'update'
    ? { apiCode: [{ required: true, message: '业务标识不能为空', trigger: 'blur' }] }
    : {}),
  name: [{ required: true, message: '名称不能为空', trigger: 'blur' }],
  path: [
    { required: true, message: '路径不能为空', trigger: 'blur' },
    { pattern: /^\//, message: '路径必须以 / 开头', trigger: 'blur' }
  ],
  method: [{ required: true, message: '请选择方法', trigger: 'change' }],
  invokeType: [{ required: true, message: '请选择调用类型', trigger: 'change' }],
  serviceUrl: [{ required: true, message: 'HTTP 调用时后端地址不能为空', trigger: 'blur' }],
  serviceName: [{ required: true, message: 'FEIGN 调用时服务名不能为空', trigger: 'blur' }],
  timeoutMs: [{ required: true, message: '请输入超时毫秒', trigger: 'change' }],
  tenantCheck: [{ required: true, message: '请选择租户校验方式', trigger: 'change' }],
  requestSchema: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        const error = validateSchema(value)
        callback(error ? new Error(error) : undefined)
      },
      trigger: 'blur'
    }
  ],
  responseSchema: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        const error = validateSchema(value)
        callback(error ? new Error(error) : undefined)
      },
      trigger: 'blur'
    }
  ]
}))

const resetForm = () => {
  Object.assign(formData, {
    id: undefined,
    apiCode: '',
    name: '',
    path: '',
    method: 'GET',
    invokeType: 'HTTP',
    serviceUrl: '',
    serviceName: '',
    timeoutMs: 5000,
    tenantCheck: 2,
    requestSchema: '',
    responseSchema: '',
    description: ''
  })
  schemaMessages.requestSchema = undefined
  schemaMessages.responseSchema = undefined
  formRef.value?.resetFields()
}

const open = async (type: 'create' | 'update', row?: ApiApi.ApiRespVO) => {
  visible.value = true
  formType.value = type
  resetForm()
  if (type === 'update' && row?.id) {
    formLoading.value = true
    try {
      const detail = await ApiApi.getApi(row.id)
      Object.assign(formData, {
        ...detail,
        requestSchema: prettySchema(detail.requestSchema),
        responseSchema: prettySchema(detail.responseSchema)
      })
    } finally {
      formLoading.value = false
    }
  }
}

const formatSchema = (field: 'requestSchema' | 'responseSchema') => {
  const error = validateSchema(formData[field])
  if (error) {
    schemaMessages[field] = { text: error, bad: true }
    return
  }
  formData[field] = prettySchema(formData[field])
  schemaMessages[field] = { text: 'JSON 合法' }
}

const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  const requestSchemaError = validateSchema(formData.requestSchema)
  const responseSchemaError = validateSchema(formData.responseSchema)
  if (requestSchemaError || responseSchemaError) return
  formLoading.value = true
  try {
    const data: ApiApi.ApiCreateReqVO = {
      serviceName: formData.invokeType === 'FEIGN' ? formData.serviceName : undefined,
      serviceUrl: formData.invokeType === 'HTTP' ? formData.serviceUrl : undefined,
      name: formData.name,
      path: formData.path,
      method: formData.method,
      invokeType: formData.invokeType,
      timeoutMs: formData.timeoutMs,
      tenantCheck: formData.tenantCheck,
      requestSchema: compactSchema(formData.requestSchema),
      responseSchema: compactSchema(formData.responseSchema),
      description: formData.description
    }
    if (formType.value === 'create') {
      await ApiApi.createApi(data)
    } else {
      await ApiApi.updateApi({
        ...data,
        id: formData.id,
        apiCode: formData.apiCode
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
