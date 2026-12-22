<template>
  <div>
    <DataTablePage
      v-show="!formVisible && !versionDetailRule"
      title="规则管理"
      description="维护 Trigger 规则及其版本，支持草稿编辑与发布。"
    >

      <template #filter>
        <el-form ref="queryFormRef" :model="queryParams" inline class="trigger-query-form">
          <el-form-item label="Trigger ID" prop="triggerId"
          ><el-input
            v-model="queryParams.triggerId"
            placeholder="请输入 Trigger ID"
            clearable
            class="!w-220px"
            @keyup.enter="handleQuery"
          /></el-form-item>
          <el-form-item label="名称" prop="name"
          ><el-input
            v-model="queryParams.name"
            placeholder="请输入规则名称"
            clearable
            class="!w-220px"
            @keyup.enter="handleQuery"
          /></el-form-item>
          <el-form-item label="类型" prop="triggerType"
          ><el-select
            v-model="queryParams.triggerType"
            clearable
            placeholder="请选择类型"
            class="!w-180px"
          ><el-option
            v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_DEF_TYPE)"
            :key="item.value"
            :label="item.label"
            :value="item.value" /></el-select
          ></el-form-item>
          <el-form-item label="优先级" prop="priority"
          ><el-select
            v-model="queryParams.priority"
            clearable
            placeholder="请选择优先级"
            class="!w-160px"
          ><el-option
            v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_PRIORITY)"
            :key="item.value"
            :label="item.label"
            :value="item.value" /></el-select
          ></el-form-item>
          <el-form-item label="是否启用" prop="enabled">
            <el-select
              v-model="queryParams.enabled"
              clearable
              placeholder="请选择是否启用"
              class="!w-220px"
            >
              <el-option label="是" :value="true" />
              <el-option label="否" :value="false" />
            </el-select>
          </el-form-item>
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
            v-hasPermi="['trigger:def:create']"
          ><Icon icon="ep:plus" class="mr-5px" />新增规则</el-button>
        </div>
      </template>
      <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column label="Trigger ID" prop="triggerId" min-width="180"
        ><template #default="{ row }"
        ><el-link v-if="row.triggerId" type="primary" @click="openVersionDetail(row)">{{
           row.triggerId
         }}</el-link>
          <span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="名称" prop="name" min-width="150" />
        <el-table-column label="类型" prop="triggerType" min-width="120"
        ><template #default="{ row }"
        ><DictTag
           v-if="row.triggerType"
           :type="DICT_TYPE.TRIGGER_DEF_TYPE"
           :value="row.triggerType"
         />
          <span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="优先级" prop="priority" width="110"
        ><template #default="{ row }"
        ><DictTag
           v-if="row.priority"
           :type="DICT_TYPE.TRIGGER_PRIORITY"
           :value="row.priority"
         />
          <span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="负责团队" prop="ownerTeam" min-width="120" />
        <el-table-column label="最新版本" width="100">
          <template #default="{ row }">
            <el-tag
              class="portal-status-chip"
              v-if="row.currentVersion != null"
              type="primary"
              effect="light"
            >
              V{{ row.currentVersion }}
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="启用" prop="enabled" width="90"
        ><template #default="{ row }"
        ><el-tag
           class="portal-status-chip"
           v-if="row.enabled !== undefined && row.enabled !== null"
           :type="row.enabled ? 'success' : 'info'"
         >{{ row.enabled ? '是' : '否' }}</el-tag
         >
          <span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="创建人" prop="creator" width="120" />
        <el-table-column label="操作人" prop="updater" width="120" />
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
        <el-table-column label="操作" fixed="right" width="150">
          <template #default="{ row }">
            <el-button link type="primary" @click="openVersionDetail(row)">版本详情</el-button>
            <el-button
              link
              type="danger"
              @click="handleDelete(row)"
              v-hasPermi="['trigger:def:delete']"
            >删除</el-button
            >
          </template>
        </el-table-column>
      </el-table></template>
      <template #pagination><Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      /></template>
    </DataTablePage>

    <RuleVersionDetail
      v-if="versionDetailRule"
      :rule="versionDetailRule"
      @close="closeVersionDetail"
      @changed="handleVersionDetailChanged"
    />

    <div v-if="formVisible" ref="ruleEditorRef" class="rule-editor-page">
      <div class="version-page-header is-operation-sticky"
      ><div
      ><div class="version-page-title">新建规则</div
      ><div class="version-page-tip"
      >填写规则基础信息，并完成 V1 版本的规则 JSON 配置。</div
      ></div
      ><div class="version-page-actions"
      ><el-button @click="closeRuleForm"
      ><Icon icon="ep:back" class="mr-5px" />返回列表</el-button
      ><el-button type="primary" :loading="saving" @click="submitForm">保存</el-button></div
      ></div
      >
      <el-form ref="formRef" :model="formData" :rules="rules">
        <ContentWrap
        ><div class="section-title">Trigger 规则基础信息</div
        ><el-descriptions :column="2" border class="create-info-table">
          <el-descriptions-item
          ><template #label><span class="required-mark">*</span>Trigger ID</template
          ><el-form-item prop="triggerId" class="cell-form-item"
          ><el-input
            v-model="formData.triggerId"
            :disabled="!!formData.id"
            placeholder="请输入 Trigger ID（如 front_collision_vehicle）" /></el-form-item
          ></el-descriptions-item>
          <el-descriptions-item
          ><template #label><span class="required-mark">*</span>名称</template
          ><el-form-item prop="name" class="cell-form-item"
          ><el-input v-model="formData.name" placeholder="请输入规则名称" /></el-form-item
          ></el-descriptions-item>
          <el-descriptions-item
          ><template #label><span class="required-mark">*</span>类型</template
          ><el-form-item prop="triggerType" class="cell-form-item"
          ><el-select
            v-model="formData.triggerType"
            class="w-100%"
            placeholder="请选择规则类型"
          ><el-option
            v-for="item in triggerTypeOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value" /></el-select></el-form-item
          ></el-descriptions-item>
          <el-descriptions-item label="负责团队"
          ><el-input v-model="formData.ownerTeam" placeholder="请输入负责团队（可选）"
          /></el-descriptions-item>
          <el-descriptions-item label="优先级"
          ><el-select v-model="formData.priority" class="w-100%" placeholder="请选择优先级"
          ><el-option
            v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_PRIORITY)"
            :key="item.value"
            :label="item.label"
            :value="item.value" /></el-select
          ></el-descriptions-item>
          <el-descriptions-item label="启用"
          ><el-switch v-model="formData.enabled"
          /></el-descriptions-item>
          <el-descriptions-item label="描述" :span="2"
          ><el-input
            v-model="formData.description"
            type="textarea"
            :rows="3"
            placeholder="请输入规则描述（可选）"
          /></el-descriptions-item> </el-descriptions
        ></ContentWrap>
        <ContentWrap
        ><div class="section-title">Trigger 规则版本列表</div
        ><div class="draft-version-card is-selected"
        ><span class="draft-version-badge">V1</span
        ><span class="draft-version-tip">{{
          formData.id ? '当前规则版本' : '新建规则后自动生成'
        }}</span
        ><span class="draft-version-check"><Icon icon="ep:check" /></span></div
        ></ContentWrap>
        <ContentWrap
        ><div class="section-title">Trigger 规则详情</div>
          <div class="config-section"
          ><div class="config-section-title">触发条件</div
          ><JsonCodeBlock
            v-model="jsonFields.conditions"
            :rows="7"
            title="触发条件"
            placeholder="请输入合法的触发条件 JSON 对象"
          /></div>
          <div class="config-section"
          ><div class="config-section-title">数据采集</div
          ><JsonCodeBlock
            v-model="jsonFields.dataCollection"
            :rows="7"
            title="数据采集"
            placeholder="请输入合法的数据采集 JSON 对象"
          /></div>
          <div class="config-section"
          ><div class="config-section-title">Topic 配置</div
          ><JsonCodeBlock
            v-model="jsonFields.topicConfig"
            :rows="7"
            title="Topic 配置"
            placeholder="请输入 Topic 配置 JSON"
          /></div>
          <div class="config-section"
          ><div class="config-section-title">上传策略</div
          ><JsonCodeBlock
            v-model="jsonFields.uploadPolicy"
            :rows="7"
            title="上传策略"
            placeholder="请输入合法的上传策略 JSON 对象"
          /></div>
          <div class="config-section"
          ><div class="config-section-title">日志采集</div
          ><JsonCodeBlock
            v-model="jsonFields.logCollection"
            :rows="7"
            title="日志采集"
            placeholder="请输入日志采集 JSON"
          /></div>
          <div v-if="formData.triggerType === 'region'" class="config-section"
          ><div class="config-section-title">区域</div
          ><JsonCodeBlock
            v-model="jsonFields.region"
            :rows="7"
            title="区域"
            placeholder="请输入合法的区域 JSON 对象"
          /></div>
          <div v-if="formData.triggerType === 'schedule'" class="config-section"
          ><div class="config-section-title">时间段</div
          ><JsonCodeBlock
            v-model="jsonFields.schedule"
            :rows="7"
            title="时间段"
            placeholder="请输入合法的时间段 JSON 对象"
          /></div>
          <div class="config-section"
          ><div class="config-section-title">录制语音上传</div
          ><el-switch v-model="wakeUpCdcuRecord"
          /></div>
          <div class="config-section"
          ><div class="config-section-title">版本备注</div
          ><el-input
            v-model="versionComment"
            type="textarea"
            :rows="3"
            placeholder="请输入 V1 版本备注（可选）"
          /></div> </ContentWrap></el-form
      ></div>
  </div>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import { dateFormatter } from '@/utils/formatTime'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import * as Api from '@/api/trigger/config'
