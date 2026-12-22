<template>
  <AppDialog v-model="visible" title="导入用例" width="1040px" :loading="busy" @closed="handleClosed">
    <div class="case-import">
      <ol class="case-import__steps">
        <li
          v-for="(name, index) in STEP_NAMES"
          :key="name"
          class="case-import__step"
          :class="{
            'is-done': done || step > index + 1,
            'is-active': !done && step === index + 1
          }"
        >
          <span class="case-import__step-no">
            <Icon v-if="done || step > index + 1" icon="ep:check" />
            <template v-else>{{ index + 1 }}</template>
          </span>
          {{ name }}
        </li>
      </ol>

      <!-- 第 1 步：选文件 -->
      <template v-if="step === 1">
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="表头行、列角色与父子层级全部由后端识别；点「下一步」才开始解析。"
        />
        <el-upload
          ref="uploadRef"
          class="case-import__upload"
          drag
          :auto-upload="false"
          :limit="1"
          :show-file-list="false"
          :disabled="parsing"
          accept=".xlsx,.xlsm,.xls"
          :on-change="handleFileChange"
          :on-remove="handleFileRemove"
          :on-exceed="handleFileExceed"
        >
          <!-- 已选文件直接展示在拖拽框内，不再占用框下方的一行文件列表 -->
          <div v-if="pickedFile" class="case-import__picked">
            <Icon icon="ep:document" class="case-import__picked-icon" />
            <span class="case-import__picked-name" :title="fileName">{{ fileName }}</span>
            <span class="case-import__picked-size">{{ pickedFileSize }}</span>
            <span class="case-import__picked-hint">点击框内可更换文件</span>
            <el-button
              link
              type="danger"
              :disabled="parsing"
              class="case-import__picked-remove"
              @click.stop="handleFileRemove"
            >
              移除
            </el-button>
          </div>
          <template v-else>
            <Icon icon="ep:upload-filled" class="case-import__upload-icon" />
            <div class="el-upload__text">将 Excel 用例表拖到此处，或 <em>点击选择文件</em></div>
          </template>
          <template #tip>
            <div class="el-upload__tip">
              支持 .xlsx / .xlsm / .xls，不限文件大小；每个 Sheet 对应一个用例集
            </div>
          </template>
        </el-upload>
      </template>

      <!-- 第 2 步：映射 + 层级预览 -->
      <template v-else-if="step === 2">
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="系统已按源表约定自动匹配表头与系统字段；用例名称自动取编码列的下一列，功能描述/测试步骤/预期结果默认不映射，可下拉自选。"
        />
        <template v-if="sheets.length">
          <div class="case-import__pills">
            <span
              v-for="(sheet, index) in sheets"
              :key="sheet.key"
              class="case-import__pill"
              :class="{ 'is-active': index === active }"
              @click="switchSheet(index)"
            >
              <span class="case-import__pill-name" :title="sheet.name">{{ sheet.setName || sheet.name }}</span>
              <span class="case-import__pill-count">
                {{ sheet.loading ? '归类中…' : sheet.dirty ? '未归类' : `${caseCount(sheet)} 行` }}
              </span>
              <el-button
                link
                type="danger"
                :disabled="busy"
                class="case-import__pill-del"
                title="删除该 Sheet"
                @click.stop="removeSheet(index)"
              >
                ×
              </el-button>
            </span>
          </div>

          <div class="case-import__mapping">
            <div class="case-import__setname">
              <span class="case-import__setname-label">目标用例集名</span>
              <el-input
                v-model="currentSheet!.setName"
                maxlength="50"
                show-word-limit
                placeholder="默认取 Sheet 名，可修改"
                @input="markMappingDirty"
              />
              <span class="case-import__setname-tip">同名用例集已存在则导入其中</span>
            </div>

            <el-table :data="FIELD_META" border size="small" class="case-import__fields">
              <el-table-column label="Excel 表头字段（可自选）" width="260">
                <template #default="{ row }">
                  <el-select
                    v-if="row.key"
                    :model-value="currentSheet!.mapping[row.key] ?? -1"
                    size="small"
                    filterable
                    @change="(value) => changeMapping(row.key, value)"
                  >
                    <el-option label="（不映射）" :value="-1" />
                    <el-option
                      v-for="column in currentSheet!.columns"
                      :key="column.index"
                      :label="columnLabel(column)"
                      :value="column.index"
                    />
                  </el-select>
                  <span v-else class="case-import__auto">
                    {{ autoNameColumnLabel }}
                  </span>
                </template>
              </el-table-column>
              <el-table-column label="映射后系统字段" width="140">
                <template #default="{ row }">
                  <b>{{ row.label }}</b>
                </template>
              </el-table-column>
              <el-table-column label="必填" width="70">
                <template #default="{ row }">
                  <el-tag v-if="row.required" type="danger" size="small">必填</el-tag>
                  <span v-else class="case-import__optional">选填</span>
                </template>
              </el-table-column>
              <el-table-column label="填写说明">
                <template #default="{ row }">
                  <span class="case-import__field-desc">{{ row.desc }}</span>
                </template>
              </el-table-column>
            </el-table>
          </div>

          <div class="case-import__preview">
            <div class="case-import__preview-head">
              <span>
                归类预览（用例级节点由后端判重）
                <span v-if="previewCount" class="case-import__preview-count">
                  共 {{ previewCount }} 个节点
                </span>
              </span>
              <el-button link type="primary" :disabled="busy" @click="reclassifyCurrent">
                重新归类
              </el-button>
            </div>
            <div class="case-import__preview-body">
              <div v-if="currentSheet!.loading" class="case-import__placeholder">归类中…</div>
              <div v-else-if="currentSheet!.error" class="case-import__placeholder is-error">
                {{ currentSheet!.error }}
              </div>
              <div v-else-if="!currentSheet!.tree.length" class="case-import__placeholder">
                没有可归类的行，请检查用例编码等映射是否正确
              </div>
              <div v-else class="case-import__preview-inner">
                <div
                  v-for="node in flatten(currentSheet!.tree)"
                  :key="node.key"
                  class="case-import__node"
                  :class="{ 'is-case': node.level === currentSheet!.maxLevel }"
                  :style="{ paddingLeft: `${(node.level - 1) * 18}px` }"
                >
                  <span class="case-import__node-tag">
                    {{ node.level === currentSheet!.maxLevel ? '用例' : `L${node.level}` }}
                  </span>
                  <span class="case-import__node-text">{{ node.code }} {{ node.name }}</span>
                  <el-tag v-if="node.fileDup" type="danger" size="small">文件内重复 · 不导入</el-tag>
                  <el-tag v-else-if="node.setDup" type="danger" size="small">集重复 · 不导入</el-tag>
                  <el-tag v-else-if="node.libraryDup" type="primary" size="small">库重复 · 可导入</el-tag>
                  <span v-if="node.rowIndex !== undefined" class="case-import__node-row">
                    第 {{ node.rowIndex + 1 }} 行
                  </span>
                  <span
                    v-if="node.level === currentSheet!.maxLevel && caseAttrSummary(node)"
                    class="case-import__node-attr"
                    :title="caseAttrSummary(node) || ''"
                  >
                    {{ shortText(caseAttrSummary(node) || '') }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </template>
        <el-empty v-else description="没有可导入的 Sheet，请返回上一步重新选择文件" :image-size="80" />
      </template>

      <!-- 第 3 步：确认导入 -->
      <template v-else>
        <template v-if="result">
          <el-result icon="success" title="导入完成">
            <template #sub-title>
              <div class="case-import__result">
                <p>
                  用例集新建 {{ result.setCreated }} 个，写入用例 {{ result.created }} 条，跳过
                  {{ result.skipped }} 条（提交 {{ result.totalRows }} 行）
                </p>
                <p v-for="item in result.sets || []" :key="item.setId" class="case-import__result-set">
                  · {{ item.setName }}{{ item.reused ? '（复用已有用例集）' : '（新建用例集）' }} 写入
                  {{ item.imported }} 条
                </p>
              </div>
            </template>
          </el-result>
          <div v-if="(result.skippedDetail || []).length" class="case-import__skipped">
            <div class="case-import__skipped-head">跳过明细（{{ result.skippedDetail.length }} 条）</div>
            <el-table
              :data="result.skippedDetail"
              border
              size="small"
              max-height="220"
              scrollbar-always-on
            >
              <el-table-column prop="sheetName" label="Sheet" width="150" show-overflow-tooltip />
              <el-table-column label="行号" width="80">
                <template #default="{ row }">{{ row.rowIndex + 1 }}</template>
              </el-table-column>
              <el-table-column prop="caseCode" label="用例编码" width="140" show-overflow-tooltip />
              <el-table-column prop="reason" label="跳过原因" show-overflow-tooltip />
            </el-table>
          </div>
        </template>
        <template v-else-if="sheets.length">
          <div class="case-import__summary">
            <div>
              共 <b>{{ sheets.length }}</b> 个用例集，将导入
              <b>{{ importSummary.importable }}</b> 条（其中用例库重复但当前集不重复
              <b>{{ importSummary.libraryDup }}</b> 条，仍导入）；跳过：文件内重复
              <b>{{ importSummary.fileDup }}</b> 条，当前用例集重复
              <b>{{ importSummary.setDup }}</b> 条
            </div>
            <div class="case-import__summary-set">
              同名用例集已存在则导入其中，层级按映射列的值原样保留；每个用例集下先列字段映射，再列用例明细。
            </div>
          </div>
          <el-table
            :data="sheetBlocks"
            row-key="key"
            border
            size="small"
            default-expand-all
            class="case-import__confirm"
          >
            <el-table-column type="expand">
              <template #default="{ row }">
                <div class="case-import__expand">
                  <div class="case-import__mapcheck">
                    <div class="case-import__mapcheck-head">字段映射（第二步所选）</div>
                    <div class="case-import__mapcheck-grid">
                      <div
                        v-for="field in row.mapping"
                        :key="field.label"
                        class="case-import__mapcheck-item"
                      >
                        <span class="case-import__mapcheck-label">{{ field.label }}</span>
                        <span class="case-import__mapcheck-arrow">←</span>
                        <span
                          class="case-import__mapcheck-col"
                          :class="{ 'is-empty': !field.column }"
                          :title="field.column || '未映射'"
                        >
                          {{ field.column || '未映射' }}
                        </span>
                      </div>
                    </div>
                  </div>
                  <el-table :data="row.rows" border size="small">
                    <el-table-column prop="code" label="用例编码" width="150" show-overflow-tooltip />
                    <el-table-column prop="name" label="用例名称" min-width="160" show-overflow-tooltip />
                    <el-table-column label="导入状态" min-width="210">
                      <template #default="{ row: caseRow }">
                        <el-tag v-if="caseRow.fileDup" type="danger" size="small">
                          跳过：文件内编码+名称重复
                        </el-tag>
                        <el-tag v-else-if="caseRow.setDup" type="danger" size="small">
                          跳过：当前用例集重复
                        </el-tag>
                        <el-tag v-else-if="caseRow.libraryDup" type="primary" size="small">
                          用例库重复（当前集不重复），导入
                        </el-tag>
                        <el-tag v-else type="success" size="small">可导入</el-tag>
                      </template>
                    </el-table-column>
                  </el-table>
                  <p v-if="!row.rows.length" class="case-import__note">
                    该用例集没有可导入的用例，请返回第二步检查映射。
                  </p>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="setName" label="目标用例集" min-width="200" show-overflow-tooltip />
            <el-table-column prop="sourceName" label="来源 Sheet" width="170" show-overflow-tooltip />
            <el-table-column label="用例数" width="90" align="right">
              <template #default="{ row }">{{ row.total }}</template>
            </el-table-column>
            <el-table-column label="可导入" width="90" align="right">
              <template #default="{ row }">
                <b>{{ row.importable }}</b>
              </template>
            </el-table-column>
            <el-table-column label="跳过" width="150">
              <template #default="{ row }">
                <span v-if="row.fileDup + row.setDup === 0" class="case-import__optional">无</span>
                <span v-else>
                  文件内 {{ row.fileDup }} · 集内 {{ row.setDup }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="字段映射" min-width="220">
              <template #default="{ row }">
                <span
                  class="case-import__map-summary"
                  :title="row.mapping.map((f) => `${f.label} ← ${f.column || '未映射'}`).join('；')"
                >
                  已映射 {{ row.mappedCount }}/{{ row.mapping.length }}：{{ row.mappingBrief }}
                </span>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty description="没有可导入的用例集" :image-size="72" />
            </template>
          </el-table>
          <p class="case-import__note">
            用例编码、用例名称为必填；判重（编码+名称）在后端完成，预览即标记，导入时仍会复核并回明细。
          </p>
        </template>
        <el-empty v-else description="没有可导入的 Sheet，请返回上一步" :image-size="80" />
      </template>
    </div>

    <template #footer>
      <el-button :disabled="busy" @click="visible = false">{{ done ? '关闭' : '取消' }}</el-button>
      <el-button v-if="!done" :disabled="step === 1 || busy" @click="handlePrev">上一步</el-button>
      <el-button v-if="!done" type="primary" :loading="busy" @click="handleNext">
        {{ step === 3 ? '确认导入' : '下一步' }}
      </el-button>
      <el-button v-else type="primary" @click="visible = false">完成</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as CaseImportApi from '@/api/tc/caseImport'

defineOptions({ name: 'CaseImportDialog' })

const message = useMessage()
const emit = defineEmits<{ success: [] }>()

const STEP_NAMES = ['上传文件', '匹配属性字段', '确认导入']
const ALLOWED_EXTENSIONS = ['xlsx', 'xlsm', 'xls']

interface FieldMeta {
  key: CaseImportApi.ImportFieldKey | null
  label: string
  required: boolean
  desc: string
}

const FIELD_META: FieldMeta[] = [
  {
    key: 'categoryLevel1Code',
    label: '一级功能类别',
    required: false,
    desc: '可选项。决定用例在用例集内归属的一级类别；未识别时该层不生成，用例直接挂在用例集下。'
  },
  {
    key: 'categoryLevel2Code',
    label: '二级功能类别',
    required: false,
    desc: '可选项。二级类别归属一级类别；一级留空时该列不生效。'
  },
  {
    key: 'caseCode',
    label: '用例编码',
    required: true,
    desc: '必填项。用例以编码+名称判重：文件内或当前用例集内重复跳过不导入；用例库（其他集）重复仅提示并仍导入。'
  },
  {
    key: null,
    label: '用例名称',
    required: true,
    desc: '必填项。用例名称自动填充选择用例编码的下一列，无需映射。'
  },
  {
    key: 'funcDesc',
    label: '功能描述',
    required: false,
    desc: '可选项。默认不映射，可手动映射表头字段。'
  },
  {
    key: 'steps',
    label: '测试步骤（方法）',
    required: false,
    desc: '可选项。默认不映射，可手动映射表头字段。'
  },
  {
    key: 'expected',
    label: '预期结果',
    required: false,
    desc: '可选项。默认不映射，可手动映射表头字段。'
  }
]

interface CaseNode {
  key: string
  level: number
  code: string
  name: string
  funcDesc?: string
  steps?: string
  expected?: string
  rowIndex?: number
  fileDup?: boolean | null
  setDup?: boolean | null
  libraryDup?: boolean | null
  categoryPath: string
  children?: CaseNode[]
}

interface SheetState extends CaseImportApi.SheetParse {
  /** 组件内部唯一键（Sheet 名可能重复） */
  key: string
  setName: string
  mapping: CaseImportApi.ImportMapping
  tree: CaseNode[]
  maxLevel: number
  /** 映射改动后树已过期 */
  dirty: boolean
  loading: boolean
  /** 归类请求序号：晚到的旧响应不能覆盖当前树 */
  seq: number
  error?: string
}

const visible = ref(false)
const step = ref(1)
const parsing = ref(false)
const submitting = ref(false)
const classifying = ref(false)
const uploadRef = ref()
const pickedFile = ref<File | null>(null)
const fileName = ref('')
const sheets = ref<SheetState[]>([])
const active = ref(0)
const done = ref(false)
const result = ref<CaseImportApi.ImportConfirmRespVO | null>(null)
/** 每次开关弹窗自增，用来丢弃上一次会话的异步回包 */
const session = ref(0)

const busy = computed(
  () => parsing.value || submitting.value || classifying.value || sheets.value.some((item) => item.loading)
)

const currentSheet = computed<SheetState | undefined>(() => sheets.value[active.value])

const autoNameColumnLabel = computed(() => {
  const sheet = currentSheet.value
  if (!sheet) return '（不映射）'
  const codeIndex = sheet.mapping.caseCode
  if (codeIndex === null || codeIndex === undefined) return '（不映射）'
  const column = sheet.columns.find((item) => item.index === codeIndex + 1)
  return `${column ? column.title : '（空列）'}（编码列的下一列）`
})

/** 第三步字段映射确认：按每个 Sheet 列出「系统字段 ← 所选表头列」 */
const mappingCheck = computed(() =>
  sheets.value.map((sheet) => ({
    key: sheet.key,
    setName: sheet.setName || sheet.name,
    fields: FIELD_META.map((meta) => {
      const columnOf = (index: number | null | undefined) =>
        index === null || index === undefined
          ? undefined
          : sheet.columns.find((item) => item.index === index)
      // 用例名称没有独立映射列，固定取「用例编码列的下一列」
      if (!meta.key) {
        const codeIndex = sheet.mapping.caseCode
        const column =
          codeIndex === null || codeIndex === undefined ? undefined : columnOf(codeIndex + 1)
        return { label: meta.label, column: column ? columnLabel(column) : '' }
      }
      const column = columnOf(sheet.mapping[meta.key])
      return { label: meta.label, column: column ? columnLabel(column) : '' }
    })
  }))
)

/** 拖拽框内展示的已选文件大小 */
const pickedFileSize = computed(() => {
  const size = pickedFile.value?.size || 0
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  if (size >= 1024) return `${Math.round(size / 1024)} KB`
  return `${size} B`
})

const open = () => {
  reset()
  visible.value = true
}

const reset = () => {
  session.value += 1
  step.value = 1
  parsing.value = false
  submitting.value = false
  classifying.value = false
  pickedFile.value = null
  fileName.value = ''
  sheets.value = []
  active.value = 0
  done.value = false
  result.value = null
  uploadRef.value?.clearFiles?.()
}

const handleClosed = () => {
  // 关闭动画结束后清空，避免清掉下一次会话刚拿到的数据
  session.value += 1
  reset()
}

const resetPickedFile = () => {
  pickedFile.value = null
  fileName.value = ''
  uploadRef.value?.clearFiles?.()
}

const handleFileChange = (file: { raw?: File; name?: string }) => {
  const raw = file?.raw
  if (!raw) return
  const extension = (raw.name.split('.').pop() || '').toLowerCase()
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    message.warning('仅支持 .xlsx / .xlsm / .xls 格式')
    resetPickedFile()
    return
  }
  pickedFile.value = raw
  fileName.value = raw.name
}

const handleFileRemove = () => {
  resetPickedFile()
}

/** limit=1 时第二次选择会走这里：直接替换当前文件，而不是让用户先移除 */
const handleFileExceed = (files?: File[]) => {
  const next = files?.[0]
  if (!next) return
  uploadRef.value?.clearFiles?.()
  uploadRef.value?.handleStart?.(next)
}

const defaultMapping = (roles: CaseImportApi.ImportMapping): CaseImportApi.ImportMapping => ({
  categoryLevel1Code: roles?.categoryLevel1Code ?? null,
  categoryLevel2Code: roles?.categoryLevel2Code ?? null,
  caseCode: roles?.caseCode ?? null,
  funcDesc: null,
  steps: null,
  expected: null,
  enabled: null
})

const columnLabel = (column: CaseImportApi.ImportColumnMeta) => (column.title || '（空表头）').replace(/\n/g, ' ')

const toCaseNode = (
  node: CaseImportApi.ImportNodeVO,
  parentPath: string,
  keyPrefix: string
): CaseNode => {
  const path = parentPath ? `${parentPath} / ${node.code} ${node.name}` : `${node.code} ${node.name}`
  return {
    key: `${keyPrefix}-${node.level}-${node.rowIndex ?? 0}-${node.code}-${node.name}`,
    level: node.level,
    code: node.code,
    name: node.name,
    funcDesc: node.funcDesc,
    steps: node.steps,
    expected: node.expected,
    rowIndex: node.rowIndex,
    fileDup: node.fileDup,
    setDup: node.setDup,
    libraryDup: node.libraryDup,
    categoryPath: parentPath,
    children: (node.children || []).map((child, index) =>
      toCaseNode(child, path, `${keyPrefix}-${index}`)
    )
  }
}

const flatten = (nodes: CaseNode[]): CaseNode[] => {
  const list: CaseNode[] = []
  const walk = (items: CaseNode[]) => {
    for (const node of items) {
      list.push(node)
      if (node.children?.length) walk(node.children)
    }
  }
  walk(nodes)
  return list
}

/** 当前 Sheet 预览里实际渲染的节点数，用于提示「还有内容」 */
const previewCount = computed(() => (currentSheet.value ? flatten(currentSheet.value.tree).length : 0))

const caseCount = (sheet: SheetState) => {
  const maxLevel = sheet.maxLevel
  return flatten(sheet.tree).filter((node) => node.level === maxLevel).length
}

/** 用例级节点的属性摘要（功能描述/测试步骤/预期结果），仅用于预览行 */
const caseAttrSummary = (node: CaseNode): string | null => {
  const parts: string[] = []
  if (node.funcDesc) parts.push(`功能描述：${node.funcDesc}`)
  if (node.steps) parts.push(`测试步骤：${node.steps}`)
  if (node.expected) parts.push(`预期结果：${node.expected}`)
  return parts.length ? parts.join('；') : null
}

const shortText = (value: string) => {
  const text = String(value).replace(/\s*\n\s*/g, ' ')
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

const parseFile = async () => {
  const file = pickedFile.value
  if (!file) {
    message.warning('请先选择 Excel 文件')
    return
  }
  const current = session.value
  parsing.value = true
  try {
    const data = await CaseImportApi.parseCaseImportFile(file)
    if (current !== session.value) return
    const parsed = data?.sheets || []
    sheets.value = parsed.map((sheet, index) => ({
      ...sheet,
      key: `sheet-${index}-${sheet.name}`,
      setName: sheet.name,
      mapping: defaultMapping(sheet.roles),
      tree: [],
      maxLevel: 0,
      dirty: true,
      loading: false,
      seq: 0
    }))
    fileName.value = data?.fileName || file.name
    active.value = 0
    step.value = 2
    if (sheets.value.length) await classify(sheets.value[0])
  } finally {
    if (current === session.value) parsing.value = false
  }
}

const classify = async (sheet: SheetState | undefined) => {
  if (!sheet) return
  if (!sheet.dirty) return
  if (!hasCaseCode(sheet)) {
    sheet.tree = []
    sheet.maxLevel = 0
    sheet.error = '请先映射「用例编码」列'
    return
  }
  const current = session.value
  const seq = ++sheet.seq
  sheet.loading = true
  sheet.error = undefined
  try {
    const data = await CaseImportApi.classifyCaseImport({
      rows: sheet.rows,
      headerRowIndex: sheet.headerRowIndex,
      mapping: sheet.mapping,
      setName: sheet.setName || undefined
    })
    if (current !== session.value || seq !== sheet.seq) return
    sheet.tree = (data?.tree || []).map((node, index) =>
      toCaseNode(node, '', `${sheet.key}-${index}`)
    )
    sheet.maxLevel = data?.maxLevel || 0
    sheet.dirty = false
  } catch (error: any) {
    if (current !== session.value || seq !== sheet.seq) return
    sheet.tree = []
    sheet.maxLevel = 0
    sheet.error = `归类失败：${error?.message || '请重试'}`
  } finally {
    if (current === session.value && seq === sheet.seq) sheet.loading = false
  }
}

const hasCaseCode = (sheet: SheetState) => {
  const index = sheet.mapping.caseCode
  return index !== null && index !== undefined
}

const markMappingDirty = () => {
  const sheet = currentSheet.value
  if (!sheet) return
  sheet.dirty = true
}

const changeMapping = async (key: CaseImportApi.ImportFieldKey, value: number) => {
  const sheet = currentSheet.value
  if (!sheet) return
  sheet.mapping[key] = value === -1 ? null : value
  sheet.dirty = true
  await classify(sheet)
}

const reclassifyCurrent = async () => {
  const sheet = currentSheet.value
  if (!sheet) return
  sheet.dirty = true
  await classify(sheet)
}

const switchSheet = async (index: number) => {
  if (index === active.value) return
  active.value = index
  const sheet = sheets.value[index]
  if (sheet) await classify(sheet)
}

/**
 * 删除 Sheet：删掉当前项后 active 自动落到原下一个，所以必须对新的当前 Sheet 按需归类，
 * 否则页签显示「未归类」却永远不发 classify。删前面项时索引整体前移，但 Sheet 没变、不用重归类。
 */
const removeSheet = async (index: number) => {
  const removed = sheets.value[index]
  if (removed) removed.seq += 1 // 作废该 Sheet 的在途归类响应
  sheets.value.splice(index, 1)
  if (!sheets.value.length) {
    active.value = 0
    return
  }
  if (active.value > index) active.value -= 1
  else if (active.value >= sheets.value.length) active.value = sheets.value.length - 1
  const sheet = sheets.value[active.value]
  if (sheet) await classify(sheet)
}

const importSummary = computed(() => {
  const summary = { importable: 0, fileDup: 0, setDup: 0, libraryDup: 0 }
  for (const sheet of sheets.value) {
    for (const node of flatten(sheet.tree)) {
      if (node.level !== sheet.maxLevel) continue
      if (node.fileDup) summary.fileDup += 1
      else if (node.setDup) summary.setDup += 1
      else {
        summary.importable += 1
        if (node.libraryDup) summary.libraryDup += 1
      }
    }
  }
  return summary
})

/**
 * 第三步的两级表格数据：一行一个用例集（父行展示集名/条数/映射摘要），
 * 展开后是该集的字段映射 + 用例明细（二级表格）。
 */
const sheetBlocks = computed(() =>
  sheets.value.map((sheet, index) => {
    const rows = flatten(sheet.tree).filter((node) => node.level === sheet.maxLevel)
    const fields = mappingCheck.value[index]?.fields || []
    const mapped = fields.filter((field) => !!field.column)
    const fileDup = rows.filter((node) => node.fileDup).length
    const setDup = rows.filter((node) => !node.fileDup && node.setDup).length
    return {
      key: sheet.key,
      setName: sheet.setName,
      sourceName: sheet.name,
      total: rows.length,
      importable: rows.length - fileDup - setDup,
      fileDup,
      setDup,
      mapping: fields,
      mappedCount: mapped.length,
      mappingBrief: mapped
        .slice(0, 2)
        .map((field) => `${field.label}←${field.column}`)
        .join('，'),
      rows
    }
  })
)

const validateSheets = () => {
  if (!sheets.value.length) {
    message.warning('没有可导入的 Sheet')
    return false
  }
  for (const sheet of sheets.value) {
    if (!sheet.setName || !sheet.setName.trim()) {
      active.value = sheets.value.indexOf(sheet)
      message.warning(`Sheet「${sheet.name}」的用例集名不能为空`)
      return false
    }
  }
  for (const sheet of sheets.value) {
    if (!hasCaseCode(sheet)) {
      active.value = sheets.value.indexOf(sheet)
      message.warning(`Sheet「${sheet.setName}」必须先映射「用例编码」列`)
      return false
    }
  }
  return true
}

const toStep3 = async () => {
  if (!validateSheets()) return
  const pending = sheets.value.filter((sheet) => sheet.dirty)
  if (pending.length) {
    classifying.value = true
    try {
      await Promise.all(pending.map((sheet) => classify(sheet)))
    } finally {
      classifying.value = false
    }
    if (pending.some((sheet) => sheet.error)) {
      active.value = sheets.value.indexOf(pending.find((sheet) => sheet.error)!)
      message.warning('部分 Sheet 归类失败，请检查映射后重试')
      return
    }
  }
  step.value = 3
}

const doConfirm = async () => {
  if (!validateSheets()) return
  const current = session.value
  submitting.value = true
  try {
    const data = await CaseImportApi.confirmCaseImport({
      sheets: sheets.value.map((sheet) => ({
        setName: sheet.setName.trim(),
        caseLevel: sheet.maxLevel || null,
        headerRowIndex: sheet.headerRowIndex,
        mapping: sheet.mapping,
        rows: sheet.rows
      }))
    })
    if (current !== session.value) return
    result.value = data || null
    done.value = true
    emit('success')
  } finally {
    if (current === session.value) submitting.value = false
  }
}

const handlePrev = () => {
  if (busy.value) return
  if (step.value === 2) {
    step.value = 1
    return
  }
  step.value = 2
}

const handleNext = () => {
  if (busy.value) return
  if (step.value === 1) parseFile()
  else if (step.value === 2) toStep3()
  else doConfirm()
}

defineExpose({ open })
</script>

<style lang="scss" scoped>
.case-import {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-12);
  min-height: 0;
}

.case-import__steps {
  display: flex;
  gap: var(--app-space-24);
  align-items: center;
  padding: 0;
  margin: 0;
  list-style: none;
}

.case-import__step {
  display: flex;
  gap: var(--app-space-8);
  align-items: center;
  color: var(--app-color-text-tertiary);

  &.is-active {
    color: var(--app-color-primary);
    font-weight: 600;
  }

  &.is-done {
    color: var(--app-color-success);
  }
}

.case-import__step-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-white);
  background: var(--app-color-border);
  border-radius: var(--app-radius-circle);

  .case-import__step.is-active & {
    background: var(--app-color-primary);
  }

  .case-import__step.is-done & {
    background: var(--app-color-success);
  }
}

