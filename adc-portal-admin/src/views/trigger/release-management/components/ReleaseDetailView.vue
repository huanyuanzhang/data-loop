<template>
  <div class="release-wizard">
    <div class="wizard-head">
      <div class="head-main">
        <div>
          <div class="wizard-title">配置发布详情</div>
          <div class="head-tags">
            <el-tag class="portal-status-chip" type="primary">发布ID：{{ row.releaseBatch || '-' }}</el-tag>
            <DictTag
              v-if="currentReleaseStatus"
              :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
              :value="currentReleaseStatus"
            />
            <el-tag class="portal-status-chip" type="info" effect="light">
              适用软件版本：{{ applicableSoftwareVersion }}
            </el-tag>
          </div>
        </div>
      </div>
      <div class="wizard-head-actions">
        <div class="wizard-actions">
          <el-button v-if="activeStep > 0" @click="previousStep">上一步</el-button>
          <el-button v-if="isRollbackState" :loading="refreshing" @click="refreshRollbackResult">
            刷新回滚结果
          </el-button>
          <template v-if="activeStep === 2 && !formalSubmitted">
            <el-button
              v-if="!isFlowTerminal && !isGrayCompleted"
              :loading="refreshing"
              @click="refreshGrayResult"
            >刷新灰度结果</el-button>
            <el-button v-if="canOperateGrayResult" type="warning" @click="openRollback('gray')">
              回滚
            </el-button>
            <el-button
              v-if="canOperateGrayResult"
              type="danger"
              :loading="finishingRelease"
              @click="finishRelease"
            >结束发布</el-button>
          </template>
          <template v-else-if="activeStep === 3">
            <el-button
              v-if="formalSubmitted && !isFlowTerminal && !isFormalCompleted"
              :loading="refreshing"
              @click="refreshFormalResult"
            >
              刷新发布结果
            </el-button>
            <el-button
              v-else-if="canEditFormal"
              type="primary"
              :loading="submittingFormal"
              @click="submitFormalRelease"
            >
              确认正式发布
            </el-button>
            <el-button v-if="canOperateFormalResult" type="warning" @click="openRollback('formal')">
              回滚
            </el-button>
            <el-button
              v-if="canOperateFormalResult"
              type="danger"
              :loading="finishingRelease"
              @click="finishRelease"
            >结束发布</el-button>
          </template>
          <el-button
            v-if="canGoNext"
            type="primary"
            :loading="activeStep === 2 && enteringFormal"
            @click="nextStep"
          >
            下一步
          </el-button>
        </div>
        <el-button @click="emit('close')">
          <Icon icon="ep:back" class="mr-4px" />返回列表
        </el-button>
      </div>
    </div>

    <ContentWrap class="steps-card">
      <el-steps :active="currentStep" align-center finish-status="success">
        <el-step
          class="is-clickable"
          title="选择配置"
          description="选择配置及版本"
          @click="activateStep(0)"
        />
        <el-step
          class="is-clickable"
          title="校验版本"
          description="核对配置、规则和 JSON"
          @click="activateStep(1)"
        />
        <el-step
          class="is-clickable release-stage-step"
          :class="grayStepClass"
          title="灰度发布"
          :status="grayStepStatus"
          @click="activateStep(2)"
        >
          <template #description>
            <DictTag
              v-if="grayDisplayStatus"
              :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
              :value="grayDisplayStatus"
            />
            <span v-else>配置策略并验证小批车辆</span>
          </template>
        </el-step>
        <el-step
          class="release-stage-step"
          :class="[formalStepClass, { 'is-clickable': currentStep >= 3 }]"
          title="正式发布"
          :status="formalStepStatus"
          @click="activateStep(3)"
        >
          <template #description>
            <DictTag
              v-if="formalDisplayStatus"
              :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
              :value="formalDisplayStatus"
            />
            <span v-else>扩展目标车辆并正式下发</span>
          </template>
        </el-step>
      </el-steps>
    </ContentWrap>

    <ContentWrap v-loading="contextLoading" class="wizard-content">
      <section v-show="activeStep === 0">
        <div class="section-head">
          <div>
            <div class="section-title">选择配置</div>
            <div class="section-tip">发布开始后配置和版本不可变更，详情仅支持查看。</div>
          </div>
          <span class="count-text">共 {{ selectedConfig ? 1 : 0 }} 个配置</span>
        </div>
        <div class="config-filter">
          <el-input
            :model-value="selectedConfig?.configId || row.configId"
            disabled
            placeholder="搜索配置 ID 或配置名称"
            class="!w-300px"
          />
          <el-select
            :model-value="releaseVehicleType"
            disabled
            placeholder="全部车型"
            class="!w-200px"
          >
            <el-option
              v-if="releaseVehicleType"
              :label="releaseVehicleType"
              :value="releaseVehicleType"
            />
          </el-select>
        </div>
        <div class="config-card-list">
          <button v-if="selectedConfig" type="button" class="config-card is-selected" disabled>
            <span class="config-radio"></span>
            <span class="config-main">
              <span class="config-id">{{ selectedConfig.configId }}</span>
              <el-tooltip
                :content="`${selectedConfig.configName || '-'} · 车型 ${releaseVehicleType || '-'} · 发布版本 v${row.version ?? '-'}`"
                placement="top"
              >
                <span class="config-meta">
                  {{ selectedConfig.configName || '-' }} · 车型
                  {{ releaseVehicleType || '-' }} · 发布版本 v{{ row.version ?? '-' }}
                </span>
              </el-tooltip>
              <span class="config-time">
                更新时间：{{
                  selectedConfig.updateTime ? formatDate(selectedConfig.updateTime) : '-'
                }}
              </span>
            </span>
          </button>
          <el-empty v-else class="config-empty" description="未查询到关联配置" />
        </div>
        <div class="version-select-row">
          <div class="version-select-copy">
            <div class="version-label">发布版本</div>
            <div class="section-tip">展示该配置的全部版本，本次发布版本已高亮</div>
          </div>
          <ReleaseVersionCards
            :model-value="selectedVersionKey"
            :versions="versionOptions"
            :latest-version="selectedConfig?.currentVersion"
            disabled
            empty-text="该配置暂无版本"
          />
        </div>
      </section>

      <section v-show="activeStep === 1">
        <div class="section-title">校验版本</div>
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="当前为只读详情，可核对配置、全局配置、信号源配置和关联规则。"
          class="mb-16px"
        />
        <el-descriptions :column="3" border>
          <el-descriptions-item label="配置 ID">{{ row.configId || '-' }}</el-descriptions-item>
          <el-descriptions-item label="配置名称">
            {{ selectedConfig?.configName || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="车型">
            {{ releaseVehicleType || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="所选版本">v{{ row.version ?? '-' }}</el-descriptions-item>
          <el-descriptions-item label="版本状态">
            <DictTag
              v-if="selectedVersion?.status"
              :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS"
              :value="selectedVersion.status"
            />
            <span v-else>-</span>
          </el-descriptions-item>
          <el-descriptions-item label="Checksum">
            {{ selectedVersion?.checksum || '-' }}
          </el-descriptions-item>
        </el-descriptions>

        <div class="subsection-title">关联 Trigger 规则（{{ triggerRules.length }} 条）</div>
        <ReleaseRuleCards :rules="triggerRules" @open="goToRule" />

        <div class="json-grid">
          <div class="json-card">
            <div class="json-title">配置 JSON</div>
            <JsonCodeBlock :model-value="selectedVersion?.configJson" readonly title="配置 JSON" />
          </div>
          <div class="json-card">
            <div class="json-title">全局配置</div>
            <JsonCodeBlock :model-value="selectedVersion?.globalSetting" readonly title="全局配置" />
          </div>
          <div class="json-card">
            <div class="json-title">信号源配置</div>
            <JsonCodeBlock :model-value="selectedVersion?.signalSources" readonly title="信号源配置" />
          </div>
          <div class="json-card">
            <div class="json-title">灰度规则</div>
            <JsonCodeBlock :model-value="selectedVersion?.grayReleaseRules" readonly title="灰度规则" />
          </div>
        </div>
      </section>

      <section v-show="activeStep === 2">
        <div class="section-head">
          <div>
            <div class="section-title">灰度发布</div>
            <div class="section-tip">选择少量目标车辆验证配置；详情仅展示已提交的灰度策略。</div>
          </div>
          <DictTag
            v-if="isGrayStage && currentReleaseStatus"
            :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
            :value="currentReleaseStatus"
          />
          <el-tag class="portal-status-chip" v-else type="success">灰度阶段已完成</el-tag>
        </div>
        <el-form label-position="left" label-width="96px" class="base-form" disabled>
          <el-row :gutter="18">
            <el-col :span="8">
              <el-form-item label="发布ID">
                <el-input :model-value="row.releaseBatch || '-'" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="生效时间">
                <el-date-picker
                  :model-value="grayEffectiveTime"
                  type="datetime"
                  format="YYYY-MM-DD HH:mm"
                  placeholder="未配置灰度生效时间"
                  class="w-100%"
                />
              </el-form-item>
            </el-col>
          </el-row>
        </el-form>
        <ReleaseStrategyFields
          v-model:threshold="grayThreshold"
          v-model:retry="grayRetry"
          disabled
        />
        <div class="result-summary">
          <button type="button" class="metric" @click="filterDeliveryResults('gray', 'all')">
            <span>灰度车辆数</span>
            <strong>{{ grayMetrics.total }}</strong>
          </button>
          <button
            type="button"
            class="metric is-success"
            @click="filterDeliveryResults('gray', 'success')"
          >
            <span>成功数</span>
            <strong>{{ grayMetrics.success }}</strong>
          </button>
          <button
            type="button"
            class="metric is-danger"
            @click="filterDeliveryResults('gray', 'failed')"
          >
            <span>失败数</span>
            <strong>{{ grayMetrics.failed }}</strong>
          </button>
          <button
            type="button"
            class="metric is-primary"
            @click="filterDeliveryResults('gray', 'running')"
          >
            <span>进行中</span>
            <strong>{{ grayMetrics.running }}</strong>
          </button>
          <button
            type="button"
            class="metric is-warning"
            @click="filterDeliveryResults('gray', 'paused')"
          >
            <span>已暂停</span>
            <strong>{{ grayMetrics.paused }}</strong>
          </button>
        </div>
        <ReleaseDeliveryTable
          v-if="visitedDeliveryPhases.gray"
          ref="grayDeliveryRef"
          :active="activeStep === 2"
          :release-batch="row.releaseBatch"
          release-phase="gray"
          title="灰度发布结果"
        />
        <ReleaseDeliveryTable
          v-if="showRollbackResults && activeStep === 2"
          ref="rollbackDeliveryRef"
          :active="activeStep === 2"
          :release-batch="row.releaseBatch"
          release-phase="rollback"
          title="回滚结果"
        />
      </section>

      <section v-show="activeStep === 3">
        <div class="section-head">
          <div>
            <div class="section-title">正式发布</div>
            <div class="section-tip">{{ formalSectionTip }}</div>
          </div>
          <DictTag
            v-if="formalSubmitted && currentReleaseStatus"
            :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
            :value="currentReleaseStatus"
          />
          <el-tag class="portal-status-chip" v-else-if="canEditFormal" type="primary">待确认正式发布</el-tag>
          <el-tag class="portal-status-chip" v-else type="info">灰度车辆全部返回结果后可进入</el-tag>
        </div>
        <el-descriptions :column="4" border class="mb-18px">
          <el-descriptions-item label="发布ID" :span="2">{{
            row.releaseBatch || '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="配置">{{ row.configId || '-' }}</el-descriptions-item>
          <el-descriptions-item label="版本">v{{ row.version ?? '-' }}</el-descriptions-item>
          <el-descriptions-item label="灰度车辆">{{ grayMetrics.total }}</el-descriptions-item>
          <el-descriptions-item label="灰度成功">{{ grayMetrics.success }}</el-descriptions-item>
          <el-descriptions-item label="灰度失败">{{ grayMetrics.failed }}</el-descriptions-item>
          <el-descriptions-item label="灰度进行中">{{ grayMetrics.running }}</el-descriptions-item>
          <el-descriptions-item label="灰度暂停">{{ grayMetrics.paused }}</el-descriptions-item>
        </el-descriptions>
        <el-form
          label-position="left"
          label-width="96px"
          class="base-form"
          :disabled="!canEditFormal"
        >
          <el-form-item label="生效时间">
            <el-date-picker
              v-model="formalEffectiveTime"
              type="datetime"
              format="YYYY-MM-DD HH:mm"
              placeholder="不修改则沿用灰度阶段"
              class="!w-320px"
              :disabled-date="disabledPastDate"
            />
          </el-form-item>
        </el-form>
        <ReleaseStrategyFields
          v-model:threshold="formalThreshold"
          v-model:retry="formalRetry"
          :disabled="!canEditFormal"
        />
        <FormalReleaseTargetSelector
          v-if="canEditFormal"
          class="formal-release-target"
          v-model:delivery-scope="formalDeliveryScope"
          v-model:selected-ids="formalVehicleIds"
          v-model:excluded-vehicle-ids="formalExcludedVehicleIds"
          :active="activeStep === 3"
          :vehicle-type="releaseVehicleType"
          :gray-success-ids="graySuccessVehicleIds"
        />
        <template v-if="formalSubmitted">
          <div class="result-summary">
            <button type="button" class="metric" @click="filterDeliveryResults('formal', 'all')">
              <span>目标车辆数</span>
              <strong>{{ formalMetrics.total }}</strong>
            </button>
            <button
              type="button"
              class="metric is-success"
              @click="filterDeliveryResults('formal', 'success')"
            >
              <span>下发成功</span>
              <strong>{{ formalMetrics.success }}</strong>
            </button>
            <button
              type="button"
              class="metric is-danger"
              @click="filterDeliveryResults('formal', 'failed')"
            >
              <span>下发失败</span>
              <strong>{{ formalMetrics.failed }}</strong>
            </button>
            <button
              type="button"
              class="metric is-primary"
              @click="filterDeliveryResults('formal', 'running')"
            >
              <span>进行中</span>
              <strong>{{ formalMetrics.running }}</strong>
            </button>
            <button
              type="button"
              class="metric is-warning"
              @click="filterDeliveryResults('formal', 'paused')"
            >
              <span>已暂停</span>
              <strong>{{ formalMetrics.paused }}</strong>
            </button>
          </div>
          <ReleaseDeliveryTable
            v-if="visitedDeliveryPhases.formal"
            ref="formalDeliveryRef"
            :active="activeStep === 3"
            :release-batch="row.releaseBatch"
            release-phase="formal"
            title="正式发布结果"
          />
          <ReleaseDeliveryTable
            v-if="showRollbackResults && activeStep === 3"
            ref="rollbackDeliveryRef"
            :active="activeStep === 3"
            :release-batch="row.releaseBatch"
            release-phase="rollback"
            title="回滚结果"
          />
        </template>
      </section>
    </ContentWrap>
    <ReleaseRollbackDialog
      ref="rollbackDialogRef"
      :release-batch="row.releaseBatch"
      :release-phase="rollbackPhase"
      @success="handleRollbackSuccess"
    />
  </div>
</template>

<script lang="ts" setup>
import * as Api from '@/api/trigger/config'
import type {
  TriggerConfigReleaseVO,
  TriggerReleaseStageSummaryVO,
  TriggerConfigVersionVO,
  TriggerConfigVO,
  TriggerDefVO,
  TriggerFailurePauseThresholdVO,
  TriggerRetryStrategyVO
} from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'
import ReleaseStrategyFields from './ReleaseStrategyFields.vue'
import FormalReleaseTargetSelector from './FormalReleaseTargetSelector.vue'
import ReleaseDeliveryTable from './ReleaseDeliveryTable.vue'
import ReleaseVersionCards from './ReleaseVersionCards.vue'
import ReleaseRuleCards from './ReleaseRuleCards.vue'
import { getReleaseVersionRules } from './releaseVersionRules'
import ReleaseRollbackDialog from './ReleaseRollbackDialog.vue'

defineOptions({ name: 'TriggerReleaseDetailView' })
const props = defineProps<{ row: TriggerConfigReleaseVO }>()
const emit = defineEmits<{ close: []; updated: [] }>()
const message = useMessage()
const router = useRouter()

type ReleaseDetailStep = 0 | 1 | 2 | 3
const contextLoading = ref(false)
const activeStep = ref<ReleaseDetailStep>(2)
const visitedDeliveryPhases = reactive({ gray: false, formal: false })
const selectedConfig = ref<TriggerConfigVO>()
const selectedVersion = ref<TriggerConfigVersionVO>()
const versionOptions = ref<TriggerConfigVersionVO[]>([])
const triggerRules = ref<TriggerDefVO[]>([])
const grayThreshold = ref<TriggerFailurePauseThresholdVO>({})
const grayRetry = ref<TriggerRetryStrategyVO>({})
const formalThreshold = ref<TriggerFailurePauseThresholdVO>({})
const formalRetry = ref<TriggerRetryStrategyVO>({})
const stageSummary = ref<TriggerReleaseStageSummaryVO>()
const enteringFormal = ref(false)
const submittingFormal = ref(false)
const refreshing = ref(false)
const finishingRelease = ref(false)
const statusOverride = ref('')
const rollbackPhase = ref<'gray' | 'formal'>('gray')
const rollbackDialogRef = ref<InstanceType<typeof ReleaseRollbackDialog>>()
const formalPreparationStarted = ref(false)
const formalReleaseCreated = ref(false)
const graySuccessVehicleIds = ref<string[]>([])
const graySuccessVehiclesLoaded = ref(false)
const formalDeliveryScope = ref<'VEHICLE_IDS' | 'VEHICLE_TYPE'>('VEHICLE_IDS')
const formalVehicleIds = ref<string[]>([])
const formalExcludedVehicleIds = ref<string[]>([])
const formalEffectiveTime = ref<Date>()
const grayDeliveryRef = ref<InstanceType<typeof ReleaseDeliveryTable>>()
const formalDeliveryRef = ref<InstanceType<typeof ReleaseDeliveryTable>>()
const rollbackDeliveryRef = ref<InstanceType<typeof ReleaseDeliveryTable>>()
type DeliveryMetricFilter = 'all' | 'success' | 'failed' | 'running' | 'paused'

const filterDeliveryResults = async (
  phase: 'gray' | 'formal',
  filter: DeliveryMetricFilter
) => {
  await nextTick()
  const deliveryRef = phase === 'gray' ? grayDeliveryRef.value : formalDeliveryRef.value
  await deliveryRef?.filterByMetric(filter)
}

const activateStep = (step: ReleaseDetailStep, alignToCurrentStage = false) => {
  if (step > currentStep.value) return
  activeStep.value = step
  if (step === 2) visitedDeliveryPhases.gray = true
  if (step === 3) visitedDeliveryPhases.formal = true
  refreshActiveStepData(step, alignToCurrentStage)
}

const toDate = (value?: string) => {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

const currentReleaseStatus = computed(
  () => statusOverride.value || stageSummary.value?.status || props.row.status || ''
)
const softwareVersionOptions = [
  { label: 'RD+STABLE 通用', value: 'RD_STABLE' },
  { label: '仅 RD', value: 'RD' },
  { label: '仅 STABLE', value: 'STABLE' }
] as const
const applicableSoftwareVersion = computed(() => {
  const softwareVersion = selectedConfig.value?.softwareVersion || props.row.softwareVersion
  const minSoftwareVersion =
    selectedConfig.value?.minSoftwareVersion || props.row.minSoftwareVersion
  const compareOperator =
    selectedConfig.value?.softwareVersionCompareOperator ||
    props.row.softwareVersionCompareOperator ||
    '>'
  const scope =
    softwareVersionOptions.find((item) => item.value === softwareVersion)?.label ||
    softwareVersion ||
    '-'
  return (minSoftwareVersion ? `${compareOperator} ${minSoftwareVersion}，` : '') + scope
})
const isFinished = computed(() => currentReleaseStatus.value === 'finished')
const isRollbackState = computed(() => currentReleaseStatus.value.startsWith('rollback_'))
const isFlowTerminal = computed(() => isFinished.value || isRollbackState.value)
const showRollbackResults = computed(
  () => isRollbackState.value || stageSummary.value?.releasePhase === 'rollback'
)
const isGrayCompleted = computed(() =>
  ['gray_success', 'gray_failed', 'gray_paused', 'gray_timeout'].includes(currentReleaseStatus.value)
)
const isGrayVehicleResultComplete = computed(() => {
  const counts = stageSummary.value?.gray
  if (!counts || counts.total <= 0) return false
  const completedCount = counts.successCount + counts.failedCount + counts.pausedCount
  return counts.runningCount === 0 && completedCount >= counts.total
})
const isFormalCompleted = computed(() =>
  ['formal_success', 'formal_failed', 'formal_paused', 'formal_timeout'].includes(
    currentReleaseStatus.value
  )
)
const canOperateGrayResult = computed(
  () => activeStep.value === 2 && isGrayCompleted.value && !isFlowTerminal.value
)
const canOperateFormalResult = computed(
  () => activeStep.value === 3 && isFormalCompleted.value && !isFlowTerminal.value
)
const isFormalStage = computed(
  () =>
    stageSummary.value?.releasePhase === 'formal' ||
    props.row.releasePhase === 'formal' ||
    String(stageSummary.value?.status || props.row.status || '')
      .toLowerCase()
      .startsWith('formal_')
)
const isGrayStage = computed(() => !isFormalStage.value)
const formalSubmitted = computed(() => isFormalStage.value || formalReleaseCreated.value)
const canEnterFormal = computed(
  () =>
    isGrayVehicleResultComplete.value &&
    !formalSubmitted.value &&
    !isFlowTerminal.value
)
const canEditFormal = computed(
  () => formalPreparationStarted.value && !formalSubmitted.value && !isFlowTerminal.value
)
const canGoNext = computed(
  () =>
    (!isFlowTerminal.value && activeStep.value < 2) ||
    (!isFlowTerminal.value && activeStep.value === 2 &&
      (formalSubmitted.value || canEditFormal.value || canEnterFormal.value))
)
const currentStep = computed<ReleaseDetailStep>(() =>
  isFormalStage.value || formalPreparationStarted.value || formalReleaseCreated.value ? 3 : 2
)
type ReleaseStepStatus = 'wait' | 'process' | 'finish' | 'error' | 'success'
const getReleaseStatusLabel = (status: string) =>
  getStrDictOptions(DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS).find(
    (item) => String(item.value) === status
  )?.label || status || '-'
const getReleaseStepVisual = (status: string) => {
  const option = getStrDictOptions(DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS).find(
    (item) => String(item.value) === status
  )
  const colorType = String(option?.colorType || '')
  if (colorType === 'success' || status.endsWith('_success')) {
    return { status: 'success' as ReleaseStepStatus, warning: false }
  }
  if (colorType === 'danger' || status.endsWith('_failed') || status.endsWith('_timeout')) {
    return { status: 'error' as ReleaseStepStatus, warning: false }
  }
  if (colorType === 'warning' || status.endsWith('_paused')) {
    return { status: 'process' as ReleaseStepStatus, warning: true }
  }
  if (colorType === 'primary' || status.endsWith('_running')) {
    return { status: 'process' as ReleaseStepStatus, warning: false }
  }
  return { status: 'wait' as ReleaseStepStatus, warning: false }
}
const grayDisplayStatus = computed(() => {
  const status = String(currentReleaseStatus.value)
  if (status.startsWith('gray_')) return status
  return status.startsWith('formal_') ? 'gray_success' : ''
})
const formalDisplayStatus = computed(() => {
  const status = String(currentReleaseStatus.value)
  return status.startsWith('formal_') ? status : ''
})
const grayStepVisual = computed(() =>
  grayDisplayStatus.value ? getReleaseStepVisual(grayDisplayStatus.value) : undefined
)
const formalStepVisual = computed(() =>
  formalDisplayStatus.value ? getReleaseStepVisual(formalDisplayStatus.value) : undefined
)
const grayStepStatus = computed(() => grayStepVisual.value?.status)
const formalStepStatus = computed(() => formalStepVisual.value?.status)
const grayStepClass = computed(() => ({ 'is-warning': grayStepVisual.value?.warning }))
const formalStepClass = computed(() => ({ 'is-warning': formalStepVisual.value?.warning }))
const selectedVersionKey = computed(
  () => selectedVersion.value?.id ?? `${props.row.configId}-${props.row.version}`
)
const releaseVehicleType = computed(
  () => props.row.vehicleType || selectedConfig.value?.vehicleType || selectedVersion.value?.vehicleType || ''
)
const grayEffectiveTime = computed(() => toDate(props.row.grayEffectiveTime))
const formalSectionTip = computed(() => {
  if (formalSubmitted.value) return '正式阶段已提交，策略和目标车辆仅供查看。'
  if (canEditFormal.value)
    return '支持指定车辆或按配置绑定车型全量发布；车型全量发布可设置车辆黑名单。'
  return '灰度车辆全部返回状态结果后，可从第三步进入正式发布。'
})

const buildMetrics = (counts?: Api.TriggerReleaseStageCountsVO) => {
  return {
    total: counts?.total ?? 0,
    success: counts?.successCount ?? 0,
    failed: counts?.failedCount ?? 0,
    running: counts?.runningCount ?? 0,
    paused: counts?.pausedCount ?? 0
  }
}
const grayMetrics = computed(() => buildMetrics(stageSummary.value?.gray))
const formalMetrics = computed(() => buildMetrics(stageSummary.value?.formal))

const goToRule = (triggerId: string) => {
  if (!router.hasRoute('TriggerRuleManagement')) return
  router.push({
    name: 'TriggerRuleManagement',
    query: { triggerId }
  })
}

const cleanThreshold = (value: TriggerFailurePauseThresholdVO) => {
  const result: TriggerFailurePauseThresholdVO = {}
  if (value.maxFailureCount != null) result.maxFailureCount = value.maxFailureCount
  if (value.maxFailureRatePercent != null)
    result.maxFailureRatePercent = value.maxFailureRatePercent
  if (value.checksumErrorCount != null) result.checksumErrorCount = value.checksumErrorCount
  return result
}

const disabledPastDate = (date: Date) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return date.getTime() < today.getTime()
}

const validateEffectiveTime = (value?: Date) => {
  if (!value) return true
  if (value.getTime() <= Date.now()) {
    message.warning('生效时间不能早于当前时间')
    return false
  }
  return true
}

const fetchGraySuccessVehicleIds = async () => {
  const first = await Api.getReleaseDeliveryPage(props.row.releaseBatch, {
    pageNo: 1,
    pageSize: 200,
    releasePhase: 'gray'
  })
  const rows = [...(first.list || [])]
  const pages = Math.ceil((first.total || 0) / 200)
  for (let pageNo = 2; pageNo <= pages; pageNo += 1) {
    const page = await Api.getReleaseDeliveryPage(props.row.releaseBatch, {
      pageNo,
      pageSize: 200,
      releasePhase: 'gray'
    })
    rows.push(...(page.list || []))
  }
  return Array.from(
    new Set(
      rows
        .filter((item) => ['gray_success', 'success'].includes(String(item.deliveryStatus || '')))
        .map((item) => item.vehicleId || '')
        .filter((vehicleId) => Boolean(vehicleId))
    )
  )
}

const refreshStageSummary = async () => {
  stageSummary.value = await Api.getReleaseStageSummary(props.row.releaseBatch)
  const backendStatus = String(stageSummary.value?.status || '')
  if (backendStatus === 'finished' || backendStatus.startsWith('rollback_')) {
    statusOverride.value = ''
  }
}

const refreshGrayResult = async () => {
  refreshing.value = true
  try {
    await refreshStageSummary()
    await nextTick()
    await grayDeliveryRef.value?.refresh()
  } finally {
    refreshing.value = false
  }
}

const enterFormalRelease = async () => {
  if (!canEnterFormal.value) {
    message.warning('灰度阶段结束且全部车辆返回状态结果后，才可进入正式发布')
    return
  }
  enteringFormal.value = true
  try {
    if (!graySuccessVehiclesLoaded.value) {
      graySuccessVehicleIds.value = await fetchGraySuccessVehicleIds()
      graySuccessVehiclesLoaded.value = true
    }
    formalThreshold.value = { ...grayThreshold.value }
    formalRetry.value = { ...grayRetry.value }
    formalEffectiveTime.value = undefined
    formalDeliveryScope.value = 'VEHICLE_IDS'
    formalVehicleIds.value = []
    formalExcludedVehicleIds.value = []
    formalPreparationStarted.value = true
    activateStep(3)
  } finally {
    enteringFormal.value = false
  }
}

const submitFormalRelease = async () => {
  const graySuccessVehicleIdSet = new Set(
    graySuccessVehicleIds.value.map((vehicleId) => vehicleId.trim().toUpperCase())
  )
  const vehicleIds = formalVehicleIds.value.filter(
    (vehicleId) => !graySuccessVehicleIdSet.has(vehicleId.trim().toUpperCase())
  )
  const isVehicleTypeScope = formalDeliveryScope.value === 'VEHICLE_TYPE'
  if (isVehicleTypeScope && !releaseVehicleType.value) {
    message.warning('当前配置未绑定车型，无法按车型全量发布')
    return
  }
  const excludedVehicleIds = Array.from(
    new Set(
      [...graySuccessVehicleIds.value, ...formalExcludedVehicleIds.value]
        .map((vehicleId) => vehicleId.trim())
        .filter(Boolean)
    )
  )
  if (!validateEffectiveTime(formalEffectiveTime.value)) return
  const confirmMessages: string[] = []
  if (currentReleaseStatus.value !== 'gray_success') {
    confirmMessages.push(
      `当前灰度阶段整体状态为“${getReleaseStatusLabel(currentReleaseStatus.value)}”，但所有灰度车辆均已返回结果。`
    )
  }
  if (isVehicleTypeScope) {
    confirmMessages.push(
      `将向车型“${releaseVehicleType.value || '-'}”全量发布，排除 ${excludedVehicleIds.length} 辆车。`
    )
  } else if (!vehicleIds.length) {
    confirmMessages.push(
      '当前未选择正式下发车辆，本次操作不会新增车辆下发任务，仅推进该发布ID进入正式发布阶段。'
    )
  }
  if (confirmMessages.length) {
    try {
      await message.confirm(`${confirmMessages.join('\n')}\n是否确认继续？`)
    } catch {
      return
    }
  }
  submittingFormal.value = true
  try {
    await Api.formalReleaseConfigVersion({
      releaseBatch: props.row.releaseBatch,
      deliveryScope: formalDeliveryScope.value,
      vehicleIds: isVehicleTypeScope ? undefined : vehicleIds,
      excludedVehicleIds: isVehicleTypeScope ? excludedVehicleIds : undefined,
      effectiveTime: formalEffectiveTime.value?.getTime(),
      failurePauseThreshold: cleanThreshold(formalThreshold.value),
      retryStrategy: { ...formalRetry.value }
    })
    formalReleaseCreated.value = true
    formalPreparationStarted.value = false
    visitedDeliveryPhases.formal = true
    message.success('正式发布已创建')
    await refreshStageSummary()
    await nextTick()
    emit('updated')
  } finally {
    submittingFormal.value = false
  }
}

const refreshFormalResult = async () => {
  refreshing.value = true
  try {
    await refreshStageSummary()
    await nextTick()
    await formalDeliveryRef.value?.refresh()
  } finally {
    refreshing.value = false
  }
}

const openRollback = (phase: 'gray' | 'formal') => {
  rollbackPhase.value = phase
  nextTick(() => rollbackDialogRef.value?.open())
}

const handleRollbackSuccess = async () => {
  statusOverride.value = 'rollback_running'
  await refreshStageSummary()
  emit('updated')
}

const refreshRollbackResult = async () => {
  refreshing.value = true
  try {
    await refreshStageSummary()
    await nextTick()
    await rollbackDeliveryRef.value?.refresh()
  } finally {
    refreshing.value = false
  }
}

const finishRelease = async () => {
  if (isFlowTerminal.value) return
  try {
    await message.confirm(
      '结束发布后，该发布 ID 将不能继续正式发布或执行回滚。确认结束本次发布吗？'
    )
  } catch {
    return
  }
  finishingRelease.value = true
  try {
    await Api.finishConfigRelease(props.row.releaseBatch)
    statusOverride.value = 'finished'
    message.success('发布已结束')
    emit('updated')
  } finally {
    finishingRelease.value = false
  }
}

const previousStep = () => {
  if (activeStep.value > 0) activateStep((activeStep.value - 1) as ReleaseDetailStep)
}

const nextStep = async () => {
  if (activeStep.value < 2) {
    activateStep((activeStep.value + 1) as ReleaseDetailStep)
    return
  }
  if (activeStep.value !== 2) return
  if (canEnterFormal.value) {
    await enterFormalRelease()
    return
  }
  if (formalSubmitted.value || canEditFormal.value) activateStep(3)
}

const loadSelectedConfig = async () => {
  const configPage = await Api.getTriggerConfigPage({
    pageNo: 1,
    pageSize: 1,
    configId: props.row.configId
  })
  selectedConfig.value = (configPage.list || []).find(
    (item) => item.configId === props.row.configId
  )
}

const loadSelectedVersion = async () => {
  const firstPage = await Api.getConfigVersionPage({
    pageNo: 1,
    pageSize: 200,
    configId: props.row.configId,
    status: []
  })
  const versions = [...(firstPage.list || [])]
  const pageCount = Math.ceil((firstPage.total || 0) / 200)
  if (pageCount > 1) {
    const remainingPages = await Promise.all(
      Array.from({ length: pageCount - 1 }, (_, index) =>
        Api.getConfigVersionPage({
          pageNo: index + 2,
          pageSize: 200,
          configId: props.row.configId,
          status: []
        })
      )
    )
    remainingPages.forEach((page) => versions.push(...(page.list || [])))
  }
  versionOptions.value = versions
  selectedVersion.value = versions.find(
    (item) => item.configId === props.row.configId && item.version === props.row.version
  )
}

const loadSelectedRules = async () => {
  triggerRules.value = getReleaseVersionRules(selectedVersion.value)
}

async function refreshActiveStepData(
  step: ReleaseDetailStep,
  alignToCurrentStage = false
) {
  contextLoading.value = true
  try {
    const tasks: Promise<unknown>[] = [refreshStageSummary(), loadSelectedConfig()]
    if (step === 0 || step === 1) tasks.push(loadSelectedVersion())
    await Promise.all(tasks)
    if (step === 1) await loadSelectedRules()
    if (alignToCurrentStage && activeStep.value === step && currentStep.value !== step) {
      activateStep(currentStep.value)
    }
  } finally {
    contextLoading.value = false
  }
}

const resetDetail = () => {
  statusOverride.value = ''
  stageSummary.value = undefined
  visitedDeliveryPhases.gray = false
  visitedDeliveryPhases.formal = false
  formalPreparationStarted.value = false
  formalReleaseCreated.value = false
  graySuccessVehicleIds.value = []
  graySuccessVehiclesLoaded.value = false
  formalDeliveryScope.value = 'VEHICLE_IDS'
  formalVehicleIds.value = []
  formalExcludedVehicleIds.value = []
  activeStep.value = currentStep.value
  grayThreshold.value = { ...(props.row.grayFailurePauseThreshold || {}) }
  grayRetry.value = { ...(props.row.grayRetryStrategy || {}) }
  formalThreshold.value = { ...(props.row.formalFailurePauseThreshold || {}) }
  formalRetry.value = { ...(props.row.formalRetryStrategy || {}) }
  formalEffectiveTime.value = toDate(props.row.formalEffectiveTime)
  selectedConfig.value = undefined
  selectedVersion.value = undefined
  versionOptions.value = []
  triggerRules.value = []
  activateStep(currentStep.value, true)
}

watch(() => props.row, resetDetail, { immediate: true })
</script>

<style scoped>
.release-wizard {
  padding-bottom: 0;
}

.wizard-head,
.head-main,
.head-tags,
.wizard-head-actions,
.wizard-actions,
.section-head,
.config-filter,
.version-select-row {
  display: flex;
  align-items: center;
}

.wizard-head {
  position: sticky;
  top: 0;
  z-index: 20;
  justify-content: space-between;
  gap: var(--app-space-20);
  margin-bottom: var(--app-space-16);
  padding: var(--app-space-12) var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  box-shadow: var(--app-shadow-none);
}

.head-main,
.head-tags {
  gap: var(--app-space-12);
}

.wizard-head-actions {
  flex: none;
  justify-content: flex-end;
  gap: var(--app-space-12);
}

.wizard-actions {
  gap: var(--app-space-8);
}

.head-tags {
  justify-content: flex-start;
  margin-top: var(--app-space-4);
}

.wizard-title {
  font-size: var(--app-font-size-xl);
  font-weight: 700;
}

.wizard-subtitle,
.section-tip,
.config-time,
.count-text {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.steps-card :deep(.el-card__body) {
  padding: var(--app-space-20) var(--app-space-24);
}

.steps-card :deep(.is-clickable) {
  cursor: pointer;
}

.steps-card :deep(.release-stage-step.is-warning .el-step__head),
.steps-card :deep(.release-stage-step.is-warning .el-step__title) {
  border-color: var(--app-color-warning);
  color: var(--app-color-warning);
}

.wizard-content {
  min-height: 500px;
}

.section-head {
  justify-content: space-between;
  gap: var(--app-space-16);
  margin-bottom: var(--app-space-16);
}

.section-title {
  margin-bottom: var(--app-space-4);
  font-size: var(--app-font-size-lg);
  font-weight: 700;
}

.subsection-title {
  margin: var(--app-space-24) 0 var(--app-space-12);
  font-size: var(--app-font-size-card);
  font-weight: 600;
}

.config-filter {
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-12);
}

.config-card-list {
  display: flex;
  min-height: 122px;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--app-space-12);
}

.config-empty {
  width: 100%;
}

.config-card {
  display: flex;
  align-items: flex-start;
  gap: var(--app-space-12);
  width: 300px;
  height: 122px;
  max-width: 100%;
  padding: var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  color: inherit;
  text-align: left;
}

.config-card.is-selected {
  border-color: var(--app-color-primary);
  box-shadow: none;
}

.config-radio {
  width: 16px;
  height: 16px;
  flex: none;
  border: 5px solid var(--app-color-primary);
  border-radius: var(--app-radius-circle);
  margin-top: var(--app-space-2);
}

.config-main {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: var(--app-space-4);
}

.config-id {
  font-family: var(--app-font-mono);
  font-weight: 700;
}

.config-meta {
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-height: 20px;
}

.version-select-row {
  align-items: flex-start;
  flex-direction: column;
  justify-content: flex-start;
  gap: var(--app-space-12);
  margin-top: var(--app-space-16);
  padding: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-fill-quaternary);
}

.version-select-copy {
  width: 100%;
}

.version-label,
.json-title {
  font-weight: 600;
}

.json-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--app-space-12);
  margin-top: var(--app-space-20);
}

.json-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.json-title {
  padding: var(--app-space-10) var(--app-space-12);
  border-bottom: 1px solid var(--app-color-border-secondary);
  background: var(--app-color-fill-tertiary);
}

.json-card pre {
  min-height: 240px;
  max-height: 420px;
  margin: 0;
  overflow: auto;
  padding: var(--app-space-12);
  font-size: var(--app-font-size-sm);
  white-space: pre-wrap;
  word-break: break-all;
}

.base-form {
  margin-bottom: var(--app-space-4);
}

.result-summary {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--app-space-12);
  margin-top: var(--app-space-20);
}

.metric {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-6);
  width: 100%;
  padding: var(--app-space-12) var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  color: inherit;
  background: var(--app-color-fill-quaternary);
  appearance: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.2s,
    box-shadow 0.2s,
    transform 0.2s;
}

.metric:hover,
.metric:focus-visible {
  border-color: var(--app-color-primary-light-5);
  outline: none;
  box-shadow: 0 3px 10px color-mix(in srgb, var(--app-color-primary) 10%, transparent);
  transform: translateY(-1px);
}

.metric span {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.metric strong {
  font-size: var(--app-font-size-heading-3);
}

.metric.is-success strong {
  color: var(--app-color-success);
}

.metric.is-danger strong {
  color: var(--app-color-error);
}

.metric.is-primary strong {
  color: var(--app-color-primary);
}

.metric.is-warning strong {
  color: var(--app-color-warning);
}

@media (max-width: 1100px) {
  .wizard-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .wizard-head-actions {
    width: 100%;
  }

  .json-grid {
    grid-template-columns: 1fr;
  }
}
</style>
