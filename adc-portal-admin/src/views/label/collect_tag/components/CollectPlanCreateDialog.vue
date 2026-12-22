<template>
  <AppDialog
    v-model="visible"
    class="ds-detail"
    :title="title"
    width="1200px"
    destroy-on-close
    :close-on-click-modal="false"
    @open="onOpen"
    :loading="(submitting)">
    <div class="plan-builder">
      <!-- 生成结果视图 -->
      <template v-if="result">
        <div class="plan-result-ok">
          <Icon icon="ep:circle-check" class="plan-result-icon" />
          <b>标签已保存，链接已生成，可直接复制分享</b>
        </div>
        <div class="ds-kv plan-result-kv">
          <div class="ds-kv-item"><span class="ds-kv-label">计划名称</span><span class="ds-kv-value">{{ result.name }}</span></div>
          <div class="ds-kv-item"><span class="ds-kv-label">已选标签</span><span class="ds-kv-value">{{ result.tagCount }} 个标签值</span></div>
          <div class="ds-kv-item full"><span class="ds-kv-label">车辆白名单</span><span class="ds-kv-value ds-chip-wrap"><span v-for="v in result.vehicles" :key="v" class="ds-chip">{{ v }}</span></span></div>
          <div class="ds-kv-item full"><span class="ds-kv-label">日期范围</span><span class="ds-kv-value">{{ result.dateFrom }} ~ {{ result.dateTo }}</span></div>
          <div class="ds-kv-item full">
            <span class="ds-kv-label">计划共享链接</span>
            <span class="ds-kv-value"><textarea class="ds-result-link ds-mono" readonly rows="3" :value="result.shareLink"></textarea></span>
          </div>
        </div>
        <p class="ds-muted">
          打标人员打开链接，输入已有人员访问码后选择车辆即可打标，无需再创建或发布。
        </p>
      </template>

      <!-- 编辑视图 -->
      <template v-else>
        <div class="plan-tip" role="note">
          <Icon icon="ep:info-filled" class="plan-tip-icon" />
          <span>圈选标签并填写计划信息，点击一次「生成计划链接」即可分享，无需另建集合或发布。</span>
        </div>
        <div class="plan-editor">
          <section class="plan-panel plan-editor-left">
            <div class="plan-panel-head">
              <b>圈选标签</b>
              <span class="ds-muted">版本 {{ versionCode }} · {{ totalCategories }} 个目录 / {{ totalTags }} 个标签</span>
            </div>
            <div class="plan-search-wrap">
              <Icon icon="ep:search" class="plan-search-icon" />
              <input v-model="keyword" class="ds-input plan-search" placeholder="搜索目录、标签名称或标签值" />
            </div>
            <div class="plan-tags">
              <template v-for="row in rows" :key="rowKey(row)">
                <div v-if="row.type === 'cat'" class="pt-cat" :style="{ paddingLeft: row.depth * 14 + 'px' }">
                  <span v-if="row.depth" class="pt-guides" :style="guidesStyle(row.depth)"></span>
                  <div class="pt-cat-hd" @click="toggleCat(row.code)">
                    <span class="pt-caret" :class="{ open: row.open }"><Icon icon="ep:caret-right" /></span>
                    <Icon :icon="row.open ? 'ep:folder-opened' : 'ep:folder'" class="pt-folder" />
                    <span class="pt-grow">{{ row.name }}</span>
                    <span v-if="row.count" class="pt-cat-count">{{ row.count }}</span>
                  </div>
                </div>
                <div v-else-if="row.type === 'tag'" class="pt-tag" :style="{ paddingLeft: row.depth * 14 + 'px' }">
                  <span v-if="row.depth" class="pt-guides" :style="guidesStyle(row.depth)"></span>
                  <div class="pt-tag-hd" @click="toggleTag(row.tag.tagCode!)">
                    <span v-if="isSelectable(row.tag)" class="pt-caret" :class="{ open: row.open }"><Icon icon="ep:caret-right" /></span>
                    <input
                      v-if="isSelectable(row.tag)"
                      type="checkbox"
                      class="pt-tag-all"
                      :checked="tagAllChecked(row)"
                      :indeterminate="tagIndeterminate(row)"
                      @click.stop
                      @change="toggleTagAll(row.tag, $event)"
                    />
                    <span v-else class="pt-no-check"></span>
                    <span class="pt-grow">{{ row.tag.tagName }}</span>
                    <span v-if="row.tag.valueUnit" class="pt-unit">{{ row.tag.valueUnit }}</span>
                    <span v-if="!isSelectable(row.tag)" class="pt-badge">不可圈选</span>
                    <span v-else-if="row.count" class="pt-badge is-selected">{{ row.count }}/{{ row.values.length }}</span>
                  </div>
                  <div v-if="isSelectable(row.tag) && row.open" class="pt-values">
                    <label v-for="val in row.values" :key="val.key" class="pt-val">
                      <input type="checkbox" :checked="selected.has(val.key)" @change="toggleValue(val.key)" />
                      <span>{{ val.value }}</span>
                    </label>
                    <span v-if="!row.values.length" class="ds-muted">无匹配标签值</span>
                  </div>
                </div>
              </template>
              <div v-if="!rows.length" class="ds-empty-tip">没有匹配的标签值</div>
            </div>
          </section>

          <section class="plan-panel plan-editor-right">
            <div class="plan-field">
              <label>计划名称</label>
              <input v-model="name" class="ds-input" maxlength="120" placeholder="例如：华东高速八月计划" />
            </div>
            <div class="plan-field">
              <label>车辆白名单</label>
              <div ref="pickerEl" class="veh-picker" @click="onPickerClick">
                <span v-for="(v, i) in vehicleScope" :key="v" class="ds-chip veh-chip">
                  {{ v }}<b class="veh-x" @click.stop="removeVehicle(i)">×</b>
                </span>
                <input
                  ref="vehicleInputEl"
                  v-model="vehicleInput"
                  class="veh-input"
                  type="text"
                  placeholder="输入车编号后回车添加"
                  autocomplete="off"
                  @focus="vehicleDropVisible = true"
                  @input="onVehicleInput"
                  @keydown.enter.prevent="addVehicle(vehicleInput)"
                  @keydown.delete="onVehicleBackspace"
                />
                <div v-if="vehicleDropVisible" class="veh-drop" @click.stop>
                  <div v-for="c in vehicleDropItems" :key="c" class="veh-drop-item" @click="addVehicle(c)">
                    {{ c }}
                  </div>
                  <div v-if="showAddCandidate" class="veh-drop-item veh-drop-add" @click="addVehicle(vehicleInput.trim())">
                    + 新增候选「{{ vehicleInput.trim() }}」
                  </div>
                </div>
              </div>
            </div>
            <div class="plan-field-row">
              <div class="plan-field">
                <label>开始日期</label>
                <el-date-picker v-model="dateFrom" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" :clearable="false" />
              </div>
              <div class="plan-field">
                <label>结束日期</label>
                <el-date-picker v-model="dateTo" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" :clearable="false" />
              </div>
            </div>
            <div class="plan-field">
              <label>关闭提醒时间（可选）</label>
              <el-date-picker v-model="expireTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" placeholder="关闭提醒时间" />
            </div>
            <div class="plan-field">
              <label>备注</label>
              <textarea v-model="remark" class="ds-input plan-remark" rows="2" maxlength="512" placeholder="选填，如有必要可补充说明"></textarea>
            </div>
            <div class="plan-selected-head">
              <b>已选 {{ selectedItems.length }} 个标签值</b>
              <button class="ds-link-btn" type="button" @click="clearSelected">清空</button>
            </div>
            <div class="plan-selected">
              <span v-for="it in selectedItems" :key="it.tagCode + it.tagValue" class="ds-chip plan-chip">
                {{ it.tagName }} = {{ it.tagValue }}
              </span>
              <span v-if="!selectedItems.length" class="ds-muted">请从左侧勾选标签值</span>
            </div>
            <p class="ds-muted plan-foot-tip">
              标签快照与共享链接一起生成。人员访问码独立管理，已有访问码可直接使用。
            </p>
            <div v-if="error" class="plan-error" role="alert">{{ error }}</div>
          </section>
        </div>
      </template>
    </div>

    <template #footer>
      <template v-if="result">
        <button :disabled="(submitting)" class="ds-btn primary" type="button" @click="close">完成</button>
      </template>
      <template v-else>
        <button :disabled="(submitting)" class="ds-btn" type="button" @click="close">取消</button>
        <button class="ds-btn primary" type="button" :disabled="((submitting)) || (submitting)" @click="submit">
          {{ editId != null ? '保存修改' : '生成计划链接' }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import * as CollectTagApi from '@/api/label/collect-tag'
import '../collect-tag.scss'
import type { CatalogCategory, CatalogTag } from '@/types/label/catalog'
import type { CategoryNode, PlanTagItem, PlanSaveReq, VehicleCandidate } from '@/types/label/collect-tag'
import { VEHICLE_RE } from '../constants'
import { buildShareLink } from '../formatters'

defineOptions({ name: 'CollectPlanCreateDialog' })

const props = defineProps<{ modelValue: boolean; editId?: number }>()
const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'created'): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v)
})

