<template>
  <div v-loading="loading" class="rule-card-carousel">
    <button
      v-show="canScrollLeft"
      type="button"
      class="rule-nav is-left"
      aria-label="向左查看更多规则"
      @click="scrollRules(-1)"
    >
      <Icon icon="ep:arrow-left" />
    </button>

    <div
      ref="viewportRef"
      class="rule-card-viewport"
      :class="{ 'is-single-row': isSingleRow }"
      @scroll.passive="updateScrollState"
    >
      <div class="rule-card-list" :class="{ 'is-single-row': isSingleRow }">
        <button
          v-for="rule in rules"
          :key="rule.id ?? rule.triggerId"
          type="button"
          class="rule-card"
          :disabled="!rule.triggerId"
          @click="openRule(rule.triggerId)"
        >
          <span class="rule-card-head">
            <el-tooltip :content="rule.name || '-'" placement="top" :show-after="400">
              <span class="rule-name">{{ rule.name || '-' }}</span>
            </el-tooltip>
            <DictTag
              v-if="rule.status"
              :type="DICT_TYPE.TRIGGER_DEF_STATUS"
              :value="rule.status"
            />
            <span v-else>-</span>
          </span>

          <span class="rule-id-row">
            <span class="rule-id-label">Trigger ID</span>
            <el-tooltip :content="rule.triggerId || '-'" placement="top" :show-after="400">
              <span class="rule-id">{{ rule.triggerId || '-' }}</span>
            </el-tooltip>
            <Icon v-if="rule.triggerId" icon="ep:top-right" class="rule-link-icon" />
          </span>

          <span class="rule-footer">
            <el-tooltip :content="`负责团队：${rule.ownerTeam || '-'}`" placement="top">
              <span class="rule-owner">负责团队：{{ rule.ownerTeam || '-' }}</span>
            </el-tooltip>
            <span v-if="rule.currentVersion != null || rule.selectedVersion != null" class="rule-version-row">
              <el-tag class="portal-status-chip" v-if="rule.currentVersion != null" type="primary" size="small">
                最新 V{{ rule.currentVersion }}
              </el-tag>
              <el-tag class="portal-status-chip" v-if="rule.selectedVersion != null" type="success" size="small">
                当前选择 V{{ rule.selectedVersion }}
              </el-tag>
            </span>
            <span class="rule-tag-row">
              <span class="rule-tag-item">
                <DictTag
                  v-if="rule.priority"
                  :type="DICT_TYPE.TRIGGER_PRIORITY"
                  :value="rule.priority"
                />
                <span v-else>-</span>
              </span>
              <span class="rule-tag-item">
                <DictTag
                  v-if="rule.triggerType"
                  :type="DICT_TYPE.TRIGGER_DEF_TYPE"
                  :value="rule.triggerType"
                />
                <span v-else>-</span>
              </span>
            </span>
          </span>
        </button>

        <el-empty
          v-if="!loading && !rules.length"
          :image-size="64"
          description="暂无关联 Trigger 规则"
          class="rule-empty"
        />
      </div>
    </div>

    <button
      v-show="canScrollRight"
      type="button"
      class="rule-nav is-right"
      aria-label="向右查看更多规则"
      @click="scrollRules(1)"
    >
      <Icon icon="ep:arrow-right" />
    </button>
  </div>
</template>

<script lang="ts" setup>
import type { TriggerDefVO } from '@/api/trigger/config'
import { DICT_TYPE } from '@/utils/dict'

defineOptions({ name: 'TriggerReleaseRuleCards' })

const props = withDefaults(
  defineProps<{
    rules: Array<TriggerDefVO & { selectedVersion?: number }>
    loading?: boolean
  }>(),
  { loading: false }
)

const emit = defineEmits<{ open: [triggerId: string] }>()
const viewportRef = ref<HTMLElement>()
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
const singleRowCapacity = ref(1)
const isSingleRow = computed(() => props.rules.length <= singleRowCapacity.value)
let resizeObserver: ResizeObserver | undefined

