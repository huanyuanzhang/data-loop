<template>
  <Dialog v-model="visible" title="授予服务组权限" width="620px" :loading="(loading)">
    <el-form ref="formRef" :model="formData" :rules="formRules" label-width="90px">
      <el-form-item label="服务组" prop="groupId"
      ><el-select
        v-model="formData.groupId"
        class="w-full"
        filterable
        placeholder="选择要授予的服务组"
      ><el-option
        v-for="item in candidates"
        :key="item.id"
        :label="`${item.name}${item.enabledStatus === 2 ? '（已禁用）' : ''}`"
        :value="item.id!"
        :disabled="item.enabledStatus === 2" /></el-select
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
import type { ServiceGroupRespVO } from '@/api/open/serviceGroup'
import { toIsoDateTime } from '../shared'

const props = defineProps<{
  modelValue: boolean
  groups: ServiceGroupRespVO[]
  authorizedIds: Set<number>
  loading?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submit: [data: { groupId: number; expireAt?: string }]
}>()
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})
const formRef = ref()
const formData = reactive<{ groupId: number; expireAt?: string }>({
  groupId: 0,
  expireAt: undefined
})
const candidates = computed(() =>
  props.groups.filter((item) => item.id != null && !props.authorizedIds.has(item.id))
)
const formRules = { groupId: [{ required: true, message: '请选择服务组', trigger: 'change' }] }

const submitForm = async () => {
  if (!(await formRef.value?.validate()) || !formData.groupId) return
  emit('submit', { groupId: formData.groupId, expireAt: toIsoDateTime(formData.expireAt) })
}
</script>
