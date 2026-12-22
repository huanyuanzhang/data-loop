<template>
  <el-drawer v-model="visible" title="用例详情" size="560px" append-to-body>
    <div v-loading="loading" class="case-detail">
      <template v-if="detail">
        <div class="case-detail__head">
          <div class="case-detail__title">
            <span class="case-detail__code">{{ detail.caseCode }}</span>
            <span>{{ detail.name }}</span>
          </div>
          <el-tag size="small" :type="detail.enabled ? 'success' : 'info'">
            {{ detail.enabled ? '启用' : '停用' }}
          </el-tag>
        </div>

        <el-descriptions :column="1" border>
          <el-descriptions-item label="用例集">{{ detail.setName }}</el-descriptions-item>
          <el-descriptions-item label="所属层级">
            {{ detail.categoryPath || '集下直挂' }}
          </el-descriptions-item>
          <el-descriptions-item label="Clip 积累">{{ detail.clipCount }} 个</el-descriptions-item>
          <el-descriptions-item label="更新时间">{{
            formatDate(detail.updateTime)
          }}</el-descriptions-item>
        </el-descriptions>

        <section class="case-detail__section">
          <h4>功能描述</h4>
          <p>{{ detail.funcDesc || '—' }}</p>
        </section>
        <section class="case-detail__section">
          <h4>测试步骤（方法）</h4>
          <p class="pre-wrap">{{ detail.steps || '—' }}</p>
        </section>
        <section class="case-detail__section">
          <h4>预期结果</h4>
          <p class="pre-wrap">{{ detail.expected || '—' }}</p>
        </section>
      </template>
    </div>

    <template #footer>
      <div class="case-detail__footer">
        <el-button v-hasPermi="['tc:case:update']" @click="emitAction('edit')"> 编辑 </el-button>
        <el-button v-hasPermi="['tc:case:move']" @click="emitAction('move')">移动</el-button>
        <el-button v-hasPermi="['tc:case:link']" @click="emitAction('link')">
          关联测试计划
        </el-button>
        <el-button
          v-hasPermi="['tc:case:enable']"
          :disabled="(detail?.clipCount ?? 0) > 0 && !detail?.enabled"
          @click="emitAction('toggle')"
        >
          {{ detail?.enabled ? '停用' : '启用' }}
        </el-button>
        <el-button
          v-hasPermi="['tc:case:delete']"
          type="danger"
          plain
          :disabled="(detail?.clipCount ?? 0) > 0"
          @click="emitAction('delete')"
        >
          删除
        </el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script lang="ts" setup>
import * as CaseApi from '@/api/tc/case'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'CaseDetailDrawer' })

const emit = defineEmits<{
  edit: [detail: CaseApi.CaseVO]
  move: [detail: CaseApi.CaseVO]
  link: [detail: CaseApi.CaseVO]
  toggle: [detail: CaseApi.CaseVO]
  delete: [detail: CaseApi.CaseVO]
}>()

const visible = ref(false)
const loading = ref(false)
const detail = ref<CaseApi.CaseVO>()

let detailRequest = 0
watch(
  visible,
  (value) => {
    if (!value) {
      detailRequest++
      detail.value = undefined
      loading.value = false
    }
  },
  { flush: 'sync' }
)
onBeforeUnmount(() => {
  detailRequest++
})

const open = async (id: number) => {
  const request = ++detailRequest
  visible.value = true
  loading.value = true
  detail.value = undefined
  try {
    const result = await CaseApi.getCase(id)
    if (request !== detailRequest || !visible.value) return
    detail.value = result
  } finally {
    if (request === detailRequest) loading.value = false
  }
}
const close = () => {
  visible.value = false
}
const refresh = () => {
  if (visible.value && detail.value) return open(detail.value.id)
}
defineExpose({ open, close, refresh })

const emitAction = (action: 'edit' | 'move' | 'link' | 'toggle' | 'delete') => {
  const row = detail.value
  if (!row || loading.value || !visible.value) return
  close()
  if (action === 'edit') emit('edit', row)
  else if (action === 'move') emit('move', row)
  else if (action === 'link') emit('link', row)
  else if (action === 'toggle') emit('toggle', row)
  else emit('delete', row)
}
</script>

<style lang="scss" scoped>
.case-detail {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16);
}

.case-detail__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--app-space-12);
}

.case-detail__title {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}

.case-detail__code {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  font-weight: 400;
}

.case-detail__section {
  h4 {
    margin: 0 0 var(--app-space-6);
    color: var(--app-color-text);
    font-size: var(--app-font-size);
    font-weight: 600;
  }

  p {
    margin: 0;
    color: var(--app-color-text-secondary);
    line-height: var(--app-line-height, 1.6);
  }
}

.pre-wrap {
  white-space: pre-wrap;
}

.case-detail__footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--app-space-8);

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}
</style>
