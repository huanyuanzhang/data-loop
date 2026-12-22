<template>
  <section v-loading="loading" class="tagger-detail" aria-label="Tagger 详情">
    <ContentWrap :title="detail?.tagger.taggerName || 'Tagger 详情'">
      <template #title-prefix>
        <el-button
          class="detail-back-button"
          title="返回列表"
          aria-label="返回列表"
          @click="emit('back')"
        ><Icon icon="ep:arrow-left" /></el-button>
      </template>
      <template #title-suffix>
        <span v-if="detail" class="code-chip">{{ detail.tagger.taggerCode }}</span>
        <el-tag class="portal-status-chip" v-if="detail" :type="detail.tagger.status === 'ONLINE' ? 'success' : 'info'">{{
          detail.tagger.status
        }}</el-tag>
      </template>
      <template #header>
        <div v-if="detail" class="detail-actions">
          <el-button @click="openEdit">编辑</el-button>
          <el-button
            :type="detail.tagger.status === 'ONLINE' ? 'danger' : 'success'"
            :loading="actionLoading"
            @click="toggleOnline"
          >{{ detail.tagger.status === 'ONLINE' ? '下线' : '上线' }}</el-button
          >
        </div>
      </template>
      <div v-if="detail" class="meta-bar">
        <span
        >负责人<b>{{ detail.tagger.owner || '-' }}</b></span
        >
        <span
        >当前版本<b>{{ detail.tagger.versionNo || '未登记' }}</b></span
        >
        <span
        >创建时间<b>{{ formatTime(detail.tagger.createdAt) }}</b></span
        >
        <span
        >更新时间<b>{{ formatTime(detail.tagger.updatedAt) }}</b></span
        >
      </div>

      <template v-if="detail">
        <article class="surface detail-section">
          <div class="section-header"><h3>基本信息</h3></div>
          <div class="section-body">
            <dl class="description-grid">
              <div class="description-item"
              ><dt>ID</dt><dd>{{ detail.tagger.id }}</dd></div
              >
              <div class="description-item"
              ><dt>Code</dt
              ><dd
              ><span class="code-chip">{{ detail.tagger.taggerCode }}</span></dd
              ></div
              >
              <div class="description-item"
              ><dt>状态</dt><dd>{{ detail.tagger.status }}</dd></div
              >
              <div class="description-item"
              ><dt>当前版本</dt><dd>{{ detail.tagger.versionNo || '-' }}</dd></div
              >
              <div class="description-item"
              ><dt>负责人</dt><dd>{{ detail.tagger.owner || '-' }}</dd></div
              >
              <div class="description-item"
              ><dt>标签清单</dt
              ><dd>{{ distinctTagCount }} 个标签 / {{ tagRows.length }} 行</dd></div
              >
              <div class="description-item"
              ><dt>说明</dt><dd>{{ detail.tagger.description || '-' }}</dd></div
              >
            </dl>
          </div>
        </article>

        <article class="surface detail-section">
          <div class="section-header"
          ><h3>流水线绑定</h3><el-button size="small" @click="openBind">绑定或解绑</el-button></div
          >
          <div class="section-body">
            <div v-if="detail.tagger.pipelineName || detail.tagger.pipelineId" class="pipeline-line">
              <el-tag class="portal-status-chip">{{ detail.tagger.taggerCode }} {{ detail.tagger.versionNo || '' }}</el-tag>
              <span aria-hidden="true">→</span>
              <el-tag class="portal-status-chip" type="warning">{{ detail.tagger.pipelineName || detail.tagger.pipelineId }}</el-tag>
              <span v-if="detail.tagger.pipelineName && detail.tagger.pipelineId" class="pipeline-id-hint">({{ detail.tagger.pipelineId }})</span>
            </div>
            <p v-else class="empty-hint">尚未绑定流水线；未绑定时不能上线。</p>
            <p class="pipeline-note"
            >每个 Tagger 绑定 1 条宿主流水线；多个 Tagger 可以共用同一条流水线。</p
            >
          </div>
        </article>

        <article class="surface detail-section">
          <div class="section-header"
          ><h3>版本历史</h3
          ><el-button size="small" type="primary" @click="versionVisible = true"
          >登记新版本</el-button
          ></div
          >
          <el-table border :data="detail.versions" row-key="id">
            <el-table-column prop="version" label="版本" min-width="100" />
            <el-table-column label="状态" width="130">
              <template #default="{ row }"
              ><el-tag class="portal-status-chip" :type="row.status === 'ACTIVE' ? 'success' : 'info'">{{
                row.status
              }}</el-tag></template
              >
            </el-table-column>
            <el-table-column label="激活时间" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.activatedAt)
            }}</template></el-table-column
            >
            <el-table-column prop="activatedBy" label="激活人" min-width="100"
            ><template #default="{ row }">{{ row.activatedBy || '-' }}</template></el-table-column
            >
            <el-table-column prop="releaseNote" label="说明" min-width="180"
            ><template #default="{ row }">{{ row.releaseNote || '-' }}</template></el-table-column
            >
            <el-table-column label="操作" width="100" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="row.status !== 'ACTIVE'"
                  link
                  type="success"
                  @click="activate(row.id)"
                >激活</el-button
                >
                <span v-else class="empty-hint">当前生效</span>
              </template>
            </el-table-column>
            <template #empty><el-empty description="暂无版本，请先登记" /></template>
          </el-table>
        </article>

        <article class="surface detail-section">
          <div class="section-header"
          ><h3>适用来源</h3
          ><el-button size="small" type="primary" @click="openScope()">新增规则</el-button></div
          >
          <el-table border :data="detail.scopes" row-key="id">
            <el-table-column prop="sourceType" label="来源类型" min-width="140" />
            <el-table-column label="启用" width="100"
            ><template #default="{ row }"
            ><el-tag class="portal-status-chip" :type="row.enabled ? 'success' : 'info'">{{
              row.enabled ? '启用' : '停用'
            }}</el-tag></template
            >
            </el-table-column>
            <el-table-column label="生效起" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.effectiveFrom)
            }}</template></el-table-column
            >
            <el-table-column label="生效止" min-width="165"
            ><template #default="{ row }">{{
              formatTime(row.effectiveTo)
            }}</template></el-table-column
            >
            <el-table-column label="操作" width="130" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openScope(row)">编辑</el-button>
                <el-button link type="danger" @click="removeScope(row.id)">删除</el-button>
              </template>
            </el-table-column>
            <template #empty><el-empty description="未配置适用来源" /></template>
          </el-table>
        </article>

        <article class="surface detail-section">
          <div class="section-header"
          ><h3>标签关联</h3
          ><el-button size="small" type="primary" @click="openTagBind">绑定标签</el-button></div
          >
          <div v-loading="tagLoading">
            <el-table border :data="pagedTagRows" row-key="id">
              <el-table-column label="标签" min-width="230">
                <template #default="{ row, $index }">
                  <div v-if="isGroupStart(row, $index)" class="tag-name-cell">
                    <span class="tag-name-cell__name">{{ tagName(row.tagCode) }}</span>
                    <span class="tag-name-cell__path">{{ tagPath(row.tagCode) || row.tagCode }}</span>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="标签值" min-width="180">
                <template #default="{ row }">
                  <span v-if="row.tagValue" class="tag-value-cell">
                    <span class="code-chip">{{ row.tagValue }}</span>
                    <el-tag
                      v-if="isValueOutOfDomain(row)"
                      class="portal-status-chip"
                      type="warning"
                      effect="light"
                    >值不在值域</el-tag>
                  </span>
                  <span v-else class="empty-hint">—</span>
                </template>
              </el-table-column>
              <el-table-column label="值类型" width="130">
                <template #default="{ row }">
                  <template v-if="displayValueType(row)">
                    <el-tag class="portal-status-chip" effect="light">{{
                      displayValueType(row)
                    }}</el-tag>
                    <span v-if="tagUnit(row)" class="empty-hint"> / {{ tagUnit(row) }}</span>
                  </template>
                  <span v-else class="empty-hint">—</span>
                </template>
              </el-table-column>
              <el-table-column label="备注" min-width="200" show-overflow-tooltip>
                <template #default="{ row }">{{ row.remark || '-' }}</template>
              </el-table-column>
              <el-table-column label="绑定时间" min-width="165"
              ><template #default="{ row }">{{
                formatTime(row.createTime)
              }}</template></el-table-column
              >
              <el-table-column label="操作" width="190" fixed="right">
                <template #default="{ row, $index }">
                  <el-button
                    v-if="isGroupStart(row, $index)"
                    link
                    type="danger"
                    @click="unbindTag(row.tagCode)"
                  >解绑整标签</el-button>
                  <el-button link type="danger" @click="unbindValue(row)">解绑该值</el-button>
                </template>
              </el-table-column>
              <template #empty>
                <el-empty :image-size="72" description="这家还没有标签清单" />
                <p class="empty-hint"
                >tagger_tag 中暂无该 Tagger 的标签行；清单由平台侧每日刷数维护，新登记的 Tagger
                  需等下一次刷数后才会出现。</p
                >
              </template>
            </el-table>
            <Pagination
              v-if="tagRows.length"
              v-model:page="tagPage.pageNum"
              v-model:limit="tagPage.pageSize"
              :total="tagRows.length"
              :page-sizes="[10, 20, 50]"
            />
          </div>
        </article>

        <article class="surface detail-section coverage-section" aria-labelledby="coverage-title">
          <div class="section-header">
            <h3 id="coverage-title">覆盖情况</h3>
            <el-tag class="portal-status-chip" type="info" effect="light">统计能力待开放</el-tag>
          </div>
          <div class="section-body">
            <div class="coverage-grid">
              <div><span>应打</span><strong>—</strong></div>
              <div><span>已达当前版本</span><strong>—</strong></div>
              <div><span>缺口</span><strong>—</strong></div>
            </div>
            <p class="coverage-note">
              当前阶段暂无覆盖率统计接口。单个 Clip 的版本状态和执行结果可在“Tagger 记录”详情中查看。
            </p>
          </div>
        </article>
      </template>
      <el-empty v-else-if="!loading" description="未找到 Tagger，请返回列表重新选择" />

    </ContentWrap>

    <AppDialog v-model="editVisible" title="编辑基本信息" width="560px" :loading="(dialogLoading)">
      <el-form :model="editForm" label-width="86px">
        <el-form-item label="名称"><el-input v-model="editForm.taggerName" /></el-form-item>
        <el-form-item label="负责人"><el-input v-model="editForm.owner" /></el-form-item>
        <el-form-item label="说明"
        ><el-input v-model="editForm.description" type="textarea" :rows="3"
        /></el-form-item>
      </el-form>
      <template #footer
      ><el-button :disabled="(dialogLoading)" @click="editVisible = false">取消</el-button
      ><el-button :disabled="(dialogLoading)" type="primary" :loading="dialogLoading" @click="saveEdit"
      >保存更改</el-button
      ></template
      >
    </AppDialog>

    <AppDialog v-model="bindVisible" title="绑定流水线" width="560px" :loading="(dialogLoading)">
      <el-form label-width="86px">
        <el-form-item label="流水线">
          <el-select
            v-model="pipelineId"
            clearable
            placeholder="不绑定（解绑）"
            style="width: 100%"
          >
            <el-option
              v-for="item in metadata.pipelines"
              :key="item.pipelineId"
              :value="item.pipelineId"
              :label="`${item.pipelineName}（${item.pipelineId}）`"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <p v-if="selectedPipeline?.taskKeys?.length" class="dialog-note"
      >平台任务项：{{ selectedPipeline.taskKeys.join(' / ') }}</p
      >
      <template #footer
      ><el-button :disabled="(dialogLoading)" @click="bindVisible = false">取消</el-button
      ><el-button :disabled="(dialogLoading)" type="primary" :loading="dialogLoading" @click="saveBind"
      >更新绑定</el-button
      ></template
      >
    </AppDialog>

    <AppDialog v-model="versionVisible" title="登记新版本" width="520px" :loading="(dialogLoading)">
      <el-form label-width="86px">
        <el-form-item label="版本号" required
        ><el-input v-model="versionForm.version" placeholder="如 v1.5"
        /></el-form-item>
        <el-form-item label="版本说明"
        ><el-input v-model="versionForm.releaseNote" type="textarea" :rows="3"
        /></el-form-item>
      </el-form>
      <p class="dialog-note">登记后为 DEPRECATED 状态，需要在版本列表中显式激活。</p>
      <template #footer
      ><el-button :disabled="(dialogLoading)" @click="versionVisible = false">取消</el-button
      ><el-button :disabled="(dialogLoading)" type="primary" :loading="dialogLoading" @click="registerVersion"
      >登记版本</el-button
      ></template
      >
    </AppDialog>

    <AppDialog
      v-model="scopeVisible"
      :title="scopeForm.id ? '编辑适用规则' : '新增适用规则'"
      width="620px"
      :loading="(dialogLoading)">
      <el-form label-width="92px">
        <el-form-item label="来源类型" required
        ><el-select v-model="scopeForm.sourceType" style="width: 100%"
        ><el-option v-for="item in metadata.sourceTypes" :key="item" :value="item" /></el-select
        ></el-form-item>
        <el-form-item label="启用"><el-switch v-model="scopeForm.enabled" /></el-form-item>
        <el-form-item label="生效时间"
        ><el-date-picker
          v-model="scopeDateRange"
          type="datetimerange"
          value-format="YYYY-MM-DDTHH:mm:ss"
          range-separator="至"
          start-placeholder="生效起"
          end-placeholder="生效止"
          :default-time="scopeDefaultTime"
          style="width: 100%"
        /></el-form-item>
      </el-form>
      <template #footer
      ><el-button :disabled="(dialogLoading)" @click="scopeVisible = false">取消</el-button
      ><el-button :disabled="(dialogLoading)" type="primary" :loading="dialogLoading" @click="saveScope"
      >保存规则</el-button
      ></template
      >
    </AppDialog>

    <AppDialog
      v-model="tagBindVisible"
      title="绑定标签"
      width="1000px"
      destroy-on-close
      :loading="(dialogLoading)"
    >
      <div v-if="detail" class="tagger-target">
        <span class="tagger-target__label">打标器</span>
        <span class="tagger-target__value">{{ detail.tagger.taggerName || detail.tagger.taggerCode }}</span>
        <span class="code-chip">{{ detail.tagger.taggerCode }}</span>
        <el-tag
          class="portal-status-chip"
          :type="detail.tagger.status === 'ONLINE' ? 'success' : 'info'"
          effect="light"
        >{{ detail.tagger.status }}</el-tag>
      </div>
      <TaggerTagEditor v-model="tagDrafts" :existing-items="tagRows" />
      <template #footer
      ><el-button :disabled="(dialogLoading)" @click="tagBindVisible = false">取消</el-button
      ><el-button :disabled="(dialogLoading)" type="primary" :loading="dialogLoading" @click="saveTagBind"
      >绑定标签</el-button
      ></template
      >
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { ContentWrap } from '@/components/ContentWrap'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  activateTaggerVersion,
  bindTaggerPipeline,
  deleteTaggerScope,
  deleteTaggerTag,
  deleteTaggerTagByTag,
  getTaggerDetail,
  getTaggerMetadata,
  getTaggerTagList,
  registerTaggerVersion,
  saveTaggerScope,
  saveTaggerTag,
  setTaggerOnline,
  updateTagger,
  type TaggerDetailVO,
  type TaggerMetadataVO,
  type TaggerScopeVO,
  type TaggerTagVO
} from '@/api/data/tagger'
import TaggerTagEditor from './TaggerTagEditor.vue'
import {
  createEmptyTagDraft,
  expandTagDrafts,
  hasEmptyEnumDraft,
  hasIncompleteTagDraft,
  loadTagCatalog,
  type TagCatalog,
  type TaggerTagDraft
} from '../composables/useTagCatalog'