const title = computed(() => {
  if (result.value) return '计划链接已生成'
  return props.editId != null ? '编辑打标计划' : '圈选标签并生成链接'
})

// ── 标签树数据 ──────────────────────────────────────
const tree = ref<CatalogCategory[]>([])
const versionCode = ref('')
const totalCategories = ref(0)
const totalTags = ref(0)
const keyword = ref('')

const selected = reactive(new Set<string>())
const collapsedCats = reactive(new Set<string>())
const collapsedTags = reactive(new Set<string>())

const keyOf = (tagCode: string, value: string) => `${tagCode}\u0000${value}`

/** 后端日期可能是 [y, m, d] 数组或字符串，统一转成 YYYY-MM-DD */
const normalizeDate = (v: unknown): string => {
  if (Array.isArray(v) && v.length >= 3) {
    return `${v[0]}-${String(v[1]).padStart(2, '0')}-${String(v[2]).padStart(2, '0')}`
  }
  return typeof v === 'string' ? v : ''
}

/** 后端日期时间可能是 [y, m, d, h, m, s] 数组或字符串，统一转成 YYYY-MM-DD HH:mm:ss */
const normalizeDateTime = (v: unknown): string => {
  if (Array.isArray(v) && v.length >= 6) {
    return `${v[0]}-${String(v[1]).padStart(2, '0')}-${String(v[2]).padStart(2, '0')} ` +
      `${String(v[3]).padStart(2, '0')}:${String(v[4]).padStart(2, '0')}:${String(v[5]).padStart(2, '0')}`
  }
  return typeof v === 'string' ? v : ''
}

