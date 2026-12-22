<template>
  <div class="release-wizard">
    <div class="wizard-head">
      <div class="head-main">
        <div class="wizard-copy">
          <div class="wizard-title">新建配置发布</div>
          <div class="wizard-subtitle">先灰度验证，再在同一发布ID推进正式发布</div>
        </div>
        <div class="head-tags">
          <el-tag class="portal-status-chip" v-if="releaseBatch" type="primary">发布ID：{{ releaseBatch }}</el-tag>
          <el-tag class="portal-status-chip" v-if="selectedConfig" type="info" effect="light">
            适用软件版本：{{ applicableSoftwareVersion }}
          </el-tag>
        </div>
      </div>
      <div class="wizard-head-actions">
        <div class="wizard-actions">
          <el-button v-if="activeStep > 0" @click="previousStep">上一步</el-button>
          <el-button v-if="isRollbackState" :loading="refreshing" @click="refreshRollbackResult">
            刷新回滚结果
          </el-button>
          <el-button
            v-if="activeStep < 2"
            type="primary"
            :loading="nextLoading"
            @click="nextStep"
          >
            下一步
          </el-button>
          <template v-else-if="activeStep === 2">
            <el-button
              v-if="releaseBatch && !isFlowTerminal && !isGrayCompleted"
              :loading="refreshing"
              @click="refreshGrayResult()"
            >
              刷新灰度结果
            </el-button>
            <el-button
              v-if="!releaseBatch"
              type="primary"
              :loading="submittingGray"
              @click="submitGrayRelease"
            >
              确认灰度发布
            </el-button>
            <el-button v-if="canOperateGrayResult" type="warning" @click="openRollback('gray')">
              回滚
            </el-button>
            <el-button
              v-if="canOperateGrayResult"
              type="danger"
              :loading="finishingRelease"
              @click="finishRelease"
            >结束发布</el-button>
            <el-button
              v-if="canEnterFormal"
              type="primary"
              :loading="enteringFormal"
              @click="enterFormalRelease"
            >
              下一步
            </el-button>
          </template>
          <template v-else>
            <el-button
              v-if="formalSubmitted && !isFlowTerminal && !isFormalCompleted"
              :loading="refreshing"
              @click="refreshFormalResult"
            >
              刷新发布结果
            </el-button>
            <el-button
              v-if="!formalSubmitted"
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
        </div>
        <el-button @click="close"><Icon icon="ep:back" class="mr-4px" />返回列表</el-button>
      </div>
    </div>

    <ContentWrap class="steps-card">
      <el-steps :active="progressStep" align-center finish-status="success">
        <el-step title="选择配置" description="选择配置及版本" />
        <el-step title="校验版本" description="核对配置、规则和 JSON" />
        <el-step
          class="release-stage-step"
          :class="grayStepClass"
          title="灰度发布"
          :status="grayStepStatus"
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
          :class="formalStepClass"
          title="正式发布"
          :status="formalStepStatus"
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

    <ContentWrap class="wizard-content">
      <section v-show="activeStep === 0">
        <div class="section-head">
          <div>
            <div class="section-title">选择配置</div>
            <div class="section-tip">请选择配置及可发布版本，发布开始后配置和版本不可变更。</div>
          </div>
          <span class="count-text">共 {{ filteredConfigs.length }} 个配置</span>
        </div>
        <div class="config-filter">
          <el-input
            v-model="configKeyword"
            clearable
            placeholder="搜索配置 ID 或配置名称"
            class="!w-300px"
            :disabled="Boolean(releaseBatch)"
          />
          <el-select
            v-model="configVehicleType"
            clearable
            filterable
            placeholder="全部车型"
            class="!w-200px"
            :disabled="Boolean(releaseBatch)"
          >
            <el-option v-for="item in vehicleTypes" :key="item" :label="item" :value="item" />
          </el-select>
        </div>
        <div v-loading="configLoading" class="config-card-list">
          <button
            v-for="item in filteredConfigs"
            :key="item.configId"
            type="button"
            class="config-card"
            :class="{ 'is-selected': selectedConfigId === item.configId }"
            :disabled="Boolean(releaseBatch)"
            @click="selectConfig(item)"
          >
            <span class="config-radio"></span>
            <span class="config-main">
              <span class="config-id">{{ item.configId }}</span>
              <el-tooltip
                :content="`${item.configName || '-'} · 车型 ${item.vehicleType || '-'} · 最新版本 v${item.currentVersion ?? '-'}`"
                placement="top"
              >
                <span class="config-meta">
                  {{ item.configName || '-' }} · 车型 {{ item.vehicleType || '-' }} · 最新版本 v{{
                    item.currentVersion ?? '-'
                  }}
                </span>
              </el-tooltip>
              <span class="config-time"
              >更新时间：{{ item.updateTime ? formatDate(item.updateTime) : '-' }}</span
              >
            </span>
          </button>
          <el-empty
            v-if="!configLoading && !filteredConfigs.length"
            class="config-empty"
            description="暂无可发布配置"
          />
        </div>
        <div v-if="selectedConfig" class="version-select-row">
          <div class="version-select-copy">
            <div class="version-label">发布版本</div>
            <div class="section-tip">仅生效或已发布版本可选</div>
          </div>
          <ReleaseVersionCards
            v-model="selectedVersionId"
            :versions="versionOptions"
            :latest-version="selectedConfig.currentVersion"
            :loading="versionLoading"
            :disabled="Boolean(releaseBatch)"
          />
        </div>
      </section>

      <section v-show="activeStep === 1">
        <div class="section-title">校验版本</div>
        <el-alert
          type="warning"
          :closable="false"
          show-icon
          title="版本发布后将下发至目标车辆，请仔细核对配置、全局配置、信号源配置和关联规则。"
          class="mb-16px"
        />
        <el-descriptions :column="3" border>
          <el-descriptions-item label="配置 ID">{{
            selectedConfig?.configId || '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="配置名称">{{
            selectedConfig?.configName || '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="车型">{{
            selectedConfig?.vehicleType || '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="所选版本"
          >v{{ selectedVersion?.version ?? '-' }}</el-descriptions-item
          >
          <el-descriptions-item label="版本状态">
            <DictTag
              v-if="selectedVersion?.status"
              :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS"
              :value="selectedVersion.status"
            />
            <span v-else>-</span>
          </el-descriptions-item>
          <el-descriptions-item label="Checksum">{{
            selectedVersion?.checksum || '-'
          }}</el-descriptions-item>
        </el-descriptions>

        <div class="subsection-title">关联 Trigger 规则（{{ triggerRules.length }} 条）</div>
        <ReleaseRuleCards :rules="triggerRules" :loading="ruleLoading" @open="goToRule" />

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
            <div class="section-tip">选择少量目标车辆验证配置；策略仅作用于灰度阶段。</div>
          </div>
          <DictTag
            v-if="currentReleaseStatus"
            :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
            :value="currentReleaseStatus"
          />
        </div>
        <el-form label-position="left" label-width="96px" class="base-form">
          <el-row :gutter="18">
            <el-col :span="8">
              <el-form-item label="生效时间">
                <el-date-picker
                  v-model="grayEffectiveTime"
                  type="datetime"
                  format="YYYY-MM-DD HH:mm"
                  placeholder="请选择灰度生效时间"
                  class="w-100%"
                  :disabled-date="disabledPastDate"
                  :disabled="Boolean(releaseBatch)"
                />
              </el-form-item>
            </el-col>
          </el-row>
        </el-form>
        <ReleaseStrategyFields
          v-model:threshold="grayThreshold"
          v-model:retry="grayRetry"
          :class="{ 'release-strategy-readonly': Boolean(releaseBatch) }"
        />
        <ReleaseVehicleSelector
          v-if="!releaseBatch"
          v-model:selected-ids="grayVehicleIds"
          :active="activeStep === 2"
          :vehicle-type="selectedConfig?.vehicleType"
          release-phase="gray"
        />
        <template v-if="releaseBatch">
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
            ref="grayDeliveryRef"
            :active="activeStep === 2"
            :release-batch="releaseBatch"
            release-phase="gray"
            title="灰度发布结果"
          />
        </template>
        <ReleaseDeliveryTable
          v-if="showRollbackResults && activeStep === 2"
          ref="rollbackDeliveryRef"
          :active="activeStep === 2"
          :release-batch="releaseBatch"
          release-phase="rollback"
          title="回滚结果"
        />
      </section>

      <section v-show="activeStep === 3">
        <div class="section-head">
          <div>
            <div class="section-title">正式发布</div>
            <div class="section-tip">
              支持指定车辆或按配置绑定车型全量发布；车型全量发布可设置车辆黑名单。
            </div>
          </div>
          <DictTag
            v-if="currentReleaseStatus"
            :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
            :value="currentReleaseStatus"
          />
        </div>
        <el-descriptions :column="4" border class="mb-18px">
          <el-descriptions-item label="发布ID" :span="2">{{
            releaseBatch || '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="配置">{{
            selectedConfig?.configId || '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="版本"
          >v{{ selectedVersion?.version ?? '-' }}</el-descriptions-item
          >
          <el-descriptions-item label="灰度车辆">{{ grayMetrics.total }}</el-descriptions-item>
          <el-descriptions-item label="灰度成功">{{ grayMetrics.success }}</el-descriptions-item>
          <el-descriptions-item label="灰度失败">{{ grayMetrics.failed }}</el-descriptions-item>
          <el-descriptions-item label="灰度进行中">{{ grayMetrics.running }}</el-descriptions-item>
          <el-descriptions-item label="灰度暂停">{{ grayMetrics.paused }}</el-descriptions-item>
        </el-descriptions>
        <el-form label-position="left" label-width="96px" class="base-form">
          <el-form-item label="生效时间">
            <el-date-picker
              v-model="formalEffectiveTime"
              type="datetime"
              format="YYYY-MM-DD HH:mm"
              placeholder="不修改则沿用灰度阶段"
              class="!w-320px"
              :disabled-date="disabledPastDate"
              :disabled="formalSubmitted"
            />
          </el-form-item>
        </el-form>
        <ReleaseStrategyFields
          v-model:threshold="formalThreshold"
          v-model:retry="formalRetry"
          :class="{ 'release-strategy-readonly': formalSubmitted }"
        />
        <FormalReleaseTargetSelector
          v-if="!formalSubmitted"
          class="formal-release-target"
          v-model:delivery-scope="formalDeliveryScope"
          v-model:selected-ids="formalVehicleIds"
          v-model:excluded-vehicle-ids="formalExcludedVehicleIds"
          :active="activeStep === 3"
          :vehicle-type="selectedConfig?.vehicleType"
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
            ref="formalDeliveryRef"
            :active="activeStep === 3"
            :release-batch="releaseBatch"
            release-phase="formal"
            title="正式发布结果"
          />
        </template>
        <ReleaseDeliveryTable
          v-if="showRollbackResults && activeStep === 3"
          ref="rollbackDeliveryRef"
          :active="activeStep === 3"
          :release-batch="releaseBatch"
          release-phase="rollback"
          title="回滚结果"
        />
      </section>
    </ContentWrap>
    <ReleaseRollbackDialog
      v-if="releaseBatch"
      ref="rollbackDialogRef"
      :release-batch="releaseBatch"
      :release-phase="rollbackPhase"
      @success="handleRollbackSuccess"
    />
  </div>
</template>

<script lang="ts" setup>
import * as Api from '@/api/trigger/config'
import type {
  TriggerReleaseStageSummaryVO,
  TriggerConfigVO,
  TriggerConfigVersionVO,
  TriggerDefVO,
  TriggerFailurePauseThresholdVO,
  TriggerRetryStrategyVO
} from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'
import ReleaseStrategyFields from './ReleaseStrategyFields.vue'
import ReleaseVehicleSelector from './ReleaseVehicleSelector.vue'
import FormalReleaseTargetSelector from './FormalReleaseTargetSelector.vue'
import ReleaseDeliveryTable from './ReleaseDeliveryTable.vue'
import ReleaseVersionCards from './ReleaseVersionCards.vue'
import ReleaseRuleCards from './ReleaseRuleCards.vue'
import { getReleaseVersionRules } from './releaseVersionRules'
import ReleaseRollbackDialog from './ReleaseRollbackDialog.vue'

defineOptions({ name: 'TriggerReleaseWizard' })
const emit = defineEmits<{ close: []; created: [] }>()
const message = useMessage()
const router = useRouter()

const activeStep = ref(0)
const progressStep = ref(0)
const nextLoading = ref(false)
const configLoading = ref(false)
const versionLoading = ref(false)
const ruleLoading = ref(false)
const submittingGray = ref(false)
const submittingFormal = ref(false)
const enteringFormal = ref(false)
const refreshing = ref(false)
const finishingRelease = ref(false)
const rollbackPhase = ref<'gray' | 'formal'>('gray')
const rollbackDialogRef = ref<InstanceType<typeof ReleaseRollbackDialog>>()
const statusOverride = ref('')
const configs = ref<TriggerConfigVO[]>([])
const versionOptions = ref<TriggerConfigVersionVO[]>([])
const triggerRules = ref<TriggerDefVO[]>([])
const vehicleTypes = ref<string[]>([])
const configKeyword = ref('')
const configVehicleType = ref('')
const selectedConfigId = ref('')
const selectedVersionId = ref<number | string>('')
const releaseBatch = ref('')
const stageSummary = ref<TriggerReleaseStageSummaryVO>()

const grayEffectiveTime = ref<Date>()
const grayThreshold = ref<TriggerFailurePauseThresholdVO>({})
const grayRetry = ref<TriggerRetryStrategyVO>({ maxRetries: 0, retryIntervalSeconds: 30 })
const grayVehicleIds = ref<string[]>([])
const graySuccessVehicleIds = ref<string[]>([])
const graySuccessVehiclesLoaded = ref(false)

const formalEffectiveTime = ref<Date>()
const formalThreshold = ref<TriggerFailurePauseThresholdVO>({})
const formalRetry = ref<TriggerRetryStrategyVO>({ maxRetries: 0, retryIntervalSeconds: 30 })
const formalDeliveryScope = ref<'VEHICLE_IDS' | 'VEHICLE_TYPE'>('VEHICLE_IDS')
const formalVehicleIds = ref<string[]>([])
const formalExcludedVehicleIds = ref<string[]>([])
const formalSubmitted = ref(false)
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

const filteredConfigs = computed(() => {
  const keyword = configKeyword.value.trim().toLowerCase()
  return configs.value.filter((item) => {
    if (configVehicleType.value && item.vehicleType !== configVehicleType.value) return false
    if (!keyword) return true
    return [item.configId, item.configName].some((value) =>
      String(value || '')
        .toLowerCase()
        .includes(keyword)
    )
  })
})
const selectedConfig = computed(() =>
  configs.value.find((item) => item.configId === selectedConfigId.value)
)
const softwareVersionOptions = [
  { label: 'RD+STABLE 通用', value: 'RD_STABLE' },
  { label: '仅 RD', value: 'RD' },
  { label: '仅 STABLE', value: 'STABLE' }
] as const
const applicableSoftwareVersion = computed(() => {
  const config = selectedConfig.value
  if (!config) return '-'
  const scope =
    softwareVersionOptions.find((item) => item.value === config.softwareVersion)?.label ||
    config.softwareVersion ||
    '-'
  return (config.minSoftwareVersion
    ? `${config.softwareVersionCompareOperator || '>'} ${config.minSoftwareVersion}，`
    : '') + scope
})
const selectedVersion = computed(() =>
  versionOptions.value.find(
    (item) =>
      (item.id && item.id === selectedVersionId.value) ||
      `${item.configId}-${item.version}` === selectedVersionId.value
  )
)
const currentReleaseStatus = computed(() => statusOverride.value || stageSummary.value?.status || '')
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
const canEnterFormal = computed(
  () =>
    Boolean(releaseBatch.value) &&
    isGrayVehicleResultComplete.value &&
    !isFlowTerminal.value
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
const getDefaultEffectiveTime = () =>
  new Date(Math.ceil((Date.now() + 5 * 60 * 1000) / (5 * 60 * 1000)) * 5 * 60 * 1000)
const disabledPastDate = (date: Date) => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return date.getTime() < today.getTime()
}

const loadConfigs = async () => {
  configLoading.value = true
  try {
    const configParams: Api.TriggerConfigPageParam = {
      pageNo: 1,
      pageSize: 200
    }
    if (releaseBatch.value && selectedConfigId.value) {
      configParams.configId = selectedConfigId.value
    }
    const configPage = await Api.getTriggerConfigPage(configParams)
    configs.value = configPage.list || []
    vehicleTypes.value = Array.from(
      new Set(configs.value.map((item) => item.vehicleType).filter(Boolean))
    )
  } finally {
    configLoading.value = false
  }
}

const getVersionKey = (version: TriggerConfigVersionVO) =>
  version.id ?? `${version.configId}-${version.version}`

const loadConfigVersions = async (configId: string, resetSelection = false) => {
  const previousVersionId = selectedVersionId.value
  versionLoading.value = true
  try {
    const data = await Api.getConfigVersionPage({
      pageNo: 1,
      pageSize: 200,
      configId,
      status: releaseBatch.value ? [] : ['active', 'released']
    })
    versionOptions.value = data.list || []
    const previousVersion = versionOptions.value.find(
      (version) => getVersionKey(version) === previousVersionId
    )
    const nextVersion = !resetSelection && previousVersion ? previousVersion : versionOptions.value[0]
    selectedVersionId.value = nextVersion ? getVersionKey(nextVersion) : ''
  } finally {
    versionLoading.value = false
  }
}

const selectConfig = async (config: TriggerConfigVO) => {
  if (releaseBatch.value) return
  selectedConfigId.value = config.configId
  selectedVersionId.value = ''
  versionOptions.value = []
  grayVehicleIds.value = []
  graySuccessVehicleIds.value = []
  graySuccessVehiclesLoaded.value = false
  await loadConfigVersions(config.configId, true)
}

const loadVersionContext = async () => {
  const configId = selectedConfigId.value
  const version = selectedVersion.value?.version
  if (!configId || version == null) return
  ruleLoading.value = true
  try {
    const [configPage, versionPage] = await Promise.all([
      Api.getTriggerConfigPage({
        pageNo: 1,
        pageSize: 1,
        configId
      }),
      Api.getConfigVersionPage({
        pageNo: 1,
        pageSize: 1,
        configId,
        version,
        status: []
      })
    ])
    const latestConfig = (configPage.list || []).find((item) => item.configId === configId)
    if (latestConfig) {
      const configIndex = configs.value.findIndex((item) => item.configId === configId)
      if (configIndex >= 0) configs.value.splice(configIndex, 1, latestConfig)
      else configs.value.push(latestConfig)
    }
    const latestVersion = (versionPage.list || []).find(
      (item) => item.configId === configId && item.version === version
    )
    if (latestVersion) {
      const versionIndex = versionOptions.value.findIndex(
        (item) => item.configId === configId && item.version === version
      )
      if (versionIndex >= 0) versionOptions.value.splice(versionIndex, 1, latestVersion)
      else versionOptions.value.push(latestVersion)
      selectedVersionId.value = getVersionKey(latestVersion)
    }
    triggerRules.value = getReleaseVersionRules(latestVersion || selectedVersion.value)
  } finally {
    ruleLoading.value = false
  }
}

const nextStep = async () => {
  if (activeStep.value === 0) {
    if (!selectedConfig.value) return message.warning('请选择配置')
    if (!selectedVersion.value) return message.warning('请选择生效或已发布版本')
    triggerRules.value = getReleaseVersionRules(selectedVersion.value)
    activeStep.value = 1
    progressStep.value = Math.max(progressStep.value, 1)
    return
  }
  activeStep.value = 2
  progressStep.value = Math.max(progressStep.value, 2)
}

const cleanThreshold = (value: TriggerFailurePauseThresholdVO) => {
  const result: TriggerFailurePauseThresholdVO = {}
  if (value.maxFailureCount != null) result.maxFailureCount = value.maxFailureCount
  if (value.maxFailureRatePercent != null)
    result.maxFailureRatePercent = value.maxFailureRatePercent
  if (value.checksumErrorCount != null) result.checksumErrorCount = value.checksumErrorCount
  return result
}

const validateEffectiveTime = (value?: Date) => {
  if (!value) return true
  if (value.getTime() <= Date.now()) {
    message.warning('生效时间不能早于当前时间')
    return false
  }
  return true
}

const submitGrayRelease = async () => {
  if (!selectedVersion.value || !selectedConfig.value) return
  if (!grayVehicleIds.value.length) return message.warning('请至少选择一辆灰度车辆')
  if (!validateEffectiveTime(grayEffectiveTime.value)) return
  submittingGray.value = true
  try {
    const rows = await Api.grayReleaseConfigVersion({
      configId: selectedConfig.value.configId,
      version: selectedVersion.value.version,
      vehicleIds: grayVehicleIds.value,
      effectiveTime: grayEffectiveTime.value?.getTime(),
      failurePauseThreshold: cleanThreshold(grayThreshold.value),
      retryStrategy: { ...grayRetry.value }
    })
    const batch = rows?.[0]?.releaseBatch
    if (!batch) {
      message.error('灰度发布已提交，但接口未返回发布ID，无法继续正式发布')
      return
    }
    releaseBatch.value = batch
    graySuccessVehicleIds.value = []
    graySuccessVehiclesLoaded.value = false
    message.success('灰度发布已创建，请等待灰度结果')
    await refreshGrayResult(false)
    emit('created')
  } finally {
    submittingGray.value = false
  }
}

const fetchGraySuccessVehicleIds = async () => {
  if (!releaseBatch.value) return []
  const first = await Api.getReleaseDeliveryPage(releaseBatch.value, {
    pageNo: 1,
    pageSize: 200,
    releasePhase: 'gray'
  })
  const rows = [...(first.list || [])]
  const pages = Math.ceil((first.total || 0) / 200)
  for (let pageNo = 2; pageNo <= pages; pageNo += 1) {
    const page = await Api.getReleaseDeliveryPage(releaseBatch.value, {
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

const refreshReleaseState = async () => {
  if (!releaseBatch.value) return
  stageSummary.value = await Api.getReleaseStageSummary(releaseBatch.value)
  const backendStatus = String(stageSummary.value?.status || '')
  if (backendStatus === 'finished' || backendStatus.startsWith('rollback_')) {
    statusOverride.value = ''
  }
}

const refreshGrayResult = async (refreshTable = true) => {
  refreshing.value = true
  try {
    await refreshReleaseState()
    if (refreshTable) {
      await nextTick()
      await grayDeliveryRef.value?.refresh()
    }
  } finally {
    refreshing.value = false
  }
}

const enterFormalRelease = async () => {
  if (!canEnterFormal.value) {
    message.warning('全部灰度车辆返回状态结果后，才可进入正式发布')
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
    activeStep.value = 3
    progressStep.value = Math.max(progressStep.value, 3)
  } finally {
    enteringFormal.value = false
  }
}

const submitFormalRelease = async () => {
  if (!releaseBatch.value) return
  const graySuccessVehicleIdSet = new Set(
    graySuccessVehicleIds.value.map((vehicleId) => vehicleId.trim().toUpperCase())
  )
  const vehicleIds = formalVehicleIds.value.filter(
    (vehicleId) => !graySuccessVehicleIdSet.has(vehicleId.trim().toUpperCase())
  )
  const isVehicleTypeScope = formalDeliveryScope.value === 'VEHICLE_TYPE'
  if (isVehicleTypeScope && !selectedConfig.value?.vehicleType) {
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
      `将向车型“${selectedConfig.value?.vehicleType || '-'}”全量发布，排除 ${excludedVehicleIds.length} 辆车。`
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
      releaseBatch: releaseBatch.value,
      deliveryScope: formalDeliveryScope.value,
      vehicleIds: isVehicleTypeScope ? undefined : vehicleIds,
      excludedVehicleIds: isVehicleTypeScope ? excludedVehicleIds : undefined,
      effectiveTime: formalEffectiveTime.value?.getTime(),
      failurePauseThreshold: cleanThreshold(formalThreshold.value),
      retryStrategy: { ...formalRetry.value }
    })
    formalSubmitted.value = true
    message.success('正式发布已创建')
    await refreshFormalResult()
    emit('created')
  } finally {
    submittingFormal.value = false
  }
}

const refreshFormalResult = async () => {
  refreshing.value = true
  try {
    await refreshReleaseState()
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
  await refreshReleaseState()
  emit('created')
}

const refreshRollbackResult = async () => {
  refreshing.value = true
  try {
    await refreshReleaseState()
    await nextTick()
    await rollbackDeliveryRef.value?.refresh()
  } finally {
    refreshing.value = false
  }
}

const finishRelease = async () => {
  if (!releaseBatch.value || isFlowTerminal.value) return
  try {
    await message.confirm(
      '结束发布后，该发布 ID 将不能继续正式发布或执行回滚。确认结束本次发布吗？'
    )
  } catch {
    return
  }
  finishingRelease.value = true
  try {
    await Api.finishConfigRelease(releaseBatch.value)
    statusOverride.value = 'finished'
    message.success('发布已结束')
    emit('created')
  } finally {
    finishingRelease.value = false
  }
}

const previousStep = () => {
  if (activeStep.value > 0) activeStep.value -= 1
}

const refreshActiveStepData = async (step: number) => {
  const releaseStateTask = releaseBatch.value ? refreshReleaseState() : Promise.resolve()
  if (step === 0) {
    await Promise.all([loadConfigs(), releaseStateTask])
    if (selectedConfigId.value) await loadConfigVersions(selectedConfigId.value)
    return
  }
  if (step === 1) {
    if (releaseBatch.value) {
      await Promise.all([loadVersionContext(), releaseStateTask])
    } else {
      triggerRules.value = getReleaseVersionRules(selectedVersion.value)
      await releaseStateTask
    }
    return
  }
  await releaseStateTask
}

const close = async () => {
  if (!releaseBatch.value) {
    try {
      await message.confirm('当前发布尚未完成灰度提交，返回列表后已填写内容将丢失，确认返回吗？')
    } catch {
      return
    }
  }
  emit('close')
}
onMounted(() => {
  grayEffectiveTime.value = getDefaultEffectiveTime()
})

watch(
  activeStep,
  (step) => {
    refreshActiveStepData(step)
  },
  { immediate: true }
)
</script>

<style scoped>
.release-wizard {
  padding-bottom: 0;
}

.wizard-head,
.head-main,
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

.head-main {
  align-items: flex-end;
  justify-content: flex-start;
  gap: var(--app-space-12);
}

.head-tags {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--app-space-8);
}

.wizard-head-actions {
  flex: none;
  justify-content: flex-end;
  gap: var(--app-space-12);
}

.wizard-actions {
  gap: var(--app-space-8);
}

.wizard-copy {
  text-align: left;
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
  cursor: pointer;
  text-align: left;
  transition: 0.18s ease;
}

.config-card:hover,
.config-card.is-selected {
  border-color: var(--app-color-primary);
  box-shadow: none;
}

.config-card:disabled {
  cursor: default;
}

.config-radio {
  width: 16px;
  height: 16px;
  flex: none;
  border: 2px solid var(--app-color-border);
  border-radius: var(--app-radius-circle);
  margin-top: var(--app-space-2);
}

.config-card.is-selected .config-radio {
  border: 5px solid var(--app-color-primary);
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

.release-strategy-readonly {
  pointer-events: none;
  opacity: 0.72;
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
