<template>
  <ol class="dataset-stepper">
    <template v-for="(item, index) in steps" :key="index">
      <li
        class="step"
        :class="{
          cur: index === current,
          done: index < current,
          pending: index > current
        }"
      >
        <span class="idx">
          <template v-if="index < current">
            <Icon icon="ep:check" />
          </template>
          <template v-else>{{ index + 1 }}</template>
        </span>
        <span class="st">{{ item.title }}</span>
      </li>
      <span v-if="index < steps.length - 1" class="step-line"></span>
    </template>
  </ol>
</template>

<script setup lang="ts">
/**
 * 自定义步骤条
 *
 * 视觉规范（与 design/dataset_v1.html #pg-ds .steps 对齐）：
 *  - 圆 24×24，border 1px
 *  - cur：主色填充 + 白字
 *  - done：success 浅底 + success 边 + success 字（用 ✓ 替换数字）
 *  - pending：白底 + 灰边 + 灰字
 *  - 连接线：flex 1 + 1px 灰底 + 左右 12px margin + 最小 40px
 *
 * 注意：props 直接以 defineProps 暴露给 template（未绑定 const），
 * 让模板能直接用 `current` / `steps` 而非 `props.current`。
 */
defineProps<{
  /** 步骤列表 */
  steps: ReadonlyArray<{ title: string }>
  /** 当前步骤（0-based） */
  current: number
}>()
</script>

<style scoped>
.dataset-stepper {
  display: flex;
  align-items: center;
  margin: 0 0 var(--app-space-24);
  padding: 0;
  list-style: none;
}
.step {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  flex-shrink: 0;
}
.step .idx {
  width: 24px;
  height: 24px;
  border-radius: var(--app-radius-circle);
  border: 1px solid var(--app-color-border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  background: var(--app-color-bg-container);
  transition: all 0.15s;
}
.step .st {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-secondary);
  transition: all 0.15s;
}
.step.cur .idx {
  background: var(--app-color-primary);
  border-color: var(--app-color-primary);
  color: var(--app-color-white);
}
.step.cur .st {
  color: var(--app-color-text);
  font-weight: 500;
}
.step.done .idx {
  background: var(--app-color-success-bg);
  border-color: var(--app-color-success);
  color: var(--app-color-success);
}
.step.done .st {
  color: var(--app-color-text);
}
.step-line {
  flex: 1;
  height: 1px;
  background: var(--app-color-border);
  margin: 0 var(--app-space-12);
  min-width: 40px;
}
</style>
