<template>
  <div class="ds-detail">
    <div v-loading="loading">
      <div class="ds-header-card">
        <div class="ds-header-main">
          <div class="ds-title-row">
            <button
              type="button"
              class="ds-back-btn"
              title="返回计划列表"
              aria-label="返回计划列表"
              @click="goBack"
            >
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </button>
            <h2>{{ plan?.planName || '—' }}</h2>
            <template v-if="plan">
              <span class="ds-dsno" :title="plan.planNo">{{ plan.planNo }}</span>
              <span class="ds-tag" :class="PLAN_STATUS_TAG_CLASS[plan.planStatus]">
                {{ PLAN_STATUS_TEXT[plan.planStatus] }}
              </span>
              <div class="ds-actions">
                <button class="ds-btn" type="button" @click="goBack">返回计划列表</button>
              </div>
            </template>
          </div>
          <p v-if="plan" class="ds-subtitle">一个计划对应一个共享链接，可供多个打标人员复用</p>
        </div>
        <div v-if="plan" class="ds-meta-bar">
          <span class="m">车辆数<b>{{ plan.vehicleScope.length }} 辆</b></span>
          <span class="m">标签值<b>{{ plan.itemCount }} 个</b></span>
          <span class="m">日期范围<b>{{ plan.dateFrom }} ~ {{ plan.dateTo }}</b></span>
          <span class="m">创建时间<b>{{ formatDateTime(plan.createTime) }}</b></span>
        </div>
      </div>

      <template v-if="plan">
        <div class="ds-card ds-detail-section">
          <div class="ds-section-head">
            <span class="ds-section-title">计划配置</span>
          </div>
          <div class="ds-kv">
            <div class="ds-kv-item">
              <span class="ds-kv-label">计划号</span>
              <span class="ds-kv-value ds-mono">{{ plan.planNo }}</span>
            </div>
            <div class="ds-kv-item">
              <span class="ds-kv-label">日期范围</span>
              <span class="ds-kv-value">{{ plan.dateFrom }} ~ {{ plan.dateTo }}</span>
            </div>
            <div class="ds-kv-item">
              <span class="ds-kv-label">状态</span>
              <span class="ds-kv-value">
                <span class="ds-tag" :class="PLAN_STATUS_TAG_CLASS[plan.planStatus]">{{ PLAN_STATUS_TEXT[plan.planStatus] }}</span>
              </span>
            </div>
            <div class="ds-kv-item">
              <span class="ds-kv-label">说明</span>
              <span class="ds-kv-value">{{ plan.remark || '—' }}</span>
            </div>
            <div class="ds-kv-item full">
              <span class="ds-kv-label">本计划标签</span>
              <span class="ds-kv-value">
                <span v-if="plan.items?.length" class="ds-chip-wrap">
                  <span v-for="it in plan.items" :key="it.tagCode + it.tagValue" class="ds-chip">
                    {{ it.tagName }} = {{ it.tagValue }}
                  </span>
                </span>
                <span v-else class="ds-muted">—</span>
              </span>
            </div>
            <div class="ds-kv-item full">
              <span class="ds-kv-label">车辆白名单</span>
              <span class="ds-kv-value">
                <span v-if="plan.vehicleScope.length" class="ds-chip-wrap">
                  <span v-for="v in plan.vehicleScope" :key="v" class="ds-chip">{{ v }}</span>
                </span>
                <span v-else class="ds-muted">—</span>
              </span>
            </div>
          </div>
        </div>

        <div class="ds-card ds-detail-section">
          <div class="ds-section-head">
            <span class="ds-section-title">共享链接</span>
            <button class="ds-btn" type="button" :disabled="resetting" @click="onResetLink">
              <span v-if="resetting" class="ds-btn-spinner" aria-hidden="true"></span>
              重置链接
            </button>
          </div>
          <div class="ds-kv">
            <div class="ds-kv-item full">
              <span class="ds-kv-label">当前链接</span>
              <span class="ds-kv-value ds-link-row">
                <span class="ds-mono ds-link-text">{{ shareLink }}</span>
                <button class="ds-link-btn" type="button" @click="onCopyLink">复制链接</button>
              </span>
            </div>
            <div class="ds-kv-item full">
              <span class="ds-kv-label">链接规则</span>
              <span class="ds-kv-value">计划普通更新不变；重置后旧链接立即失效</span>
            </div>
            <div class="ds-kv-item full">
              <span class="ds-kv-label">访问方式</span>
              <span class="ds-kv-value">
                打开链接后输入人员访问码，再选择车辆；业务日期由服务端按 Asia/Shanghai 当前时间生成
              </span>
            </div>
          </div>
        </div>

        <div class="ds-card ds-detail-section">
          <div class="ds-section-head">
            <span class="ds-section-title">人员访问码（独立管理）</span>
            <button class="ds-btn" type="button" @click="goAccessCode">前往访问码管理</button>
          </div>
          <p class="ds-muted ds-section-note">
            人员访问码不属于计划，也不与计划绑定。打标人员打开本计划共享链接后，使用独立访问码登录并选择车辆。
          </p>
        </div>
      </template>

      <div v-else-if="!loading" class="ds-empty-tip">计划不存在，请返回计划列表重新选择</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import '../collect-tag.scss'
import { useMessage } from '@/hooks/web/useMessage'
import { usePlanDetail } from '../composables/usePlanDetail'
import { PLAN_STATUS_TEXT, PLAN_STATUS_TAG_CLASS } from '../constants'
import { buildShareLink, copyText, formatDateTime } from '../formatters'

defineOptions({ name: 'CollectTagPlanDetail' })

const route = useRoute()
const router = useRouter()
const message = useMessage()

const { loading, plan, resetting, load, resetLink } = usePlanDetail()

const id = computed(() => Number(route.query.id))
watch(id, (val) => {
  if (val) load(val)
}, { immediate: true })

const shareLink = computed(() =>
  plan.value ? buildShareLink(plan.value.planNo) : ''
)

const goBack = () => {
  if (router.hasRoute('TagPlan')) router.push({ name: 'TagPlan' })
}
const goAccessCode = () => {
  if (router.hasRoute('AccessCode')) router.push({ name: 'AccessCode' })
}

const onCopyLink = async () => {
  const ok = await copyText(shareLink.value)
  ok ? message.success('链接已复制') : message.warning('复制失败，请手动复制')
}

const onResetLink = async () => {
  await resetLink(id)
}
</script>

<style scoped>
.ds-detail-section {
  margin-bottom: var(--app-space-12);
  padding: var(--app-space-16) var(--app-space-20);
}
.ds-section-title {
  font-size: var(--app-font-size-description);
  font-weight: 600;
  color: var(--app-color-text);
}
.ds-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--app-space-12);
}
.ds-section-note {
  margin: 0;
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
}
.ds-subtitle {
  margin: var(--app-space-6) 0 0;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  line-height: var(--app-line-height);
}
.ds-chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-6);
}
.ds-link-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  flex-wrap: wrap;
}
.ds-link-text {
  max-width: 520px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
</style>