const isSelectable = (t: CatalogTag) => Array.isArray(t.valueConfig)
const valuesOf = (t: CatalogTag): { value: string; key: string }[] =>
  isSelectable(t)
    ? (t.valueConfig as string[]).map((v) => ({ value: v, key: keyOf(t.tagCode ?? '', v) }))
    : []

const source = ref<PlanTagItem[]>([])

/**
 * 将标签树摊平成可圈选条目，并沿遍历路径把目录链快照进 categoryPath。
 * 仅 ENUM（数组 valueConfig）标签可圈选。
 */
const buildSource = (nodes: CatalogCategory[]) => {
  const items: PlanTagItem[] = []
  const walk = (list: CatalogCategory[], path: CategoryNode[]) => {
    for (const n of list) {
      const nextPath: CategoryNode[] = [
        ...path,
        { categoryCode: n.categoryCode, categoryName: n.categoryName }
      ]
      for (const t of n.tags ?? []) {
        if (isSelectable(t)) {
          ;(t.valueConfig as string[]).forEach((v, i) =>
            items.push({
              tagCode: t.tagCode ?? '',
              tagName: t.tagName ?? '',
              categoryCode: t.categoryCode ?? '',
              categoryPath: nextPath,
              valueType: t.valueType ?? 'ENUM',
              tagValue: v,
              sortOrder: i + 1
            })
          )
        }
      }
      walk(n.children ?? [], nextPath)
    }
  }
  walk(nodes, [])
  return items
}

const loadTree = async () => {
  try {
    const resp = await CollectTagApi.getCollectTagTree()
    versionCode.value = resp?.versionCode ?? ''
    totalCategories.value = resp?.totalCategories ?? 0
    totalTags.value = resp?.totalTags ?? 0
    tree.value = resp?.tree ?? []
  } catch {
    tree.value = []
  }
  source.value = buildSource(tree.value)
}