const updateScrollState = () => {
  const viewport = viewportRef.value
  if (!viewport) return
  singleRowCapacity.value = Math.max(1, Math.floor((viewport.clientWidth + 12) / 332))
  canScrollLeft.value = viewport.scrollLeft > 2
  canScrollRight.value = viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 2
}

const scrollRules = (direction: -1 | 1) => {
  const viewport = viewportRef.value
  if (!viewport) return
  viewport.scrollBy({ left: direction * Math.max(332, viewport.clientWidth * 0.8), behavior: 'smooth' })
}

const openRule = (triggerId: string) => {
  if (triggerId) emit('open', triggerId)
}

watch(
  () => props.rules,
  async () => {
    await nextTick()
    if (viewportRef.value) viewportRef.value.scrollLeft = 0
    updateScrollState()
  },
  { deep: true, immediate: true }
)

onMounted(() => {
  resizeObserver = new ResizeObserver(updateScrollState)
  if (viewportRef.value) resizeObserver.observe(viewportRef.value)
  updateScrollState()
})

onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<style scoped>
.rule-card-carousel {
  position: relative;
  min-width: 0;
}

.rule-card-viewport {
  height: 244px;
  overflow: hidden;
  scroll-behavior: smooth;
}

.rule-card-viewport.is-single-row {
  height: 116px;
}

.rule-card-list {
  display: grid;
  width: max-content;
  min-width: 100%;
  height: 244px;
  grid-auto-columns: 320px;
  grid-auto-flow: column;
  grid-template-rows: repeat(2, 116px);
  gap: var(--app-space-12);
}

.rule-card-list.is-single-row {
  height: 116px;
  grid-template-rows: 116px;
}

.rule-card {
  display: flex;
  width: 320px;
  height: 116px;
  max-width: 100%;
  flex-direction: column;
  gap: var(--app-space-8);
  padding: var(--app-space-12) var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  color: var(--app-color-text);
  cursor: pointer;
  font: inherit;
  text-align: left;
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    transform 0.18s ease;
}

.rule-nav {
  position: absolute;
  z-index: 2;
  top: 50%;
  display: flex;
  width: 34px;
  height: 52px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--app-color-primary);
  border-radius: var(--app-radius);
  background: var(--app-color-primary);
  box-shadow: var(--app-shadow-none);
  color: var(--app-color-white);
  cursor: pointer;
  transform: translateY(-50%);
}

.rule-nav:hover {
  border-color: var(--app-color-primary-active);
  background: var(--app-color-primary-active);
  box-shadow: var(--app-shadow-none);
  color: var(--app-color-white);
}

.rule-nav.is-left {
  left: 8px;
}

.rule-nav.is-right {
  right: 8px;
}

.rule-card:hover:not(:disabled) {
  border-color: var(--app-color-primary);
  box-shadow: none;
  transform: translateY(-1px);
}

.rule-card:disabled {
  cursor: default;
}

.rule-card-head,
.rule-id-row,
.rule-footer,
.rule-tag-row,
.rule-tag-item {
  display: flex;
  align-items: center;
}

.rule-card-head {
  justify-content: space-between;
  gap: var(--app-space-10);
}

.rule-name {
  min-width: 0;
  overflow: hidden;
  flex: 1;
  font-size: var(--app-font-size);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rule-id-row {
  min-width: 0;
  gap: var(--app-space-8);
}

.rule-id-label {
  flex: none;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.rule-id {
  min-width: 0;
  overflow: hidden;
  color: var(--app-color-primary);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rule-link-icon {
  flex: none;
  color: var(--app-color-primary);
}

.rule-version-row {
  display: flex;
  gap: var(--app-space-6);
}

.rule-tag-row {
  flex: none;
  gap: var(--app-space-6);
}

.rule-tag-item {
  gap: var(--app-space-6);
}

.rule-footer {
  min-width: 0;
  justify-content: space-between;
  gap: var(--app-space-8);
}

.rule-owner {
  min-width: 0;
  overflow: hidden;
  flex: 1;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rule-empty {
  width: calc(100vw - 160px);
  max-width: 100%;
  grid-row: 1 / span 2;
  padding: var(--app-space-8) 0;
}
</style>