const props = defineProps<{ taggerId: number }>()
const emit = defineEmits<{ back: [] }>()
const detail = ref<TaggerDetailVO>()
const loading = ref(false)
const actionLoading = ref(false)
const dialogLoading = ref(false)
const metadata = reactive<TaggerMetadataVO>({ pipelines: [], sourceTypes: [] })
const formatTime = (value?: string | number) => {
  if (!value) return '-'
  const date =
    typeof value === 'string' ? new Date(value.replace(' ', 'T')) : new Date(value)
  return date.toLocaleString('zh-CN', { hour12: false })
}
const padDatePart = (value: number) => String(value).padStart(2, '0')
const toDateTimeText = (value?: string | number): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined
  const date = typeof value === 'string' ? new Date(value.replace(' ', 'T')) : new Date(value)
  if (Number.isNaN(date.getTime())) return undefined
  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(
    date.getDate()
  )}T${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}:${padDatePart(
    date.getSeconds()
  )}`
}

const catalog = ref<TagCatalog>()
const tagRows = ref<TaggerTagVO[]>([])
const tagLoading = ref(false)
const tagPage = reactive({ pageNum: 1, pageSize: 10 })
const tagDrafts = ref<TaggerTagDraft[]>([])

const loadTags = async () => {
  const taggerCode = detail.value?.tagger.taggerCode
  if (!taggerCode) {
    tagRows.value = []
    return
  }
  tagLoading.value = true
  try {
    tagRows.value = await getTaggerTagList(taggerCode)
  } finally {
    tagLoading.value = false
  }
}
const load = async () => {
  if (!props.taggerId) return
  loading.value = true
  try {
    detail.value = await getTaggerDetail(props.taggerId)
    await loadTags()
  } finally {
    loading.value = false
  }
}
const loadCatalog = async () => {
  try {
    catalog.value = await loadTagCatalog()
  } catch {
    // 请求层已统一提示
  }
}
const loadMetadata = async () => {
  if (!metadata.sourceTypes.length) Object.assign(metadata, await getTaggerMetadata())
}

const tagEntry = (tagCode: string) => catalog.value?.byCode.get(tagCode)
const tagName = (tagCode: string) => tagEntry(tagCode)?.tagName || tagCode
const tagPath = (tagCode: string) => tagEntry(tagCode)?.categoryPath || ''
const tagUnit = (row: TaggerTagVO) => tagEntry(row.tagCode)?.valueUnit || ''
const displayValueType = (row: TaggerTagVO) =>
  row.tagValueType || tagEntry(row.tagCode)?.valueType || ''
const isValueOutOfDomain = (row: TaggerTagVO) => {
  const entry = tagEntry(row.tagCode)
  return Boolean(
    row.tagValue && entry?.valueType === 'ENUM' && !entry.enumValues.includes(row.tagValue)
  )
}
const sortedTagRows = computed(() =>
  [...tagRows.value].sort((a, b) =>
    `${a.tagCode}\u0000${a.tagValue ?? ''}`.localeCompare(`${b.tagCode}\u0000${b.tagValue ?? ''}`)
  )
)
const tagTotalPages = computed(() =>
  Math.max(1, Math.ceil(sortedTagRows.value.length / tagPage.pageSize))
)
const pagedTagRows = computed(() =>
  sortedTagRows.value.slice(
    (tagPage.pageNum - 1) * tagPage.pageSize,
    tagPage.pageNum * tagPage.pageSize
  )
)
watch(tagTotalPages, (pages) => {
  if (tagPage.pageNum > pages) tagPage.pageNum = pages
})
const distinctTagCount = computed(() => new Set(tagRows.value.map((row) => row.tagCode)).size)
const isGroupStart = (row: TaggerTagVO, index: number) =>
  index === 0 || pagedTagRows.value[index - 1]?.tagCode !== row.tagCode

const toggleOnline = async () => {
  if (!detail.value) return
  actionLoading.value = true
  try {
    const online = detail.value.tagger.status !== 'ONLINE'
    await setTaggerOnline(props.taggerId, online)
    ElMessage.success(online ? 'Tagger 已上线' : 'Tagger 已下线')
    await load()
  } finally {
    actionLoading.value = false
  }
}

const editVisible = ref(false)
const editForm = reactive({ taggerName: '', owner: '', description: '' })
const openEdit = () => {
  if (!detail.value) return
  Object.assign(editForm, detail.value.tagger)
  editVisible.value = true
}
const saveEdit = async () => {
  dialogLoading.value = true
  try {
    await updateTagger({ id: props.taggerId, ...editForm })
    ElMessage.success('基本信息已保存')
    editVisible.value = false
    await load()
  } finally {
    dialogLoading.value = false
  }
}

const bindVisible = ref(false)
const pipelineId = ref('')
const selectedPipeline = computed(() =>
  metadata.pipelines.find((item) => item.pipelineId === pipelineId.value)
)
const openBind = async () => {
  await loadMetadata()
  pipelineId.value = detail.value?.tagger.pipelineId || ''
  bindVisible.value = true
}
const saveBind = async () => {
  dialogLoading.value = true
  try {
    await bindTaggerPipeline(props.taggerId, pipelineId.value || undefined)
    ElMessage.success('流水线绑定已更新')
    bindVisible.value = false
    await load()
  } finally {
    dialogLoading.value = false
  }
}

const versionVisible = ref(false)
const versionForm = reactive({ version: '', releaseNote: '' })
const registerVersion = async () => {
  if (!versionForm.version.trim()) {
    ElMessage.warning('请输入版本号')
    return
  }
  dialogLoading.value = true
  try {
    await registerTaggerVersion({
      taggerId: props.taggerId,
      version: versionForm.version.trim(),
      releaseNote: versionForm.releaseNote.trim()
    })
    ElMessage.success('版本已登记')
    versionVisible.value = false
    Object.assign(versionForm, { version: '', releaseNote: '' })
    await load()
  } finally {
    dialogLoading.value = false
  }
}
const activate = async (id: number) => {
  await activateTaggerVersion(id)
  ElMessage.success('版本已激活')
  await load()
}

const scopeVisible = ref(false)
// 起止时间默认 00:00:00 / 23:59:59，用户可再改时间
const scopeDefaultTime: [Date, Date] = [new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]
const emptyScope = () => ({
  id: undefined as number | undefined,
  sourceType: '',
  enabled: true,
  effectiveFrom: undefined as string | undefined,
  effectiveTo: undefined as string | undefined
})
const scopeForm = reactive(emptyScope())
// 起止时间用日期时间范围控件
const scopeDateRange = computed<string[] | undefined>({
  get: () => {
    const from = toDateTimeText(scopeForm.effectiveFrom)
    const to = toDateTimeText(scopeForm.effectiveTo)
    return from && to ? [from, to] : undefined
  },
  set: (range) => {
    scopeForm.effectiveFrom = range?.[0]
    scopeForm.effectiveTo = range?.[1]
  }
})
const openScope = async (row?: TaggerScopeVO) => {
  await loadMetadata()
  Object.assign(scopeForm, emptyScope(), row || {})
  scopeVisible.value = true
}
const saveScope = async () => {
  if (!scopeForm.sourceType) {
    ElMessage.warning('请选择来源类型')
    return
  }
  dialogLoading.value = true
  try {
    await saveTaggerScope({
      ...scopeForm,
      taggerId: props.taggerId,
      effectiveFrom: scopeForm.effectiveFrom,
      effectiveTo: scopeForm.effectiveTo
    })
    ElMessage.success('适用规则已保存')
    scopeVisible.value = false
    await load()
  } finally {
    dialogLoading.value = false
  }
}
const removeScope = async (id: number) => {
  await ElMessageBox.confirm('删除后，该来源规则将不再参与 Tagger 判定。', '删除适用规则', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消'
  })
  await deleteTaggerScope(id)
  ElMessage.success('适用规则已删除')
  await load()
}

const tagBindVisible = ref(false)
const openTagBind = () => {
  // 绑定标签弹窗默认给一条空白字段
  tagDrafts.value = [createEmptyTagDraft()]
  tagBindVisible.value = true
}
const saveTagBind = async () => {
  const taggerCode = detail.value?.tagger.taggerCode
  if (!taggerCode) return
  const items = expandTagDrafts(tagDrafts.value)
  if (!items.length) {
    ElMessage.warning('请先添加要绑定的标签')
    return
  }
  if (hasIncompleteTagDraft(tagDrafts.value)) {
    ElMessage.warning('请选择标签或移除未完成的标签字段')
    return
  }
  if (hasEmptyEnumDraft(tagDrafts.value)) {
    ElMessage.warning('请为 ENUM 标签选择标签值')
    return
  }
  dialogLoading.value = true
  try {
    const result = await saveTaggerTag({ taggerCode, items })
    ElMessage.success(
      `标签绑定完成：新增 ${result?.added ?? 0} 行，跳过 ${result?.skipped ?? 0} 行`
    )
    tagBindVisible.value = false
    tagDrafts.value = []
    await load()
  } finally {
    dialogLoading.value = false
  }
}
const confirmTagAction = async (message: string, title: string, confirmButtonText: string) =>
  ElMessageBox.confirm(message, title, {
    type: 'warning',
    confirmButtonText,
    cancelButtonText: '取消'
  })
    .then(() => true)
    .catch(() => false)
const unbindValue = async (row: TaggerTagVO) => {
  const confirmed = await confirmTagAction(
    `确定解绑「${tagName(row.tagCode)}」的标签值 ${row.tagValue || '（空串）'}？解绑后可重新绑定恢复。`,
    '解绑该值',
    '解绑'
  )
  if (!confirmed) return
  await deleteTaggerTag(row.id)
  ElMessage.success('标签值已解绑')
  await load()
}
const unbindTag = async (tagCode: string) => {
  const count = tagRows.value.filter((row) => row.tagCode === tagCode).length
  const confirmed = await confirmTagAction(
    `将删除「${tagName(tagCode)}」在当前 Tagger 下的全部 ${count} 行标签关联，确定继续？`,
    '解绑整标签',
    '解绑'
  )
  if (!confirmed) return
  const taggerCode = detail.value?.tagger.taggerCode
  if (!taggerCode) return
  const removed = await deleteTaggerTagByTag(taggerCode, tagCode)
  ElMessage.success(`已解绑 ${removed ?? count} 行标签关联`)
  await load()
}

watch(
  () => props.taggerId,
  () => {
    tagPage.pageNum = 1
    tagDrafts.value = []
    void load()
  }
)
onMounted(() => {
  void load()
  void loadCatalog()
})
</script>

<style scoped lang="scss">
.tagger-detail {
  .surface {
    overflow: hidden;
    background: var(--app-color-fill-quaternary);
  }

  .detail-section:last-child {
    margin-bottom: 0;
  }

  .pipeline-line {
    flex-wrap: wrap;
    min-width: 0;

    .el-tag {
      max-width: 100%;
      height: auto;
      white-space: normal;
      overflow-wrap: anywhere;
    }

    .pipeline-id-hint {
      color: var(--app-color-text-secondary);
      font-size: var(--app-font-size-description);
    }
  }
}
</style>