// ── 标签树渲染行 ────────────────────────────────────
type CatRow = { type: 'cat'; code: string; name: string; depth: number; count: number; open: boolean }
type TagRow = {
  type: 'tag'
  tag: CatalogTag
  depth: number
  values: { value: string; key: string }[]
  count: number
  open: boolean
}
type TreeRow = CatRow | TagRow

const keyPath = (node: CatalogCategory): string => node.categoryCode
const tagPath = (t: CatalogTag): string => t.tagCode ?? ''

const countIn = (n: CatalogCategory): number => {
  let s = 0
  const walk = (list: CatalogCategory[]) => {
    for (const c of list) {
      for (const t of c.tags ?? []) {
        for (const x of valuesOf(t)) if (selected.has(x.key)) s++
      }
      walk(c.children ?? [])
    }
  }
  walk([n])
  return s
}

const rows = computed<TreeRow[]>(() => {
  const kw = keyword.value.trim().toLowerCase()
  const out: TreeRow[] = []

  const valueHit = (v: string) => !kw || v.toLowerCase().includes(kw)
  const tagHit = (t: CatalogTag) =>
    !kw ||
    (t.tagName ?? '').toLowerCase().includes(kw) ||
    (t.tagCode ?? '').toLowerCase().includes(kw) ||
    valuesOf(t).some((x) => x.value.toLowerCase().includes(kw))
  const nodeHit = (n: CatalogCategory) =>
    !kw ||
    n.categoryName.toLowerCase().includes(kw) ||
    n.categoryCode.toLowerCase().includes(kw) ||
    (n.tags ?? []).some(tagHit) ||
    (n.children ?? []).some(nodeHit)

  const walk = (nodes: CatalogCategory[], depth: number) => {
    for (const n of nodes) {
      if (!nodeHit(n)) continue
      const catOpen = kw ? true : !collapsedCats.has(keyPath(n))
      out.push({ type: 'cat', code: n.categoryCode, name: n.categoryName, depth, count: countIn(n), open: catOpen })
      if (!catOpen) continue
      walk(n.children ?? [], depth + 1)
      for (const t of n.tags ?? []) {
        if (!tagHit(t)) continue
        const sel = isSelectable(t)
        const vals = sel ? valuesOf(t).filter((x) => valueHit(x.value)) : []
        if (kw && sel && !vals.length) continue
        const tagOpen = kw ? true : !collapsedTags.has(tagPath(t))
        out.push({
          type: 'tag',
          tag: t,
          depth: depth + 1,
          values: vals,
          count: vals.filter((x) => selected.has(x.key)).length,
          open: tagOpen
        })
      }
    }
  }
  walk(tree.value, 0)
  return out
})

const rowKey = (row: TreeRow) =>
  row.type === 'cat' ? 'c-' + row.code : 't-' + tagPath(row.tag)

/** 目录树层级引导线：为每个祖先层级画一条 1px 竖虚线，并对齐该层级节点的展开箭头
 *  对齐几何：每层缩进 14px；行内 .pt-cat-hd/.pt-tag-hd 有 padding-left 6px，箭头宽 16px、居中，
 *  因此第 i 层箭头的水平中心 = i*14 + 6 + 8 = i*14 + 14 */
const guidesStyle = (depth: number) => {
  if (depth <= 0) return {}
  const color = 'rgba(148, 163, 184, 0.28)'
  const images: string[] = []
  const sizes: string[] = []
  const positions: string[] = []
  for (let i = 0; i < depth; i++) {
    const x = i * 14 + 14
    images.push(`linear-gradient(to bottom, ${color} 0 3px, transparent 3px 6px)`)
    sizes.push('1px 6px')
    positions.push(`${x}px 0`)
  }
  return {
    // 最深一层线位于 depth*14，故留出 6px 的 gutter 让线条完整绘制在内
    width: `${depth * 14 + 6}px`,
    backgroundImage: images.join(', '),
    backgroundSize: sizes.join(', '),
    backgroundPosition: positions.join(', '),
    backgroundRepeat: 'repeat-y'
  }
}

const toggleCat = (code: string) => {
  collapsedCats.has(code) ? collapsedCats.delete(code) : collapsedCats.add(code)
}
const toggleTag = (code: string) => {
  collapsedTags.has(code) ? collapsedTags.delete(code) : collapsedTags.add(code)
}

