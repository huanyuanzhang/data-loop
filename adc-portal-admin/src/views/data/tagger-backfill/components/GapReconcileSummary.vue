<template>
  <div>
    <div class="stat-grid">
      <div v-for="item in items" :key="item.label">
        <span>{{ item.label }}</span>
        <strong>{{ item.value }}</strong>
      </div>
    </div>
    <p class="coverage-note">待复核明细（候选编号在当前账本/快照内无法定位，需人工研判后处理）：</p>
    <div class="needs-review-chips">
      <template v-if="summary?.needsReviewClipNos?.length">
        <el-tag
          v-for="clipNo in summary.needsReviewClipNos"
          :key="clipNo"
          class="portal-status-chip"
          type="warning"
          effect="light"
        >{{ clipNo }}</el-tag
        >
      </template>
      <span v-else class="empty-hint">无待复核项。</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { TaggerGapReconcileRespVO } from '@/api/data/tagger'

// Gap 对账导入的互斥处理结论摘要：手工清单导入与条件导入共用
defineOptions({ name: 'GapReconcileSummary' })

const props = defineProps<{ summary?: TaggerGapReconcileRespVO }>()

const items = computed(() => [
  { label: '候选总数', value: props.summary?.totalCandidates ?? 0 },
  { label: '新增缺口 insertedNew', value: props.summary?.insertedNew ?? 0 },
  { label: '新版本行 newVersionRow', value: props.summary?.newVersionRow ?? 0 },
  { label: '已存在 alreadyExists', value: props.summary?.alreadyExists ?? 0 },
  { label: '已达成 alreadyAchieved', value: props.summary?.alreadyAchieved ?? 0 },
  { label: '不适用 notApplicable', value: props.summary?.notApplicable ?? 0 },
  { label: '待复核 needsReview', value: props.summary?.needsReview ?? 0 },
  { label: '清理多余行 cleaned', value: props.summary?.cleaned ?? 0 }
])
</script>
