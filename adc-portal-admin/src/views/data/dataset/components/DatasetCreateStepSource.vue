<template>
  <!-- Step 1：选择来源（结构与设计稿 1404-1438 行一致） -->
  <div>
    <div class="ds-src-grid">
      <!-- MINING：可点击 + 「推荐」tag inline 跟在名字后；preset 锁定时显示「已导入」tag 并加 locked class -->
      <div
        class="ds-src-card"
        :class="[source === 'MINING' ? 'sel' : '', isPresetLocked ? 'locked' : '']"
        :aria-disabled="isPresetLocked"
        role="button"
        :aria-pressed="source === 'MINING'"
        @click="onCardClick('MINING')"
      >
        <h4>
          ⛏ 从挖掘任务导入
          <span v-if="isPresetLocked" class="ds-tag green">已导入</span>
          <span v-else class="ds-tag blue">推荐</span>
        </h4>
        <p>选择已完成的数据挖掘/筛选任务，将命中 Clip 一键固化为数据集。</p>
        <span class="ds-ck"></span>
      </div>

      <!-- MANUAL：preset 锁定时禁用（composable 也会阻止切换） -->
      <div
        class="ds-src-card"
        :class="[source === 'MANUAL' ? 'sel' : '', isPresetLocked ? 'dis' : '']"
        :aria-disabled="isPresetLocked"
        role="button"
        :aria-pressed="source === 'MANUAL'"
        @click="onCardClick('MANUAL')"
      >
        <h4>☝ 人工圈选</h4>
        <p>从数据搜索引擎的检索结果中手工勾选 Clip，或粘贴 clip_no 清单批量入集。</p>
        <span class="ds-ck"></span>
      </div>

      <!-- DERIVED：禁用 -->
      <div class="ds-src-card dis" aria-disabled="true">
        <h4>⚙ 系统衍生 <span class="ds-tag gray">无需手工创建</span></h4>
        <p>
          GT 数据集由系统自动衍生创建，来源固定为「系统衍生」；其他用途数据集可由挖掘任务 / 人工圈选创建。
        </p>
      </div>
    </div>

    <!-- MINING 子配置 -->
    <div v-if="source === 'MINING'" style="margin-top: var(--app-space-16)">
      <div class="ds-form-item full">
        <label>
          <span class="ds-req">*</span>选择挖掘任务
        </label>
        <el-select
          :model-value="miningTaskId ?? undefined"
          placeholder="请选择已完成的挖掘任务"
          :loading="miningLoading"
          :disabled="isPresetLocked"
          filterable
          class="ds-mt-select"
          :class="{ 'is-error': miningError?.field === 'miningTaskId' && !isPresetLocked, 'is-locked': isPresetLocked }"
          @update:model-value="onMiningSelect"
          @blur="emit('mining-blur')"
        >
          <!-- preset 任务若不在后端返回列表中，用 URL/store 携带的元数据合成一个选项，确保下拉显示任务名/编号 -->
          <el-option
            v-if="isPresetLocked && presetDetail && !hasPresetInOptions"
            :key="`preset-${presetDetail.miningTaskId}`"
            :label="formatOptionLabel(presetDetail.miningTaskNo, presetDetail.miningTaskName, presetDetail.hitCount)"
            :value="presetDetail.miningTaskId"
          />
          <el-option
            v-for="t in miningTaskOptions"
            :key="t.id"
            :label="`${t.taskNo}  ·  ${t.taskName}  ·  ${t.hitCount} 个命中`"
            :value="t.id"
          />
        </el-select>
        <div v-if="isPresetLocked" class="ds-locked-hint">
          本次从挖掘任务 <b>{{ presetDetail?.miningTaskName || '-' }}</b>（{{ presetDetail?.miningTaskNo || '-' }}）导入，无法更换任务
        </div>
        <div v-else class="ds-hint">
          仅展示「已完成」且尚未绑定数据集的挖掘任务（一个任务只能建一个通用数据集，新增命中通过追加版本入集）
        </div>
      </div>

      <div v-if="miningTaskId != null" class="ds-alert ok" style="margin-top: var(--app-space-12)">
        <span class="ds-alert-icon">
          <Icon icon="ep:circle-check-filled" />
        </span>
        <div class="ds-alert-content">
          该任务命中 <b>{{ miningHitCount ?? 0 }}</b> 个 Clip{{
            miningHitCount != null ? '，全部满足入集条件（STANDARDIZED + ACTIVE）。' : '。'
          }}
        </div>
      </div>
    </div>

    <!-- MANUAL 子配置 -->
    <div v-else style="margin-top: var(--app-space-16)">
      <div v-if="clips.length" class="ds-alert ok" style="margin-bottom: var(--app-space-12)">
        <span class="ds-alert-icon">
          <Icon icon="ep:circle-check-filled" />
        </span>
        <div class="ds-alert-content">
          <template v-if="draftInfo">
            已带入 <b>{{ draftInfo.count }}</b> 个 Clip，来源：{{ draftSourceLabel }}，带入时间：{{
              draftInfo.timeLabel
            }}。
          </template>
          <template v-else>
            已从数据搜索圈选 <b>{{ clips.length }}</b> 个 Clip，清单已自动填入。
          </template>
          <a class="ds-relink" @click="emit('back-to-search')">重新圈选</a>
        </div>
      </div>

      <div class="ds-form-item full">
        <label>clip_no 清单（每行一个，或从搜索引擎勾选后自动带入）</label>
        <textarea
          class="ds-input"
          rows="5"
          :value="manualClipNoText"
          placeholder="clip_E2520_0038_20260812_110002&#10;clip_E2520_0038_20260812_110315&#10;…"
          @input="onManualClipNoInput"
        ></textarea>
        <div class="ds-hint">也支持：打开数据搜索引擎 → 检索 → 勾选结果 → 「创建数据集」</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { ClipVO } from '@/api/data/slice'