const tagAllChecked = (row: TagRow) => row.values.length > 0 && row.count === row.values.length
const tagIndeterminate = (row: TagRow) => row.count > 0 && row.count < row.values.length
const toggleTagAll = (tag: CatalogTag, e: Event) => {
  const checked = (e.target as HTMLInputElement).checked
  for (const x of valuesOf(tag)) {
    checked ? selected.add(x.key) : selected.delete(x.key)
  }
}
const toggleValue = (key: string) => {
  selected.has(key) ? selected.delete(key) : selected.add(key)
}
const clearSelected = () => selected.clear()

const selectedItems = computed(() =>
  source.value.filter((it) => selected.has(keyOf(it.tagCode, it.tagValue)))
)

// ── 车辆白名单 ──────────────────────────────────────
const vehicleScope = ref<string[]>([])
const vehicleInput = ref('')
const vehicleCandidates = ref<VehicleCandidate[]>([])
const vehicleDropVisible = ref(false)
const vehicleInputEl = ref<HTMLInputElement | null>(null)
const pickerEl = ref<HTMLDivElement | null>(null)

const openVehicleDrop = () => {
  vehicleDropVisible.value = true
  vehicleInputEl.value?.focus()
}
const onPickerClick = () => openVehicleDrop()

// 点击下拉之外区域时关闭下拉
const onDocumentClick = (e: MouseEvent) => {
  const t = e.target as Node | null
  if (pickerEl.value && t && !pickerEl.value.contains(t)) {
    vehicleDropVisible.value = false
  }
}
onMounted(() => document.addEventListener('click', onDocumentClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick))

const loadVehicleCandidates = async () => {
  try {
    vehicleCandidates.value = (await CollectTagApi.listVehicleCandidates()) ?? []
  } catch {
    vehicleCandidates.value = []
  }
}

const onVehicleInput = () => {
  vehicleDropVisible.value = true
}

const vehicleDropItems = computed(() => {
  const kw = vehicleInput.value.trim().toLowerCase()
  return vehicleCandidates.value
    .filter((c) => !vehicleScope.value.includes(c.vehicleNo))
    .filter((c) => !kw || c.vehicleNo.toLowerCase().includes(kw))
    .map((c) => c.vehicleNo)
})

const showAddCandidate = computed(() => {
  const v = vehicleInput.value.trim()
  return !!v && !vehicleCandidates.value.some((c) => c.vehicleNo === v)
})

const onVehicleBackspace = () => {
  if (!vehicleInput.value && vehicleScope.value.length) vehicleScope.value.pop()
}

const addVehicle = async (raw: string) => {
  const v = raw.trim()
  if (!v || vehicleScope.value.includes(v)) return
  if (!VEHICLE_RE.test(v)) {
    error.value = '车编号格式不合法：' + v
    return
  }
  error.value = ''
  // 发现新车编号时，先落库为候选，再加入白名单
  if (!vehicleCandidates.value.some((c) => c.vehicleNo === v)) {
    try {
      await CollectTagApi.createVehicle({ vehicleNo: v })
      vehicleCandidates.value.push({ id: 0, vehicleNo: v })
    } catch {
      // 落库失败不阻断，仍加入白名单，后端入库时会校验
    }
  }
  vehicleScope.value.push(v)
  vehicleInput.value = ''
  vehicleDropVisible.value = false
}

const removeVehicle = (i: number) => vehicleScope.value.splice(i, 1)

// ── 表单 ───────────────────────────────────────────
const name = ref('')
const dateFrom = ref('')
const dateTo = ref('')
const expireTime = ref('')
const remark = ref('')
const error = ref('')
const submitting = ref(false)

interface CreateResult {
  name: string
  tagCount: number
  vehicles: string[]
  dateFrom: string
  dateTo: string
  shareLink: string
}
const result = ref<CreateResult | null>(null)

const pad2 = (n: number) => String(n).padStart(2, '0')
const toDateStr = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

const resetForm = () => {
  result.value = null
  error.value = ''
  name.value = ''
  keyword.value = ''
  selected.clear()
  collapsedCats.clear()
  collapsedTags.clear()
  vehicleScope.value = []
  vehicleInput.value = ''
  expireTime.value = ''
  remark.value = ''
  const now = new Date()
  const end = new Date(now.getTime() + 12 * 86400000)
  dateFrom.value = toDateStr(now)
  dateTo.value = toDateStr(end)
}