import type { TriggerDefVO } from '@/api/trigger/config'
import RuleVersionDetail from './RuleVersionDetail.vue'

defineOptions({ name: 'TriggerRuleManagement' })
const route = useRoute()
const message = useMessage()
const loading = ref(false)
const saving = ref(false)
const total = ref(0)
const list = ref<TriggerDefVO[]>([])
const queryFormRef = ref()
const formRef = ref()
const ruleEditorRef = ref<HTMLElement>()
const formVisible = ref(false)
const versionDetailRule = ref<TriggerDefVO>()
const timeRange = ref<string[]>([])
const queryParams = reactive<Api.TriggerDefPageParam>({
  pageNo: 1,
  pageSize: 10,
  triggerId: '',
  name: '',
  triggerType: '',
  enabled: undefined,
  priority: '',
  createTimeStart: '',
  createTimeEnd: ''
})
const emptyForm = (): TriggerDefVO => ({
  id: undefined,
  triggerId: '',
  name: '',
  description: '',
  triggerType: '',
  conditions: {},
  dataCollection: {},
  uploadPolicy: {},
  priority: 'medium',
  ownerTeam: '',
  status: 'draft',
  enabled: true
})
const formData = reactive<TriggerDefVO>(emptyForm())
const jsonFields = reactive({
  conditions: '{}',
  region: '{}',
  schedule: '{}',
  dataCollection: '{}',
  topicConfig: '{}',
  uploadPolicy: '{}',
  logCollection: '{}'
})
const versionComment = ref('')
const wakeUpCdcuRecord = ref(true)
const triggerTypeOptions = computed(() => getStrDictOptions(DICT_TYPE.TRIGGER_DEF_TYPE))
const getDefaultTriggerType = () => {
  const eventOption = triggerTypeOptions.value.find(
    (item) =>
      String(item.value).toLowerCase() === 'event' || String(item.label).trim().includes('事件')
  )
  return eventOption ? String(eventOption.value) : 'event'
}
const rules = {
  triggerId: [{ required: true, message: 'Trigger ID 不能为空', trigger: 'blur' }],
  name: [{ required: true, message: '名称不能为空', trigger: 'blur' }],
  triggerType: [{ required: true, message: '请选择规则类型', trigger: 'change' }]
}
const parseJson = (text: string, label: string) => {
  try {
    const value = JSON.parse(text || '{}')
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error()
    return value
  } catch {
    throw new Error(label + '必须是合法的 JSON 对象')
  }
}
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  queryParams.createTimeStart = timeRange.value?.[0] || ''
  queryParams.createTimeEnd = timeRange.value?.[1] || ''
  syncTableToUrl()
  loading.value = true
  try {
    const data = await Api.getTriggerDefPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  timeRange.value = []
  handleQuery()
}
const openVersionDetail = (row: TriggerDefVO) => {
  versionDetailRule.value = row
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
const closeVersionDetail = () => {
  versionDetailRule.value = undefined
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
const handleVersionDetailChanged = async () => {
  await getList()
  const refreshed = list.value.find((item) => item.id === versionDetailRule.value?.id)
  if (refreshed) versionDetailRule.value = refreshed
}
const resetRuleForm = () => {
  Object.assign(formData, emptyForm())
  jsonFields.conditions = '{}'
  jsonFields.region = '{}'
  jsonFields.schedule = '{}'
  jsonFields.dataCollection = '{}'
  jsonFields.topicConfig = '{}'
  jsonFields.uploadPolicy = '{}'
  jsonFields.logCollection = '{}'
  versionComment.value = ''
  wakeUpCdcuRecord.value = true
  formRef.value?.clearValidate()
}
const openForm = async () => {
  resetRuleForm()
  formData.triggerType = getDefaultTriggerType()
  formVisible.value = true
  await nextTick()
  ruleEditorRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const closeRuleForm = () => {
  formVisible.value = false
  resetRuleForm()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
watch(
  triggerTypeOptions,
  (options) => {
    if (!formVisible.value || formData.id) return
    const currentExists = options.some(
      (item) => String(item.value) === String(formData.triggerType || '')
    )
    if (!currentExists) formData.triggerType = getDefaultTriggerType()
  },
  { deep: true }
)
const submitForm = async () => {
  await formRef.value?.validate()
  let conditions: Api.JsonObject
  let region: Api.JsonObject | undefined
  let schedule: Api.JsonObject | undefined
  let dataCollection: Api.JsonObject
  let topicGroups: Api.JsonObject
  let uploadPolicy: Api.JsonObject
  let logConfig: Api.JsonObject
  try {
    conditions = parseJson(jsonFields.conditions, '触发条件')
    if (formData.triggerType === 'region') region = parseJson(jsonFields.region, '区域')
    if (formData.triggerType === 'schedule') schedule = parseJson(jsonFields.schedule, '时间段')
    dataCollection = parseJson(jsonFields.dataCollection, '数据采集')
    topicGroups = parseJson(jsonFields.topicConfig, 'Topic 配置')
    uploadPolicy = parseJson(jsonFields.uploadPolicy, '上传策略')
    logConfig = parseJson(jsonFields.logCollection, '日志采集')
  } catch (e: any) {
    message.error(e.message)
    return
  }
  saving.value = true
  let definitionCreated = false
  try {
    const createdDefinition = await Api.createTriggerDef({
      triggerId: formData.triggerId,
      name: formData.name,
      description: formData.description,
      triggerType: formData.triggerType,
      priority: formData.priority,
      ownerTeam: formData.ownerTeam,
      enabled: formData.enabled
    })
    definitionCreated = true
    await Api.createTriggerDefVersion({
      triggerId: createdDefinition?.triggerId || formData.triggerId,
      conditions,
      ...(region ? { region } : {}),
      ...(schedule ? { schedule } : {}),
      dataCollection,
      topicGroups,
      uploadPolicy,
      logConfig,
      wakeUpCdcuRecord: wakeUpCdcuRecord.value,
      comment: versionComment.value
    })
    message.success('新建规则成功，已生成 V1 草稿版本')
    closeRuleForm()
    await getList()
  } catch {
    if (definitionCreated) {
      closeRuleForm()
      await getList()
      message.error('规则主体已创建，但 V1 版本创建失败，请从版本详情继续创建版本')
    }
  } finally {
    saving.value = false
  }
}
const handleDelete = async (row: TriggerDefVO) => {
  try {
    await message.delConfirm()
    await Api.deleteTriggerDef(row.id!)
    message.success('删除成功')
    getList()
  } catch {}
}
const applyRouteTriggerId = (value: unknown) => {
  queryParams.triggerId = typeof value === 'string' ? value : ''
}
watch(
  () => route.query.triggerId,
  (value) => {
    applyRouteTriggerId(value)
    handleQuery()
  }
)
onMounted(() => {
  applyRouteTriggerId(route.query.triggerId)
  getList()
})
</script>

<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;

.json-editor :deep(.el-textarea__inner) {
  border: 0;
  background: var(--app-code-bg);
  box-shadow: none;
  color: var(--app-code-text);
  caret-color: var(--app-code-text);
  font: 12px/1.6 Consolas, Monaco, monospace;
}

.json-editor :deep(.el-textarea__inner:focus) {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-color-primary) 35%, transparent);
}

.el-table :deep(.cell:empty)::after {
  content: '-';
}

.json-box {
  margin: 0;
  padding: var(--app-space-12);
  max-height: 260px;
  overflow: auto;
  background: var(--app-color-fill-tertiary);
  border-radius: var(--app-radius);
  white-space: pre-wrap;
  word-break: break-all;
}
.rule-editor-page .section-title {
  margin-bottom: var(--app-space-16);
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}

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

.version-page-title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}

.version-page-tip {
  margin-top: var(--app-space-6);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.version-page-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}

.required-mark {
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}

.cell-form-item {
  margin-bottom: 0;
}

.cell-form-item :deep(.el-form-item__content) {
  display: block;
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
  border: 1px solid var(--app-color-primary);
  border-radius: var(--app-radius);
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
</style>
