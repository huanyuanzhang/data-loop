<template>
  <AppDialog
    v-model="visible"
    title="Clip 标签汇总"
    width="1080px"
    destroy-on-close
    @closed="clearSummaryState"
  >
    <div class="tag-summary">
      <el-tabs v-model="activeTab" class="tag-summary__tabs">
        <el-tab-pane label="标签汇总" name="summary" v-loading="summaryTab.loading">
          <el-alert
            v-if="summaryTab.summary?.truncated"
            type="warning"
            :closable="false"
            show-icon
            class="tag-summary__alert"
            title="标签数量较多，当前仅展示部分结果"
          />
          <div class="tag-summary__filters">
            <div class="tag-summary__filter">
              <span class="tag-summary__filter-label">标签</span>
              <el-select v-model="summaryTab.tagFilter" placeholder="全部标签" filterable>
                <el-option label="全部标签" value="" />
                <el-option
                  v-for="option in summaryTab.tagOptions"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </div>
            <div class="tag-summary__filter">
              <span class="tag-summary__filter-label">打标级别</span>
              <el-select v-model="summaryTab.levelFilter" placeholder="全部级别">
                <el-option label="全部级别" value="" />
                <el-option label="Clip级" value="CLIP" />
                <el-option label="帧级" value="FRAME" />
              </el-select>
            </div>
            <div class="tag-summary__filter">
              <span class="tag-summary__filter-label">来源</span>
              <el-select v-model="summaryTab.sourceFilter" placeholder="全部来源">
                <el-option label="全部来源" value="" />
                <el-option
                  v-for="option in SOURCE_GROUPS"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </div>
          </div>

          <el-table
            v-if="summaryTab.rows.length"
            :data="summaryTab.rows"
            border
            max-height="520"
            row-key="key"
            class="tag-summary__table"
          >
            <el-table-column label="标签" min-width="300">
              <template #default="{ row }">
                <div class="tag-summary__tag">
                  <el-tag
                    class="portal-status-chip tag-summary__tag-chip"
                    size="small"
                    effect="light"
                  >
                    {{ row.title }}
                  </el-tag>
                  <span v-if="row.subtitle" class="tag-summary__tag-name">{{ row.subtitle }}</span>
                  <span v-if="row.group.categoryNamePath" class="tag-summary__tag-path">
                    <Icon icon="ep:folder" />
                    {{ row.group.categoryNamePath }}
                  </span>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="打标级别" width="100" align="center">
              <template #default="{ row }">
                <span class="tag-summary__level">{{ levelLabel(row.level) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="来源 / 状态" width="140" align="center" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="tag-summary__source">
                  <i class="tag-summary__source-dot" :style="{ background: row.source.color }"></i>
                  {{ row.source.label }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="帧 · 时间" min-width="230">
              <template #default="{ row }">
                <template v-if="row.segment">
                  <div class="tag-summary__frame-head">
                    <span class="tag-summary__frame-range">{{ frameRange(row.segment) }}</span>
                    <el-button
                      v-if="row.level === 'FRAME' && hasFrameRange(row.segment)"
                      link
                      type="primary"
                      size="small"
                      @click="openFrameDetail(row.group, row.segment)"
                    >详情</el-button>
                  </div>
                  <div
                    v-if="isSingleFrame(row.segment)"
                    class="tag-summary__frame-time"
                  >{{ formatFrameTime(row.segment.firstFrameTs) }}</div>
                  <template v-else>
                    <div class="tag-summary__frame-time">
                      起 {{ formatFrameTime(row.segment.firstFrameTs) }}
                    </div>
                    <div class="tag-summary__frame-time">
                      止 {{ formatFrameTime(row.segment.lastFrameTs) }}
                    </div>
                  </template>
                </template>
                <span v-else class="tag-summary__empty-value">-</span>
              </template>
            </el-table-column>
          </el-table>
          <el-empty
            v-else-if="!summaryTab.loading"
            :image-size="64"
            :description="summaryTab.emptyDescription"
          />
        </el-tab-pane>
        <el-tab-pane label="质量标签" name="quality" v-loading="qualityTab.loading">
          <el-alert
            v-if="qualityTab.summary?.truncated"
            type="warning"
            :closable="false"
            show-icon
            class="tag-summary__alert"
            title="标签数量较多，当前仅展示部分结果"
          />
          <div class="tag-summary__filters">
            <div class="tag-summary__filter">
              <span class="tag-summary__filter-label">标签</span>
              <el-select v-model="qualityTab.tagFilter" placeholder="全部标签" filterable>
                <el-option label="全部标签" value="" />
                <el-option
                  v-for="option in qualityTab.tagOptions"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </div>
            <div class="tag-summary__filter">
              <span class="tag-summary__filter-label">打标级别</span>
              <el-select v-model="qualityTab.levelFilter" placeholder="全部级别">
                <el-option label="全部级别" value="" />
                <el-option label="Clip级" value="CLIP" />
                <el-option label="帧级" value="FRAME" />
              </el-select>
            </div>
            <div class="tag-summary__filter">
              <span class="tag-summary__filter-label">来源</span>
              <el-select v-model="qualityTab.sourceFilter" placeholder="全部来源">
                <el-option label="全部来源" value="" />
                <el-option
                  v-for="option in SOURCE_GROUPS"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </div>
          </div>

          <el-table
            v-if="qualityTab.rows.length"
            :data="qualityTab.rows"
            border
            max-height="520"
            row-key="key"
            class="tag-summary__table"
          >
            <el-table-column label="标签" min-width="300">
              <template #default="{ row }">
                <div class="tag-summary__tag">
                  <el-tag
                    class="portal-status-chip tag-summary__tag-chip"
                    size="small"
                    effect="light"
                  >
                    {{ row.title }}
                  </el-tag>
                  <span v-if="row.subtitle" class="tag-summary__tag-name">{{ row.subtitle }}</span>
                  <span v-if="row.group.categoryNamePath" class="tag-summary__tag-path">
                    <Icon icon="ep:folder" />
                    {{ row.group.categoryNamePath }}
                  </span>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="打标级别" width="100" align="center">
              <template #default="{ row }">
                <span class="tag-summary__level">{{ levelLabel(row.level) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="来源 / 状态" width="140" align="center" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="tag-summary__source">
                  <i class="tag-summary__source-dot" :style="{ background: row.source.color }"></i>
                  {{ row.source.label }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="帧 · 时间" min-width="230">
              <template #default="{ row }">
                <template v-if="row.segment">
                  <div class="tag-summary__frame-head">
                    <span class="tag-summary__frame-range">{{ frameRange(row.segment) }}</span>
                    <el-button
                      v-if="row.level === 'FRAME' && hasFrameRange(row.segment)"
                      link
                      type="primary"
                      size="small"
                      @click="openFrameDetail(row.group, row.segment)"
                    >详情</el-button>
                  </div>
                  <div
                    v-if="isSingleFrame(row.segment)"
                    class="tag-summary__frame-time"
                  >{{ formatFrameTime(row.segment.firstFrameTs) }}</div>
                  <template v-else>
                    <div class="tag-summary__frame-time">
                      起 {{ formatFrameTime(row.segment.firstFrameTs) }}
                    </div>
                    <div class="tag-summary__frame-time">
                      止 {{ formatFrameTime(row.segment.lastFrameTs) }}
                    </div>
                  </template>
                </template>
                <span v-else class="tag-summary__empty-value">-</span>
              </template>
            </el-table-column>
          </el-table>
          <el-empty
            v-else-if="!qualityTab.loading"
            :image-size="64"
            :description="qualityTab.emptyDescription"
          />
        </el-tab-pane>
        <el-tab-pane label="目标物" name="targets">
          <div v-loading="targetLoading" class="target-list">
            <el-alert
              v-if="targetFailed"
              type="error"
              :closable="false"
              show-icon
              class="tag-summary__alert"
              title="目标物列表加载失败，请稍后重试"
            />
            <template v-else>
              <div class="tag-summary__filters">
                <div class="tag-summary__filter tag-summary__filter--keyword">
                  <span class="tag-summary__filter-label">标签搜索</span>
                  <el-input
                    v-model="targetKeywordInput"
                    placeholder="按标签名称或标签值搜索"
                    clearable
                  />
                </div>
              </div>
              <div v-if="targetRows.length" class="hit-frame__meta">
                共 {{ targetRows.length }} 个目标物
              </div>
              <div v-loading="targetFiltering" class="target-filter-body">
                <el-table
                  v-if="targetRows.length"
                  :data="targetRows"
                  border
                  max-height="440"
                  row-key="key"
                  class="hit-frame__table"
                >
                  <el-table-column label="目标物 ID" width="130" align="center">
                    <template #default="{ row }">{{ row.targetId || '-' }}</template>
                  </el-table-column>
                  <el-table-column label="目标物名称" width="140" show-overflow-tooltip>
                    <template #default="{ row }">
                      <span v-if="row.targetName">{{ row.targetName }}</span>
                      <span v-else class="tag-summary__empty-value">-</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="标签" min-width="260">
                    <template #default="{ row }">
                      <div v-if="row.tags.length" class="hit-frame__tags">
                        <el-tag
                          v-for="(tag, tagIndex) in row.tags"
                          :key="`${tag.tagCode || 'tag'}-${tagIndex}`"
                          class="portal-status-chip"
                          size="small"
                          effect="light"
                        >
                          {{ targetTagLabel(tag) }}
                        </el-tag>
                      </div>
                      <span v-else class="tag-summary__empty-value">-</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="来源" width="120" align="center" show-overflow-tooltip>
                    <template #default="{ row }">
                      <span v-if="row.resultSource" class="tag-summary__source">
                        <i
                          class="tag-summary__source-dot"
                          :style="{ background: sourceInfo(row.resultSource).color }"
                        ></i>
                        {{ sourceInfo(row.resultSource).label }}
                      </span>
                      <span v-else class="tag-summary__empty-value">-</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="帧范围" width="110" align="center">
                    <template #default="{ row }">{{ frameRange(row) }}</template>
                  </el-table-column>
                  <el-table-column label="首帧时间" min-width="160">
                    <template #default="{ row }">
                      <div v-if="row.firstFrameTs != null && row.firstFrameTs !== ''">
                        <div>{{ frameTimestampDate(row.firstFrameTs) }}</div>
                        <div>{{ frameTimestampTime(row.firstFrameTs) }}</div>
                      </div>
                      <span v-else class="tag-summary__empty-value">-</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="操作" width="100" align="center" fixed="right">
                    <template #default="{ row }">
                      <a
                        v-if="row.firstFrameTs && clipPath"
                        :href="buildClipViewUrl(row.firstFrameTs)"
                        target="_blank"
                        class="hit-frame__link"
                      >ClipView</a>
                      <span v-else class="tag-summary__empty-value">-</span>
                    </template>
                  </el-table-column>
                </el-table>
                <el-empty
                  v-else-if="!targetLoading"
                  :image-size="64"
                  :description="targetEmptyDescription"
                />
              </div>
            </template>
          </div>
        </el-tab-pane>
        <el-tab-pane v-if="hitFrameRequest" label="命中帧" name="hit-frame">
          <div v-loading="hitFrameLoading" class="hit-frame">
            <el-alert
              v-if="hitFrameFailed"
              type="error"
              :closable="false"
              show-icon
              class="tag-summary__alert"
              title="首尾帧加载失败，请稍后重试"
            />
            <template v-else>
              <div v-if="hitFrameRows.length" class="hit-frame__meta">
                共 {{ hitFrameRows.length }} 条命中范围
              </div>
              <el-table
                v-if="hitFrameRows.length"
                :data="hitFrameRows"
                border
                max-height="520"
                row-key="key"
                class="hit-frame__table"
              >
                <el-table-column label="目标物 ID" width="130" align="center">
                  <template #default="{ row }">{{ row.targetId || '-' }}</template>
                </el-table-column>
                <el-table-column label="条件标签" min-width="240">
                  <template #default="{ row }">
                    <div v-if="row.tags.length" class="hit-frame__tags">
                      <el-tag
                        v-for="(tag, tagIndex) in row.tags"
                        :key="`${tag.tagCode || 'tag'}-${tagIndex}`"
                        class="portal-status-chip"
                        size="small"
                        effect="light"
                      >
                        {{ tagLabel(tag) }}
                      </el-tag>
                    </div>
                    <span v-else class="tag-summary__empty-value">-</span>
                  </template>
                </el-table-column>
                <el-table-column label="来源" width="120" align="center" show-overflow-tooltip>
                  <template #default="{ row }">
                    <span v-if="row.resultSource" class="tag-summary__source">
                      <i
                        class="tag-summary__source-dot"
                        :style="{ background: sourceInfo(row.resultSource).color }"
                      ></i>
                      {{ sourceInfo(row.resultSource).label }}
                    </span>
                    <span v-else class="tag-summary__empty-value">-</span>
                  </template>
                </el-table-column>
                <el-table-column label="首帧时间" min-width="210">
                  <template #default="{ row }">{{ formatFrameTimestamp(row.firstFrameTs) }}</template>
                </el-table-column>
                <el-table-column label="尾帧时间" min-width="210">
                  <template #default="{ row }">{{ formatFrameTimestamp(row.lastFrameTs) }}</template>
                </el-table-column>
                <el-table-column label="操作" width="100" align="center" fixed="right">
                  <template #default="{ row }">
                    <a
                      v-if="row.firstFrameTs && clipPath"
                      :href="buildClipViewUrl(row.firstFrameTs)"
                      target="_blank"
                      class="hit-frame__link"
                    >ClipView</a>
                    <span v-else class="tag-summary__empty-value">-</span>
                  </template>
                </el-table-column>
              </el-table>
              <el-empty
                v-else-if="!hitFrameLoading"
                :image-size="64"
                description="当前条件在该 Clip 内无命中帧"
              />
            </template>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>
    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>
  </AppDialog>

  <AppDialog v-model="frameVisible" title="标签详细帧" width="820px" destroy-on-close>
    <div v-loading="frameLoading" class="frame-detail">
      <div v-if="frameGroup" class="frame-detail__summary">
        <div class="frame-detail__title">
          {{ frameGroup.tagValue || frameGroup.tagName || '-' }}
          <span v-if="frameGroup.tagValue && frameGroup.tagName" class="frame-detail__name">
            {{ frameGroup.tagName }}
          </span>
        </div>
        <div class="frame-detail__meta">
          <span>{{ frameRange(frameSegment) }}</span>
          <span>共 {{ frameDetail?.frameCount ?? frameRows.length }} 帧</span>
          <span v-if="frameGroup.resultSource">{{ sourceInfo(frameGroup.resultSource).label }}</span>
        </div>
      </div>
      <el-table
        v-if="frameRows.length"
        :data="frameRows"
        border
        max-height="420"
        class="frame-detail__table"
      >
        <el-table-column type="index" label="#" width="60" align="center" />
        <el-table-column label="帧序号" prop="frameNo" width="110" align="center" />
        <el-table-column label="帧时间" min-width="210">
          <template #default="{ row }">{{ formatFrameTimestamp(row.frameTs) }}</template>
        </el-table-column>
        <el-table-column
          label="时间戳 (ns)"
          prop="frameTs"
          min-width="220"
          show-overflow-tooltip
        />
        <el-table-column label="操作" width="100" align="center" fixed="right">
          <template #default="{ row }">
            <a
              v-if="row.frameTs && props.clipPath"
              :href="buildClipViewUrl(row.frameTs)"
              target="_blank"
              class="frame-detail__link"
            >ClipView</a>
            <span v-else class="tag-summary__empty-value">-</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else-if="!frameLoading" :image-size="64" description="暂无帧数据" />
    </div>
    <template #footer>
      <el-button @click="frameVisible = false">关闭</el-button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import * as SliceApi from '@/api/data/slice'
import type {
  ClipTagFrameDetailResponse,
  ClipTagHitFrameRangeItem,
  ClipTagHitFrameRangeRequest,
  ClipTagHitFrameRangeTag,
  ClipTagSummaryGroup,
  ClipTagSummaryResponse,
  ClipTagSummarySegment,
  ClipTarget,
  ClipTargetTag
} from '@/api/data/slice'
import { formatDate } from '@/utils/formatTime'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    clipNo?: string
    clipPath?: string
    /** 传入则展示「命中帧」tab（由查询级 tagFrameRangeAvailable 决定），不传则只有汇总 tab */
    hitFrameRequest?: ClipTagHitFrameRangeRequest
    /** 打开时激活的 tab；命中帧需同时传入 hitFrameRequest，否则回落到标签汇总 */
    initialTab?: 'summary' | 'targets' | 'hit-frame'
  }>(),
  { clipNo: '', clipPath: '', hitFrameRequest: undefined, initialTab: 'summary' }
)
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

interface SourceGroupOption {
  value: string
  label: string
  color: string
}

const SOURCE_GROUPS: SourceGroupOption[] = [
  { value: 'MANUAL_COLLECT', label: '人工数采', color: 'var(--app-color-primary)' },
  { value: 'MANUAL_SUPPLEMENT', label: '人工补标', color: 'var(--app-color-magenta)' },
  { value: 'RULE_AUTO', label: '规则自动', color: 'var(--app-color-text-tertiary)' },
  { value: 'AUTO_LABEL', label: '自动标注', color: 'var(--app-color-success)' },
  { value: 'MODEL_AUTO', label: '模型自动', color: 'var(--app-color-cyan)' }
]

const SOURCE_GROUP_BY_CODE: Record<string, string> = {
  DC_HISTORY_MANUAL: 'MANUAL_COLLECT',
  HISTORY_MANUAL: 'MANUAL_COLLECT',
  MANUAL: 'MANUAL_SUPPLEMENT',
  MANUAL_ANNOTATION: 'MANUAL_SUPPLEMENT',
  MANUAL_SUPPLEMENT: 'MANUAL_SUPPLEMENT',
  TOPIC: 'RULE_AUTO',
  RULE: 'RULE_AUTO',
  RULE_AUTO: 'RULE_AUTO',
  AUTOLABEL: 'AUTO_LABEL',
  AI: 'MODEL_AUTO',
  MODEL: 'MODEL_AUTO',
  MODEL_AUTO: 'MODEL_AUTO',
  '人工数采': 'MANUAL_COLLECT',
  '人工补标': 'MANUAL_SUPPLEMENT',
  '规则自动': 'RULE_AUTO',
  '自动标注': 'AUTO_LABEL',
  '模型自动': 'MODEL_AUTO'
}

const sourceInfo = (code?: string): SourceGroupOption => {
  const normalized = (code || '').toUpperCase()
  let group = SOURCE_GROUP_BY_CODE[normalized]
  if (!group) {
    if (/SUPPLEMENT|BACKFILL|RELABEL/.test(normalized)) group = 'MANUAL_SUPPLEMENT'
    else if (/AUTO_?LABEL/.test(normalized)) group = 'AUTO_LABEL'
    else if (/MODEL|ALGO|AI/.test(normalized)) group = 'MODEL_AUTO'
    else if (/RULE|TOPIC|SCRIPT/.test(normalized)) group = 'RULE_AUTO'
    else if (/COLLECT|HISTORY/.test(normalized)) group = 'MANUAL_COLLECT'
    else if (/MANUAL/.test(normalized)) group = 'MANUAL_SUPPLEMENT'
  }
  return (
    SOURCE_GROUPS.find((item) => item.value === group) || {
      value: '',
      label: code || '-',
      color: 'var(--app-color-text-tertiary)'
    }
  )
}

const normalizeLevel = (value?: string) => {
  const level = (value || '').toUpperCase()
  return level === 'CLIP' || level === 'FRAME' ? level : ''
}

/** 以接口 group.level 为准；缺失时兼容旧数据，从 segments.levels 推断 */
const resolveGroupLevel = (group: ClipTagSummaryGroup): 'CLIP' | 'FRAME' | '' => {
  const explicit = normalizeLevel(group.level)
  if (explicit) return explicit
  const levels = new Set<string>()
  ;(group.segments || []).forEach((segment) =>
    (segment.levels || []).forEach((level) => levels.add(level))
  )
  return levels.has('CLIP') ? 'CLIP' : levels.has('FRAME') ? 'FRAME' : ''
}

interface TagSummaryRow {
  key: string
  group: ClipTagSummaryGroup
  level: 'CLIP' | 'FRAME' | ''
  title: string
  subtitle: string
  source: SourceGroupOption
  segment?: ClipTagSummarySegment
}

const activeTab = ref('summary')

interface TagSummaryTexts {
  failed: string
  empty: string
  filtered: string
}

/** 标签汇总与质量标签接口出入参一致，两个 tab 共用同一套加载、筛选与行构建逻辑，各自维护独立状态 */
const createSummaryTabState = (
  fetchSummary: () => Promise<ClipTagSummaryResponse>,
  texts: TagSummaryTexts
) => {
  const loading = ref(false)
  const loadFailed = ref(false)
  const loaded = ref(false)
  const summary = ref<ClipTagSummaryResponse>()
  const tagFilter = ref('')
  const levelFilter = ref('')
  const sourceFilter = ref('')
  /** 自增序号拦截迟到的旧响应，避免上一个 Clip 的汇总覆盖新打开弹窗的数据 */
  let loadSeq = 0

  const groups = computed(() => summary.value?.groups || [])

  /** 标签选项取自汇总接口返回的 tagName/tagValue，接口返回了才有，关闭弹窗即清空 */
  const tagKey = (group: ClipTagSummaryGroup) => `${group.tagValue || ''}|${group.tagName || ''}`

  const tagOptions = computed(() => {
    const labels = new Map<string, string>()
    groups.value.forEach((group) => {
      if (!group.tagName && !group.tagValue) return
      const value = tagKey(group)
      if (!labels.has(value)) {
        labels.set(
          value,
          group.tagValue && group.tagName
            ? `${group.tagValue}(${group.tagName})`
            : group.tagValue || group.tagName || ''
        )
      }
    })
    return Array.from(labels, ([value, label]) => ({ value, label }))
  })

  const allRows = computed<TagSummaryRow[]>(() =>
    groups.value.flatMap((group, groupIndex) => {
      const level = resolveGroupLevel(group)
      const segments: Array<ClipTagSummarySegment | undefined> = group.segments?.length
        ? group.segments
        : [undefined]
      return segments.map((segment, segmentIndex) => ({
        key: `${group.tagCode || 'tag'}-${group.tagValue || ''}-${group.resultSource || ''}-${groupIndex}-${segmentIndex}`,
        group,
        level,
        title: group.tagValue || group.tagName || '-',
        subtitle: group.tagValue && group.tagName ? group.tagName : '',
        source: sourceInfo(group.resultSource),
        segment
      }))
    })
  )

  const rows = computed(() =>
    allRows.value.filter(
      (row) =>
        (!levelFilter.value || row.level === levelFilter.value) &&
        (!sourceFilter.value || row.source.value === sourceFilter.value) &&
        (!tagFilter.value || tagKey(row.group) === tagFilter.value)
    )
  )

  const emptyDescription = computed(() => {
    if (loadFailed.value) return texts.failed
    if (!summary.value) return texts.empty
    return allRows.value.length ? texts.filtered : texts.empty
  })

  const load = async () => {
    if (!props.clipNo) {
      summary.value = undefined
      loadFailed.value = false
      loaded.value = true
      return
    }
    const seq = ++loadSeq
    loading.value = true
    loadFailed.value = false
    summary.value = undefined
    try {
      const result = await fetchSummary()
      if (seq !== loadSeq) return
      summary.value = result
      loaded.value = true
    } catch {
      if (seq !== loadSeq) return
      summary.value = undefined
      loadFailed.value = true
    } finally {
      if (seq === loadSeq) loading.value = false
    }
  }

  const reset = () => {
    loadSeq++
    loading.value = false
    loadFailed.value = false
    loaded.value = false
    summary.value = undefined
    tagFilter.value = ''
    levelFilter.value = ''
    sourceFilter.value = ''
  }

  return {
    loading,
    loadFailed,
    loaded,
    summary,
    tagFilter,
    levelFilter,
    sourceFilter,
    tagOptions,
    rows,
    emptyDescription,
    load,
    reset
  }
}

/** reactive 包装后模板可直接访问 rows/loading 等而无需 .value */
const summaryTab = reactive(
  createSummaryTabState(() => SliceApi.getClipTagSummary(props.clipNo), {
    failed: '标签汇总加载失败',
    empty: '暂无标签',
    filtered: '暂无符合条件的标签'
  })
)
const qualityTab = reactive(
  createSummaryTabState(() => SliceApi.getClipQualityTagSummary(props.clipNo), {
    failed: '质量标签加载失败',
    empty: '暂无质量标签',
    filtered: '暂无符合条件的质量标签'
  })
)

const levelLabel = (level: string) =>
  level === 'CLIP' ? 'Clip级' : level === 'FRAME' ? '帧级' : '-'

const hasFrameRange = (segment?: ClipTagSummarySegment) =>
  segment?.firstFrameNo != null && segment?.lastFrameNo != null

const isSingleFrame = (segment?: ClipTagSummarySegment) =>
  hasFrameRange(segment) && segment?.firstFrameNo === segment?.lastFrameNo

const frameRange = (segment?: { firstFrameNo?: number; lastFrameNo?: number }) => {
  const first = segment?.firstFrameNo
  const last = segment?.lastFrameNo
  if (first == null && last == null) return '-'
  if (first != null && last != null && first !== last) return `F${first}—F${last}`
  return `F${first ?? last}`
}

/** 纳秒时间戳按 9 位小数展示，避免只保留毫秒丢失精度 */
const formatNsTime = (timestamp?: string, format = 'HH:mm:ss', withNanos = true) => {
  if (timestamp == null || timestamp === '') return '-'
  try {
    const total = BigInt(timestamp)
    const seconds = total / 1_000_000_000n
    const nanos = (total % 1_000_000_000n).toString().padStart(9, '0')
    const date = new Date(Number(seconds) * 1000)
    if (Number.isNaN(date.getTime())) return '-'
    const text = formatDate(date, format)
    return withNanos ? `${text}.${nanos}` : text
  } catch {
    return '-'
  }
}

const formatFrameTime = (timestamp?: string) => formatNsTime(timestamp)

const formatFrameTimestamp = (timestamp?: string) => formatNsTime(timestamp, 'YYYY-MM-DD HH:mm:ss')

/** 目标物列表首帧时间两行展示：日期一行，时分秒+纳秒一行 */
const frameTimestampDate = (timestamp?: string) => formatNsTime(timestamp, 'YYYY-MM-DD', false)
const frameTimestampTime = (timestamp?: string) => formatNsTime(timestamp, 'HH:mm:ss')

const hitFrameLoading = ref(false)
const hitFrameFailed = ref(false)
const hitFrameLoaded = ref(false)
const hitFrameItems = ref<ClipTagHitFrameRangeItem[]>([])

interface HitFrameRow extends ClipTagHitFrameRangeItem {
  key: string
  tags: ClipTagHitFrameRangeTag[]
}

const hitFrameRows = computed<HitFrameRow[]>(() =>
  hitFrameItems.value.map((item, index) => ({
    ...item,
    key: `${item.unitNo ?? 'unit'}-${item.scope || ''}-${item.targetId || ''}-${index}`,
    tags: item.tags || []
  }))
)

/** 条件标签展示：名称（缺失回落编码），有回显值时追加在括号内 */
const tagLabel = (tag: ClipTagHitFrameRangeTag) => {
  const name = tag.tagName || tag.tagCode || '-'
  const value = formatHitTagValue(tag.value)
  return value ? `${name}（${value}）` : name
}

const formatHitTagValue = (value: unknown): string => {
  if (value == null || value === true) return ''
  if (Array.isArray(value)) return value.join(' / ')
  if (typeof value === 'object' && 'min' in value && 'max' in value) {
    const range = value as { min?: number; max?: number; minInclusive?: boolean; maxInclusive?: boolean }
    const left = range.minInclusive === false ? '<' : '≤'
    const right = range.maxInclusive === false ? '<' : '≤'
    return `${range.min} ${left} x ${right} ${range.max}`
  }
  return String(value)
}

/** 命中帧按 tab 首次切换时懒加载，避免打开弹窗就多打一次接口 */
let hitFrameSeq = 0

const resetHitFrameState = () => {
  hitFrameSeq++
  hitFrameLoading.value = false
  hitFrameFailed.value = false
  hitFrameLoaded.value = false
  hitFrameItems.value = []
}

const loadHitFrames = async () => {
  const request = props.hitFrameRequest
  if (!request?.clipNo) {
    hitFrameItems.value = []
    hitFrameFailed.value = false
    hitFrameLoaded.value = true
    return
  }
  const seq = ++hitFrameSeq
  hitFrameLoading.value = true
  hitFrameFailed.value = false
  try {
    const result = (await SliceApi.getClipTagHitFrameRange(request)) || []
    if (seq !== hitFrameSeq) return
    hitFrameItems.value = result
    hitFrameLoaded.value = true
  } catch {
    if (seq !== hitFrameSeq) return
    hitFrameItems.value = []
    hitFrameFailed.value = true
  } finally {
    if (seq === hitFrameSeq) hitFrameLoading.value = false
  }
}

watch(activeTab, (tab) => {
  if (tab === 'summary' && !summaryTab.loaded && !summaryTab.loading) summaryTab.load()
  if (tab === 'hit-frame' && !hitFrameLoaded.value && !hitFrameLoading.value) loadHitFrames()
  if (tab === 'targets' && !targetLoaded.value && !targetLoading.value) loadTargets()
  if (tab === 'quality' && !qualityTab.loaded && !qualityTab.loading) qualityTab.load()
})

const targetLoading = ref(false)
const targetFailed = ref(false)
const targetLoaded = ref(false)
const targetItems = ref<ClipTarget[]>([])
const targetKeywordInput = ref('')
/** 防抖后真正参与过滤的关键字，应用前展示 loading 让用户感知条件已生效 */
const targetKeyword = ref('')
const targetFiltering = ref(false)
let targetFilterTimer: ReturnType<typeof setTimeout> | undefined

watch(targetKeywordInput, (value) => {
  targetFiltering.value = true
  clearTimeout(targetFilterTimer)
  targetFilterTimer = setTimeout(() => {
    targetKeyword.value = value.trim()
    targetFiltering.value = false
  }, 300)
})

interface TargetRow extends ClipTarget {
  key: string
  tags: ClipTargetTag[]
}

/** 目标物标签展示：名称（缺失回落编码），有回显值时追加在括号内 */
const targetTagLabel = (tag: ClipTargetTag) => {
  const name = tag.tagName || tag.tagCode || '-'
  return tag.tagValue ? `${name}（${tag.tagValue}）` : name
}

/** 标签名/值任一非空时，要求目标物至少有一个标签同时满足两个条件（区分大小写的包含匹配） */
/** 关键字命中任一标签的名称或值即保留该目标物（区分大小写的包含匹配） */
const targetRows = computed<TargetRow[]>(() => {
  const keyword = targetKeyword.value.toLowerCase()
  return targetItems.value
    .filter((target) => {
      if (!keyword) return true
      return (target.tags || []).some(
        (tag) =>
          (tag.tagName || '').toLowerCase().includes(keyword) ||
          (tag.tagValue || '').toLowerCase().includes(keyword)
      )
    })
    .map((target, index) => ({
      ...target,
      key: `${target.targetId || 'target'}-${index}`,
      tags: target.tags || []
    }))
})

const targetEmptyDescription = computed(() => {
  if (targetFailed.value) return '目标物列表加载失败'
  return targetItems.value.length ? '暂无符合条件的目标物' : '当前 Clip 暂无目标物'
})

/** 目标物按 tab 首次切换时懒加载；ClipView 链接在渲染时按行现算，不在行数据里预存 URL */
let targetSeq = 0

const resetTargetsState = () => {
  targetSeq++
  targetLoading.value = false
  targetFailed.value = false
  targetLoaded.value = false
  targetItems.value = []
}

const loadTargets = async () => {
  if (!props.clipNo) {
    targetItems.value = []
    targetFailed.value = false
    targetLoaded.value = true
    return
  }
  const seq = ++targetSeq
  targetLoading.value = true
  targetFailed.value = false
  try {
    const result = await SliceApi.getClipTargetList(props.clipNo)
    if (seq !== targetSeq) return
    targetItems.value = result?.targets || []
    targetLoaded.value = true
  } catch {
    if (seq !== targetSeq) return
    targetItems.value = []
    targetFailed.value = true
  } finally {
    if (seq === targetSeq) targetLoading.value = false
  }
}

watch(
  () => props.hitFrameRequest,
  () => {
    /** 打开弹窗时打开 watcher 会重置并重新请求；此处再重置会让在途响应被判为过期 */
    if (!props.modelValue) resetHitFrameState()
  }
)

const frameVisible = ref(false)
const frameLoading = ref(false)
const frameGroup = ref<ClipTagSummaryGroup>()
const frameSegment = ref<ClipTagSummarySegment>()
const frameDetail = ref<ClipTagFrameDetailResponse>()
const frameRows = computed(() => frameDetail.value?.frames || [])

const openFrameDetail = async (
  group: ClipTagSummaryGroup,
  segment: ClipTagSummarySegment
) => {
  if (!hasFrameRange(segment)) return
  frameGroup.value = group
  frameSegment.value = segment
  frameDetail.value = undefined
  frameVisible.value = true
  frameLoading.value = true
  try {
    frameDetail.value = await SliceApi.getClipTagFrameDetail({
      clipNo: props.clipNo,
      tagCode: group.tagCode || '',
      tagValue: group.tagValue || '',
      resultSource: group.resultSource || '',
      level: normalizeLevel(group.level) || 'FRAME',
      firstFrameNo: segment.firstFrameNo as number,
      lastFrameNo: segment.lastFrameNo as number
    })
  } catch {
    frameDetail.value = undefined
  } finally {
    frameLoading.value = false
  }
}

const buildClipViewUrl = (frameSid: string) => {
  const base =
    import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  const url = new URL(base)
  url.searchParams.set('src', 'standard')
  url.searchParams.set('raw', props.clipPath)
  url.searchParams.set('frame_sid', frameSid)
  return url.toString()
}

const resetTargetFilters = () => {
  targetKeywordInput.value = ''
  targetKeyword.value = ''
  targetFiltering.value = false
  clearTimeout(targetFilterTimer)
}

/** 弹窗关闭后清空汇总与筛选数据，并使在途请求失效，下次打开重新拉取最新标签 */
const clearSummaryState = () => {
  summaryTab.reset()
  qualityTab.reset()
  resetTargetFilters()
  resetHitFrameState()
  resetTargetsState()
}

/** 命中帧 tab 仅在请求条件存在时可用，其余情况回落到标签汇总 */
const resolveInitialTab = () => {
  if (props.initialTab === 'hit-frame' && props.hitFrameRequest) return 'hit-frame'
  if (props.initialTab === 'targets') return 'targets'
  return 'summary'
}

watch(
  () => [props.modelValue, props.clipNo] as const,
  ([opened]) => {
    if (!opened) {
      frameVisible.value = false
      return
    }
    const initialTab = resolveInitialTab()
    activeTab.value = initialTab
    summaryTab.reset()
    qualityTab.reset()
    resetTargetFilters()
    resetHitFrameState()
    resetTargetsState()
    /** 汇总 tab 按需加载：初始 tab 为汇总时才拉取，其余情况切回汇总时由 activeTab watcher 触发 */
    if (initialTab === 'summary') summaryTab.load()
    /** activeTab 未变化时不会触发切换加载，这里按初始 tab 主动拉取一次 */
    if (initialTab === 'hit-frame') loadHitFrames()
    else if (initialTab === 'targets') loadTargets()
  },
  { immediate: true }
)
</script>

<style scoped>
.tag-summary {
  min-height: 260px;
}

.tag-summary__alert {
  margin-bottom: var(--app-space-16);
}

.tag-summary__filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--app-space-12) var(--app-space-16);
  max-width: 620px;
  margin-bottom: var(--app-space-16);
}

.tag-summary__filter {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--app-space-6);
}

/* 目标物 tab 只剩单个搜索框，限制宽度避免拉满栅格 */
.tag-summary__filter--keyword {
  max-width: 280px;
}

.tag-summary__filter-label {
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  color: var(--app-color-text-secondary);
}

.tag-summary__table {
  width: 100%;
}

.tag-summary__table :deep(th.el-table__cell:not(:last-child)) {
  border-right: var(--app-border-width) solid var(--app-color-border);
}

.tag-summary__table :deep(td.el-table__cell) {
  border-right: 0;
}

.tag-summary__table :deep(.el-table__inner-wrapper::before),
.tag-summary__table :deep(.el-table--border::before),
.tag-summary__table :deep(.el-table--border::after) {
  display: none;
}

.tag-summary__tag {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--app-space-2);
  padding: var(--app-space-4) 0;
}