const onOpen = async () => {
  resetForm()
  if (!tree.value.length) await loadTree()
  await loadVehicleCandidates()
  if (props.editId != null) await loadForEdit(props.editId)
}

const loadForEdit = async (id: number) => {
  try {
    const detail = await CollectTagApi.getPlanDetail(id)
    name.value = detail?.planName ?? ''
    dateFrom.value = normalizeDate(detail?.dateFrom)
    dateTo.value = normalizeDate(detail?.dateTo)
    expireTime.value = normalizeDateTime(detail?.expireTime)
    remark.value = detail?.remark ?? ''
    vehicleScope.value = (detail?.vehicleScope ?? []).slice()
    selected.clear()
    for (const it of detail?.items ?? []) {
      selected.add(keyOf(it.tagCode, it.tagValue))
    }
  } catch {
    // 详情加载失败时保持空白表单
  }
}

const close = () => {
  emit('update:modelValue', false)
}

const submit = async () => {
  error.value = ''
  const items = selectedItems.value
  if (!items.length) {
    error.value = '请至少圈选一个标签值'
    return
  }
  if (!name.value.trim()) {
    error.value = '请填写计划名称'
    return
  }
  if (!vehicleScope.value.length) {
    error.value = '请至少填写一辆车'
    return
  }
  if (vehicleScope.value.some((v) => !VEHICLE_RE.test(v))) {
    error.value = '车编号仅支持字母、数字、下划线和连字符，最长 64 位'
    return
  }
  if (!dateFrom.value || !dateTo.value || dateTo.value < dateFrom.value) {
    error.value = '请填写完整日期，结束日期不能早于开始日期'
    return
  }
  submitting.value = true
  try {
    const payload: PlanSaveReq = {
      planName: name.value.trim(),
      tagTreeVersion: versionCode.value,
      vehicleScope: vehicleScope.value.slice(),
      dateFrom: dateFrom.value,
      dateTo: dateTo.value,
      expireTime: expireTime.value || undefined,
      remark: remark.value.trim() || undefined,
      items: items.map((it, idx) => ({
        tagCode: it.tagCode,
        tagName: it.tagName,
        categoryCode: it.categoryCode,
        categoryPath: it.categoryPath,
        valueType: it.valueType,
        tagValue: it.tagValue,
        sortOrder: idx + 1
      }))
    }
    if (props.editId != null) {
      await CollectTagApi.updatePlan({ ...payload, id: props.editId })
      emit('created')
      close()
    } else {
      const planId = await CollectTagApi.createPlan(payload)
      let planNo = ''
      if (planId) {
        try {
          const detail = await CollectTagApi.getPlanDetail(planId)
          planNo = detail?.planNo ?? ''
        } catch {
          planNo = ''
        }
      }
      result.value = {
        name: name.value.trim(),
        tagCount: items.length,
        vehicles: vehicleScope.value.slice(),
        dateFrom: dateFrom.value,
        dateTo: dateTo.value,
        shareLink: planNo ? buildShareLink(planNo) : ''
      }
      emit('created')
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
/* ── 顶部提示条（info 风格，对齐数据集详情 .alert info） ── */
.plan-tip {
  display: flex;
  align-items: flex-start;
  gap: var(--app-space-8);
  margin: 0 0 var(--app-space-12);
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
  color: var(--app-color-primary);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
}
.plan-tip-icon {
  flex: none;
  margin-top: var(--app-border-width);
  font-size: var(--app-font-size);
  color: var(--app-color-primary);
}

/* ── 左右两栏（左标签树略宽） ──────────────────────── */
.plan-editor {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  grid-template-rows: minmax(0, 1fr);
  gap: var(--app-space-16);
  align-items: stretch;
  height: min(720px, calc(100vh - 260px));
}

/* ── 卡片面板（白底 + 浅边框 + 圆角） ──────────────── */
.plan-panel {
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

/* ── 左侧：标签树面板 ─────────────────────────────── */
.plan-editor-left {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
}
.plan-panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: var(--app-space-12) var(--app-space-12);
  border-bottom: 1px solid var(--app-color-border-secondary);
}
.plan-panel-head b {
  font-size: var(--app-font-size-description);
  font-weight: 600;
  color: var(--app-color-text);
}

.plan-search-wrap {
  position: relative;
  padding: var(--app-space-10) var(--app-space-12);
  border-bottom: 1px solid var(--app-color-border-secondary);
}
.plan-search {
  width: 100%;
  height: 30px;
  padding-left: var(--app-space-32);
}
.plan-search-icon {
  position: absolute;
  left: 22px;
  top: 50%;
  transform: translateY(-50%);
  font-size: var(--app-font-size);
  color: var(--app-color-text-tertiary);
  pointer-events: none;
}

.plan-tags {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: var(--app-space-6) var(--app-space-8) var(--app-space-6) var(--app-space-6);
  scrollbar-width: thin;
  scrollbar-color: var(--app-color-primary) transparent;
}

/* ── 标签树条目 ──────────────────────────────────── */
.pt-cat,
.pt-tag {
  position: relative;
}
.pt-guides {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  pointer-events: none;
}
.pt-cat-hd,
.pt-tag-hd {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
  height: 30px;
  padding: 0 var(--app-space-6);
  border-radius: var(--app-radius);
  cursor: pointer;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text);
  transition: background 0.12s;
}
.pt-cat-hd:hover,
.pt-tag-hd:hover {
  background: var(--app-color-fill-tertiary);
}
/* 图标/复选框统一 14px 槽位，保证目录、标签、值三者左边界对齐 */
.pt-caret {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  transition: transform 0.15s;
}
.pt-caret.open {
  transform: rotate(90deg);
}
.pt-folder {
  flex: none;
  font-size: var(--app-font-size-card);
  color: var(--app-color-primary);
}
.pt-grow {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pt-unit {
  flex: none;
  color: var(--app-color-text-tertiary);
}
/* 目录名更重、标签名中等，形成清晰的层级主次 */
.pt-cat-hd .pt-grow {
  font-weight: 600;
}
.pt-tag-hd .pt-grow {
  font-weight: 500;
}
/* 目录已选计数：轻量圆角徽标，替代原 mono 灰 chip */
.pt-cat-count {
  flex: none;
  min-width: 18px;
  height: 18px;
  padding: 0 var(--app-space-6);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-sm);
  line-height: 18px;
  text-align: center;
  color: var(--app-color-text-tertiary);
  background: var(--app-color-bg-layout);
}
/* 右侧徽标：不可圈选（灰）/ 已选计数（品牌蓝），比原来的裸文本+chip更克制 */
.pt-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 var(--app-space-8);
  border-radius: var(--app-radius);
  font-size: var(--app-font-size-sm);
  line-height: 1;
  color: var(--app-color-text-tertiary);
  background: var(--app-color-bg-layout);
  white-space: nowrap;
}
.pt-badge.is-selected {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}
.pt-no-check {
  flex: none;
  width: 14px;
}
.pt-tag-all {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--app-color-primary);
  color-scheme: light;
  cursor: pointer;
}
.pt-values {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  padding: var(--app-space-2) 0 var(--app-space-8) var(--app-space-24);
}
.pt-val {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-6);
  height: 26px;
  padding: 0 var(--app-space-12);
  border-radius: var(--app-radius-pill);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  background: var(--app-color-bg-layout);
  border: 1px solid transparent;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s, color 0.12s;
}
.pt-val:hover {
  background: var(--app-color-fill-tertiary);
  border-color: var(--app-color-border);
}
.pt-val:has(input[type='checkbox']:checked) {
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary-border);
  color: var(--app-color-primary);
}
.pt-val input[type='checkbox'] {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--app-color-primary);
  color-scheme: light;
  cursor: pointer;
}

