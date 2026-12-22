<template>
  <AppDialog v-model="visible" :title="'版本详情 - ' + (record?.versionCode || '')" width="820px" top="5vh">
    <div v-loading="detailLoading">
      <template v-if="record">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="版本号">{{ record.versionCode }}</el-descriptions-item>
          <el-descriptions-item label="版本名称">{{ record.versionName }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag class="portal-status-chip" :type="statusType" size="small">{{ statusText }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="是否生效">
            <el-tag class="portal-status-chip" :type="record.isActive === 1 ? 'success' : 'info'" size="small">
              {{ record.isActive === 1 ? '是' : '否' }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="创建者">{{ record.creator || '-' }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ formatTime(record.createTime) }}</el-descriptions-item>
          <el-descriptions-item label="审核人">{{ record.reviewer || '待审核' }}</el-descriptions-item>
          <el-descriptions-item label="审核时间">{{ formatTime(record.reviewTime) }}</el-descriptions-item>
          <el-descriptions-item label="发布时间">{{ formatTime(record.publishedTime) }}</el-descriptions-item>
          <el-descriptions-item label="目录/标签数">{{ record.totalCategories ?? 0 }} / {{ record.totalTags ?? 0 }}</el-descriptions-item>
          <el-descriptions-item label="版本说明" :span="2">{{ record.description || '-' }}</el-descriptions-item>
          <el-descriptions-item v-if="record.status === 3" label="驳回原因" :span="2">
            <el-text type="danger">{{ record.rejectReason || '-' }}</el-text>
          </el-descriptions-item>
        </el-descriptions>

        <el-divider style="border-top-color: var(--app-color-border)">
          <span style="font-size: var(--app-font-size-description);color: var(--app-color-text-secondary);font-weight: 500;">版本变更差异</span>
        </el-divider>

        <div v-loading="false">
          <template v-if="diff">
            <el-row :gutter="16" class="diff-stat-row">
              <el-col :span="8">
                <el-statistic title="新增" :value="addedCount" :value-style="{ color: 'var(--app-color-success)' }" />
              </el-col>
              <el-col :span="8">
                <el-statistic title="修改" :value="modifiedCount" :value-style="{ color: 'var(--app-color-warning)' }" />
              </el-col>
              <el-col :span="8">
                <el-statistic title="删除" :value="removedCount" :value-style="{ color: 'var(--app-color-error)' }" />
              </el-col>
            </el-row>

            <div class="diff-tabs-row">
              <el-tabs v-model="activeTab" class="diff-tabs">
                <el-tab-pane label="目录变更" name="category">
                  <div class="diff-list">
                    <!-- 新增目录 -->
                    <div v-for="cat in diff.added.categories" :key="'ac' + cat.categoryCode" class="diff-item diff-added">
                      <el-tag class="portal-status-chip" size="small" type="success">新增</el-tag>
                      <span class="diff-item-name">{{ cat.categoryName }}</span>
                      <span class="diff-item-code">({{ cat.categoryCode }})</span>
                    </div>
                    <!-- 修改目录 -->
                    <div v-for="cat in diff.modified.categories" :key="'mc' + (cat.categoryCode || '')" class="diff-item diff-modified">
                      <div class="diff-modified-head">
                        <el-tag class="portal-status-chip" size="small" type="warning">修改</el-tag>
                        <span class="diff-item-name">{{ cat.newValue?.categoryName || cat.oldValue?.categoryName }}</span>
                        <span class="diff-item-code">({{ cat.categoryCode }})</span>
                      </div>
                      <div class="diff-modified-body">
                        <div v-for="change in getCategoryChanges(cat)" :key="change.field" class="diff-change-box">
                          <div class="diff-change-label">{{ change.label }}</div>
                          <div class="diff-change-values">
                            <span class="diff-change-old">{{ change.old }}</span>
                            <span class="diff-change-arrow">→</span>
                            <span class="diff-change-new">{{ change.new }}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <!-- 删除目录 -->
                    <div v-for="cat in diff.removed.categories" :key="'rc' + cat.categoryCode" class="diff-item diff-removed">
                      <el-tag class="portal-status-chip" size="small" type="danger">删除</el-tag>
                      <span class="diff-item-name">{{ cat.categoryName }}</span>
                      <span class="diff-item-code">({{ cat.categoryCode }})</span>
                    </div>
                    <el-empty v-if="isCategoryEmpty" description="暂无目录变更" :image-size="60" />
                  </div>
                </el-tab-pane>

                <el-tab-pane label="标签变更" name="tag">
                  <div class="diff-list">
                    <!-- 新增标签 -->
                    <div v-for="tag in diff.added.tags" :key="'at' + tag.tagCode" class="diff-item diff-added">
                      <el-tag class="portal-status-chip" size="small" type="success">新增</el-tag>
                      <span class="diff-item-name">{{ tag.tagName }}</span>
                      <span class="diff-item-code">({{ tag.tagCode }})</span>
                    </div>
                    <!-- 修改标签 -->
                    <div v-for="tag in diff.modified.tags" :key="'mt' + (tag.tagCode || '')" class="diff-item diff-modified">
                      <div class="diff-modified-head">
                        <el-tag class="portal-status-chip" size="small" type="warning">修改</el-tag>
                        <span class="diff-item-name">{{ tag.newValue?.tagName || tag.oldValue?.tagName }}</span>
                        <span class="diff-item-code">({{ tag.tagCode }})</span>
                      </div>
                      <div class="diff-modified-body">
                        <div v-for="change in getTagChanges(tag)" :key="change.field" class="diff-change-box">
                          <div class="diff-change-label">{{ change.label }}</div>
                          <div class="diff-change-values">
                            <span class="diff-change-old">{{ change.old }}</span>
                            <span class="diff-change-arrow">→</span>
                            <span class="diff-change-new">{{ change.new }}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <!-- 删除标签 -->
                    <div v-for="tag in diff.removed.tags" :key="'rt' + tag.tagCode" class="diff-item diff-removed">
                      <el-tag class="portal-status-chip" size="small" type="danger">删除</el-tag>
                      <span class="diff-item-name">{{ tag.tagName }}</span>
                      <span class="diff-item-code">({{ tag.tagCode }})</span>
                    </div>
                    <el-empty v-if="isTagEmpty" description="暂无标签变更" :image-size="60" />
                  </div>
                </el-tab-pane>
              </el-tabs>
              <div v-if="currentMode === 'review'" class="review-actions">
                <el-button size="small" type="success" :icon="Check" @click="handleApprove">审核通过</el-button>
                <el-button size="small" type="danger" :icon="Close" plain @click="handleReject">驳回</el-button>
              </div>
            </div>
          </template>
          <el-empty v-else description="暂无差异数据" />
        </div>
      </template>
    </div>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, computed } from 'vue'
import dayjs from 'dayjs'
import { Check, Close } from '@element-plus/icons-vue'
import type { VersionVO, VersionDetail, VersionPublishedDiff, DiffModifiedItem } from '@/types/label/version'
import { getVersionDetail } from '@/api/label/version'
import { ElMessage } from 'element-plus'

defineOptions({ name: 'LabelVersionDetailDialog' })

const props = defineProps<{
  mode?: 'view' | 'review'
}>()

const emit = defineEmits<{
  approve: [row: VersionVO]
  reject: [row: VersionVO]
}>()

const visible = ref(false)
const detailLoading = ref(false)
const record = ref<VersionDetail | null>(null)
const diff = ref<VersionPublishedDiff | null>(null)
const activeTab = ref<'category' | 'tag'>('category')
const currentMode = ref<'view' | 'review'>('view')

const STATUS_MAP: Record<number, { text: string; type: 'info' | 'warning' | 'success' | 'danger' }> = {
  0: { text: '草稿', type: 'info' },
  1: { text: '待审核', type: 'warning' },
  2: { text: '已发布', type: 'success' },
  3: { text: '已驳回', type: 'danger' },
  4: { text: '已废弃', type: 'info' },
}

const statusText = computed(() => STATUS_MAP[record.value?.status ?? 0]?.text ?? '')
const statusType = computed(() => STATUS_MAP[record.value?.status ?? 0]?.type ?? 'info')

const isCategoryEmpty = computed(() => {
  if (!diff.value) return true
  return (
    diff.value.added.categories.length === 0 &&
    diff.value.modified.categories.length === 0 &&
    diff.value.removed.categories.length === 0
  )
})

// 统计：合并目录 + 标签的增删改数量
const addedCount = computed(() =>
  (diff.value?.added.categories.length || 0) + (diff.value?.added.tags.length || 0)
)
const modifiedCount = computed(() =>
  (diff.value?.modified.categories.length || 0) + (diff.value?.modified.tags.length || 0)
)
const removedCount = computed(() =>
  (diff.value?.removed.categories.length || 0) + (diff.value?.removed.tags.length || 0)
)

const isTagEmpty = computed(() => {
  if (!diff.value) return true
  return (
    diff.value.added.tags.length === 0 &&
    diff.value.modified.tags.length === 0 &&
    diff.value.removed.tags.length === 0
  )
})

// 时间格式化：支持 number(毫秒时间戳) / string / null
function formatTime(ts: number | string | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '-'
  const n = typeof ts === 'number' ? ts : Number(ts)
  if (isNaN(n)) return String(ts)
  return dayjs(n).format('YYYY-MM-DD HH:mm:ss')
}

// ── 字段对比工具 ──

// 标签字段中文名映射
const TAG_FIELD_LABELS: Record<string, string> = {
  tagName: '标签名称',
  valueType: '值类型',
  valueConfig: '值配置',
  valueUnit: '值单位',
  description: '描述',
  status: '状态',
  categoryCode: '所属目录'
}

// 目录字段中文名映射
const CATEGORY_FIELD_LABELS: Record<string, string> = {
  categoryName: '目录名称',
  sortOrder: '排序',
  description: '描述',
  status: '状态'
}

// 状态码 → 中文
const STATUS_LABELS: Record<number, string> = {
  0: '草稿',
  1: '待审核',
  2: '已发布',
  3: '已驳回',
  4: '已废弃'
}

// 值类型 → 中文
const VALUE_TYPE_LABELS: Record<string, string> = {
  ENUM: '枚举',
  NUMBER: '数值',
  STRING: '文本',
  BOOL: '布尔'
}

// 将任意值转为展示字符串（处理 null / 数组 / 对象）
function formatValue(val: any, field?: string): string {
  if (val === null || val === undefined) return '-'
  if (field === 'status') return STATUS_LABELS[val as number] ?? String(val)
  if (field === 'valueType') return VALUE_TYPE_LABELS[val as string] ?? String(val)
  if (Array.isArray(val)) return val.length === 0 ? '[]' : val.join(', ')
  if (typeof val === 'object') {
    // valueConfig 为 NUMBER 类型 {min, max}
    const obj = val as { min?: number; max?: number }
    return `min: ${obj.min ?? '-'}, max: ${obj.max ?? '-'}`
  }
  return String(val)
}

// 对比标签的新旧值，返回变化的字段列表
function getTagChanges(item: DiffModifiedItem<any>): Array<{ field: string; label: string; old: string; new: string }> {
  const oldVal = item.oldValue || {}
  const newVal = item.newValue || {}
  const changes: Array<{ field: string; label: string; old: string; new: string }> = []
  for (const field of Object.keys(TAG_FIELD_LABELS)) {
    const o = oldVal[field]
    const n = newVal[field]
    if (!isEqual(o, n)) {
      changes.push({
        field,
        label: TAG_FIELD_LABELS[field],
        old: formatValue(o, field),
        new: formatValue(n, field)
      })
    }
  }
  return changes
}

// 对比目录的新旧值
function getCategoryChanges(item: DiffModifiedItem<any>): Array<{ field: string; label: string; old: string; new: string }> {
  const oldVal = item.oldValue || {}
  const newVal = item.newValue || {}
  const changes: Array<{ field: string; label: string; old: string; new: string }> = []
  for (const field of Object.keys(CATEGORY_FIELD_LABELS)) {
    const o = oldVal[field]
    const n = newVal[field]
    if (!isEqual(o, n)) {
      changes.push({
        field,
        label: CATEGORY_FIELD_LABELS[field],
        old: formatValue(o, field),
        new: formatValue(n, field)
      })
    }
  }
  return changes
}

// 简单相等判断（支持数组、对象浅比较）
function isEqual(a: any, b: any): boolean {
  if (a === b) return true
  if (a == null && b == null) return true
  if (a == null || b == null) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    return a.every((v, i) => v === b[i])
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    if (ka.length !== kb.length) return false
    return ka.every((k) => a[k] === b[k])
  }
  return false
}