.case-import__upload {
  :deep(.el-upload) {
    width: 100%;
  }

  :deep(.el-upload-dragger) {
    width: 100%;
    padding: var(--app-space-20) var(--app-space-16);
  }
}

.case-import__upload-icon {
  margin-bottom: var(--app-space-8);
  font-size: var(--app-font-size-display);
  color: var(--app-color-text-tertiary);
}

/* 选中文件后，文件名直接占满拖拽框，不再出现框下的文件列表 */
.case-import__picked {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  align-items: center;
  justify-content: center;
  width: 100%;
  color: var(--app-color-text);
}

.case-import__picked-icon {
  flex-shrink: 0;
  font-size: var(--app-font-size-lg);
  color: var(--app-color-primary);
}

.case-import__picked-name {
  max-width: 420px;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-import__picked-size,
.case-import__picked-hint {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.case-import__picked-remove {
  height: auto;
  padding: 0 2px;
  font-size: var(--app-font-size-sm);
}

.case-import__pills {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
}

.case-import__pill {
  display: inline-flex;
  gap: var(--app-space-4);
  align-items: center;
  max-width: 260px;
  padding: 4px 8px 4px 12px;
  color: var(--app-color-text-secondary);
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: var(--app-border-width) solid var(--app-color-border);
  border-radius: var(--app-radius-pill);

  &.is-active {
    color: var(--app-color-primary);
    background: var(--app-color-primary-light-8);
    border-color: var(--app-color-primary);
  }
}

.case-import__pill-name {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-import__pill-count {
  flex-shrink: 0;
  font-size: var(--app-font-size-sm);
}

.case-import__pill-del {
  height: auto;
  padding: 0 2px;
  font-size: var(--app-font-size-lg);
  line-height: 1;
}

.case-import__mapping {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-12);
}

.case-import__setname {
  display: flex;
  gap: var(--app-space-8);
  align-items: center;
}

.case-import__setname-label {
  flex-shrink: 0;
  color: var(--app-color-text-secondary);
}

.case-import__setname-tip {
  flex-shrink: 0;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.case-import__auto {
  color: var(--app-color-text-tertiary);
}

.case-import__optional {
  color: var(--app-color-text-tertiary);
}

.case-import__field-desc {
  font-size: var(--app-font-size-sm);
  line-height: 1.5;
  color: var(--app-color-text-tertiary);
}

.case-import__preview {
  border: var(--app-border-width) solid var(--app-color-border);
  border-radius: var(--app-radius);
}

.case-import__preview-count {
  margin-left: var(--app-space-8);
  font-size: var(--app-font-size-sm);
  font-weight: 400;
  color: var(--app-color-text-tertiary);
}

.case-import__preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--app-space-8) var(--app-space-12);
  font-weight: 600;
  background: var(--app-color-fill-tertiary);
  border-bottom: var(--app-border-width) solid var(--app-color-border-secondary);
}

.case-import__preview-body {
  /* 不设固定高度、不做内部滚动：第二步从映射表到预览整体随弹窗正文滚动 */
  min-height: 120px;
}

.case-import__preview-inner {
  padding: var(--app-space-8) var(--app-space-12);
}

.case-import__placeholder {
  padding: var(--app-space-12);
  color: var(--app-color-text-tertiary);

  &.is-error {
    color: var(--app-color-error);
  }
}

.case-import__node {
  display: flex;
  gap: var(--app-space-8);
  align-items: center;
  padding-top: 2px;
  padding-bottom: 2px;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text);
  white-space: nowrap;
}