/* ── 右侧：表单面板 ───────────────────────────────── */
.plan-editor-right {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-12);
  padding: var(--app-space-16);
  min-height: 0;
  overflow: hidden;
}
.plan-field {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: var(--app-space-6);
}
.plan-field > label {
  font-size: var(--app-font-size-sm);
  font-weight: 500;
  color: var(--app-color-text-secondary);
}
.plan-field-row {
  flex: none;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--app-space-12);
}
.plan-remark {
  height: auto;
  padding: var(--app-space-8) var(--app-space-10);
  resize: vertical;
}

/* el-date-picker 高度/边框统一由 collect-tag.scss 的 .ds-detail .el-date-editor 规则提供，这里只管占满列宽 */
.plan-editor-right :deep(.el-date-editor.el-input) {
  width: 100%;
}

/* ── 车辆白名单（统一为单边框多选容器，边框/聚焦态与 ds-input 一致） ── */
.veh-picker {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-6);
  min-height: 30px;
  padding: var(--app-space-4) var(--app-space-8);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  cursor: text;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.veh-picker:focus-within {
  border-color: var(--app-color-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-color-primary) 12%, transparent);
}
.veh-chip {
  flex: none;
}
.veh-x {
  margin-left: var(--app-space-4);
  cursor: pointer;
  color: var(--app-color-text-tertiary);
  font-weight: 400;
}
.veh-x:hover {
  color: var(--app-color-error);
}
.veh-placeholder {
  flex: none;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
  pointer-events: none;
}
.veh-input {
  flex: 1;
  min-width: 160px;
  height: 22px;
  border: none;
  outline: none;
  background: transparent;
  font-size: var(--app-font-size-description);
  line-height: calc(var(--app-font-size) * var(--app-line-height));
  color: var(--app-color-text);
  font-family: var(--app-font-family);
}
.veh-input::placeholder {
  color: var(--app-color-text-tertiary);
}
.veh-drop {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: 20;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  box-shadow: var(--app-shadow-none);
  max-height: 180px;
  overflow: auto;
}
.veh-drop-item {
  padding: var(--app-space-8) var(--app-space-10);
  font-size: var(--app-font-size-sm);
  cursor: pointer;
}
.veh-drop-item:hover {
  background: var(--app-color-fill-tertiary);
}
.veh-drop-add {
  color: var(--app-color-primary);
}

