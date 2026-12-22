<template>
  <!-- 外层 .ds-page 把所有 design class scope 起来（避免污染其他页面） -->
  <div class="ds-page">
    <!-- 卡片 1：仅头部（与下面内容卡片之间留 12px 空隙） -->
    <div class="ds-card">
      <div class="ds-card-head">
        <div class="ds-top-row">
          <span class="ds-back" role="button" title="返回列表" @click="emit('cancel')">←</span>
          <h2>新建数据集</h2>
        </div>
      </div>
    </div>

    <!-- 卡片 2：stepper + step content + footer -->
    <div class="ds-card">
      <div class="ds-card-body">
        <!-- 步骤条 -->
        <ol class="ds-steps">
          <template v-for="(item, index) in STEPS" :key="index">
            <li
              class="ds-step"
              :class="{
                cur: index === currentStep - 1,
                done: index < currentStep - 1,
                pending: index > currentStep - 1
              }"
            >
              <span class="ds-idx">
                <template v-if="index < currentStep - 1">
                  <Icon icon="ep:check" />
                </template>
                <template v-else>{{ index + 1 }}</template>
              </span>
              <span class="ds-st">{{ item.title }}</span>
            </li>
            <span v-if="index < STEPS.length - 1" class="ds-step-line" />
          </template>
        </ol>

        <!-- 步骤内容（按 step 派发） -->
        <DatasetCreateStepSource
          v-if="currentStep === 1"
          :source="source"
          :clips="clips"
          :manual-clip-no-text="manualClipNoText"
          :mining-task-options="miningTaskOptions"
          :mining-loading="miningLoading"
          :mining-task-id="miningTaskId"
          :mining-hit-count="miningHitCount"
          :mining-error="miningError"
          :is-preset-locked="isPresetLocked"
          :preset-detail="presetDetail"
          @select-source="(s) => emit('select-source', s)"
          @select-mining-task="(id, no, count) => emit('select-mining-task', id, no, count)"
          @update:manual-clip-no-text="(text) => emit('update:manual-clip-no-text', text)"
          @mining-blur="emit('mining-blur')"
          @back-to-search="emit('back-to-search')"
        />
        <DatasetCreateStepBasic
          v-else-if="currentStep === 2"
          :form="form"
          :basic-error="basicError"
          :dataset-no="datasetNo"
          :dataset-no-loading="datasetNoLoading"
          :creator="creator"
          :usage-options="usageOptions"
          :is-usage-locked="isUsageLocked"
          :data-type-options="dataTypeOptions"
          @update:form="(f) => emit('update:form', f)"
          @preview-no="emit('preview-no')"
          @clear-basic-error="emit('clear-basic-error')"
        />
        <DatasetCreateStepValidate
          v-else-if="currentStep === 3"
          :overview="overview"
          :overview-loading="overviewLoading"
          :overview-error="overviewError"
          :page-clips="pageClips"
          :page-no="pageNo"
          :page-size="pageSize"
          :page-total="pageTotal"
          :page-loading="pageLoading"
          @page-no-change="(p) => emit('page-no-change', p)"
          @page-size-change="(s) => emit('page-size-change', s)"
        />
        <DatasetCreateStepPublish
          v-else-if="currentStep === 4"
          :form="form"
          :basic-error="basicError"
          @update:form="(f) => emit('update:form', f)"
          @clear-basic-error="emit('clear-basic-error')"
        />
      </div>

      <!-- Footer（在 .ds-card 内，单独一段，border-top 分隔） -->
      <div class="ds-create-foot">
        <!-- 上一步：step 1 时用 visibility:hidden 占位，避免布局抖动 -->
        <button
          class="ds-btn"
          :style="currentStep === 1 ? 'visibility: hidden' : ''"
          @click="emit('prev')"
        >
          上一步
        </button>
        <div class="ds-foot-right">
          <button class="ds-btn" @click="emit('cancel')">取消</button>
          <button class="ds-btn primary" :disabled="submitting" @click="emit('next')">
            {{ currentStep === 4 ? '完成创建' : '下一步' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ClipVO } from '@/api/data/slice'
import type {
  DatasetType,
  DatasetUsageType,
  DatasetOverviewRespVO,
  PreviewClipVO
} from '@/api/data/dataset'
import type { CreateStep, DatasetSource } from '../composables/useDatasetCreate'
import type { AvailableMiningTask } from '../composables/useMiningTaskList'
import type { CreateBasicForm } from './DatasetCreateStepBasic.vue'
import DatasetCreateStepSource from './DatasetCreateStepSource.vue'
import DatasetCreateStepBasic from './DatasetCreateStepBasic.vue'
import DatasetCreateStepValidate from './DatasetCreateStepValidate.vue'
import DatasetCreateStepPublish from './DatasetCreateStepPublish.vue'
// 引入共享 design class（side-effect import，让 SCSS 注入到全局）
import './dataset-create.scss'

/** 步骤定义（与设计稿 steps 一致） */
const STEPS: ReadonlyArray<{ title: string }> = [
  { title: '选择来源' },
  { title: '基本信息' },
  { title: 'Clip确认与校验' },
  { title: '发布方式确认' }
] as const

defineProps<{
  currentStep: CreateStep
  source: DatasetSource
  submitting: boolean
  form: CreateBasicForm
  basicError: { field: string; message: string } | null
  datasetNo: string
  datasetNoLoading: boolean
  creator: string
  clips: ClipVO[]
  validClips: ClipVO[]
  invalidClips: ClipVO[]
  /** 人工圈选 textarea 文本（受控，从 composable 透传） */
  manualClipNoText: string
  clipNoText: string
  isClipValid: (clip: ClipVO) => boolean
  usageOptions: Array<{ label: string; value: DatasetUsageType }>
  isUsageLocked: boolean
  dataTypeOptions: Array<{ label: string; value: DatasetType }>
  miningTaskOptions: AvailableMiningTask[]
  miningLoading: boolean
  miningTaskId: number | null
  miningHitCount: number | null
  miningError: { field: string; message: string } | null
  isPresetLocked: boolean
  presetDetail: {
    miningTaskId: number
    miningTaskName: string
    miningTaskNo: string
    hitCount: number | null
  } | null
  overview: DatasetOverviewRespVO | null
  overviewLoading: boolean
  overviewError: boolean
  // Step 3 分页
  pageClips: PreviewClipVO[]
  pageNo: number
  pageSize: number
  pageTotal: number
  pageLoading: boolean
}>()

const emit = defineEmits<{
  cancel: []
  prev: []
  next: []
  'back-to-search': []
  'select-source': [source: DatasetSource]
  'select-mining-task': [id: number, taskNo: string, hitCount: number | null]
  'update:form': [form: CreateBasicForm]
  'update:manual-clip-no-text': [text: string]
  'preview-no': []
  'mining-blur': []
  'clear-basic-error': []
  'page-no-change': [page: number]
  'page-size-change': [size: number]
}>()
</script>