.case-import__node-tag {
  flex-shrink: 0;
  min-width: 34px;
  padding: 0 4px;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
  text-align: center;
  background: var(--app-color-primary-light-8);
  border-radius: var(--app-radius);
}

.case-import__node.is-case .case-import__node-tag {
  color: var(--app-color-warning);
  background: var(--app-color-warning-light-8);
}

.case-import__node-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.case-import__node-row {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.case-import__node-attr {
  overflow: hidden;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  text-overflow: ellipsis;
}

.case-import__expand {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  padding: var(--app-space-8) var(--app-space-12) var(--app-space-12) var(--app-space-48);
}

.case-import__map-summary {
  display: block;
  overflow: hidden;
  color: var(--app-color-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-import__mapcheck {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-fill-tertiary);
  border-radius: var(--app-radius);
}

.case-import__mapcheck-head {
  font-weight: 600;
  color: var(--app-color-text-secondary);
}

.case-import__mapcheck-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px var(--app-space-12);
}

.case-import__mapcheck-item {
  display: flex;
  gap: var(--app-space-4);
  align-items: baseline;
  min-width: 0;
  font-size: var(--app-font-size-sm);
  line-height: 20px;
}

.case-import__mapcheck-label {
  flex-shrink: 0;
  min-width: 6.5em;
  color: var(--app-color-text-secondary);
}

.case-import__mapcheck-arrow {
  flex-shrink: 0;
  color: var(--app-color-text-tertiary);
}

.case-import__mapcheck-col {
  overflow: hidden;
  color: var(--app-color-text);
  text-overflow: ellipsis;
  white-space: nowrap;

  &.is-empty {
    color: var(--app-color-text-tertiary);
  }
}

.case-import__summary {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  padding: var(--app-space-12);
  color: var(--app-color-text-secondary);
  background: var(--app-color-fill-tertiary);
  border: var(--app-border-width) solid var(--app-color-border);
  border-radius: var(--app-radius);
}

.case-import__summary-set {
  color: var(--app-color-warning);
}

.case-import__note {
  margin: 0;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.case-import__result {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  color: var(--app-color-text-secondary);

  p {
    margin: 0;
  }
}

.case-import__result-set {
  font-size: var(--app-font-size-sm);
}

.case-import__skipped {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
}

.case-import__skipped-head {
  font-weight: 600;
  color: var(--app-color-text-secondary);
}
</style>