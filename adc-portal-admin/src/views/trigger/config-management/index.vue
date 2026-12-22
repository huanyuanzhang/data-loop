<template>
  <div>
    <VersionManagement
      v-if="versionConfig"
      embedded
      :config="versionConfig"
      @close="closeVersions"
      @changed="handleVersionChanged"
    />
    <template v-else>
      <DataTablePage
        v-show="!formVisible"
        title="配置管理"
        description="管理 Trigger 配置及其版本，点击配置 ID 查看版本与发布。"
      >

        <template #filter>
          <el-form ref="queryFormRef" :model="queryParams" inline class="trigger-query-form">
            <el-form-item label="配置 ID" prop="configId"
            ><el-input
              v-model="queryParams.configId"
              placeholder="请输入配置 ID"
              clearable
              class="!w-220px"
              @keyup.enter="handleQuery"
            /></el-form-item>
            <el-form-item label="配置名称" prop="configName"
            ><el-input
              v-model="queryParams.configName"
              placeholder="请输入配置名称"
              clearable
              class="!w-220px"
              @keyup.enter="handleQuery"
            /></el-form-item>
            <el-form-item label="车型" prop="vehicleType"
            ><el-input
              v-model="queryParams.vehicleType"
              placeholder="请输入车型"
              clearable
              class="!w-180px"
              @keyup.enter="handleQuery"
            /></el-form-item>
            <el-form-item label="创建人" prop="creator"
            ><el-input
              v-model="queryParams.creator"
              clearable
              placeholder="请输入创建人"
              class="!w-180px"
            /></el-form-item>
            <el-form-item label="创建时间">
              <el-date-picker
                v-model="timeRange"
                type="datetimerange"
                :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
                value-format="YYYY-MM-DD HH:mm:ss"
                start-placeholder="开始时间"
                end-placeholder="结束时间"
                class="!w-360px"
              />
            </el-form-item>
            <el-form-item class="trigger-query-form__actions portal-filter-actions"
            ><el-button type="primary" @click="handleQuery">查询</el-button
            ><el-button @click="resetQuery">重置</el-button
            ></el-form-item
            >
          </el-form>
        </template>
        <template #toolbar>
          <div class="table-actions">
            <el-button
              type="primary"
              plain
              @click="openForm()"
              v-hasPermi="['trigger:config:create']"
            ><Icon icon="ep:plus" class="mr-5px" />新建配置</el-button>
          </div>
        </template>
        <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border>
          <el-table-column label="配置 ID" prop="configId" min-width="180"
          ><template #default="{ row }"
          ><el-link v-if="row.configId" type="primary" @click="openVersions(row)">{{
            row.configId
          }}</el-link
          ><span v-else>-</span></template
          ></el-table-column
          >
          <el-table-column label="配置名称" prop="configName" min-width="160" />
          <el-table-column label="车型" prop="vehicleType" min-width="140" />
          <el-table-column label="适用软件版本" min-width="180"><template #default="{ row }">{{ formatApplicableSoftwareVersion(row) }}</template></el-table-column>
          <el-table-column label="最新版本" prop="currentVersion" width="100"
          ><template #default="{ row }">
            <el-tag class="portal-status-chip" v-if="row.currentVersion != null" type="primary" effect="light">
              V{{ row.currentVersion }}
            </el-tag>
            <span v-else>-</span>
          </template></el-table-column
          >
          <el-table-column label="创建人" prop="creator" width="160" show-overflow-tooltip />
          <el-table-column label="操作人" prop="updater" width="160" show-overflow-tooltip />
          <el-table-column
            label="创建时间"
            prop="createTime"
            width="180"
            :formatter="dateFormatter"
          />
          <el-table-column
            label="更新时间"
            prop="updateTime"
            width="180"
            :formatter="dateFormatter"
          />
          <el-table-column label="操作" fixed="right" width="170"
          ><template #default="{ row }"
          ><el-button link type="primary" @click="openVersions(row)">版本管理</el-button
          ><el-button
            link
            type="danger"
            @click="handleDelete(row)"
            v-hasPermi="['trigger:config:delete']"
          >删除</el-button
          ></template
          ></el-table-column
          >
        </el-table></template>
        <template #pagination><Pagination
          :total="total"
          v-model:page="queryParams.pageNo"
          v-model:limit="queryParams.pageSize"
          @pagination="getList"
        /></template>
      </DataTablePage>

      <div v-if="formVisible" ref="configEditorRef" class="config-editor-page">
        <div class="version-page-header is-operation-sticky">
          <div>
            <div class="version-page-title">新建配置</div>
            <div class="version-page-tip">填写配置基础信息，并完成 V1 草稿版本的规则与 JSON 配置。</div>
          </div>
          <div class="version-page-actions">
            <el-button @click="closeConfigForm"><Icon icon="ep:back" class="mr-5px" />返回列表</el-button>
            <el-button type="primary" :loading="saving" @click="submitForm">保存</el-button>
          </div>
        </div>
        <el-form ref="formRef" :model="formData" :rules="rules">
          <ContentWrap>
            <div class="section-title">Trigger 配置基础信息</div>
            <el-descriptions :column="2" border class="create-info-table">
              <el-descriptions-item>
                <template #label><span class="required-mark">*</span>车型</template>
                <el-form-item prop="vehicleType" class="cell-form-item">
                  <el-select
                    v-model="formData.vehicleType"
                    filterable
                    class="w-100%"
                    placeholder="请选择车型，一个车型仅允许对应一个配置"
                  >
                    <el-option
                      v-for="item in vehicleTypeOptions"
                      :key="item"
                      :label="getVehicleTypeOptionLabel(item)"
                      :value="item"
                      :disabled="isVehicleTypeOccupied(item)"
                    />
                  </el-select>
                </el-form-item>
              </el-descriptions-item>
              <el-descriptions-item label="配置 ID">
                <el-input model-value="后端自动生成" disabled />
              </el-descriptions-item>
              <el-descriptions-item :span="2">
                <template #label><span class="required-mark">*</span>适用软件版本</template>
                <div class="software-version-editor">
                  <el-select v-model="formData.softwareVersionCompareOperator" class="compare-operator-select">
                    <el-option v-for="item in compareOperatorOptions" :key="item" :label="item" :value="item" />
                  </el-select>
                  <el-select
                    v-model="formData.minSoftwareVersion"
                    filterable
                    clearable
                    placeholder="请选择最低版本"
                  >
                    <el-option v-for="item in softwareVersionList" :key="item" :label="item" :value="item" />
                  </el-select>
                  <el-form-item prop="softwareVersion" class="cell-form-item">
                    <el-select v-model="formData.softwareVersion" placeholder="请选择适用范围" class="w-100%">
                      <el-option v-for="item in softwareVersionOptions" :key="item.value" :label="item.label" :value="item.value" />
                    </el-select>
                  </el-form-item>
                </div>
              </el-descriptions-item>
              <el-descriptions-item>
                <template #label><span class="required-mark">*</span>配置名称</template>
                <el-form-item prop="configName" class="cell-form-item">
                  <el-input v-model="formData.configName" placeholder="请输入配置名称" />
                </el-form-item>
              </el-descriptions-item>
              <el-descriptions-item label="描述" :span="2">
                <el-input
                  v-model="formData.description"
                  type="textarea"
                  :rows="3"
                  placeholder="请输入配置描述"
                />
              </el-descriptions-item>
            </el-descriptions>
          </ContentWrap>

          <ContentWrap>
            <div class="section-title section-title--with-status">
              <span>Trigger 版本列表</span>
              <DictTag :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS" value="draft" />
            </div>
            <div class="draft-version-card is-selected">
              <span class="draft-version-badge">V1</span>
              <span class="draft-version-tip">新建配置后自动生成</span>
              <span class="draft-version-check"><Icon icon="ep:check" /></span>
            </div>
          </ContentWrap>

          <ContentWrap>
            <div class="section-title">Trigger 配置详情</div>
            <div class="config-section">
              <div class="config-section-title">
                <span class="required-mark">*</span>Trigger 规则（{{ formData.triggerIds.length }}）
              </div>
              <el-form-item prop="triggerIds" class="rule-form-item">
                <el-select
                  ref="ruleSelectRef"
                  v-model="formData.triggerIds"
                  multiple
                  filterable
                  collapse-tags
                  collapse-tags-tooltip
                  :max-collapse-tags="5"
                  class="inline-rule-select inline-rule-select--above"
                  placeholder="请选择 Trigger 规则（至少一条）"
                  @visible-change="handleRuleSelectVisibleChange"
                >
                  <template #header>
                    <div class="rule-select-toolbar">
                      <el-checkbox
                        :model-value="isAllRulesSelected"
                        :indeterminate="isRuleSelectionIndeterminate"
                        @change="toggleAllRules"
                      >全选（{{ selectedAvailableRuleCount }}/{{ allRuleIds.length }}）</el-checkbox>
                      <el-button v-if="formData.triggerIds.length" link type="primary" @click="clearAllRules">清空</el-button>
                    </div>
                  </template>
                  <el-option
                    v-for="item in ruleOptions"
                    :key="item.triggerId"
                    :label="`${item.name} (${item.triggerId})`"
                    :value="item.triggerId"
                  >
                    <div class="rule-option">
                      <span class="rule-option__label">{{ item.name }} ({{ item.triggerId }})</span>
                      <span class="rule-option__actions" @click.stop>
                        <el-tag
                          v-if="item.currentVersion != null"
                          type="primary"
                          effect="light"
                          size="small"
                          class="rule-option__version portal-status-chip"
                        >
                          最新版本 V{{ item.currentVersion }}，{{
                            selectedRuleVersions[item.triggerId] != null ? '当前选择' : '默认选择'
                          }}
                          {{ (selectedRuleVersions[item.triggerId] ?? item.currentActiveVersion) != null
                            ? `V${selectedRuleVersions[item.triggerId] ?? item.currentActiveVersion}`
                            : '-' }}
                        </el-tag>
                        <el-popover
                          v-if="item.currentVersion != null"
                          placement="right-start"
                          :width="360"
                          :visible="
                            editingRuleVersionId === item.triggerId &&
                              editingRuleVersionSource === 'select'
                          "
                          :teleported="true"
                          persistent
                        >
                          <template #reference>
                            <el-button
                              link
                              type="primary"
                              aria-label="选择规则版本"
                              @click.stop="openRuleVersionSelector(item)"
                            >
                              <Icon icon="ep:edit" />
                            </el-button>
                          </template>
                          <div
                            v-loading="ruleVersionLoadingId === item.triggerId"
                            @click.stop
                            @mousedown.stop
                            @pointerdown.stop
                          >
                            <div class="rule-version-popover__header">
                              <span class="rule-version-popover__title">选择规则版本</span>
                              <el-button
                                link
                                type="primary"
                                @click.stop="closeRuleVersionSelector"
                                @mousedown.stop
                                @pointerdown.stop
                              >
                                关闭
                              </el-button>
                            </div>
                            <el-radio-group
                              v-model="selectedRuleVersions[item.triggerId]"
                              class="rule-version-popover__list"
                              @change="handleRuleVersionChange(item.triggerId)"
                            >
                              <el-radio
                                v-for="version in ruleVersionOptions[item.triggerId] || []"
                                :key="version.id || version.version"
                                :value="version.version"
                                :disabled="version.status !== 'effective'"
                              >
                                V{{ version.version }}
                                <el-tag
                                  class="portal-status-chip"
                                  :type="version.status === 'effective' ? 'success' : 'info'"
                                  size="small"
                                >
                                  {{ version.status === 'effective' ? '已生效' : '不可选择' }}
                                </el-tag>
                              </el-radio>
                            </el-radio-group>
                            <el-empty
                              v-if="
                                ruleVersionLoadingId !== item.triggerId &&
                                  !(ruleVersionOptions[item.triggerId] || []).length
                              "
                              :image-size="48"
                              description="暂无规则版本"
                            />
                          </div>
                        </el-popover>
                      </span>
                    </div>
                  </el-option>
                </el-select>
              </el-form-item>
              <el-table :data="selectedCreateRules" border>
                <el-table-column label="规则 ID" prop="triggerId" min-width="170" />
                <el-table-column label="规则名称" prop="name" min-width="140" />
                <el-table-column label="最新版本" width="110" align="center">
                  <template #default="{ row }">
                    <el-tag class="portal-status-chip" v-if="row.currentVersion != null" type="primary" effect="light">
                      V{{ row.currentVersion }}
                    </el-tag>
                    <span v-else>-</span>
                  </template>
                </el-table-column>
                <el-table-column label="当前选择版本" width="150" align="center">
                  <template #default="{ row }">
                    <span class="selected-rule-version">
                      <el-tag
                        class="portal-status-chip"
                        v-if="selectedRuleVersions[row.triggerId] != null"
                        type="primary"
                        effect="light"
                      >
                        V{{ selectedRuleVersions[row.triggerId] }}
                      </el-tag>
                      <span v-else>-</span>
                      <el-popover
                        v-if="row.currentVersion != null"
                        placement="right-start"
                        :width="360"
                        :visible="
                          editingRuleVersionId === row.triggerId &&
                            editingRuleVersionSource === 'table'
                        "
                        :teleported="true"
                        persistent
                      >
                        <template #reference>
                          <el-button
                            link
                            type="primary"
                            aria-label="修改当前选择版本"
                            @click.stop="openRuleVersionSelector(row, 'table')"
                          >
                            <Icon icon="ep:edit" />
                          </el-button>
                        </template>
                        <div
                          v-loading="ruleVersionLoadingId === row.triggerId"
                          @click.stop
                          @mousedown.stop
                          @pointerdown.stop
                        >
                          <div class="rule-version-popover__header">
                            <span class="rule-version-popover__title">选择规则版本</span>
                            <el-button link type="primary" @click.stop="closeRuleVersionSelector">
                              关闭
                            </el-button>
                          </div>
                          <el-radio-group
                            v-model="selectedRuleVersions[row.triggerId]"
                            class="rule-version-popover__list"
                            @change="handleRuleVersionChange(row.triggerId)"
                          >
                            <el-radio
                              v-for="version in ruleVersionOptions[row.triggerId] || []"
                              :key="version.id || version.version"
                              :value="version.version"
                              :disabled="version.status !== 'effective'"
                            >
                              V{{ version.version }}
                              <el-tag
                                class="portal-status-chip"
                                :type="version.status === 'effective' ? 'success' : 'info'"
                                size="small"
                              >
                                {{ version.status === 'effective' ? '已生效' : '不可选择' }}
                              </el-tag>
                            </el-radio>
                          </el-radio-group>
                          <el-empty
                            v-if="
                              ruleVersionLoadingId !== row.triggerId &&
                                !(ruleVersionOptions[row.triggerId] || []).length
                            "
                            :image-size="48"
                            description="暂无规则版本"
                          />
                        </div>
                      </el-popover>
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="类型" width="110"><template #default="{ row }"><DictTag v-if="row.triggerType" :type="DICT_TYPE.TRIGGER_DEF_TYPE" :value="row.triggerType" /><span v-else>-</span></template></el-table-column>
                <el-table-column label="优先级" width="100"><template #default="{ row }"><DictTag v-if="row.priority" :type="DICT_TYPE.TRIGGER_PRIORITY" :value="row.priority" /><span v-else>-</span></template></el-table-column>
                <el-table-column label="负责团队" prop="ownerTeam" min-width="120" />
                <el-table-column label="说明" prop="description" min-width="160" show-overflow-tooltip />
                <el-table-column fixed="right" label="操作" width="80" align="center"><template #default="{ row }"><el-button link type="danger" @click="removeCreateRule(row.triggerId)">移除</el-button></template></el-table-column>
              </el-table>
            </div>
            <div class="config-section"><div class="config-section-title">全局配置</div><JsonCodeBlock v-model="globalSettingText" :rows="7" title="全局配置" /></div>
            <div class="config-section"><div class="config-section-title">信号源配置</div><JsonCodeBlock v-model="signalSourcesText" :rows="7" title="信号源配置" /></div>
            <div class="config-section"><div class="config-section-title">灰度配置</div><JsonCodeBlock v-model="grayRulesText" :rows="7" title="灰度配置" /></div>
            <div class="config-section"><div class="config-section-title">版本备注</div><el-input v-model="versionComment" type="textarea" :rows="3" placeholder="请输入 V1 草稿版本备注" /></div>
          </ContentWrap>
        </el-form>
      </div>

      <el-drawer
        v-model="detailVisible"
        :title="'配置详情 - ' + (detailRow?.configId || '')"
        size="760px"
      >
        <el-descriptions v-if="detailRow" :column="2" border>
          <el-descriptions-item label="配置 ID">{{ detailRow.configId }}</el-descriptions-item
          ><el-descriptions-item label="配置名称">{{ detailRow.configName }}</el-descriptions-item>
          <el-descriptions-item label="车型">{{ detailRow.vehicleType || '-' }}</el-descriptions-item>
          <el-descriptions-item label="适用软件版本">{{ formatApplicableSoftwareVersion(detailRow) }}</el-descriptions-item>
          <el-descriptions-item label="当前版本">{{
            detailRow.currentVersion ?? '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="规则数">{{
            detailRules.length
          }}</el-descriptions-item>
          <el-descriptions-item label="创建人">{{ detailRow.creator || '-' }}</el-descriptions-item
          ><el-descriptions-item label="操作人">{{ detailRow.updater || '-' }}</el-descriptions-item
          ><el-descriptions-item label="创建时间">{{
            detailRow.createTime ? formatDate(detailRow.createTime) : '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="更新时间">{{
            detailRow.updateTime ? formatDate(detailRow.updateTime) : '-'
          }}</el-descriptions-item>
          <el-descriptions-item label="描述" :span="2">{{
            detailRow.description || '-'
          }}</el-descriptions-item>
        </el-descriptions>
        <el-divider content-position="left">关联 Trigger 规则（最新版本）</el-divider>
        <el-table v-loading="detailLoading" :data="detailRules" border class="dash-empty-table"
        ><el-table-column label="Trigger ID" prop="triggerId" min-width="170"
        ><template #default="{ row }">
          <el-link v-if="row.triggerId" type="primary" @click="goToRule(row.triggerId)">
            {{ row.triggerId }}
          </el-link>
          <span v-else>-</span></template
        ></el-table-column
        ><el-table-column label="名称" prop="name" min-width="140" /><el-table-column
          label="类型"
          prop="triggerType"
          width="110"
        ><template #default="{ row }">
          <DictTag
            v-if="row.triggerType"
            :type="DICT_TYPE.TRIGGER_DEF_TYPE"
            :value="row.triggerType"
          />
          <span v-else>-</span></template
        ></el-table-column
        ><el-table-column label="优先级" prop="priority" width="100"
        ><template #default="{ row }">
          <DictTag v-if="row.priority" :type="DICT_TYPE.TRIGGER_PRIORITY" :value="row.priority" />
          <span v-else>-</span></template
        ></el-table-column
        ><el-table-column label="状态" prop="status" width="100"
        ><template #default="{ row }">
          <DictTag v-if="row.status" :type="DICT_TYPE.TRIGGER_DEF_STATUS" :value="row.status" />
          <span v-else>-</span></template
        ></el-table-column
        ></el-table
        >
      </el-drawer>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import { dateFormatter, formatDate } from '@/utils/formatTime'
