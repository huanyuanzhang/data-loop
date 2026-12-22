<template>
  <section class="case-library">
    <header class="case-library__head">
      <div>
        <h1>测试用例库</h1>
        <p>按用例集与层级类别维护测试用例；用例编码可改，唯一 ID 为跨系统关联键</p>
      </div>
      <div class="case-library__actions">
        <el-button v-hasPermi="['tc:case:import']" :disabled="exporting" @click="importDialogRef?.open()">
          <Icon icon="ep:upload" class="mr-5px" /> 导入
        </el-button>
        <el-dropdown trigger="click" :disabled="exporting" @command="handleExportCommand">
          <el-button v-hasPermi="['tc:case:export']" :loading="exporting">
            <Icon icon="ep:download" class="mr-5px" /> 导出
            <Icon icon="ep:arrow-down" class="ml-4px" />
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="all">导出全部用例</el-dropdown-item>
              <el-dropdown-item command="set" :disabled="!treeSelection.setId">
                导出选中用例集
              </el-dropdown-item>
              <el-dropdown-item command="selected" :disabled="checkedIds.length === 0">
                导出选中用例
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button v-hasPermi="['tc:case:create']" type="primary" @click="openCaseCreate">
          <Icon icon="ep:plus" class="mr-5px" /> 新建用例
        </el-button>
      </div>
    </header>

    <div class="case-library__tabs">
      <el-radio-group v-model="activeStatus" @change="handleStatusChange">
        <el-radio-button value="all">全部测试用例</el-radio-button>
        <el-radio-button value="on">启用</el-radio-button>
        <el-radio-button value="off">停用</el-radio-button>
      </el-radio-group>
      <div class="case-library__search">
        <el-input
          v-model="keyword"
          placeholder="搜索用例名称 / 用例编码"
          clearable
          @input="handleKeywordInput"
          @keyup.enter="handleQuery"
          @clear="handleQuery"
        />
        <el-button type="primary" @click="handleQuery">
          <Icon icon="ep:search" class="mr-5px" /> 搜索
        </el-button>
        <el-button @click="resetQuery">重置</el-button>
      </div>
    </div>

    <div class="case-library__body">
      <aside class="case-library__tree">
        <CaseTree
          ref="treeRef"
          @select="handleTreeSelect"
          @case="openDetailById"
          @manage="setManagerRef?.open()"
          @changed="handleSetChanged"
        />
      </aside>

      <div class="case-library__main">
        <div class="case-library__toolbar">
          <span class="case-library__crumb">
            {{ currentLabel }}
            <template v-if="checkedIds.length">｜ 已选 {{ checkedIds.length }} 条</template>
          </span>
          <div class="table-actions">
            <el-button
              v-hasPermi="['tc:case:move']"
              :disabled="!checkedIds.length"
              @click="moveDialogRef?.open(checkedIds)"
            >
              批量移动
            </el-button>
            <el-button
              v-hasPermi="['tc:case:link']"
              :disabled="!checkedIds.length"
              @click="linkDialogRef?.open(checkedIds)"
            >
              关联计划
            </el-button>
            <el-button
              v-hasPermi="['tc:test-plan:create']"
              :disabled="!checkedIds.length"
              @click="createPlanWithCases"
            >
              新建测试计划
            </el-button>
            <el-dropdown
              v-hasPermi="['tc:case:enable']"
              :disabled="!checkedIds.length"
              trigger="click"
              @command="handleBatchEnabled"
            >
              <el-button :disabled="!checkedIds.length">
                启用 / 停用 <Icon icon="ep:arrow-down" class="ml-4px" />
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="on">批量启用</el-dropdown-item>
                  <el-dropdown-item command="off">批量停用</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button
              v-hasPermi="['tc:case:delete']"
              type="danger"
              plain
              :disabled="!checkedIds.length"
              @click="handleBatchDelete"
            >
              <Icon icon="ep:delete" class="mr-5px" /> 批量删除
            </el-button>
          </div>
        </div>

        <div class="case-library__table">
          <el-table
            v-loading="loading"
            :data="list"
            height="100%"
            border
            scrollbar-always-on
            row-key="id"
            @selection-change="handleSelectionChange"
            @row-click="handleRowClick"
          >
            <el-table-column type="selection" width="44" />
            <el-table-column label="唯一ID" prop="id" width="96" />
            <el-table-column label="用例编码" prop="caseCode" width="130" show-overflow-tooltip />
            <el-table-column label="用例名称" min-width="150" show-overflow-tooltip>
              <template #default="{ row }">
                <el-button link type="primary" class="case-name" @click.stop="openDetail(row)">
                  {{ row.name }}
                </el-button>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="78">
              <template #default="{ row }">
                <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
                  {{ row.enabled ? '启用' : '停用' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="Clip 积累" width="80" align="right">
              <template #default="{ row }">{{ row.clipCount }}</template>
            </el-table-column>
            <el-table-column label="更新时间" prop="updateTime" width="168" :formatter="dateFormatter" />
            <el-table-column label="操作" width="248" fixed="right" align="center">
              <template #default="{ row }">
                <div class="row-actions">
                  <el-button
                    v-hasPermi="['tc:case:update']"
                    link
                    type="primary"
                    @click.stop="openCaseEdit(row)"
                  >
                    编辑
                  </el-button>
                  <el-button
                    v-hasPermi="['tc:case:enable']"
                    link
                    type="primary"
                    :disabled="(row.clipCount ?? 0) > 0 && !row.enabled"
                    :title="(row.clipCount ?? 0) > 0 && !row.enabled ? '已积累 Clip，不可启用' : ''"
                    @click.stop="toggleCase(row)"
                  >
                    {{ row.enabled ? '停用' : '启用' }}
                  </el-button>
                  <el-button
                    v-hasPermi="['tc:case:move']"
                    link
                    type="primary"
                    @click.stop="moveDialogRef?.open([row.id])"
                  >
                    移动
                  </el-button>
                  <el-button
                    v-hasPermi="['tc:case:link']"
                    link
                    type="primary"
                    @click.stop="linkDialogRef?.open([row.id])"
                  >
                    关联计划
                  </el-button>
                  <el-button
                    v-hasPermi="['tc:case:delete']"
                    link
                    type="danger"
                    :disabled="(row.clipCount ?? 0) > 0"
                    :title="(row.clipCount ?? 0) > 0 ? '已积累 Clip，不可删除' : ''"
                    @click.stop="handleDelete(row)"
                  >
                    删除
                  </el-button>
                </div>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty description="暂无用例，可切换左侧用例集或新建用例" :image-size="80" />
            </template>
          </el-table>
        </div>

        <footer class="case-library__footer">
          <Pagination
            :total="total"
            v-model:page="queryParams.pageNo"
            v-model:limit="queryParams.pageSize"
            @pagination="getList"
          />
        </footer>
      </div>
    </div>
  </section>

  <CaseForm ref="caseFormRef" @success="handleCaseSaved" />
  <CaseDetailDrawer
    ref="detailRef"
    @edit="openCaseEdit"
    @move="(row) => moveDialogRef?.open([row.id])"
    @link="(row) => linkDialogRef?.open([row.id])"
    @toggle="(row) => toggleCase(row)"
    @delete="(row) => handleDelete(row)"
  />
  <CaseSetManager ref="setManagerRef" @changed="handleSetChanged" />
  <CaseImportDialog ref="importDialogRef" @success="handleImportSuccess" />
  <CaseMoveDialog ref="moveDialogRef" @success="handleCaseSaved" />
  <CaseLinkDialog ref="linkDialogRef" @success="handleCaseSaved" />
  <TestPlanForm ref="testPlanFormRef" @success="handleCaseSaved" />
</template>

<script lang="ts" setup>
import * as CaseApi from '@/api/tc/case'
import { allPages } from '@/api/tc/allPages'
import { dateFormatter } from '@/utils/formatTime'
import { downloadXlsx } from '@/utils/xlsx'
import CaseTree from './components/CaseTree.vue'
import CaseForm from './components/CaseForm.vue'
import CaseDetailDrawer from './components/CaseDetailDrawer.vue'
import CaseSetManager from './components/CaseSetManager.vue'
import CaseImportDialog from './components/CaseImportDialog.vue'
import CaseMoveDialog from './components/CaseMoveDialog.vue'
import CaseLinkDialog from './components/CaseLinkDialog.vue'
import TestPlanForm from '../test-plan/components/TestPlanForm.vue'

defineOptions({ name: 'VehicleTestCaseLibrary' })

const message = useMessage()
const { t } = useI18n()

const loading = ref(true)
const total = ref(0)
const list = ref<CaseApi.CaseVO[]>([])
const checkedIds = ref<number[]>([])
const activeStatus = ref<'all' | 'on' | 'off'>('all')
const keyword = ref('')
const currentLabel = ref('全部用例')
const treeSelection = reactive<{ setId?: number; categoryId?: number; categoryIds?: number[] }>({})

const treeRef = ref<InstanceType<typeof CaseTree>>()
const caseFormRef = ref<InstanceType<typeof CaseForm>>()
const detailRef = ref<InstanceType<typeof CaseDetailDrawer>>()
const setManagerRef = ref<InstanceType<typeof CaseSetManager>>()
const importDialogRef = ref<InstanceType<typeof CaseImportDialog>>()
const moveDialogRef = ref<InstanceType<typeof CaseMoveDialog>>()
const linkDialogRef = ref<InstanceType<typeof CaseLinkDialog>>()
const testPlanFormRef = ref<InstanceType<typeof TestPlanForm>>()

const queryParams = reactive<CaseApi.CasePageReqVO>({
  keyword: '',
  setId: undefined,
  categoryId: undefined,
  enabled: undefined,
  pageNo: 1,
  pageSize: 10
})

let listRequest = 0
const getList = async () => {
  const request = ++listRequest
  loading.value = true
  try {
    const enabled =
      activeStatus.value === 'all' ? undefined : activeStatus.value === 'on'
    const baseParams = {
      keyword: keyword.value || undefined,
      setId: treeSelection.setId,
      enabled
    }
    // 后端 categoryId 是精确过滤：父类别自己名下没有用例（用例挂在子类别上），
    // 所以选中带子类别的节点时，按集合拉全量再本地按「类别子树」过滤、分页
    const categoryIds = treeSelection.categoryIds || []
    if (categoryIds.length > 1) {
      const rows = await allPages((pageNo) =>
        CaseApi.getCasePage({ ...baseParams, pageNo, pageSize: 200 })
      )
      if (request !== listRequest) return
      const idSet = new Set(categoryIds)
      const filtered = rows.filter((row) => row.categoryId != null && idSet.has(row.categoryId))
      const start = (queryParams.pageNo - 1) * queryParams.pageSize
      list.value = filtered.slice(start, start + queryParams.pageSize)
      total.value = filtered.length
      return
    }
    const data = await CaseApi.getCasePage({
      ...queryParams,
      ...baseParams,
      categoryId: treeSelection.categoryId
    })
    if (request !== listRequest) return
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    if (request === listRequest) loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  keyword.value = ''
  treeSelection.setId = undefined
  treeSelection.categoryId = undefined
  treeSelection.categoryIds = undefined
  currentLabel.value = '全部用例'
  treeRef.value?.reset()
  queryParams.pageNo = 1
  activeStatus.value = 'all'
  getList()
}

const handleTreeSelect = (payload: {
  setId?: number
  categoryId?: number
  categoryIds?: number[]
  label: string
}) => {
  treeSelection.setId = payload.setId
  treeSelection.categoryId = payload.categoryId
  treeSelection.categoryIds = payload.categoryIds
  currentLabel.value = payload.label
  handleQuery()
}

const handleStatusChange = () => {
  queryParams.pageNo = 1
  getList()
}

const handleSelectionChange = (rows: CaseApi.CaseVO[]) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleRowClick = (row: CaseApi.CaseVO, _column: unknown, event: MouseEvent) => {
  const target = event?.target as HTMLElement | null
  if (target?.closest('button, .el-checkbox, .el-dropdown')) return
  openDetail(row)
}

const openDetail = (row: CaseApi.CaseVO) => detailRef.value?.open(row.id)

const openCaseCreate = () => caseFormRef.value?.open('create', undefined, treeSelection.setId)
const openCaseEdit = (row: CaseApi.CaseVO) => caseFormRef.value?.open('update', row.id)

const refreshAll = () => {
  getList()
  treeRef.value?.refresh()
}

const handleCaseSaved = () => {
  refreshAll()
  detailRef.value?.refresh()
}
const handleSetChanged = () => {
  treeRef.value?.refresh()
  getList()
}

const handleDelete = async (row: CaseApi.CaseVO) => {
  try {
    await message.delConfirm(`确认删除用例「${row.caseCode} ${row.name}」吗？`)
    await CaseApi.deleteCase(row.id)
    detailRef.value?.close()
    message.success(t('common.delSuccess'))
    await refreshAll()
  } catch {}
}

const handleBatchDelete = async () => {
  if (!checkedIds.value.length) return
  try {
    await message.delConfirm(`确认删除选中的 ${checkedIds.value.length} 条用例吗？`)
    const result = await CaseApi.deleteCases(checkedIds.value)
    const deleted = result?.deleted?.length || 0
    const rejected = result?.rejected?.length || 0
    if (rejected > 0) {
      message.warning(`已删除 ${deleted} 条，${rejected} 条被拒绝：${result.rejected[0]?.reason || '已积累 Clip'}`)
    } else {
      message.success(`已删除 ${deleted} 条`)
    }
    checkedIds.value = []
    await refreshAll()
  } catch {}
}

const handleBatchEnabled = async (command: 'on' | 'off') => {
  if (!checkedIds.value.length) return
  const enabled = command === 'on'
  await CaseApi.setCasesEnabled({ ids: checkedIds.value, enabled })
  message.success(enabled ? '已批量启用' : '已批量停用')
  checkedIds.value = []
  await refreshAll()
}

const pendingCases = new Set<number>()
const toggleCase = async (row: CaseApi.CaseVO) => {
  if (pendingCases.has(row.id)) return
  pendingCases.add(row.id)
  try {
  await CaseApi.setCasesEnabled({ ids: [row.id], enabled: !row.enabled })
  detailRef.value?.refresh()
  message.success(row.enabled ? '已停用' : '已启用')
  await refreshAll()
  } finally {
    pendingCases.delete(row.id)
  }
}

// 导入：三步向导（上传 → 映射 → 确认）全部走 /tc/imports，落库后刷新树与列表
const handleImportSuccess = () => {
  refreshAll()
}

// 导出：caseIds 优先，其次 setIds，都为空即全部导出；后端回行网格 JSON，前端生成 xlsx
const exporting = ref(false)
const handleExportCommand = async (command: 'all' | 'set' | 'selected') => {
  if (exporting.value) return
  let payload: CaseApi.CaseExportReqVO = {}
  let label = '全部用例'
  if (command === 'selected') {
    if (!checkedIds.value.length) {
      message.warning('请先勾选要导出的用例')
      return
    }
    payload = { caseIds: [...checkedIds.value] }
    label = `选中 ${checkedIds.value.length} 条用例`
  } else if (command === 'set') {
    if (!treeSelection.setId) {
      message.warning('请先在左侧选择用例集')
      return
    }
    payload = { setIds: [treeSelection.setId] }
    label = `用例集「${currentLabel.value}」`
  }
  exporting.value = true
  try {
    const data = await CaseApi.exportCases(payload)
    const sheets = data?.sheets || []
    if (!sheets.length) {
      message.warning('导出结果为空')
      return
    }
    downloadXlsx(
      sheets.map((sheet) => ({ name: sheet.name, rows: sheet.rows })),
      data.fileName || '测试用例导出.xlsx'
    )
    message.success(`已导出${label}，共 ${sheets.length} 个 Sheet`)
  } finally {
    exporting.value = false
  }
}

let keywordTimer: ReturnType<typeof setTimeout> | undefined
const handleKeywordInput = () => {
  listRequest++
  clearTimeout(keywordTimer)
  keywordTimer = setTimeout(handleQuery, 300)
}

const openDetailById = (id: number) => detailRef.value?.open(id)

const createPlanWithCases = () => {
  if (!checkedIds.value.length) return
  testPlanFormRef.value?.openWithCases(checkedIds.value)
}

onMounted(getList)
</script>

<style lang="scss" scoped>
.case-library {
  display: flex;
  flex-direction: column;
  height: calc(
    100dvh - var(--top-tool-height) - var(--tags-view-height) - 2 * var(--app-content-padding)
  );
  min-height: 420px;
  padding: var(--app-space-16);
  background: var(--app-color-bg-container);
  border: var(--app-border-width) solid var(--app-color-border);
  border-radius: var(--app-surface-radius);
}

.case-library__actions {
  display: flex;
  flex-shrink: 0;
  gap: var(--app-space-8);

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

.case-library__head {
  display: flex;
  flex-shrink: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--app-space-16);
  padding-bottom: var(--app-space-12);
  border-bottom: var(--app-border-width) solid var(--app-color-border-secondary);

  h1 {
    margin: 0;
    color: var(--app-color-text);
    font-size: var(--app-font-size-xl);
    font-weight: 600;
    line-height: var(--app-line-height-title, 28px);
  }

  p {
    margin: var(--app-space-4) 0 0;
    color: var(--app-color-text-secondary);
    font-size: var(--app-font-size-description);
    line-height: 1.5;
  }
}

.case-library__tabs {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
  padding: var(--app-space-12) 0;
}

.case-library__search {
  display: flex;
  gap: var(--app-space-8);
  width: 420px;
  max-width: 50%;
}

.case-library__body {
  display: flex;
  flex: 1;
  gap: var(--app-space-16);
  min-height: 0;
}

.case-library__tree {
  flex-shrink: 0;
  width: 360px;
  padding-right: var(--app-space-12);
  border-right: var(--app-border-width) solid var(--app-color-border-secondary);
}

@media (max-width: 1440px) {
  .case-library__tree {
    width: 260px;
  }
}

.case-library__main {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: var(--app-space-8);
  min-width: 0;
}

.case-library__toolbar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--app-space-12);
}

.row-actions {
  display: flex;
  flex-wrap: nowrap;
  gap: var(--app-space-4);
  align-items: center;
  justify-content: center;

  .el-button + .el-button {
    margin-left: 0;
  }
}

.case-library__crumb {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}

.case-library__table {
  flex: 1;
  min-height: 0;
}

.case-library__footer {
  flex-shrink: 0;
  padding-top: var(--app-space-12);
  border-top: var(--app-border-width) solid var(--app-color-border-secondary);
}

.table-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  align-items: center;
  margin-left: auto;

  .el-button + .el-button {
    margin-left: 0;
  }
}

.case-name {
  max-width: 100%;
  overflow: hidden;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>