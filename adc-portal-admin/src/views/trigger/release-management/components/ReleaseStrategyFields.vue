<template>
  <div class="strategy-grid">
    <div class="strategy-card">
      <div class="strategy-title">失败暂停阈值</div>
      <div class="strategy-tip">
        任一条件达到阈值（实际值 ≥ 配置值）时暂停当前发布阶段；不填表示不启用。
      </div>
      <div class="strategy-row">
        <span class="row-label">失败车辆数</span>
        <div class="threshold-input">
          <span class="threshold-prepend">≥</span>
          <el-input-number
            v-model="threshold.maxFailureCount"
            :disabled="disabled"
            :min="1"
            :precision="0"
            controls-position="right"
            placeholder="不启用"
          />
        </div>
        <span>辆时暂停</span>
      </div>
      <div class="strategy-row">
        <span class="row-label">失败率</span>
        <div class="threshold-input">
          <span class="threshold-prepend">≥</span>
          <el-input-number
            v-model="threshold.maxFailureRatePercent"
            :disabled="disabled"
            :min="1"
            :max="100"
            :precision="0"
            controls-position="right"
            placeholder="不启用"
          />
        </div>
        <span>% 时暂停</span>
      </div>
      <div class="strategy-row">
        <span class="row-label">校验错误次数</span>
        <div class="threshold-input">
          <span class="threshold-prepend">≥</span>
          <el-input-number
            v-model="threshold.checksumErrorCount"
            :disabled="disabled"
            :min="1"
            :precision="0"
            controls-position="right"
            placeholder="不启用"
          />
        </div>
        <span>次时暂停</span>
      </div>
    </div>
    <div class="strategy-card">
      <div class="strategy-title">单车重试策略</div>
      <div class="strategy-tip">仅影响单车配置下发失败后的重试，不影响其他车辆。</div>
      <div class="strategy-row">
        <span class="row-label">最大重试次数</span>
        <el-input-number
          v-model="retry.maxRetries"
          :disabled="disabled"
          :min="0"
          :precision="0"
          controls-position="right"
        />
        <span>次（0 表示不重试）</span>
      </div>
      <div class="strategy-row">
        <span class="row-label">重试间隔</span>
        <el-input-number
          v-model="retry.retryIntervalSeconds"
          :disabled="disabled"
          :min="1"
          :precision="0"
          controls-position="right"
        />
        <span>秒（默认 30 秒）</span>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { TriggerFailurePauseThresholdVO, TriggerRetryStrategyVO } from '@/api/trigger/config'

defineOptions({ name: 'TriggerReleaseStrategyFields' })

withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })

const threshold = defineModel<TriggerFailurePauseThresholdVO>('threshold', { required: true })
const retry = defineModel<TriggerRetryStrategyVO>('retry', { required: true })
</script>

<style scoped>
.strategy-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--app-space-16);
}

.strategy-card {
  padding: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-fill-quaternary);
}

.strategy-title {
  margin-bottom: var(--app-space-6);
  font-size: var(--app-font-size-card);
  font-weight: 600;
}

.strategy-tip {
  min-height: 40px;
  margin-bottom: var(--app-space-10);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: 20px;
}

.strategy-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-height: 48px;
  font-size: var(--app-font-size-description);
}

.row-label {
  width: 100px;
  flex: none;
}

.strategy-row :deep(.el-input-number) {
  width: 138px;
}

.threshold-input {
  display: inline-flex;
  align-items: stretch;
}

.threshold-prepend {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 38px;
  border: 1px solid var(--app-color-border);
  border-right: 0;
  border-radius: var(--app-radius) 0 0 var(--app-radius);
  background: var(--app-color-fill-tertiary);
  font-weight: 600;
}

.threshold-input :deep(.el-input__wrapper) {
  border-radius: 0 var(--app-radius) var(--app-radius) 0;
}

@media (max-width: 1000px) {
  .strategy-grid {
    grid-template-columns: 1fr;
  }
}
</style>