import { DICT_TYPE } from '@/utils/dict'
import * as Api from '@/api/trigger/config'
import type { TriggerConfigVO, TriggerDefVO } from '@/api/trigger/config'
import VersionManagement from '@/views/trigger/version-management/index.vue'
defineOptions({ name: 'TriggerConfigManagement' })
const router = useRouter()
const route = useRoute()
const message = useMessage()
const loading = ref(false)
const saving = ref(false)
const detailLoading = ref(false)
const total = ref(0)
const list = ref<TriggerConfigVO[]>([])
const ruleOptions = ref<TriggerDefVO[]>([])
const vehicleTypeOptions = ref<string[]>([])
const softwareVersionList = ref<string[]>([])
const vehicleTypeBindings = ref<TriggerConfigVO[]>([])
const detailRules = ref<TriggerDefVO[]>([])
const queryFormRef = ref()
const formRef = ref()
const configEditorRef = ref<HTMLElement>()
const formVisible = ref(false)
const detailVisible = ref(false)
const detailRow = ref<TriggerConfigVO>()
const versionConfig = ref<TriggerConfigVO>()
const timeRange = ref<string[]>([])
const queryParams = reactive<Api.TriggerConfigPageParam>({
  pageNo: 1,
  pageSize: 10,
  configId: '',
  configName: '',
  vehicleType: '',
  creator: '',
  createTimeStart: '',
  createTimeEnd: ''
})
type TriggerConfigCreateForm = Api.TriggerConfigCreateReqVO & { triggerIds: string[] }
const emptyForm = (): TriggerConfigCreateForm => ({
  configName: '',
  vehicleType: '',
  softwareVersion: 'RD_STABLE',
  minSoftwareVersion: '',
  softwareVersionCompareOperator: '>',
  description: '',
  triggerIds: []
})
const formData = reactive<TriggerConfigCreateForm>(emptyForm())
const globalSettingText = ref('{}')
const signalSourcesText = ref('{}')
const grayRulesText = ref('{}')
const versionComment = ref('')
const softwareVersionOptions = [
  { label: 'RD+STABLE 通用', value: 'RD_STABLE' },
  { label: '仅 RD', value: 'RD' },
  { label: '仅 STABLE', value: 'STABLE' }
] as const
const compareOperatorOptions = ['>', '>=', '=', '<=', '<'] as const
const getSoftwareVersionLabel = (value?: string) =>
  softwareVersionOptions.find((item) => item.value === value)?.label || value || '-'