// 打开弹框：调用真实详情接口
const open = async (row: VersionVO, mode: 'view' | 'review' = 'view') => {
  visible.value = true
  currentMode.value = mode
  detailLoading.value = true
  record.value = null
  diff.value = null
  activeTab.value = 'category'
  if (!row.versionCode) {
    ElMessage.error('版本号缺失，无法获取详情')
    detailLoading.value = false
    return
  }
  try {
    const detail = await getVersionDetail(row.versionCode)
    record.value = detail
    diff.value = detail.publishedDiff ?? null
  } catch (e) {
    console.error('[VersionDetail] 获取详情失败', e)
    ElMessage.error('获取版本详情失败')
  } finally {
    detailLoading.value = false
  }
}

// 关闭弹框
const close = () => {
  visible.value = false
}

// 审核通过：emit 给父组件处理
const handleApprove = () => {
  if (!record.value) return
  emit('approve', record.value)
}

// 驳回：emit 给父组件处理
const handleReject = () => {
  if (!record.value) return
  emit('reject', record.value)
}

defineExpose({ open, close })
</script>

<style scoped lang="scss">
.diff-stat-row {
  margin-bottom: var(--app-space-12);
  text-align: center;

  :deep(.el-statistic) {
    text-align: center;
  }

  :deep(.el-statistic__head) {
    justify-content: center;
  }

  :deep(.el-statistic__content) {
    justify-content: center;
  }
}