.tag-summary__tag-chip {
  align-self: flex-start;
}

.tag-summary__tag-name {
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  color: var(--app-color-text-secondary);
}

.tag-summary__tag-path {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-4);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height-sm);
  color: var(--app-color-text-tertiary);
}

.tag-summary__level {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
}

.tag-summary__source {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-6);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  color: var(--app-color-text);
}

.tag-summary__source-dot {
  width: var(--app-space-6);
  height: var(--app-space-6);
  border-radius: var(--app-radius-circle);
  flex: 0 0 auto;
}

.tag-summary__frame-head {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
}

.tag-summary__frame-range {
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
}

.tag-summary__frame-time {
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height-sm);
  color: var(--app-color-text-tertiary);
}

.tag-summary__empty-value {
  color: var(--app-color-text-tertiary);
}

.frame-detail {
  min-height: 220px;
}

.hit-frame__meta {
  margin-bottom: var(--app-space-8);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  color: var(--app-color-text-tertiary);
}

.hit-frame__table {
  width: 100%;
}

.hit-frame__table :deep(th.el-table__cell:not(:last-child)) {
  border-right: var(--app-border-width) solid var(--app-color-border);
}

.hit-frame__table :deep(td.el-table__cell) {
  border-right: 0;
}

.hit-frame__table :deep(.el-table__inner-wrapper::before),
.hit-frame__table :deep(.el-table--border::before),
.hit-frame__table :deep(.el-table--border::after) {
  display: none;
}

