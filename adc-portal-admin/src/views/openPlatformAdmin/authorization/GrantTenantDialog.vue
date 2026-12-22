<template>
  <Dialog v-model="visible" title="授予租户权限" width="620px" :loading="(loading)">
    <el-form ref="formRef" :model="formData" :rules="formRules" label-width="90px">
      <el-form-item label="租户" prop="tenantId"
      ><el-select
        v-model="formData.tenantId"
        class="w-full"
        filterable
        clearable
        :loading="tenantLoading"
        placeholder="请选择租户"
      ><el-option
        v-for="tenant in tenants"
        :key="tenant.id"
        :label="`${tenant.name}（ID: ${tenant.id}）${authorizedIds.has(tenant.id) ? '（已授权）' : ''}`"
        :value="tenant.id"
        :disabled="authorizedIds.has(tenant.id)" /></el-select
      ></el-form-item>
      <el-form-item label="过期时间" prop="expireAt"
      ><el-date-picker
        v-model="formData.expireAt"
        class="w-full"
        type="datetime"
        value-format="YYYY-MM-DD HH:mm:ss"
        placeholder="永不过期"
      /></el-form-item>
    </el-form>
    <template #footer
    ><el-button :disabled="(loading)" :loading="loading" type="primary" @click="submitForm">确 定</el-button
    ><el-button :disabled="(loading)" @click="visible = false">取 消</el-button></template
    >
  </Dialog>
</template>

<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import type { TenantVO } from '@/api/system/tenant'
import { toIsoDateTime } from '../shared'

const props = defineProps<{
  modelValue: boolean
  authorizedIds: Set<number>
  tenants: TenantVO[]
  loading?: boolean
  tenantLoading?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submit: [data: { tenantId: number; expireAt?: string }]
}>()
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})
const message = useMessage()
const formRef = ref()
const formData = reactive<{ tenantId?: number; expireAt?: string }>({
  tenantId: undefined,
  expireAt: undefined
})
const formRules = { tenantId: [{ required: true, message: '请选择租户', trigger: 'change' }] }

const submitForm = async () => {
  if (!(await formRef.value?.validate()) || !formData.tenantId) return
  if (props.authorizedIds.has(formData.tenantId)) return message.warning('该租户授权已存在')
  emit('submit', { tenantId: formData.tenantId, expireAt: toIsoDateTime(formData.expireAt) })
}
</script>