.diff-tabs {
  margin-top: var(--app-space-8);
  flex: 1;

  :deep(.el-tabs__header) {
    margin-bottom: var(--app-space-12);
  }
}

.diff-tabs-row {
  position: relative;
}

.review-actions {
  position: absolute;
  right: 0;
  top: 10px;
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
}

.diff-list {
  max-height: 320px;
  overflow-y: auto;
  padding-right: var(--app-space-4);
}

.diff-item {
  padding: var(--app-space-10) var(--app-space-12);
  margin-bottom: var(--app-space-8);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-description);
  transition: all 0.2s ease;

  &:hover {
    transform: translateX(2px);
  }
}

.diff-added {
  background: var(--app-color-success-bg);
  border-left: 3px solid var(--app-color-success);
  color: var(--app-color-success);
}

.diff-modified {
  background: var(--app-color-warning-bg);
  border-left: 3px solid var(--app-color-warning-border);
  color: var(--app-color-warning);
}

.diff-removed {
  background: var(--app-color-bg-container);
  border-left: 3px solid var(--app-color-error-border);
  color: var(--app-color-error);
}

.diff-item-name {
  font-weight: 600;
  margin: 0 var(--app-space-6) 0 var(--app-space-8);
}

.diff-item-code {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}

.diff-modified-head {
  display: flex;
  align-items: center;
  margin-bottom: var(--app-space-8);
}

.diff-modified-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  padding-left: var(--app-space-4);
}

.diff-change-box {
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-8) var(--app-space-12);
  border: 1px solid var(--app-color-warning-border);
}

.diff-change-label {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-warning);
  font-weight: 600;
  margin-bottom: var(--app-space-4);
}

.diff-change-values {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  flex-wrap: wrap;
  word-break: break-all;
}

.diff-change-old {
  color: var(--app-color-text-secondary);
  text-decoration: line-through;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diff-change-arrow {
  color: var(--app-color-warning);
  font-weight: 700;
}

.diff-change-new {
  color: var(--app-color-warning);
  font-weight: 700;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