const formatApplicableSoftwareVersion = (config?: TriggerConfigVO) => {
  if (!config) return '-'
  const minimum = config.minSoftwareVersion
    ? `${config.softwareVersionCompareOperator || '>'} ${config.minSoftwareVersion}，`
    : ''
  return minimum + getSoftwareVersionLabel(config.softwareVersion)
}
const selectedRuleVersions = reactive<Record<string, number | undefined>>({})
const ruleVersionOptions = reactive<Record<string, Api.TriggerDefVersionVO[]>>({})
const ruleVersionLoadingId = ref('')
const editingRuleVersionId = ref('')
const editingRuleVersionSource = ref<'select' | 'table'>()
const ruleSelectRef = ref<{ toggleMenu: () => void }>()
const ruleSelectVisible = ref(false)
const allRuleIds = computed(() =>
  ruleOptions.value.map((item) => item.triggerId).filter((triggerId): triggerId is string => !!triggerId)
)
const selectedAvailableRuleCount = computed(() => {
  const selected = new Set(formData.triggerIds || [])
  return allRuleIds.value.filter((triggerId) => selected.has(triggerId)).length
})
const isAllRulesSelected = computed(
  () => allRuleIds.value.length > 0 && selectedAvailableRuleCount.value === allRuleIds.value.length
)
const isRuleSelectionIndeterminate = computed(
  () => selectedAvailableRuleCount.value > 0 && !isAllRulesSelected.value
)
const selectedCreateRules = computed(() => {
  const ruleMap = new Map(ruleOptions.value.map((item) => [item.triggerId, item]))
  return formData.triggerIds.map(
    (triggerId) => ruleMap.get(triggerId) || { triggerId, name: '-' }
  )
})
const toggleAllRules = (checked: boolean | string | number) => {
  const available = new Set(allRuleIds.value)
  const unavailableSelected = (formData.triggerIds || []).filter(
    (triggerId) => !available.has(triggerId)
  )
  formData.triggerIds = checked
    ? Array.from(new Set([...unavailableSelected, ...allRuleIds.value]))
    : unavailableSelected
}
const clearAllRules = () => {
  formData.triggerIds = []
}
const removeCreateRule = (triggerId: string) => {
  formData.triggerIds = formData.triggerIds.filter((item) => item !== triggerId)
}
const rules = {
  vehicleType: [{ required: true, message: '请选择车型', trigger: 'change' }],
  configName: [{ required: true, message: '配置名称不能为空', trigger: 'blur' }],
  softwareVersion: [{ required: true, message: '请选择适用软件版本', trigger: 'change' }],
  triggerIds: [
    {
      type: 'array',
      required: true,
      min: 1,
      message: '请至少选择一条 Trigger 规则',
      trigger: 'change'
    }
  ]
}
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  queryParams.createTimeStart = timeRange.value?.[0] || ''
  queryParams.createTimeEnd = timeRange.value?.[1] || ''
  syncTableToUrl()
  loading.value = true
  try {
    const data = await Api.getTriggerConfigPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}
