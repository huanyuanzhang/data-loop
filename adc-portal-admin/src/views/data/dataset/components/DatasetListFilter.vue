<template>
  <el-form class="query-form" label-width="88px" :inline="true" @submit.prevent>
    <el-form-item label="用途">
      <el-select v-model="queryParams.usageType" clearable placeholder="全部用途">
        <el-option
          v-for="o in getStrDictOptions(DICT_TYPE.DATASET_USAGE_TYPE)"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>

    <el-form-item label="数据类型">
      <el-select v-model="queryParams.datasetType" clearable placeholder="全部类型">
        <el-option
          v-for="o in getStrDictOptions(DICT_TYPE.DATASET_TYPE)"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>

    <el-form-item label="标注项目">
      <el-select v-model="queryParams.taskTypeList" multiple collapse-tags clearable filterable placeholder="全部项目">
        <el-option
          v-for="o in annotationProjectOptions"
          :key="o.code"
          :value="o.code"
          :label="o.name"
        >
          <span class="task-type-option">{{ o.name }}（{{ o.code }}）</span>
        </el-option>
      </el-select>
    </el-form-item>

    <el-form-item label="来源">
      <el-select v-model="queryParams.sourceType" clearable placeholder="全部来源">
        <el-option
          v-for="o in getStrDictOptions(DICT_TYPE.DATASET_SOURCE_TYPE)"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>

    <el-form-item label="状态">
      <el-select v-model="queryParams.status" clearable placeholder="全部状态">
        <el-option
          v-for="o in getStrDictOptions(DICT_TYPE.DATASET_STATUS)"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>

    <el-form-item label="创建人">
      <el-select
        v-model="queryParams.creator"
        clearable
        filterable
        remote
        reserve-keyword
        :remote-method="searchCreators"
        :loading="creatorLoading"
        :popper-class="CREATOR_POPPER_CLASS"
        placeholder="全部"
        @visible-change="onCreatorVisible"
        @change="onCreatorChange"
      >
        <el-option
          v-for="u in creatorDisplayOptions"
          :key="u.id"
          :value="String(u.id)"
          :label="u.nickname || u.username"
        >
          <span class="creator-option">{{ u.nickname || u.username }}（{{ u.username }}）</span>
        </el-option>
      </el-select>
    </el-form-item>
    <el-form-item class="keyword-item" label="关键字">
      <el-input
        v-model="queryParams.keyword"
        clearable
        placeholder="搜索数据集名称 / dataset_no（如 DS-CLIP-GT-…）"
        @keyup.enter="emit('query')"
      />
    </el-form-item>
    <el-form-item class="portal-filter-actions">
      <el-button @click="emit('reset')">重置</el-button>
      <el-button type="primary" @click="emit('query')">
        <Icon icon="ep:search" />
        查询
      </el-button>
    </el-form-item>
  </el-form>
</template>

<script setup lang="ts">
import type { DatasetPageReqVO } from '@/api/data/dataset'
import * as UserApi from '@/api/system/user'
import type { UserVO } from '@/api/system/user'
import { CommonStatusEnum } from '@/utils/constants'
import { getDataLabelProjectPage, type DataLabelProjectVO } from '@/api/data/label'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'

const props = defineProps<{
  queryParams: DatasetPageReqVO
}>()

const emit = defineEmits<{
  query: []
  reset: []
}>()

// ── 标注项目下拉：一次性拉取启用项目全量，本地 filterable 过滤 ──
const annotationProjectOptions = ref<DataLabelProjectVO[]>([])

const loadAnnotationProjects = async () => {
  try {
    const data = await getDataLabelProjectPage({
      pageNo: 1,
      pageSize: 100,
      status: 'ENABLED'
    })
    annotationProjectOptions.value = data?.list || []
  } catch {
    annotationProjectOptions.value = []
  }
}
onMounted(() => {
  void loadAnnotationProjects()
})

// ── 创建人下拉：用户管理分页接口，启用状态，按用户名搜索，下拉滚动到底自动翻页 ──
const CREATOR_PAGE_SIZE = 50
const CREATOR_POPPER_CLASS = 'creator-user-popper'

const creatorOptions = ref<UserVO[]>([])
const creatorTotal = ref(0)
const creatorPageNo = ref(1)
const creatorLoading = ref(false)
const creatorKeyword = ref('')
const selectedCreator = ref<UserVO | null>(null)

/** 选中项可能不在当前分页结果里（搜索翻页后被替换），保留它以正常回显 */
const creatorDisplayOptions = computed(() => {
  const selected = selectedCreator.value
  if (selected && !creatorOptions.value.some((u) => u.id === selected.id)) {
    return [selected, ...creatorOptions.value]
  }
  return creatorOptions.value
})

const loadCreators = async (pageNo: number, keyword: string) => {
  creatorLoading.value = true
  try {
    const data = await UserApi.getUserPage({
      pageNo,
      pageSize: CREATOR_PAGE_SIZE,
      status: CommonStatusEnum.ENABLE,
      username: keyword || undefined
    })
    const users = (data?.list || []) as UserVO[]
    creatorTotal.value = Number(data?.total || 0)
    creatorOptions.value = pageNo === 1 ? users : [...creatorOptions.value, ...users]
    creatorPageNo.value = pageNo
  } finally {
    creatorLoading.value = false
  }
}
const searchCreators = (keyword: string) => {
  creatorKeyword.value = keyword.trim()
  loadCreators(1, creatorKeyword.value)
}
const onCreatorVisible = (visible: boolean) => {
  if (!visible) return
  if (!props.queryParams.creator) selectedCreator.value = null
  if (creatorOptions.value.length === 0) loadCreators(1, creatorKeyword.value)
}
const onCreatorChange = (value?: number | string) => {
  selectedCreator.value = value
    ? creatorOptions.value.find((u) => String(u.id) === String(value)) || null
    : null
}
const hasMoreCreators = computed(() => creatorOptions.value.length < creatorTotal.value)
/** 下拉 popper 传送到了 body，这里用 document 捕获阶段监听其滚动 */
const onPopperScroll = (event: Event) => {
  const target = event.target as HTMLElement
  if (!target.classList?.contains('el-select-dropdown__wrap')) return
  if (!target.closest(`.${CREATOR_POPPER_CLASS}`)) return
  if (creatorLoading.value || !hasMoreCreators.value) return
  if (target.scrollHeight - target.scrollTop - target.clientHeight <= 2) {
    loadCreators(creatorPageNo.value + 1, creatorKeyword.value)
  }
}
onMounted(() => document.addEventListener('scroll', onPopperScroll, true))
onBeforeUnmount(() => document.removeEventListener('scroll', onPopperScroll, true))
</script>

<style scoped>
/* 下拉面板由内容撑宽，限制最大宽度，选项超长省略 */
:global(.creator-user-popper) {
  max-width: 360px;
}
.creator-option {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.task-type-option {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.query-form :deep(.el-form-item) {
  margin: 0;
  min-width: 0;
}
.query-form :deep(.el-form-item__label) {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
}
.query-form :deep(.el-form-item__content) {
  min-width: 0;
}
.query-form :deep(.el-select),
.query-form :deep(.el-input) {
  width: 100%;
}
.keyword-item {
  grid-column: span 2;
  min-width: 0;
  margin-bottom: 0 !important;
}

@media (max-width: 1024px) {
  .keyword-item {
    grid-column: auto;
  }
}
</style>
