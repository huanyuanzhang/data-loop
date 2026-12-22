<template>
  <AppDialog v-model="visible" title="关联到测试计划" width="560px" :loading="submitting">
    <el-form label-width="120px">
      <el-form-item label="选择测试计划" required>
        <el-select
          v-model="planNo"
          placeholder="搜索计划 ID / 名称"
          filterable
          remote
          :remote-method="searchPlans"
          :loading="loading"
          no-data-text="没有匹配的测试计划"
        >
          <el-option
            v-for="item in planOptions"
            :key="item.planNo"
            :label="`${item.planNo}  ${item.name}`"
            :value="item.planNo"
          />
        </el-select>
      </el-form-item>
      <p class="form-tip">将关联 {{ ids.length }} 条用例；已在该计划中的用例会自动跳过。</p>
    </el-form>
    <template #footer>
      <el-button :disabled="submitting" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="!planNo" @click="submit">
        确认关联
      </el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as CaseApi from '@/api/tc/case'
import * as TestPlanApi from '@/api/tc/testPlan'

defineOptions({ name: 'CaseLinkDialog' })

const message = useMessage()
const emit = defineEmits<{ success: [] }>()

const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)
const ids = ref<number[]>([])
const planNo = ref('')
const planOptions = ref<TestPlanApi.TestPlanVO[]>([])

let searchRequest = 0
watch(
  visible,
  (value) => {
    if (!value) {
      searchRequest++
      loading.value = false
    }
  },
  { flush: 'sync' }
)
onBeforeUnmount(() => {
  searchRequest++
})

const searchPlans = async (keyword: string) => {
  const request = ++searchRequest
  loading.value = true
  try {
    const data = await TestPlanApi.getTestPlanPage({
      keyword: keyword || undefined,
      pageNo: 1,
      pageSize: 50
    })
    if (request !== searchRequest || !visible.value) return
    planOptions.value = data.list || []
  } finally {
    if (request === searchRequest) loading.value = false
  }
}

const open = async (caseIds: number[]) => {
  visible.value = true
  ids.value = caseIds
  planNo.value = ''
  planOptions.value = []
  await searchPlans('')
}
defineExpose({ open })

const submit = async () => {
  submitting.value = true
  try {
    const result = await CaseApi.linkCasesToPlan({ ids: ids.value, planNo: planNo.value })
    const added = result?.added?.length || 0
    const existing = result?.existing?.length || 0
    message.success(
      existing > 0 ? `已关联 ${added} 条，${existing} 条已在该计划中已跳过` : `已关联 ${added} 条`
    )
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