const handleRuleSelectVisibleChange = (visible: boolean) => {
  ruleSelectVisible.value = visible
  if (!visible && editingRuleVersionSource.value === 'select') {
    editingRuleVersionId.value = ''
    editingRuleVersionSource.value = undefined
  }
}
const keepRuleSelectVisible = () => {
  window.setTimeout(() => {
    if (!ruleSelectVisible.value) ruleSelectRef.value?.toggleMenu()
  })
}
const openRuleVersionSelector = async (
  rule: TriggerDefVO,
  source: 'select' | 'table' = 'select'
) => {
  editingRuleVersionId.value = rule.triggerId
  editingRuleVersionSource.value = source
  if (source === 'select') keepRuleSelectVisible()
  await loadRuleVersions(rule)
}
const closeRuleVersionSelector = () => {
  const shouldKeepSelectVisible = editingRuleVersionSource.value === 'select'
  editingRuleVersionId.value = ''
  editingRuleVersionSource.value = undefined
  if (shouldKeepSelectVisible) keepRuleSelectVisible()
}
const handleRuleVersionChange = (triggerId: string) => {
  if (!formData.triggerIds.includes(triggerId)) {
    formData.triggerIds = [...formData.triggerIds, triggerId]
  }
  closeRuleVersionSelector()
}
const loadRuleVersions = async (rule: TriggerDefVO) => {
  if (!rule.triggerId || ruleVersionOptions[rule.triggerId]) return
  ruleVersionLoadingId.value = rule.triggerId
  try {
    const data = await Api.getTriggerDefVersionPage({
      pageNo: 1,
      pageSize: 200,
      triggerId: rule.triggerId
    })
    ruleVersionOptions[rule.triggerId] = [...(data.list || [])].sort(
      (a, b) => (b.version || 0) - (a.version || 0)
    )
  } finally {
    ruleVersionLoadingId.value = ''
  }
}
const loadRuleOptions = async () => {
  const rules = await Api.getAllTriggerDefs({ enabled: true })
  ruleOptions.value = rules
}
const loadVehicleTypeOptions = async () => {
  const [types, configs] = await Promise.all([
    Api.getVehicleTypes(),
    Api.getTriggerConfigPage({ pageNo: 1, pageSize: 200 })
  ])
  vehicleTypeOptions.value = Array.from(
    new Set([...(types || []), formData.vehicleType].filter(Boolean))
  )
  vehicleTypeBindings.value = configs.list || []
}
const loadSoftwareVersionOptions = async () => {
  const versions = await Api.getVehicleSoftwareVersions()
  softwareVersionList.value = Array.from(
    new Set([...(versions || []), formData.minSoftwareVersion].filter(Boolean))
  )
}
const getVehicleTypeBinding = (vehicleType: string) =>
  vehicleTypeBindings.value.find((item) => item.vehicleType === vehicleType)
