<!--
  DatasetDetailOverview：数据集详情 - 概览 Tab

  设计稿：design/dataset_v1.html（KPI 卡）+ design/dataset_chart.html（标签分布统计）
  - 顶部 3 个 KPI 卡（Clip 数 / 总帧数 / 总时长）
  - 下方「标签分布统计」模块（目录结构左栏 + 标签查询右栏 + 下钻/查询/排序/重置交互）

  实现要点：
  - Clip 数 / 总帧数 / 总时长 全部走 detail-statistics 接口
  - 接口未返回或失败时显示 — 占位（无骨架、无错误提示）
  - 格式：frameCount → 360k / durationSec → Xs/XmYs/X.Yh
  - 标签分布统计：静态目录 + 确定性 mock，由 DatasetLabelDistribution 组件渲染
-->
<script setup lang="ts">
import { computed } from 'vue'
import type { DatasetRespVO, DatasetStatisticsRespVO } from '@/api/data/dataset'
import DatasetLabelDistribution from './DatasetLabelDistribution.vue'
import { formatDuration, formatFrameCount } from '../formatters'

const props = defineProps<{
  detail: DatasetRespVO | undefined
  statistics: DatasetStatisticsRespVO | undefined
}>()

/** Clip 数：来自 detail-statistics 接口的 clipCount（不含 fallback） */
const clipCount = computed(() => props.statistics?.clipCount)

/** 总帧数：frameCount → "360k" 格式 */
const frameCountText = computed(() => formatFrameCount(props.statistics?.frameCount))

/** 总帧数 hint：均值（帧/clip）= round(frameCount / clipCount) */
const avgFramePerClip = computed<number | null>(() => {
  const fc = props.statistics?.frameCount
  const cc = props.statistics?.clipCount
  if (!fc || !cc) return null
  return Math.round(fc / cc)
})

/** 总时长：durationSec → "Xs / XmYs / X.Yh" 自适应格式 */
const durationText = computed(() => formatDuration(props.statistics?.durationSec))

/** 总时长 hint：每 clip 平均时长 × clip 数（如 30s × 1200） */
const avgDurationPerClip = computed<number | null>(() => {
  const ds = props.statistics?.durationSec
  const cc = props.statistics?.clipCount
  if (!ds || !cc) return null
  return Math.round(ds / cc)
})
</script>

<template>
  <div class="ds-detail-overview">
    <!-- 3 KPI 卡（设计稿 4 列网格，3 个内容项） -->
    <div class="ds-ov-kpis">
      <div class="ds-ov-kpi">
        <div class="ds-ov-kpi-icon blue" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="6" width="18" height="13" rx="2" />
            <path d="M3 10h18" />
            <path d="M8 3v4" />
            <path d="M16 3v4" />
          </svg>
        </div>
        <div class="ds-ov-kpi-label">Clip 数</div>
        <div class="ds-ov-kpi-value">{{ clipCount ?? '—' }}</div>
        <div v-if="detail?.latestVersionNo" class="ds-ov-kpi-hint">
          {{ detail.latestVersionNo }} 快照
        </div>
      </div>
      <div class="ds-ov-kpi">
        <div class="ds-ov-kpi-icon green" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M9 3v18" />
            <path d="M3 9h6" />
            <path d="M14 12h4" />
            <path d="M14 16h4" />
          </svg>
        </div>
        <div class="ds-ov-kpi-label">总帧数</div>
        <div class="ds-ov-kpi-value">{{ frameCountText }}</div>
        <div v-if="avgFramePerClip !== null" class="ds-ov-kpi-hint">
          均值 {{ avgFramePerClip }} 帧/clip
        </div>
      </div>
      <div class="ds-ov-kpi">
        <div class="ds-ov-kpi-icon orange" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </div>
        <div class="ds-ov-kpi-label">总时长</div>
        <div class="ds-ov-kpi-value">{{ durationText }}</div>
        <div v-if="avgDurationPerClip !== null" class="ds-ov-kpi-hint">
          {{ avgDurationPerClip }}s × {{ statistics?.clipCount }}
        </div>
      </div>
    </div>

    <!-- 标签分布统计 -->
    <DatasetLabelDistribution :detail="detail" />
  </div>
</template>

<style scoped>
.ds-detail-overview {
  /* 所有样式在 dataset-detail.scss 的 .ds-detail scope 下 */
}
</style>
