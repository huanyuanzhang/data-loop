<template>
  <div>
    <DataTablePage title="打标结果查询" description="查询和检索标签打标结果，支持多条件组合筛选"><template #filter>
      <el-form :inline="true" label-width="88px" @submit.prevent>
        <el-form-item v-show="false" label="目录">
          <el-tree-select
            v-model="filter.categoryCode"
            :load="loadCategoryNode"
            lazy
            :props="treeProps"
            node-key="categoryCode"
            check-strictly
            :cache-data="[]"
            placeholder="选择目录"
            filterable
            clearable
            popper-class="category-tree-select-popper"
          >
            <template #default="{ data }">
              <span
                v-if="data.hasChildren"
                class="tree-label tree-label--parent"
                @click.stop="toggleExpand($event)"
              >
                {{ data.categoryName }}
              </span>
              <span v-else class="tree-label">{{ data.categoryName }}</span>
            </template>
          </el-tree-select>
        </el-form-item>
        <el-form-item v-show="false" label="标签">
          <el-select
            v-model="filter.tagCode"
            placeholder="标签"
            clearable
            filterable
            :disabled="!filter.categoryCode"
            :loading="tagLoading"
          >
            <el-option
              v-for="t in tagOptions"
              :key="t.tagCode"
              :label="t.tagName"
              :value="t.tagCode"
            />
          </el-select>
        </el-form-item>
        <!-- 动态条件输入区：根据选中标签的 valueType 显示不同控件 -->
        <el-form-item v-show="false" label="标签值">
          <el-select
            v-model="filter.tagValues"
            multiple
            collapse-tags
            collapse-tags-tooltip
            filterable
            clearable
            placeholder="标签值"
          >
            <el-option v-for="v in currentTagValueConfig" :key="v" :label="v" :value="v" />
          </el-select>
        </el-form-item>
        <el-form-item v-show="false" label="标签值">
          <div class="field-tag-value--number">
            <el-select v-model="filter.tagValueOperator" class="tag-value-operator">
              <el-option value="eq" label="=" />
              <el-option value="gt" label=">" />
              <el-option value="lt" label="<" />
            </el-select>
            <el-input v-model="filter.tagValueNum" placeholder="数值" class="tag-value-input" />
          </div>
        </el-form-item>
        <el-form-item label="实体类型">
          <el-select v-model="filter.entityType" placeholder="实体类型" clearable>
            <el-option value="CLIP" label="Clip" />
            <el-option value="FRAME" label="Frame" />
          </el-select>
        </el-form-item>
        <el-form-item label="实体 ID">
          <el-input v-model="filter.entityId" placeholder="实体ID" clearable />
        </el-form-item>
        <el-form-item label="来源">
          <el-select v-model="filter.source" placeholder="来源" clearable>
            <el-option v-for="s in sourceOptions" :key="s.code" :label="s.name" :value="s.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="创建时间">
          <el-config-provider :locale="datePickerLocale">
            <el-date-picker
              v-model="filter.createTimeRange"
              type="datetimerange"
              :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
              range-separator="至"
              start-placeholder="开始时间"
              end-placeholder="结束时间"
              value-format="YYYY-MM-DD HH:mm:ss"
              format="YYYY-MM-DD"
              clearable
              :disabled-date="disabledDate"
              @calendar-change="handleCalendarChange"
              @change="handleRangeChange"
            />
          </el-config-provider>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button @click="resetFilter">重置</el-button>
          <el-button type="primary" @click="doSearch">
            <Icon icon="ep:search" class="mr-5px" />查询
          </el-button>
        </el-form-item>
      </el-form>
    </template><template #default><el-table ref="tableRef" v-loading="loading" :data="filteredResults" stripe border size="small" row-key="id" height="100%">
      <el-table-column label="实体" min-width="140">
        <template #default="{ row }">
          <div>
            <el-tag class="portal-status-chip entity-type-chip" :style="{ '--entity-color': entityColor(row.entityType) }" effect="light" size="small">
              {{ row.entityType }}
            </el-tag>
          </div>
          <el-tooltip :content="row.entityId || '-'" placement="top" :show-after="300">
            <div class="entity-id">{{ row.entityId || '-' }}</div>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column label="目标ID" prop="targetId" min-width="120" />
      <el-table-column label="标签" prop="tagName" min-width="120" />
      <el-table-column label="标签值" min-width="100">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" v-if="row.valueType === 'ENUM'" type="primary" size="small">{{ row.tagValue }}</el-tag>
          <span v-else-if="row.valueType === 'NUMBER'">{{ row.tagValue }}</span>
          <span v-else>{{ row.tagValue }}</span>
        </template>
      </el-table-column>
      <el-table-column label="来源" prop="source" min-width="120" />
      <el-table-column label="来源ID" prop="sourceId" min-width="120" />
      <el-table-column label="值类型" width="90">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="valueTypeTagType(row.valueType)" size="small">{{ row.valueType }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="置信度" min-width="120">
        <template #default="{ row }">
          <el-progress
            :percentage="Math.round(Number(row.confidence) * 100)" :color="confidenceColor(Number(row.confidence))"
            :width="90" :stroke-width="8"
          />
        </template>
      </el-table-column>
      <el-table-column label="打标时间" min-width="160">
        <template #default="{ row }">
          <span style="font-size: var(--app-font-size-sm)">{{ formatTime(row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="标签来源" width="140">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="sourceTagType(row.resultSource)" size="small">{{ sourceLabel(row.resultSource) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="标签树版本" prop="tagTreeVersion" min-width="120" />
      <el-table-column label="操作" width="70" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="viewDetail(row)">详情</el-button>
        </template>
      </el-table-column>
    </el-table></template><template #pagination><div class="pagination-wrapper">
      <el-select v-model="pageSize" style="width: 110px" @change="handleSizeChange">
        <el-option v-for="s in [10, 20, 50, 100]" :key="s" :label="`${s}条/页`" :value="s" />
      </el-select>
      <el-button :disabled="!prevCursor" @click="handlePrev">上一页</el-button>
      <span class="pagination-page-text">第 {{ currentPage }} 页</span>
      <el-button :disabled="!hasNext" @click="handleNext">下一页</el-button>
    </div></template></DataTablePage>

    <AppDialog
      v-model="detailVisible"
      title="打标结果详情"
      width="720px"
      align-center
      class="detail-dialog"
    >
      <template v-if="currentResult">
        <div class="detail-section">
          <div class="detail-section-title">实体信息</div>
          <div class="detail-grid">
            <div class="detail-item">
              <span class="detail-label">实体类型</span>
              <span class="detail-value">{{ currentResult.entityType || '-' }}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">实体ID</span>
              <span class="detail-value">{{ currentResult.entityId || '-' }}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">目标ID</span>
              <span class="detail-value">{{ currentResult.targetId || '-' }}</span>
            </div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">标签信息</div>
          <div class="detail-grid">
            <div class="detail-item">
              <span class="detail-label">标签名称</span>
              <span class="detail-value">{{ currentResult.tagName || '-' }}</span>
            </div>
            <div class="detail-item detail-item--full">
              <span class="detail-label">标签编码</span>
              <span class="detail-value">
                <code class="code-tag">{{ currentResult.tagCode }}</code>
              </span>
            </div>
            <div class="detail-item">
              <span class="detail-label">值类型</span>
              <span class="detail-value">
                <el-tag class="portal-status-chip" :type="valueTypeTagType(currentResult.valueType)" size="small">
                  {{ currentResult.valueType }}
                </el-tag>
              </span>
            </div>
            <div class="detail-item">
              <span class="detail-label">标签值</span>
              <span class="detail-value">
                <el-tag class="portal-status-chip" v-if="currentResult.valueType === 'ENUM'" type="primary" size="small">
                  {{ currentResult.tagValue }}
                </el-tag>
                <span v-else>{{ currentResult.tagValue || '-' }}</span>
              </span>
            </div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">打标信息</div>
          <div class="detail-grid">
            <div class="detail-item detail-item--full">
              <span class="detail-label">置信度</span>
              <span class="detail-value detail-value--confidence">
                <el-progress
                  :percentage="Math.round(Number(currentResult.confidence) * 100)"
                  :color="confidenceColor(Number(currentResult.confidence))"
                  :width="90"
                  :stroke-width="8"
                  style="max-width: 200px"
                />
                <span class="confidence-text">
                  {{ (Number(currentResult.confidence) * 100).toFixed(1) }}%
                </span>
              </span>
            </div>
            <div class="detail-item">
              <span class="detail-label">来源</span>
              <span class="detail-value">
                <el-tag class="portal-status-chip" :type="sourceTagType(currentResult.resultSource)" size="small">
                  {{ sourceLabel(currentResult.resultSource) }}
                </el-tag>
              </span>
            </div>
            <div class="detail-item">
              <span class="detail-label">标签版本</span>
              <span class="detail-value">{{ currentResult.tagTreeVersion || '-' }}</span>
            </div>
            <div class="detail-item detail-item--full">
              <span class="detail-label">打标时间</span>
              <span class="detail-value">{{ formatTime(currentResult.createTime) }}</span>
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </AppDialog>
  </div>
</template>

<script lang="ts" setup>
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, reactive, watch, computed } from 'vue'
import dayjs from 'dayjs'
import type { LabelingResultVO } from '@/types/label/labeling-result'
import { getCategoryChildren } from '@/api/label/catalog'
import { getTagsByCategoryCode, getLabelingResultPage, getResultSourceList } from '@/api/label/labeling-result'
import type { CatalogCategory } from '@/types/label/catalog'
import { getRecentDaysRange, formatToDateTime } from '@/utils/dateUtil'
import zhCn from 'element-plus/es/locale/lang/zh-cn'

// 局部覆盖 date-picker 面板底部"清空"按钮文案为"重置"
const datePickerLocale = {
  ...zhCn,
  el: {
    ...zhCn.el,
    datepicker: {
      ...zhCn.el.datepicker,
      clear: '重置'
    }
  }
}

defineOptions({ name: 'LabelLabelingResult' })

interface FilterState {
  categoryCode: string | null
  tagCode: string | null
  tagValues: string[]
  tagValueOperator: string
  tagValueNum: string
  entityType: string | null
  entityId: string
  source: string | null
  createTimeRange: [string, string] | null
}

const loading = ref(false)
const filteredResults = ref<LabelingResultVO[]>([])
const detailVisible = ref(false)
const currentResult = ref<LabelingResultVO | null>(null)

// 游标分页
const pageSize = ref(10)
const currentPage = ref(1)
const hasNext = ref(false)
const nextCursor = ref<string | undefined>(undefined)
const prevCursor = ref<string | undefined>(undefined)

// 表格高度随窗口自适应
const tableRef = ref<{ doLayout?: () => void } | null>(null)

function updateTableHeight() { void nextTick(() => tableRef.value?.doLayout?.()) }

// 标签下拉
const tagOptions = ref<Array<{ tagCode: string; tagName: string; valueType?: string; valueConfig?: string[]; valueUnit?: string }>>([])
const tagLoading = ref(false)

// 来源下拉（接口动态返回）
const sourceOptions = ref<Array<{ code: string; name: string }>>([])

const filter: FilterState = reactive({
  categoryCode: null,
  tagCode: null,
  tagValues: [],
  tagValueOperator: 'eq',
  tagValueNum: '',
  entityType: null,
  entityId: '',
  source: null,
  createTimeRange: getRecentDaysRange(7)
})

// 当前选中标签的值类型 / 枚举值 / 单位
const currentTagValueType = computed(() => {
  if (!filter.tagCode) return ''
  const tag = tagOptions.value.find((t) => t.tagCode === filter.tagCode)
  return tag?.valueType || ''
})
const currentTagValueConfig = computed(() => {
  if (!filter.tagCode) return []
  const tag = tagOptions.value.find((t) => t.tagCode === filter.tagCode)
  return tag?.valueConfig || []
})
const currentTagValueUnit = computed(() => {
  if (!filter.tagCode) return ''
  const tag = tagOptions.value.find((t) => t.tagCode === filter.tagCode)
  return tag?.valueUnit || ''
})

// 日期范围选择器：限制最大跨度为一年
// pickerStartDate：追踪面板上实时选中的开始日期（calendar-change 在每次点击日期时触发，包括只选了第一个）
const pickerStartDate = ref<Date | null>(null)

function handleCalendarChange(val: [Date, Date] | null) {
  // val[0] 是面板上已点击的日期（可能只有一个，第二个为 null/undefined）
  if (val && val[0]) {
    pickerStartDate.value = val[0]
  } else {
    pickerStartDate.value = null
  }
}

function disabledDate(time: Date) {
  // 优先使用面板实时选中的开始日期，其次使用 v-model 已确认的值
  const start = pickerStartDate.value || (filter.createTimeRange && filter.createTimeRange[0] ? new Date(filter.createTimeRange[0]) : null)
  if (start) {
    const oneYearLater = dayjs(start).add(1, 'year').valueOf()
    const oneYearBefore = dayjs(start).subtract(1, 'year').valueOf()
    // 双向限制：超过开始日期一年之后 和 早于开始日期一年之前 的日期都禁用
    return time.getTime() > oneYearLater || time.getTime() < oneYearBefore
  }
  return false
}

function handleRangeChange(val: [string, string] | null) {
  // 选择完成后清空面板临时状态
  pickerStartDate.value = null
  // 清空时恢复为默认值（近一周），保持 UI 与请求参数一致
  if (!val) {
    filter.createTimeRange = getRecentDaysRange(7)
    return
  }
  if (val[0] && val[1]) {
    const start = dayjs(val[0])
    const end = dayjs(val[1])
    const maxEnd = start.add(1, 'year')
    const minStart = end.subtract(1, 'year')
    let newStart = val[0]
    let newEnd = val[1]
    // 结束日期超过一年 → 截断结束日期
    if (end.isAfter(maxEnd)) {
      newEnd = formatToDateTime(maxEnd)
    }
    // 开始日期早于结束日期-1年 → 截断开始日期
    if (start.isBefore(minStart)) {
      newStart = formatToDateTime(minStart)
    }
    if (newStart !== val[0] || newEnd !== val[1]) {
      filter.createTimeRange = [newStart, newEnd]
    }
  }
}

// 树配置：目录节点字段映射 + 叶子判断 + 非叶子禁选
const treeProps = {
  label: 'categoryName',
  children: 'children',
  isLeaf: (data: CatalogCategory) => !data.hasChildren,
  disabled: (data: CatalogCategory) => !!data.hasChildren
}

/**
 * 非叶子节点点击文字时触发：
 * 通过 @click.stop 阻止 el-tree-select 内部选中逻辑，
 * 手动找到当前节点的展开箭头并触发原生 click，复用 el-tree 的展开/收起流程（含懒加载）
 */
function toggleExpand(event: MouseEvent) {
  const target = event.target as HTMLElement
  const content = target.closest('.el-tree-node__content')
  const expandIcon = content?.querySelector('.el-tree-node__expand-icon') as HTMLElement | null
  expandIcon?.click()
}

// 懒加载目录树节点
// 参数类型与 EP LoadFunction 兼容（Node.data 是 TreeNodeData，不能收窄为 CatalogCategory）
async function loadCategoryNode(node: any, resolve: (data: any) => void) {
  const data = node.data as CatalogCategory | undefined
  const parentCode = node.level === 0 ? '' : (data?.categoryCode ?? '')
  try {
    const children = await getCategoryChildren(parentCode, 'ACTIVE')
    resolve(children || [])
  } catch {
    resolve([])
  }
}

const restoringQuery = ref(false)
const resultUrlState = reactive({ ...toRefs(filter), pageSize })
const { syncToUrl: syncResultToUrl } = useUrlTableState(resultUrlState, { onRestore: () => {
  restoringQuery.value = true
  void nextTick(async () => {
    try { if (filter.categoryCode) await loadTags() } finally { restoringQuery.value = false }
    await doSearch()
  })
}})

// 选中目录节点时加载该目录下的标签（通过 watch 监听 v-model 变化）
watch(
  () => filter.categoryCode,
  async (newCode) => {
    if (restoringQuery.value) return
    filter.tagCode = null
    if (newCode) {
      await loadTags()
    } else {
      tagOptions.value = []
    }
  }
)

// 切换标签时清空标签值相关字段
watch(
  () => filter.tagCode,
  () => {
    if (restoringQuery.value) return
    filter.tagValues = []
    filter.tagValueOperator = 'eq'
    filter.tagValueNum = ''
  }
)

// 查询按钮统一应用筛选；修改控件仅更新表单。
async function loadTags() {
  if (!filter.categoryCode) {
    tagOptions.value = []
    return
  }
  tagLoading.value = true
  try {
    tagOptions.value = await getTagsByCategoryCode(filter.categoryCode)
  } finally {
    tagLoading.value = false
  }
}

// 加载来源下拉
async function loadSourceList() {
  try {
    sourceOptions.value = await getResultSourceList()
  } catch {
    sourceOptions.value = []
  }
}

const VALUE_TYPE: Record<string, 'primary' | 'success' | 'warning'> = { ENUM: 'primary', NUMBER: 'success', STRING: 'warning' }

// 实体类型颜色池（任意字符串通过哈希稳定映射到其中一个颜色）
const ENTITY_COLORS = ['var(--app-color-primary)', 'var(--app-color-success)', 'var(--app-color-warning)', 'var(--app-color-error)', 'var(--app-color-primary)', 'var(--app-color-cyan)', 'var(--app-color-magenta)', 'var(--app-color-success)']

function entityColor(entityType: string): string {
  if (!entityType) return 'var(--app-color-primary)'
  let hash = 0
  for (let i = 0; i < entityType.length; i++) {
    hash = entityType.charCodeAt(i) + ((hash << 5) - hash)
  }
  return ENTITY_COLORS[Math.abs(hash) % ENTITY_COLORS.length]
}

// 来源标签颜色池（任意 code 通过哈希稳定映射到一个 el-tag 类型）
const SOURCE_TAG_TYPES = ['primary', 'success', 'warning', 'danger', 'info'] as const

function sourceLabel(s: string | number) {
  const code = String(s)
  return sourceOptions.value.find((it) => it.code === code)?.name || code
}

function sourceTagType(s: string | number) {
  const code = String(s)
  let hash = 0
  for (let i = 0; i < code.length; i++) {
    hash = code.charCodeAt(i) + ((hash << 5) - hash)
  }
  return SOURCE_TAG_TYPES[Math.abs(hash) % SOURCE_TAG_TYPES.length]
}
function valueTypeTagType(t: string | number) { return VALUE_TYPE[String(t)] || 'info' }

function confidenceColor(c: number) {
  if (c >= 0.95) return 'var(--app-color-success)'
  if (c >= 0.85) return 'var(--app-color-warning)'
  return 'var(--app-color-error)'
}

// 格式化时间戳（毫秒）→ YYYY-MM-DD HH:mm:ss；空值返回 '-'
function formatTime(ts?: number): string {
  if (!ts) return '-'
  return formatToDateTime(ts)
}

async function loadData(direction: 'NEXT' | 'PREV' = 'NEXT') {
  syncResultToUrl()
  loading.value = true
  try {
    // 从筛选条件获取时间范围，为空时使用近一周作为兜底（API 必填参数）
    const timeRange = filter.createTimeRange || getRecentDaysRange(7)
    const [createTimeStart, createTimeEnd] = timeRange
    // 拼接标签值参数
    let tagValue: string | undefined
    let tagValueOperator: string | undefined
    if (filter.tagCode) {
      if (currentTagValueType.value === 'ENUM' && filter.tagValues.length > 0) {
        tagValue = filter.tagValues.join(',')
      } else if (currentTagValueType.value === 'NUMBER' && filter.tagValueNum !== '') {
        tagValue = filter.tagValueNum
        tagValueOperator = filter.tagValueOperator
      }
    }
    const res = await getLabelingResultPage({
      pageSize: pageSize.value,
      cursor: direction === 'NEXT' ? nextCursor.value : prevCursor.value,
      direction,
      categoryCode: filter.categoryCode || undefined,
      tagCode: filter.tagCode || undefined,
      tagValue,
      tagValueOperator,
      entityType: filter.entityType || undefined,
      entityId: filter.entityId || undefined,
      source: filter.source || undefined,
      createTimeStart,
      createTimeEnd
    })
    filteredResults.value = res.records
    hasNext.value = res.hasNext
    nextCursor.value = res.nextCursor
    prevCursor.value = res.prevCursor
    // 数据渲染后重新测量高度并触发布局，确保首次进入也能正确出现内部滚动条
    nextTick(() => {
      updateTableHeight()
    })
  } finally {
    loading.value = false
  }
}

function resetPagination() {
  currentPage.value = 1
  nextCursor.value = undefined
  prevCursor.value = undefined
  hasNext.value = false
}

async function doSearch() {
  resetPagination()
  await loadData('NEXT')
}

function resetFilter() {
  filter.categoryCode = null
  filter.tagCode = null
  filter.tagValues = []
  filter.tagValueOperator = 'eq'
  filter.tagValueNum = ''
  filter.entityType = null
  filter.entityId = ''
  filter.source = null
  filter.createTimeRange = getRecentDaysRange(7)
  tagOptions.value = []
  pickerStartDate.value = null
  resetPagination()
  loadData('NEXT')
}

function handlePrev() {
  if (!prevCursor.value) return
  currentPage.value--
  loadData('PREV')
}

function handleNext() {
  if (!hasNext.value) return
  currentPage.value++
  loadData('NEXT')
}

function handleSizeChange(size: number) {
  pageSize.value = size
  doSearch()
}

function viewDetail(row: LabelingResultVO) {
  currentResult.value = row
  detailVisible.value = true
}

loadSourceList()
void (async () => { if (filter.categoryCode) await loadTags(); await loadData() })()
</script>

<style scoped lang="scss">
.page-header {
  margin-bottom: var(--app-space-16);
}

.page-header h2 {
  font-size: var(--app-font-size-xl);
  font-weight: 600;
  color: var(--app-color-text);
  margin-bottom: var(--app-space-4);
}

.page-header p {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size);
  margin: 0;
}

.search-area {
  margin-bottom: var(--app-space-16);
  padding: var(--app-space-16) var(--app-space-20);
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  box-shadow: var(--app-shadow-none);
  transition: box-shadow 0.2s ease;

  &:hover {
    box-shadow: var(--app-shadow-none);
  }
}

.entity-type-chip {
  --el-tag-text-color: var(--entity-color);
  --el-tag-bg-color: color-mix(in srgb, var(--entity-color) 10%, var(--app-color-bg-container));
}

.entity-id {
  margin-top: var(--app-space-2);
  overflow: hidden;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* NUMBER 类型：比较符 + 数字输入一体化 */
.field-tag-value--number {
  display: flex;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  height: 32px;
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  overflow: hidden;
  transition: all 0.2s ease;

  &:hover {
    background: var(--app-color-bg-container);
    border-color: var(--app-color-border);
  }

  &:focus-within {
    background: var(--app-color-bg-container);
    border-color: var(--app-color-primary);
  }

  .tag-value-operator {
    flex: 0 0 56px;
    width: 56px;
    height: 100%;
    cursor: pointer;

    :deep(.el-select) {
      width: 100%;
      height: 100%;
    }

    :deep(.el-select__wrapper) {
      width: 100%;
      min-height: auto;
      height: 100% !important;
      padding: 0 !important;
      box-shadow: none !important;
      background: transparent;
      border-radius: 0;
      border: none;
      display: flex;
      align-items: center;
      justify-content: center;

      &:hover {
        box-shadow: none !important;
      }
    }

    /* 选中值/占位符文字（覆盖 EP 各种类名） */
    :deep(.el-select__selected-item),
    :deep(.el-select__placeholder),
    :deep(.el-select__wrapper .el-select__selected-item),
    :deep(.el-select__wrapper span) {
      font-size: var(--app-font-size-lg) !important;
      font-weight: 700 !important;
      color: var(--app-color-primary) !important;
      line-height: 1 !important;
      text-align: center;
    }

    :deep(.el-select__caret),
    :deep(.el-select__suffix),
    :deep(.el-select__suffix-inner) {
      display: none !important;
    }
  }

  .tag-value-input {
    flex: 1;
    min-width: 0;
    height: 100%;

    :deep(.el-input) {
      height: 100%;
    }

    :deep(.el-input__wrapper) {
      height: 100%;
      border-radius: 0;
      box-shadow: none !important;
      background: transparent;
      border: none;
      border-left: 1px solid var(--app-color-border);
      padding: 0 var(--app-space-8);

      &:hover {
        background: transparent;
        box-shadow: none !important;
      }

      &.is-focus {
        background: transparent;
        box-shadow: none !important;
      }
    }
  }
}

.pagination-wrapper {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--app-space-12);
  flex-wrap: wrap;

  .pagination-page-text {
    font-size: var(--app-font-size);
    color: var(--app-color-text-secondary);
    min-width: 56px;
    text-align: center;
  }
}

/* 详情弹框样式 */
.detail-dialog {
  :deep(.el-dialog__header) {
    padding: var(--app-space-20) var(--app-space-24) var(--app-space-16);
    margin-right: 0;
    border-bottom: 1px solid var(--app-color-border-secondary);
  }

  :deep(.el-dialog__title) {
    font-size: var(--app-font-size-lg);
    font-weight: 600;
    color: var(--app-color-text);
  }

  :deep(.el-dialog__body) {
    padding: var(--app-space-20) var(--app-space-24);
    max-height: 65vh;
    overflow-y: auto;
  }

  :deep(.el-dialog__footer) {
    padding: var(--app-space-12) var(--app-space-24) var(--app-space-20);
    border-top: 1px solid var(--app-color-border-secondary);
  }
}

.detail-section {
  margin-bottom: var(--app-space-20);

  &:last-child {
    margin-bottom: 0;
  }
}

.detail-section-title {
  font-size: var(--app-font-size-description);
  font-weight: 600;
  color: var(--app-color-primary);
  margin-bottom: var(--app-space-10);
  padding-left: var(--app-space-8);
  border-left: 3px solid var(--app-color-primary-border);
  line-height: 1;
}

.detail-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--app-space-12) var(--app-space-16);
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-12);
}

.detail-item {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  min-width: 0;

  &--full {
    grid-column: 1 / -1;
  }
}

.detail-label {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
  font-weight: 500;
}

.detail-value {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
  word-break: break-all;
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  flex-wrap: wrap;
}

.detail-value--confidence {
  align-items: center;
}

.confidence-text {
  font-size: var(--app-font-size-description);
  font-weight: 600;
  color: var(--app-color-primary);
}

.code-tag {
  font-size: var(--app-font-size-sm);
  background: var(--app-color-primary-bg);
  color: var(--app-color-primary);
  padding: var(--app-space-2) var(--app-space-8);
  border-radius: var(--app-radius);
  font-family: var(--app-font-mono);
}
</style>

<style lang="scss">
/* 目录树下拉弹框样式（非 scoped，作用于 popper） */
.category-tree-select-popper {
  width: 360px !important;
  max-width: 90vw;

  .el-tree {
    padding: var(--app-space-8) var(--app-space-4);

    .el-tree-node {
      .el-tree-node__content {
        height: 34px;
        padding-left: var(--app-space-8) !important;
        border-radius: var(--app-radius);
        transition: background-color 0.2s;

        &:hover {
          background-color: var(--app-color-fill-alter);
        }
      }

      /* 选中态 */
      .el-tree-node__content.is-checked {
        background-color: var(--app-color-primary-bg);
        color: var(--app-color-primary);
        font-weight: 500;
      }

      /* 非叶子节点禁用选择，但仍可展开 */
      .el-tree-node__content.is-disabled {
        cursor: pointer !important;

        .el-tree-node__label {
          color: var(--app-color-text);
          font-weight: 500;
        }

        &:hover {
          background-color: var(--app-color-fill-alter);
        }

        /* 移除 disabled 的 checkbox（如果有） */
        .el-checkbox {
          display: none;
        }
      }

      .el-tree-node__label {
        font-size: var(--app-font-size-description);
        color: var(--app-color-primary);
        padding-left: var(--app-space-6);
      }

      /* 展开箭头 */
      .el-tree-node__expand-icon {
        color: var(--app-color-primary);
        font-size: var(--app-font-size-sm);

        &.expanded {
          transform: rotate(90deg);
        }
      }

      /* 自定义节点文字（替代原 .el-tree-node__label） */
      .tree-label {
        font-size: var(--app-font-size-description);
        color: var(--app-color-primary);
        padding-left: var(--app-space-6);
      }

      /* 非叶子节点：可点击展开，宽度撑满整行覆盖文字后空白区域 */
      .tree-label--parent {
        cursor: pointer;
        flex: 1;
        display: inline-block;
        width: 100%;
        height: 100%;
      }

      /* 非叶子节点禁用态文字样式（disabled） */
      .el-tree-node__content.is-disabled .tree-label {
        color: var(--app-color-text);
        font-weight: 500;
      }

      /* 选中态文字样式 */
      .el-tree-node__content.is-checked .tree-label {
        color: var(--app-color-primary);
        font-weight: 500;
      }
    }
  }

  /* 搜索框（filterable） */
  .el-tree-select__filter {
    padding: var(--app-space-8) var(--app-space-12);
    border-bottom: 1px solid var(--app-color-border);
    margin-bottom: var(--app-space-4);

    .el-input__wrapper {
      border-radius: var(--app-radius);
    }
  }
}
</style>
