<template>
  <AppDialog v-model="visible" title="移动用例" width="560px" :loading="submitting">
    <el-form :model="form" label-width="120px">
      <el-form-item label="目标用例集" prop="setId">
        <el-select v-model="form.setId" placeholder="请选择用例集" filterable @change="handleSetChange">
          <el-option v-for="item in setOptions" :key="item.id" :label="item.name" :value="item.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="层级1类别">
        <el-select
          v-model="form.categoryL1"
          placeholder="不设置表示集下扁平直挂"
          clearable
          :disabled="!form.setId"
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
      <el-form-item v-if="form.categoryL1" label="层级2类别">
        <el-select v-model="form.categoryL2" placeholder="不设置表示挂在层级1类别下" clearable>
          <el-option
            v-for="item in l2Options"
            :key="item.id"
            :label="`${item.code} ${item.name}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>
      <p class="form-tip">将移动 {{ ids.length }} 条用例；层级类别可留空。</p>
    </el-form>
    <template #footer>
      <el-button :disabled="submitting" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">移动</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as CaseApi from '@/api/tc/case'
import * as CaseSetApi from '@/api/tc/set'

defineOptions({ name: 'CaseMoveDialog' })

const message = useMessage()
const emit = defineEmits<{ success: [] }>()

const visible = ref(false)
const submitting = ref(false)
const ids = ref<number[]>([])
const setOptions = ref<CaseSetApi.CaseSetVO[]>([])
const l1Options = ref<CaseSetApi.CategoryNode[]>([])
const l2Options = ref<CaseSetApi.CategoryNode[]>([])

const form = reactive({
  setId: undefined as number | undefined,
  categoryL1: undefined as number | undefined,
  categoryL2: undefined as number | undefined
})

const open = async (caseIds: number[]) => {
  visible.value = true
  ids.value = caseIds
  form.setId = undefined
  form.categoryL1 = undefined
  form.categoryL2 = undefined
  l1Options.value = []
  l2Options.value = []
  const data = await CaseSetApi.getCaseSetTree({ pageNo: 1, pageSize: 200 })
  setOptions.value = data.list || []
}
defineExpose({ open })

const handleSetChange = () => {
  const set = setOptions.value.find((item) => item.id === form.setId)
  l1Options.value = set?.categories || []
  l2Options.value = []
  form.categoryL1 = undefined
  form.categoryL2 = undefined
}

const handleL1Change = () => {
  const l1 = l1Options.value.find((item) => item.id === form.categoryL1)
  l2Options.value = l1?.children || []
  form.categoryL2 = undefined
}

const submit = async () => {
  if (!ids.value.length) return
  submitting.value = true
  try {
    await CaseApi.moveCases({
      ids: ids.value,
      setId: form.setId,
      categoryId: form.categoryL2 || form.categoryL1 || null
    })
    message.success('移动成功')
    visible.value = false
    emit('success')
  } finally {
    submitting.value = false
  }
}
</script>

<style lang="scss" scoped>
.form-tip {
  margin: 0 0 0 120px;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
}
</style>