<template>
  <div class="version-detail-page">
    <div class="version-page-header is-operation-sticky">
      <div>
        <div class="version-page-title">版本详情</div>
        <div class="version-page-tip">查看规则信息、编辑草稿版本或复制生成新版本。</div>
      </div>
      <el-button @click="emit('close')"><Icon icon="ep:back" class="mr-5px" />返回列表</el-button>
    </div>

    <ContentWrap>
      <div class="section-header">
        <div class="section-title">Trigger 规则基础信息</div>
        <div class="section-actions">
          <template v-if="definitionEditing">
            <el-button @click="cancelDefinitionEdit">取消</el-button>
            <el-button type="primary" :loading="definitionSaving" @click="saveDefinition"
            >保存</el-button
            >
          </template>
          <el-button v-else type="primary" plain @click="startDefinitionEdit">
            <Icon icon="ep:edit" class="mr-5px" />编辑规则
          </el-button>
        </div>
      </div>
      <el-descriptions :column="2" border class="info-table">
        <el-descriptions-item label="Trigger ID">{{ rule.triggerId }}</el-descriptions-item>
        <el-descriptions-item label="名称">{{ rule.name || '-' }}</el-descriptions-item>
        <el-descriptions-item label="类型"
        ><DictTag
          v-if="rule.triggerType"
          :type="DICT_TYPE.TRIGGER_DEF_TYPE"
          :value="rule.triggerType"
        /><span v-else>-</span></el-descriptions-item
        >
        <el-descriptions-item label="优先级"
        ><DictTag
          v-if="rule.priority"
          :type="DICT_TYPE.TRIGGER_PRIORITY"
          :value="rule.priority"
        /><span v-else>-</span></el-descriptions-item
        >
        <el-descriptions-item label="负责团队">{{ rule.ownerTeam || '-' }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-switch v-if="definitionEditing" v-model="definitionForm.enabled" />
          <el-tag class="portal-status-chip" v-else :type="rule.enabled ? 'success' : 'info'">{{
            rule.enabled ? '启用' : '停用'
          }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="创建人">{{ rule.creator || '-' }}</el-descriptions-item>
        <el-descriptions-item label="操作人">{{ rule.updater || '-' }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{
          formatDate(rule.createTime) || '-'
        }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{
          formatDate(rule.updateTime) || '-'
        }}</el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">
          <el-input
            v-if="definitionEditing"
            v-model="definitionForm.description"
            type="textarea"
            :rows="3"
            maxlength="500"
            show-word-limit
            placeholder="请输入规则备注"
          />
          <span v-else>{{ rule.description || '-' }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </ContentWrap>

    <ContentWrap>
      <div class="section-title">Trigger 规则版本列表</div>
      <div v-loading="versionLoading" class="version-card-carousel">
        <button
          v-show="canScrollLeft"
          type="button"
          class="version-nav is-left"
          aria-label="查看上一组版本"
          @click="scrollVersions(-1)"
        >
          <Icon icon="ep:arrow-left" />
        </button>
        <div
          ref="versionViewportRef"
          class="version-card-viewport"
        >
          <div class="version-cards">
            <button
              v-for="item in pagedVersions"
              :key="item.id || item.version"
              type="button"
              class="version-card"
              :class="{ 'is-selected': isSelectedVersion(item) }"
              @click="selectVersion(item)"
            >
              <span class="version-badge">V{{ item.version }}</span>
              <span class="version-card-status">
                <el-tag class="portal-status-chip" :type="item.status === 'effective' ? 'success' : 'info'" size="small">{{
                  item.status === 'effective' ? '已生效' : '草稿'
                }}</el-tag>
                <el-tooltip
                  v-if="item.id && item.status === 'draft'"
                  content="修改版本状态"
                  placement="top"
                >
                  <el-button
                    link
                    type="primary"
                    :loading="statusSavingId === item.id"
                    @click.stop="activateVersion(item)"
                  ><Icon icon="ep:edit"
                  /></el-button>
                </el-tooltip>
              </span>
              <span class="version-card-creator">{{
                item.creator || (item.id ? '-' : '待创建')
              }}</span>
              <span class="version-card-time">{{
                formatDate(item.createTime) || (item.id ? '-' : '保存后由后端确认版本号')
              }}</span>
              <span class="version-check"><Icon icon="ep:check" /></span>
            </button>
          </div>
        </div>
        <button
          v-show="canScrollRight"
          type="button"
          class="version-nav is-right"
          aria-label="查看下一组版本"
          @click="scrollVersions(1)"
        >
          <Icon icon="ep:arrow-right" />
        </button>
      </div>
    </ContentWrap>

    <ContentWrap v-if="selectedVersion">
      <div class="section-header">
        <div>
          <div class="section-title">Trigger 规则详情</div>
          <div class="section-tip"
          >当前选择 V{{ selectedVersion.version }}，{{
            isDraft ? '草稿版本支持编辑' : '已生效版本仅支持查看和复制'
          }}</div
          >
        </div>
        <div class="section-actions">
          <el-button
            v-if="isDraft && !isVirtualVersion"
            :type="editing ? 'primary' : 'default'"
            @click="toggleEdit"
          >{{ editing ? '取消编辑' : '编辑版本' }}</el-button
          >
          <el-button v-if="editing" type="primary" :loading="versionSaving" @click="saveVersion">{{
            isVirtualVersion ? '创建版本' : '保存版本'
          }}</el-button>
          <el-button
            v-if="!isVirtualVersion"
            type="primary"
            plain
            :loading="copying"
            @click="copyVersion"
          >复制版本</el-button
          >
        </div>
      </div>
      <div class="config-section">
        <div class="config-section-title">录制语音上传</div>
        <el-switch v-if="editing" v-model="versionWakeUpCdcuRecord" />
        <el-tag class="portal-status-chip" v-else :type="versionWakeUpCdcuRecord ? 'success' : 'info'">{{
          versionWakeUpCdcuRecord ? '开启' : '关闭'
        }}</el-tag>
      </div>
      <div v-for="field in versionFields" :key="field.key" class="config-section">
        <div class="config-section-title">{{ field.label }}</div>
        <JsonCodeBlock
          v-if="editing"
          v-model="versionTexts[field.key]"
          :rows="7"
          :title="field.label"
        />
        <JsonCodeBlock v-else :model-value="versionTexts[field.key]" readonly :title="field.label" />
      </div>
      <div class="config-section">
        <div class="config-section-title">版本备注</div>
        <el-input v-model="versionComment" type="textarea" :rows="3" :readonly="!editing" />
      </div>
    </ContentWrap>
  </div>
</template>

<script setup lang="ts">
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE } from '@/utils/dict'
import * as Api from '@/api/trigger/config'
import type { TriggerDefVO, TriggerDefVersionVO } from '@/api/trigger/config'

const props = defineProps<{ rule: TriggerDefVO }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const message = useMessage()
const versionLoading = ref(false)
const definitionSaving = ref(false)
const definitionEditing = ref(false)
const versionSaving = ref(false)
const copying = ref(false)
const statusSavingId = ref<number>()
const editing = ref(false)
const versions = ref<TriggerDefVersionVO[]>([])
const versionViewportRef = ref<HTMLElement>()
const versionPage = ref(0)
const versionColumnCount = ref(1)
let versionResizeObserver: ResizeObserver | undefined
const selectedVersion = ref<TriggerDefVersionVO>()
const definitionForm = reactive({
  description: props.rule.description || '',
  enabled: props.rule.enabled ?? true
})
type VersionFieldKey =
  | 'conditions'
  | 'region'
  | 'schedule'
  | 'dataCollection'
  | 'topicGroups'
  | 'uploadPolicy'
  | 'logConfig'
const versionTexts = reactive<Record<VersionFieldKey, string>>({
  conditions: '{}',
  region: '{}',
  schedule: '{}',
  dataCollection: '{}',
  topicGroups: '{}',
  uploadPolicy: '{}',
  logConfig: '{}'
})
const versionComment = ref('')
const versionWakeUpCdcuRecord = ref(false)
const versionFields = computed<Array<{ key: VersionFieldKey; label: string }>>(() => [
  { key: 'conditions', label: '触发条件' },
  { key: 'dataCollection', label: '数据采集' },
  { key: 'topicGroups', label: 'Topic 配置' },
  { key: 'uploadPolicy', label: '上传策略' },
  { key: 'logConfig', label: '日志采集' },
  ...(props.rule.triggerType === 'region'
    ? [{ key: 'region' as const, label: '区域' }]
    : []),
  ...(props.rule.triggerType === 'schedule'
    ? [{ key: 'schedule' as const, label: '时间段' }]
    : [])
])
const virtualVersion: TriggerDefVersionVO = {
  triggerId: props.rule.triggerId,
  version: 1,
  status: 'draft'
}
const displayVersions = computed(() => (versions.value.length ? versions.value : [virtualVersion]))
const isVirtualVersion = computed(() => !selectedVersion.value?.id)
const isDraft = computed(() => selectedVersion.value?.status === 'draft')
const versionPageSize = computed(() => versionColumnCount.value * 2)
const versionPageCount = computed(() =>
  Math.max(1, Math.ceil(displayVersions.value.length / versionPageSize.value))
)
const pagedVersions = computed(() => {
  const start = versionPage.value * versionPageSize.value
  return displayVersions.value.slice(start, start + versionPageSize.value)
})
const canScrollLeft = computed(() => versionPage.value > 0)
const canScrollRight = computed(() => versionPage.value < versionPageCount.value - 1)
const updateVersionPageSize = () => {
  const viewport = versionViewportRef.value
  if (!viewport) return
  versionColumnCount.value = Math.max(1, Math.floor((viewport.clientWidth + 12) / 192))
  versionPage.value = Math.min(versionPage.value, versionPageCount.value - 1)
}
const scrollVersions = (direction: -1 | 1) => {
  versionPage.value = Math.min(
    versionPageCount.value - 1,
    Math.max(0, versionPage.value + direction)
  )
}
const isSelectedVersion = (item: TriggerDefVersionVO) =>
  selectedVersion.value === item ||
  (!!selectedVersion.value?.id && selectedVersion.value.id === item.id)
const formatJson = (value: unknown) => JSON.stringify(value || {}, null, 2)
const parseJson = (text: string, label: string) => {
  try {
    const value = JSON.parse(text || '{}')
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error()
    return value
  } catch {
    throw new Error(label + '必须是合法的 JSON 对象')
  }
}
const fillVersion = (item: TriggerDefVersionVO) => {
  selectedVersion.value = item
  editing.value = !item.id
  for (const field of versionFields.value) versionTexts[field.key] = formatJson(item[field.key])
  versionComment.value = item.comment || ''
  versionWakeUpCdcuRecord.value = item.wakeUpCdcuRecord ?? false
}
const selectVersion = (item: TriggerDefVersionVO) => fillVersion(item)
const loadVersions = async (selectedId?: number) => {
  versionLoading.value = true
  try {
    const data = await Api.getTriggerDefVersionPage({
      pageNo: 1,
      pageSize: 200,
      triggerId: props.rule.triggerId
    })
    versions.value = [...(data.list || [])].sort((a, b) => (b.version || 0) - (a.version || 0))
    const target = versions.value.find((item) => item.id === selectedId) || versions.value[0]
    fillVersion(target || virtualVersion)
  } finally {
    versionLoading.value = false
  }
}
const startDefinitionEdit = () => {
  definitionForm.description = props.rule.description || ''
  definitionForm.enabled = props.rule.enabled ?? true
  definitionEditing.value = true
}
const cancelDefinitionEdit = () => {
  definitionForm.description = props.rule.description || ''
  definitionForm.enabled = props.rule.enabled ?? true
  definitionEditing.value = false
}
const saveDefinition = async () => {
  if (!props.rule.id) return
  definitionSaving.value = true
  try {
    await Api.updateTriggerDef(props.rule.id, {
      description: definitionForm.description,
      enabled: definitionForm.enabled
    })
    props.rule.description = definitionForm.description
    props.rule.enabled = definitionForm.enabled
    definitionEditing.value = false
    message.success('规则信息已更新')
    emit('changed')
  } finally {
    definitionSaving.value = false
  }
}
const toggleEdit = () => {
  if (!isDraft.value) return
  if (editing.value && selectedVersion.value) fillVersion(selectedVersion.value)
  else editing.value = true
}
const getVersionPayload = () => {
  const payload: Api.TriggerDefVersionCreateReqVO = {
    triggerId: props.rule.triggerId,
    comment: versionComment.value,
    wakeUpCdcuRecord: versionWakeUpCdcuRecord.value
  }
  for (const field of versionFields.value)
    payload[field.key] = parseJson(versionTexts[field.key], field.label)
  return payload
}
const saveVersion = async () => {
  if (!selectedVersion.value || !isDraft.value) return
  let payload: Api.TriggerDefVersionCreateReqVO
  try {
    payload = getVersionPayload()
  } catch (error: any) {
    message.error(error.message)
    return
  }
  versionSaving.value = true
  try {
    if (selectedVersion.value.id) {
      const updated = await Api.updateTriggerDefVersion(selectedVersion.value.id, payload)
      message.success('规则版本已更新')
      await loadVersions(updated?.id || selectedVersion.value.id)
    } else {
      const created = await Api.createTriggerDefVersion(payload)
      message.success('V1 草稿版本创建成功')
      await loadVersions(created?.id)
    }
  } finally {
    versionSaving.value = false
  }
}
const activateVersion = async (item: TriggerDefVersionVO) => {
  if (!item.id || item.status !== 'draft') return
  try {
    await message.confirm(
      `是否确认将 V${item.version} 修改为“已生效”？生效后不能再编辑版本内容。`
    )
    statusSavingId.value = item.id
    const updated = await Api.updateTriggerDefVersion(item.id, {
      status: 'effective'
    })
    message.success('版本状态已更新为已生效')
    await loadVersions(updated?.id || item.id)
  } catch {
  } finally {
    statusSavingId.value = undefined
  }
}
const copyVersion = async () => {
  let payload: Api.TriggerDefVersionCreateReqVO
  try {
    payload = getVersionPayload()
    payload.comment = `从 V${selectedVersion.value?.version || '-'} 复制${payload.comment ? `：${payload.comment}` : ''}`
  } catch (error: any) {
    message.error(error.message)
    return
  }
  copying.value = true
  try {
    const created = await Api.createTriggerDefVersion(payload)
    message.success('已复制生成新的草稿版本')
    await loadVersions(created?.id)
  } finally {
    copying.value = false
  }
}
watch(
  () => displayVersions.value.length,
  async () => {
    versionPage.value = 0
    await nextTick()
    updateVersionPageSize()
  },
  { immediate: true }
)
onMounted(() => {
  versionResizeObserver = new ResizeObserver(updateVersionPageSize)
  if (versionViewportRef.value) versionResizeObserver.observe(versionViewportRef.value)
  updateVersionPageSize()
  loadVersions()
})
onBeforeUnmount(() => versionResizeObserver?.disconnect())
</script>

<style scoped>
.version-page-header,
.section-header,
.version-page-actions,
.section-actions {
  display: flex;
  align-items: center;
}

.json-editor :deep(.el-textarea__inner) {
  border: 0;
  background: var(--app-code-bg);
  box-shadow: none;
  color: var(--app-code-text);
  caret-color: var(--app-code-text);
  font:
    12px/1.6 Consolas,
    Monaco,
    monospace;
}

.json-editor :deep(.el-textarea__inner:focus) {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-color-primary) 35%, transparent);
}
.version-page-header,
.section-header {
  justify-content: space-between;
  gap: var(--app-space-16);
}
.version-page-header {
  position: sticky;
  z-index: 20;
  top: 0;
  margin-bottom: var(--app-space-16);
  padding: var(--app-space-16) var(--app-space-20);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  box-shadow: none;
}
.version-page-title,
.section-title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
}
.version-page-tip,
.section-tip,
.version-meta {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}
.version-page-tip,
.section-tip {
  margin-top: var(--app-space-6);
}
.info-table {
  width: 100%;
  margin-top: var(--app-space-16);
}
.version-card-carousel {
  position: relative;
  min-width: 0;
  margin: var(--app-space-12) 0 var(--app-space-16);
}
.version-card-viewport {
  height: 244px;
  overflow: hidden;
  scroll-behavior: smooth;
}
.version-cards {
  display: grid;
  width: 100%;
  height: 244px;
  grid-auto-rows: 112px;
  grid-template-columns: repeat(auto-fill, 180px);
  grid-template-rows: repeat(2, 112px);
  gap: var(--app-space-12);
}
.version-nav {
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
  color: var(--app-color-white);
  background: var(--app-color-primary);
  box-shadow: var(--app-shadow-none);
  cursor: pointer;
  transform: translateY(-50%);
}
.version-nav:hover {
  border-color: var(--app-color-primary-active);
  background: var(--app-color-primary-active);
  box-shadow: var(--app-shadow-none);
}
.version-nav.is-left {
  left: 8px;
}
.version-nav.is-right {
  right: 8px;
}
.version-card {
  position: relative;
  display: flex;
  width: 180px;
  min-height: 112px;
  flex: none;
  flex-direction: column;
  align-items: flex-start;
  padding: var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  text-align: left;
  cursor: pointer;
}
.version-card:hover,
.version-card.is-selected {
  border-color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  box-shadow: none;
}
.version-badge {
  padding: var(--app-space-2) var(--app-space-8);
  border-radius: var(--app-radius);
  color: var(--app-color-white);
  background: var(--app-color-primary);
  font-size: var(--app-font-size-sm);
  font-weight: 600;
}
.version-card-status {
  position: absolute;
  top: 9px;
  right: 8px;
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
}
.version-card-creator,
.version-card-time {
  max-width: 100%;
  overflow: hidden;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.version-card-creator {
  margin-top: var(--app-space-12);
}
.version-card-time {
  margin-top: var(--app-space-4);
}
.version-check {
  position: absolute;
  bottom: -10px;
  left: 50%;
  display: none;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-circle);
  color: var(--app-color-white);
  background: var(--app-color-success);
  transform: translateX(-50%);
}
.version-card.is-selected .version-check {
  display: flex;
}
.config-section {
  margin-top: var(--app-space-20);
}
.config-section-title {
  margin-bottom: var(--app-space-10);
  font-weight: 600;
}
.json-box {
  min-height: 80px;
  margin: 0;
  padding: var(--app-space-12) var(--app-space-16);
  overflow: auto;
  border-radius: var(--app-radius);
  background: var(--app-code-bg);
  color: var(--app-code-text);
  font:
    12px/1.6 Consolas,
    Monaco,
    monospace;
  white-space: pre-wrap;
  word-break: break-all;
}
.section-actions {
  gap: var(--app-space-8);
}
</style>