import type { DatasetClipDraftSource } from '@/store/modules/datasetClipDraft'
import { useDatasetDraftInfo, type DatasetSource } from '../composables/useDatasetCreate'
import type { AvailableMiningTask } from '../composables/useMiningTaskList'

export interface PresetDetail {
  miningTaskId: number
  miningTaskName: string
  miningTaskNo: string
  hitCount: number | null
}

const props = defineProps<{
  source: DatasetSource
  clips: ClipVO[]
  /** 人工圈选 textarea 的文本内容（受控）—— 用户输入/从搜索带入都改这里 */
  manualClipNoText: string
  miningTaskOptions: AvailableMiningTask[]
  miningLoading: boolean
  miningTaskId: number | null
  miningHitCount: number | null
  miningError: { field: string; message: string } | null
  isPresetLocked: boolean
  presetDetail: PresetDetail | null
}>()

/** 草稿来源 → 用户可读文案（SEARCH：数据搜索；VERSION_PANEL：数据集版本详情） */
const DRAFT_SOURCE_LABELS: Record<DatasetClipDraftSource, string> = {
  SEARCH: '数据搜索',
  VERSION_PANEL: '数据集版本详情'
}

/** 草稿成功带入后的来源/带入时间/条数；为 null 时（用户已改动清单或草稿不可用）不展示说明行 */
const draftInfo = useDatasetDraftInfo()
const draftSourceLabel = computed(() =>
  draftInfo.value ? DRAFT_SOURCE_LABELS[draftInfo.value.source] : ''
)

const emit = defineEmits<{
  'select-source': [source: DatasetSource]
  'select-mining-task': [id: number, taskNo: string, hitCount: number | null]
  'mining-blur': []
  'back-to-search': []
  /** 人工圈选 textarea 内容变化：传新文本，让 composable 更新 manualClipNoText + 同步 clips */
  'update:manual-clip-no-text': [text: string]
}>()

/** textarea 输入：向上 emit，composable 内部会解析成 clipNoList 并同步到 clips */
const onManualClipNoInput = (e: Event) => {
  emit('update:manual-clip-no-text', (e.target as HTMLTextAreaElement).value)
}

/** preset 锁定时禁止切换来源（composable 也会兜底阻止，但提前在 UI 层拦截可避免视觉/点击抖动） */
const onCardClick = (s: DatasetSource) => {
  if (props.isPresetLocked) return
  emit('select-source', s)
}

const onMiningSelect = (id: number | null | undefined) => {
  // 锁定时 el-select 已经 disabled，但作为兜底也拦截一次
  if (props.isPresetLocked) return
  if (id == null) {
    emit('select-mining-task', 0, '', null)
    return
  }
  const found = props.miningTaskOptions.find((t) => t.id === id)
  emit('select-mining-task', id, found?.taskNo ?? '', found?.hitCount ?? null)
}

/** preset 任务是否已经在后端返回的 miningTaskOptions 里（用于决定是否需要合成一个 el-option） */
const hasPresetInOptions = computed(() => {
  if (!props.isPresetLocked || !props.presetDetail) return true
  return props.miningTaskOptions.some((t) => t.id === props.presetDetail!.miningTaskId)
})

const formatOptionLabel = (taskNo: string, taskName: string, hitCount: number | null) =>
  `${taskNo}  ·  ${taskName}  ·  ${hitCount ?? 0} 个命中`
</script>

<style scoped>
/* 重新圈选链接：与设计稿 onclick 行为一致 */
.ds-relink {
  color: var(--app-color-primary);
  cursor: pointer;
  margin-left: var(--app-space-4);
}
.ds-relink:hover {
  opacity: 0.85;
}

/* el-select 占满父容器 */
.ds-mt-select {
  width: 100%;
}

/* el-select 错误态：红边（只边框，不再展示红字，避免与 help 文字挤占） */
:deep(.ds-mt-select.is-error .el-select__wrapper) {
  box-shadow: var(--app-shadow-none) !important;
  border-radius: var(--app-radius);
}
:deep(.ds-mt-select.is-error .el-select__wrapper.is-focused) {
  box-shadow: 0 0 0 1px var(--app-color-error) inset, 0 0 0 3px color-mix(in srgb, var(--app-color-error) 12%, transparent) !important;
}

/* preset 锁定时 el-select 的视觉：与其他 disabled 控件保持一致 */
:deep(.ds-mt-select.is-locked .el-select__wrapper) {
  background-color: var(--app-color-bg-container) !important;
  cursor: not-allowed;
}

/* preset 锁定时来源卡片的视觉：保留 sel 蓝边，移除 hover 效果 */
.ds-src-card.locked {
  cursor: default;
}
.ds-src-card.locked:hover {
  transform: none;
  border-color: var(--app-color-primary);
}

/* preset 锁定时，来源卡片底部不能再点击 */
.ds-src-card.dis {
  cursor: not-allowed !important;
}
.ds-src-card.dis:hover {
  transform: none;
  border-color: var(--app-color-border);
}

/* preset 锁定时任务下拉下方的提示 */
.ds-locked-hint {
  margin-top: var(--app-space-6);
  color: var(--app-color-info);
  font-size: var(--app-font-size-sm);
}
.ds-locked-hint b {
  color: var(--app-color-text);
}
</style>