/* ── 已选标签汇总 ────────────────────────────────── */
.plan-selected-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: var(--app-space-12);
  border-top: 1px dashed var(--app-color-border-secondary);
  font-size: var(--app-font-size-sm);
}
.plan-selected-head b {
  font-size: var(--app-font-size-sm);
  font-weight: 600;
  color: var(--app-color-text);
}
.plan-selected {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: var(--app-space-6);
  flex: 1 1 auto;
  min-height: 0;
  padding-right: var(--app-space-6);
  overflow: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--app-color-primary) transparent;
}
/* 已选 chip 高亮为品牌蓝（覆盖 ds-chip 灰底） */
.plan-chip {
  background: var(--app-color-primary-bg);
  color: var(--app-color-primary);
}
.plan-foot-tip {
  flex: none;
  margin: 0;
}
.plan-error {
  flex: none;
  color: var(--app-color-error);
  font-size: var(--app-font-size-sm);
  background: var(--app-color-error-bg);
  padding: var(--app-space-8) var(--app-space-10);
  border-radius: var(--app-radius);
}

/* ── 精致滚动条（标签树 + 已选标签值共用） ── */
.plan-tags::-webkit-scrollbar,
.plan-selected::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.plan-tags::-webkit-scrollbar-track,
.plan-selected::-webkit-scrollbar-track {
  background: transparent;
}
.plan-tags::-webkit-scrollbar-thumb,
.plan-selected::-webkit-scrollbar-thumb {
  background: var(--app-color-primary);
  border-radius: var(--app-radius);
}
.plan-tags::-webkit-scrollbar-thumb:hover,
.plan-selected::-webkit-scrollbar-thumb:hover {
  background: var(--app-color-primary);
}
.plan-tags::-webkit-scrollbar-button,
.plan-selected::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}

/* ── 生成结果视图 ────────────────────────────────── */
.plan-result-ok {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-10) var(--app-space-12);
  border-radius: var(--app-radius);
  background: var(--app-color-success-bg);
  border: 1px solid var(--app-color-success-border);
  color: var(--app-color-success);
  font-size: var(--app-font-size-description);
  margin-bottom: var(--app-space-16);
}
.plan-result-icon {
  font-size: var(--app-font-size-xl);
  flex: none;
}
.plan-result-kv {
  margin-bottom: var(--app-space-12);
}
.ds-result-link {
  width: 100%;
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  padding: var(--app-space-8) var(--app-space-10);
  resize: none;
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text);
  background: var(--app-color-bg-container);
}
.ds-chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-6);
}
</style>