.hit-frame__tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-4);
  padding: var(--app-space-4) 0;
}

.hit-frame__link {
  color: var(--app-color-link);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  text-decoration: none;
}

.hit-frame__link:hover {
  text-decoration: underline;
}

.frame-detail__summary {
  margin-bottom: var(--app-space-12);
}

.frame-detail__title {
  font-size: var(--app-font-size-card);
  font-weight: var(--app-font-weight-strong);
  line-height: var(--app-line-height-body);
  color: var(--app-color-text);
}

.frame-detail__name {
  margin-left: var(--app-space-6);
  font-size: var(--app-font-size-description);
  font-weight: 400;
  color: var(--app-color-text-secondary);
}

.frame-detail__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-4) var(--app-space-12);
  margin-top: var(--app-space-4);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  color: var(--app-color-text-tertiary);
}

.frame-detail__table {
  width: 100%;
}

.frame-detail__table :deep(th.el-table__cell:not(:last-child)) {
  border-right: var(--app-border-width) solid var(--app-color-border);
}

.frame-detail__table :deep(td.el-table__cell) {
  border-right: 0;
}

.frame-detail__table :deep(.el-table__inner-wrapper::before),
.frame-detail__table :deep(.el-table--border::before),
.frame-detail__table :deep(.el-table--border::after) {
  display: none;
}

.frame-detail__link {
  color: var(--app-color-link);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  text-decoration: none;
}

.frame-detail__link:hover {
  text-decoration: underline;
}
</style>
