<template>
  <section class="tagger-list" aria-label="Tagger 管理">
    <DataTablePage title="Tagger 管理" description="统一管理 Tagger 的版本、适用来源和流水线绑定">

      <template #filter>
        <el-form :model="query" inline label-width="88px" @submit.prevent="search">
          <el-form-item label="Tagger">
            <el-input
              v-model="query.keyword"
              name="taggerKeyword"
              autocomplete="off"
              clearable
              placeholder="名称或 Code"
              @keyup.enter="search"
            />
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="query.status" clearable placeholder="全部状态">
              <el-option label="ONLINE" value="ONLINE" />
              <el-option label="OFFLINE" value="OFFLINE" />
            </el-select>
          </el-form-item>
          <el-form-item label="标签目录">
            <el-tree-select
              v-model="query.tagNode"
              :key="tagTreeKey"
              :data="tagFilterTree"
              :props="TAG_FILTER_TREE_PROPS"
              :filter-node-method="filterTagNode"
              :default-expanded-keys="tagFilterExpandedKeys"
              node-key="value"
              check-strictly
              filterable
              clearable
              placeholder="全部标签 / 标签值"
              popper-class="tagger-tag-tree-popper"
            >
              <template #default="{ data }">
                <span
                  v-if="data.nodeType === 'category'"
                  class="tag-tree-node tag-tree-node--category"
                >
                  <Icon icon="ep:folder" class="tag-tree-node__icon" />
                  <span class="tag-tree-node__text">{{ data.label }}</span>
                  <span class="tag-tree-node__count">{{ data.tagCount }}</span>
                </span>
                <span v-else-if="data.nodeType === 'tag'" class="tag-tree-node tag-tree-node--tag">
                  <span class="tag-tree-node__text">{{ data.label }}</span>
                  <span class="tag-tree-node__code">{{ data.tagCode }}</span>
                  <span v-if="data.valueType" class="tag-tree-node__type">{{
                    data.valueType
                  }}</span>
                </span>
                <span v-else class="tag-tree-node tag-tree-node--value">
                  <span class="tag-tree-node__text">{{ data.label }}</span>
                </span>
              </template>
            </el-tree-select>
          </el-form-item>
          <el-form-item class="portal-filter-actions">
            <el-button @click="reset">重置</el-button>
            <el-button type="primary" native-type="submit">查询</el-button>
          </el-form-item>
        </el-form>
      </template>
      <template #toolbar>
        <div class="table-actions">
          <el-button type="primary" @click="openCreate">新建 Tagger</el-button>
        </div>
      </template>
      <template #default="{ tableHeight }"
      ><el-table border :height="tableHeight" v-loading="loading" :data="rows" row-key="id">
        <el-table-column label="Tagger" prop="taggerName" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <a
              class="link-button"
              :href="detailHref(row.id)"
              @click.prevent="emit('open-detail', row.id)"
            >
              {{ row.taggerName || row.taggerCode }}
            </a>
          </template>
        </el-table-column>
        <el-table-column label="Code" prop="taggerCode" min-width="180" show-overflow-tooltip>
          <template #default="{ row }"
          ><span class="code-chip">{{ row.taggerCode }}</span></template
          >
        </el-table-column>
        <el-table-column label="状态" width="105">
          <template #default="{ row }">
            <el-tag
              class="portal-status-chip"
              :type="row.status === 'ONLINE' ? 'success' : 'info'"
              effect="light"
            >
              {{ row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="当前版本" width="115">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" v-if="row.versionNo" effect="light">{{
              row.versionNo
            }}</el-tag>
            <span v-else class="empty-hint">未登记</span>
          </template>
        </el-table-column>
        <el-table-column prop="pipelineId" label="流水线" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.pipelineName || row.pipelineId || '未绑定' }}</template>
        </el-table-column>
        <el-table-column prop="owner" label="负责人" min-width="100">
          <template #default="{ row }">{{ row.owner || '-' }}</template>
        </el-table-column>
        <el-table-column label="标签个数" width="100" align="right">
          <template #default="{ row }">
            <el-popover
              v-if="row.tagCnt"
              trigger="hover"
              placement="left-start"
              :width="480"
              :show-after="120"
            >
              <template #reference>
                <span class="tag-count-trigger" @mouseenter="loadTagDetail(row)">{{
                  row.tagCnt
                }}</span>
              </template>
              <div class="tag-count-popover">
                <p v-if="tagDetailLoading[row.taggerCode]" class="tag-count-popover__state"
                >加载中…</p
                >
                <p v-else-if="tagDetailError[row.taggerCode]" class="tag-count-popover__state"
                >加载失败，重新悬浮可重试</p
                >
                <p v-else-if="!tagDetailGroups(row).length" class="tag-count-popover__state"
                >暂无标签关联</p
                >
                <div v-else class="tag-count-popover__list">
                  <div
                    v-for="group in tagDetailGroups(row)"
                    :key="group.tagCode"
                    class="tag-count-popover__item"
                  >
                    <div
                      class="tag-count-popover__meta"
                      @click="toggleTagGroup(row, group.tagCode)"
                    >
                      <Icon
                        :icon="
                          isTagGroupCollapsed(row, group.tagCode)
                            ? 'ep:caret-right'
                            : 'ep:caret-bottom'
                        "
                        class="tag-count-popover__caret"
                      />
                      <Icon icon="ep:folder" class="tag-count-popover__folder" />
                      <span v-if="group.path" class="tag-count-popover__path">{{
                        group.path
                      }}</span>
                      <span class="tag-count-popover__name">{{ group.tagName }}</span>
                    </div>
                    <div
                      v-show="!isTagGroupCollapsed(row, group.tagCode)"
                      class="tag-count-popover__values"
                    >
                      <span
                        v-for="value in group.values"
                        :key="value"
                        class="tag-count-popover__value"
                        :title="value"
                      >{{ value || '—' }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </el-popover>
            <span v-else class="empty-hint">{{ row.tagCnt ?? '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" min-width="155">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="emit('open-detail', row.id)">详情</el-button>
            <el-button
              link
              :type="row.status === 'ONLINE' ? 'danger' : 'success'"
              :loading="changingId === row.id"
              @click="changeOnline(row)"
            >
              {{ row.status === 'ONLINE' ? '下线' : '上线' }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂无 Tagger" /></template> </el-table
      ></template>
      <template #pagination>
        <Pagination
          :total="total"
          v-model:page="query.pageNum"
          v-model:limit="query.pageSize"
          @pagination="load"
        />
      </template>
    </DataTablePage>

    <AppDialog
      v-model="createVisible"
      title="新建 Tagger"
      width="1000px"
      class="tagger-create-dialog"
      destroy-on-close
      :loading="submitting"
    >
      <el-form
        ref="createFormRef"
        :model="form"
        :rules="rules"
        label-position="top"
      >
        <h4 class="dialog-section-title">基础信息</h4>
        <div class="dialog-basic-info">
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="Code" prop="taggerCode">
                <el-input v-model="form.taggerCode" placeholder="业务唯一码，如 WeatherTagger" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="显示名" prop="taggerName">
                <el-input v-model="form.taggerName" placeholder="如天气识别" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="负责人"><el-input v-model="form.owner" placeholder="如 zhangsan" /></el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="说明"
              ><el-input v-model="form.description" placeholder="用途、判定范围等"
              /></el-form-item>
            </el-col>
          </el-row>
        </div>

        <h4 class="dialog-section-title">流水线与版本</h4>
        <div class="dialog-field-row">
          <el-form-item label="宿主流水线" class="dialog-field-row__pipeline">
            <el-select v-model="form.pipelineId" clearable placeholder="暂不绑定">
              <el-option
                v-for="item in metadata.pipelines"
                :key="item.pipelineId"
                :label="`${item.pipelineName}（${item.pipelineId}）`"
                :value="item.pipelineId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="初始版本" class="dialog-field-row__version">
            <el-input v-model="form.version" placeholder="如 v1.0" />
          </el-form-item>
          <el-form-item label="变更说明" class="dialog-field-row__note">
            <el-input v-model="form.releaseNote" placeholder="首次建档" />
          </el-form-item>
          <el-form-item class="dialog-field-row__activate">
            <el-checkbox v-model="form.activate">登记后立即激活</el-checkbox>
          </el-form-item>
        </div>

        <h4 class="dialog-section-title">适用来源</h4>
        <div v-for="(scope, index) in form.scopes" :key="index" class="scope-editor-row">
          <el-form-item label="来源类型">
            <el-select v-model="scope.sourceType" placeholder="来源类型">
              <el-option
                v-for="item in metadata.sourceTypes"
                :key="item"
                :label="item"
                :value="item"
              />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-checkbox v-model="scope.enabled">启用</el-checkbox>
          </el-form-item>
          <el-form-item label="生效时间">
            <el-date-picker
              v-model="scope.dateRange"
              type="datetimerange"
              value-format="YYYY-MM-DDTHH:mm:ss"
              range-separator="至"
              start-placeholder="生效起"
              end-placeholder="生效止"
              :default-time="scopeDefaultTime"
            />
          </el-form-item>
          <el-form-item class="scope-editor-row__action">
            <el-button text type="danger" @click="form.scopes.splice(index, 1)">
              <Icon icon="ep:minus" class="mr-4px" />删除
            </el-button>
          </el-form-item>
        </div>
        <div class="dialog-section-actions">
          <el-button link type="primary" @click="addScope">
            <Icon icon="ep:plus" class="mr-4px" />新增来源
          </el-button>
        </div>

        <h4 class="dialog-section-title">初始标签清单</h4>
        <TaggerTagEditor v-model="createTagDrafts" />

        <p class="dialog-note">{{ createSummary }}</p>
        <p class="dialog-note"
        >新建后 Tagger 默认为 OFFLINE；「登记后立即激活」只影响初始版本状态（未填写初始版本时不生效），上线仍需先绑定流水线。</p
        >
      </el-form>
      <template #footer>
        <el-button :disabled="submitting" @click="createVisible = false">取消</el-button>
        <el-button :disabled="submitting" type="primary" :loading="submitting" @click="submitCreate"
        >创建 Tagger</el-button
        >
      </template>
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import {
  createTagger,
  getTaggerMetadata,
  getTaggerPage,
  getTaggerTagList,
  setTaggerOnline,
  type TaggerMetadataVO,
  type TaggerTagVO,
  type TaggerVO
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
import {
  buildTagFilterTree,
  collectTagCodesUnder,
  expandableCategoryKeys,
  filterTagFilterNode,
  isCategoryNodeValue,
  parseTagNodeValue,
  TAG_FILTER_TREE_PROPS,
  type TagFilterNode
} from '../composables/useTagFilterTree'

const emit = defineEmits<{ 'open-detail': [id: number] }>()
const route = useRoute()
const router = useRouter()
const detailHref = (id: number) =>
  router.resolve({ path: route.path, query: { view: 'detail', id } }).href
const rows = ref<TaggerVO[]>([])
const total = ref(0)
const loading = ref(false)
const changingId = ref<number>()
const query = reactive({
  keyword: '',
  status: '',
  // 目录树里选中的目录 / 标签 / 标签值，编码见 useTagFilterTree；查询前再还原成入参
  tagNode: '',
  pageNum: 1,
  pageSize: 20
})

const formatTime = (value?: string | number) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

const catalog = ref<TagCatalog>()
// 目录 → 标签 → 标签值的单棵筛选树，三层都能直接选中当查询条件
const tagFilterTree = ref<TagFilterNode[]>([])
// 树是异步来的，default-expanded-keys 只在初始化时生效，数据到位后重建一次
const tagTreeKey = ref(0)
const tagFilterExpandedKeys = computed(() => expandableCategoryKeys(tagFilterTree.value))
const filterTagNode = (value: string, data: unknown) =>
  filterTagFilterNode(value, data as TagFilterNode)
// 只拉一次：URL 回填时目录筛选要等这棵树就绪，否则取不到目录下的标签
let catalogTask: Promise<void> | null = null
const ensureTagFilterTree = () => {
  if (!catalogTask) {
    catalogTask = (async () => {
      try {
        catalog.value = await loadTagCatalog()
        tagFilterTree.value = buildTagFilterTree(catalog.value)
        tagTreeKey.value += 1
      } catch {
        // 请求层已统一提示
      }
    })()
  }
  return catalogTask
}

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(query, {
  onRestore: () => {
    void load()
  }
})

// 「标签个数」悬浮明细：按 taggerCode 懒加载 taggerTag/list，列表刷新时清空缓存
const collapsedTagGroups = ref<Record<string, boolean>>({})
const tagGroupKey = (row: TaggerVO, tagCode: string) => `${row.taggerCode}\u0000${tagCode}`
const isTagGroupCollapsed = (row: TaggerVO, tagCode: string) =>
  Boolean(collapsedTagGroups.value[tagGroupKey(row, tagCode)])
const toggleTagGroup = (row: TaggerVO, tagCode: string) => {
  const key = tagGroupKey(row, tagCode)
  collapsedTagGroups.value = {
    ...collapsedTagGroups.value,
    [key]: !collapsedTagGroups.value[key]
  }
}

const tagDetailCache = ref<Record<string, TaggerTagVO[]>>({})
const tagDetailLoading = ref<Record<string, boolean>>({})
const tagDetailError = ref<Record<string, boolean>>({})
const resetTagDetail = () => {
  tagDetailCache.value = {}
  tagDetailLoading.value = {}
  tagDetailError.value = {}
  collapsedTagGroups.value = {}
}
const tagDetailRows = (row: TaggerVO): TaggerTagVO[] =>
  tagDetailCache.value[row.taggerCode] || []
interface TagDetailGroup {
  tagCode: string
  tagName: string
  path: string
  values: string[]
}
const tagDetailGroups = (row: TaggerVO): TagDetailGroup[] => {
  const groups = new Map<string, TagDetailGroup>()
  tagDetailRows(row).forEach((item) => {
    const entry = catalog.value?.byCode.get(item.tagCode)
    let group = groups.get(item.tagCode)
    if (!group) {
      group = {
        tagCode: item.tagCode,
        tagName: entry?.tagName || item.tagCode,
        path: entry?.categoryPath || '',
        values: []
      }
      groups.set(item.tagCode, group)
    }
    group.values.push(item.tagValue || '')
  })
  return [...groups.values()]
}
const loadTagDetail = async (row: TaggerVO) => {
  const code = row.taggerCode
  if (!code || tagDetailCache.value[code] || tagDetailLoading.value[code]) return
  tagDetailLoading.value = { ...tagDetailLoading.value, [code]: true }
  tagDetailError.value = { ...tagDetailError.value, [code]: false }
  try {
    tagDetailCache.value = { ...tagDetailCache.value, [code]: await getTaggerTagList(code) }
  } catch {
    tagDetailError.value = { ...tagDetailError.value, [code]: true }
  } finally {
    tagDetailLoading.value = { ...tagDetailLoading.value, [code]: false }
  }
}

// 目录级筛选没有对应的后端参数：接口只认单个 tagCode，
// 所以取目录下全部标签各自反查，合并去重后在前端分页。
const TAG_FILTER_LOOKUP_PAGE_SIZE = 1000

const getTaggerPageByTagCode = (tagCode: string) =>
  getTaggerPage({
    keyword: query.keyword,
    status: query.status,
    tagCode,
    tagValue: '',
    pageNum: 1,
    pageSize: TAG_FILTER_LOOKUP_PAGE_SIZE
  })

const loadByCategoryNode = async (categoryValue: string) => {
  await ensureTagFilterTree()
  const tagCodes = collectTagCodesUnder(tagFilterTree.value, categoryValue)
  if (!tagCodes.length) {
    rows.value = []
    total.value = 0
    return
  }
  const pages = await Promise.all(tagCodes.map((tagCode) => getTaggerPageByTagCode(tagCode)))
  const merged = new Map<string, TaggerVO>()
  pages.forEach((page) =>
    (page.rows || []).forEach((row) => {
      if (!merged.has(row.taggerCode)) merged.set(row.taggerCode, row)
    })
  )
  // 合并后按 id 升序，和单标签查询的后端默认顺序保持一致，翻页才稳定
  const sorted = [...merged.values()].sort((a, b) => (a.id || 0) - (b.id || 0))
  total.value = sorted.length
  const start = (query.pageNum - 1) * query.pageSize
  rows.value = sorted.slice(start, start + query.pageSize)
}

const load = async () => {
  syncTableToUrl()
  resetTagDetail()
  loading.value = true
  try {
    if (isCategoryNodeValue(query.tagNode)) {
      await loadByCategoryNode(query.tagNode)
      return
    }
    const { tagCode, tagValue } = parseTagNodeValue(query.tagNode)
    const data = await getTaggerPage({
      keyword: query.keyword,
      status: query.status,
      tagCode,
      tagValue: tagCode ? tagValue : '',
      pageNum: query.pageNum,
      pageSize: query.pageSize
    })
    rows.value = data.rows
    total.value = data.total
  } finally {
    loading.value = false
  }
}
const search = () => {
  query.pageNum = 1
  load()
}
const reset = () => {
  resetTableState()
  Object.assign(query, {
    keyword: '',
    status: '',
    tagNode: '',
    pageNum: 1
  })
  load()
}
const changeOnline = async (row: TaggerVO) => {
  changingId.value = row.id
  try {
    const online = row.status !== 'ONLINE'
    await setTaggerOnline(row.id, online)
    ElMessage.success(online ? 'Tagger 已上线' : 'Tagger 已下线')
    await load()
  } finally {
    changingId.value = undefined
  }
}

const createVisible = ref(false)
const submitting = ref(false)
const createFormRef = ref<FormInstance>()
const metadata = reactive<TaggerMetadataVO>({ pipelines: [], sourceTypes: [] })
const createTagDrafts = ref<TaggerTagDraft[]>([])
const newForm = () => ({
  taggerCode: '',
  taggerName: '',
  owner: '',
  description: '',
  pipelineId: '',
  version: '',
  releaseNote: '',
  activate: true,
  scopes: [] as Array<{
    sourceType: string
    enabled: boolean
    dateRange: string[]
  }>
})
const form = reactive(newForm())
const rules: FormRules = {
  taggerCode: [{ required: true, message: '请输入 Tagger Code', trigger: 'blur' }],
  taggerName: [{ required: true, message: '请输入 Tagger 名称', trigger: 'blur' }]
}
// 日期范围默认带时间：起 00:00:00、止 23:59:59，用户可再改时间
const scopeDefaultTime: [Date, Date] = [new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]
const addScope = () => form.scopes.push({ sourceType: '', enabled: true, dateRange: [] })
const createSummary = computed(() => {
  const scopeCount = form.scopes.filter((item) => item.sourceType).length
  const tagRowCount = expandTagDrafts(createTagDrafts.value).length
  const versionText = form.version.trim()
    ? form.activate
      ? '1 个 ACTIVE 版本'
      : '1 个 DEPRECATED 版本'
    : '不登记版本'
  return `提交将创建：Tagger 主档 + ${versionText} + ${scopeCount} 条适用来源 + ${tagRowCount} 行标签关联。`
})
const openCreate = async () => {
  Object.assign(form, newForm())
  // 初始标签清单默认给一条空白字段
  createTagDrafts.value = [createEmptyTagDraft()]
  if (!metadata.sourceTypes.length) Object.assign(metadata, await getTaggerMetadata())
  addScope()
  createVisible.value = true
}
const submitCreate = async () => {
  if (!(await createFormRef.value?.validate().catch(() => false))) return
  if (hasIncompleteTagDraft(createTagDrafts.value)) {
    ElMessage.warning('请选择标签或移除未完成的标签字段')
    return
  }
  if (hasEmptyEnumDraft(createTagDrafts.value)) {
    ElMessage.warning('请为 ENUM 标签选择标签值')
    return
  }
  submitting.value = true
  try {
    await createTagger({
      taggerCode: form.taggerCode.trim(),
      taggerName: form.taggerName.trim(),
      owner: form.owner.trim(),
      description: form.description.trim(),
      pipelineId: form.pipelineId || null,
      version: form.version.trim()
        ? {
            version: form.version.trim(),
            releaseNote: form.releaseNote.trim(),
            activate: form.activate
          }
        : null,
      scopes: form.scopes
        .filter((item) => item.sourceType)
        .map((item) => ({
          sourceType: item.sourceType,
          enabled: item.enabled,
          effectiveFrom: item.dateRange?.[0] || null,
          effectiveTo: item.dateRange?.[1] || null
        })),
      tags: expandTagDrafts(createTagDrafts.value)
    })
    ElMessage.success('Tagger 创建成功')
    createVisible.value = false
    await load()
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  void ensureTagFilterTree()
  void load()
})
</script>

<style scoped lang="scss">
.tagger-list :deep(.code-chip) {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
}

/* 「标签个数」悬浮明细：popover 内容 teleport 到 body，仍带本组件 scoped 标记 */
.tag-count-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 20px;
  color: var(--app-color-link);
  line-height: 1.4;
  cursor: help;
}

.tag-count-popover {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
}

.tag-count-popover__list {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  max-height: 340px;
  overflow-y: auto;
}

.tag-count-popover__item {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-6);
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: calc(var(--app-radius) * 2);
}

.tag-count-popover__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-4);
  font-size: var(--app-font-size-description);
  line-height: 1.4;
  cursor: pointer;
  user-select: none;
}

.tag-count-popover__caret {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.tag-count-popover__folder {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.tag-count-popover__path {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
}

.tag-count-popover__name {
  padding: 0 var(--app-space-6);
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-sm);
  line-height: 18px;
  white-space: nowrap;
}

.tag-count-popover__values {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-6);
}

.tag-count-popover__value {
  max-width: 200px;
  padding: var(--app-space-2) var(--app-space-10);
  overflow: hidden;
  color: var(--app-color-text);
  background: transparent;
  border: 1px solid var(--app-color-border);
  border-radius: calc(var(--app-radius) * 1.5);
  font-size: var(--app-font-size-description);
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-count-popover__state {
  margin: 0;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
}

/* 「标签目录」树节点：目录行可点开、标签行带 Code 和值类型、标签值行弱化 */
.tag-tree-node {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-6);
  width: 100%;
  min-width: 0;
  line-height: 1.4;
}

.tag-tree-node__icon {
  flex: none;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.tag-tree-node__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-tree-node__count {
  flex: none;
  margin-left: auto;
  padding-left: var(--app-space-8);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.tag-tree-node--category {
  color: var(--app-color-text);
  font-weight: 600;
}

.tag-tree-node__code {
  flex: none;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.tag-tree-node__type {
  flex: none;
  padding: 0 var(--app-space-4);
  color: var(--app-color-text-secondary);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-sm);
  line-height: 16px;
}

.tag-tree-node--value .tag-tree-node__text {
  color: var(--app-color-text-secondary);
}
</style>