const isVehicleTypeOccupied = (vehicleType: string) => !!getVehicleTypeBinding(vehicleType)
const getVehicleTypeOptionLabel = (vehicleType: string) => {
  const binding = getVehicleTypeBinding(vehicleType)
  return binding ? `${vehicleType}（已绑定 ${binding.configId}）` : vehicleType
}
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}
const resetQuery = async () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  timeRange.value = []
  Object.assign(queryParams, {
    pageNo: 1,
    pageSize: queryParams.pageSize,
    configId: '',
    configName: '',
    vehicleType: '',
    creator: '',
    createTimeStart: '',
    createTimeEnd: ''
  })
  if (route.query.configId) {
    const query = { ...route.query }
    delete query.configId
    await router.replace({ query })
  }
  await getList()
}
const resetConfigForm = () => {
  Object.assign(formData, emptyForm())
  globalSettingText.value = '{}'
  signalSourcesText.value = '{}'
  grayRulesText.value = '{}'
  versionComment.value = ''
  ruleOptions.value = []
  Object.keys(selectedRuleVersions).forEach((key) => delete selectedRuleVersions[key])
  Object.keys(ruleVersionOptions).forEach((key) => delete ruleVersionOptions[key])
  ruleVersionLoadingId.value = ''
  editingRuleVersionId.value = ''
  editingRuleVersionSource.value = undefined
  vehicleTypeOptions.value = []
  softwareVersionList.value = []
  vehicleTypeBindings.value = []
  formRef.value?.clearValidate()
}
const openForm = async () => {
  resetConfigForm()
  formVisible.value = true
  await Promise.all([loadRuleOptions(), loadVehicleTypeOptions(), loadSoftwareVersionOptions()])
  await nextTick()
  configEditorRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const closeConfigForm = () => {
  formVisible.value = false
  resetConfigForm()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
const parseJsonObject = (text: string, label: string) => {
  try {
    const value = JSON.parse(text || '{}')
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error()
    return value as Api.JsonObject
  } catch {
    message.error(`${label}必须是合法的 JSON 对象`)
    return undefined
  }
}
const getSelectedTriggerRefs = (): Api.TriggerConfigVersionTriggerRef[] | undefined => {
  const refs = formData.triggerIds.map((triggerId) => {
    const rule = ruleOptions.value.find((item) => item.triggerId === triggerId)
    const version = selectedRuleVersions[triggerId] ?? rule?.currentActiveVersion
    return version == null ? undefined : { triggerId, version }
  })
  if (refs.some((item) => !item)) {
    message.error('所选规则缺少可用版本，请先选择已生效版本')
    return undefined
  }
  return refs as Api.TriggerConfigVersionTriggerRef[]
}
const submitForm = async () => {
  await formRef.value?.validate()
  const occupiedConfig = getVehicleTypeBinding(formData.vehicleType)
  if (occupiedConfig) {
    message.warning(
      `车型 ${formData.vehicleType} 已绑定配置 ${occupiedConfig.configId}，不可重复绑定`
    )
    return
  }
  const globalSetting = parseJsonObject(globalSettingText.value, '全局配置')
  if (!globalSetting) return
  const signalSources = parseJsonObject(signalSourcesText.value, '信号源配置')
  if (!signalSources) return
  const grayReleaseRules = parseJsonObject(grayRulesText.value, '灰度规则')
  if (!grayReleaseRules) return
  const triggerRefs = getSelectedTriggerRefs()
  if (!triggerRefs) return
  saving.value = true
  let configCreated = false
  try {
    const createdConfig = await Api.createTriggerConfig({
      configName: formData.configName,
      vehicleType: formData.vehicleType,
      softwareVersion: formData.softwareVersion,
      minSoftwareVersion: formData.minSoftwareVersion || undefined,
      softwareVersionCompareOperator: formData.softwareVersionCompareOperator || '>',
      description: formData.description
    })
    configCreated = true
    if (!createdConfig?.configId) {
      formVisible.value = false
      await getList()
      message.error('后端未返回自动生成的配置 ID，无法新建 V1 草稿')
      return
    }
    await Api.createConfigVersion({
      configId: createdConfig.configId,
      triggerRefs,
      globalSetting,
      signalSources,
      grayReleaseRules,
      comment: versionComment.value
    })
    message.success('新建配置成功，已生成 V1 草稿')
    formVisible.value = false
    await getList()
  } catch {
    if (configCreated) {
      formVisible.value = false
      await getList()
      message.error('配置已新建，但 V1 草稿生成失败，请进入版本管理补充')
    }
  } finally {
    saving.value = false
  }
}
const openDetail = async (row: TriggerConfigVO) => {
  detailRow.value = row
  detailRules.value = []
  detailVisible.value = true
  detailLoading.value = true
  try {
    const versions = await Api.getConfigVersionPage({
      pageNo: 1,
      pageSize: 200,
      configId: row.configId
    })
    const version =
      (versions.list || []).find((item) => item.version === row.currentVersion) || versions.list?.[0]
    const triggers = version?.configJson?.triggers
    const triggerIds = version?.triggerIds?.length
      ? [...version.triggerIds]
      : Array.isArray(triggers)
        ? triggers
            .map((item: unknown) => {
              if (typeof item === 'string') return item
              if (!item || typeof item !== 'object') return ''
              const trigger = item as Record<string, unknown>
              return String(trigger.triggerId || trigger.trigger_id || trigger.id || '')
            })
            .filter(Boolean)
        : []
    if (!triggerIds.length) return
    const rules = await Api.getAllTriggerDefs()
    const ruleMap = new Map(rules.map((item) => [item.triggerId, item]))
    detailRules.value = triggerIds.map(
      (triggerId) => ruleMap.get(triggerId) || { triggerId, name: '-' }
    )
  } finally {
    detailLoading.value = false
  }
}
const openVersions = (row: TriggerConfigVO) => {
  versionConfig.value = row
  router.replace({ query: { ...route.query, configId: row.configId } })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
const closeVersions = async () => {
  versionConfig.value = undefined
  queryParams.configId = ''
  queryParams.pageNo = 1
  const query = { ...route.query }
  delete query.configId
  await router.replace({ query })
  await getList()
}
const handleVersionChanged = async () => {
  await getList()
  const current = list.value.find((item) => item.configId === versionConfig.value?.configId)
  if (current) versionConfig.value = current
}
const openVersionsFromRoute = async () => {
  const configId = String(route.query.configId || '')
  if (!configId) return
  const row = list.value.find((item) => item.configId === configId)
  if (row) openVersions(row)
}
const goToRule = (triggerId: string) => {
  if (!router.hasRoute('TriggerRuleManagement')) return
  router.push({
    name: 'TriggerRuleManagement',
    query: { triggerId }
  })
}
const handleDelete = async (row: TriggerConfigVO) => {
  try {
    await message.delConfirm()
    await Api.deleteTriggerConfig(row.id!)
    if (versionConfig.value?.configId === row.configId) closeVersions()
    message.success('删除成功')
    getList()
  } catch {}
}
onMounted(async () => {
  const routeConfigId = String(route.query.configId || '')
  if (routeConfigId) queryParams.configId = routeConfigId
  await getList()
  await openVersionsFromRoute()
})
</script>

<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;

.version-page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
  margin-bottom: var(--app-space-16);
  padding: var(--app-space-16) var(--app-space-20);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
}

.version-page-header.is-operation-sticky {
  position: sticky;
  z-index: 20;
  top: 0;
  box-shadow: none;
}

.version-page-title,
.section-title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}

.version-page-tip {
  margin-top: var(--app-space-6);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.config-editor-page .section-title {
  margin-bottom: var(--app-space-16);
}

.section-title--with-status {
  display: flex;
  align-items: center;
  gap: var(--app-space-10);
}

.required-mark {
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}

.cell-form-item,
.rule-form-item {
  margin-bottom: 0;
}

.cell-form-item :deep(.el-form-item__content) {
  display: block;
}

.software-version-editor {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr) 240px;
  gap: var(--app-space-12);
}

.compare-operator-select {
  width: 72px;
}

.create-info-table {
  width: 100%;
}

.create-info-table :deep(.el-descriptions__table) {
  width: 100%;
  table-layout: fixed;
}

.create-info-table :deep(.el-descriptions__label) {
  width: 150px;
}

.create-info-table :deep(.el-descriptions__content) {
  min-width: 0;
}

.draft-version-card {
  position: relative;
  display: grid;
  grid-template-columns: auto auto;
  gap: var(--app-space-12) var(--app-space-16);
  width: 180px;
  min-height: 88px;
  padding: var(--app-space-12) var(--app-space-16);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
}

.draft-version-card.is-selected {
  border-color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.draft-version-badge {
  justify-self: start;
  padding: var(--app-space-2) var(--app-space-8);
  border-radius: var(--app-radius);
  background: var(--app-color-primary);
  color: var(--app-color-white);
  font-weight: 600;
}

.draft-version-tip {
  grid-column: 1 / -1;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.draft-version-check {
  position: absolute;
  right: 10px;
  bottom: 8px;
  color: var(--app-color-primary);
}

.config-section + .config-section {
  margin-top: var(--app-space-20);
}

.config-section-title {
  margin-bottom: var(--app-space-10);
  color: var(--app-color-text);
  font-size: var(--app-font-size);
  font-weight: 600;
}

.rule-option {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
}

.rule-option__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.selected-rule-version {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-4);
}

.rule-option__actions {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--app-space-4);
}

.rule-version-popover__header {
  display: flex;
  min-height: 28px;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-10);
}

.rule-version-popover__title {
  font-weight: 600;
}

.rule-version-popover__list {
  display: flex;
  max-height: 240px;
  flex-direction: column;
  align-items: stretch;
  overflow-y: auto;
}

.rule-version-popover__list :deep(.el-radio) {
  height: 32px;
  margin-right: 0;
}

.rule-option__version {
  flex: none;
}

.inline-rule-select {
  width: 100%;
  margin-top: var(--app-space-16);
}

.inline-rule-select--above {
  margin-top: 0;
  margin-bottom: var(--app-space-16);
}

.version-page-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}

.el-table :deep(.cell:empty)::after {
  content: '-';
}

.form-tip {
  width: 100%;
  margin-top: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: 18px;
}

.form-tip--inline {
  width: auto;
  margin-top: 0;
}

.version-status-preview {
  display: flex;
  align-items: center;
  gap: var(--app-space-10);
}

.rule-select-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-width: 360px;
  padding: var(--app-space-2) var(--app-space-4);
}
</style>
