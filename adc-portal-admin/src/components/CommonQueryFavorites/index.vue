<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { useMessage } from '@/hooks/web/useMessage'
import { useUserStore } from '@/store/modules/user'
import {
  createQuickCondition,
  deleteQuickCondition,
  getQuickConditionList,
  type QuickConditionSnapshot,
  type QuickConditionVisibility,
  type QuickConditionVO
} from '@/api/data/mining/quickCondition'

const props = withDefaults(defineProps<{
  snapshot: QuickConditionSnapshot
  snapshotChips?: string[]
}>(), { snapshotChips: () => [] })
const emit = defineEmits<{
  apply: [snapshot: QuickConditionSnapshot, done: () => void]
}>()

const message = useMessage()
const userStore = useUserStore()
const items = ref<QuickConditionVO[]>([])
const active = ref<QuickConditionVO>()
const appliedSignature = ref('')
/**
 * 应用常用查询前的页面条件快照。
 *
 * 用于「取消选中」时把页面还原回去：用户点了一下常用查询又不想要了，
 * 不能强迫他手动清空所有筛选。
 */
const snapshotBeforeApply = ref<QuickConditionSnapshot>()
const applying = ref(false)
const expanded = ref(false)
const saving = ref(false)
const saveVisible = ref(false)
const snapshotExpanded = ref(false)
const itemsEl = ref<HTMLElement>()
const collapsedCount = ref(0)
let resizeObserver: ResizeObserver | undefined
const form = reactive<{ name: string; visibility: QuickConditionVisibility }>({
  name: '', visibility: 'USER'
})

const normalized = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalized)
  if (!value || typeof value !== 'object') return value
  return Object.keys(value as Record<string, unknown>).sort().reduce<Record<string, unknown>>((out, key) => {
    const item = (value as Record<string, unknown>)[key]
    if (item !== undefined && item !== '' && (!Array.isArray(item) || item.length)) out[key] = normalized(item)
    return out
  }, {})
}
const signature = (value: unknown) => JSON.stringify(normalized(value))
// items 存在 ref 中会被 Vue 转为 Proxy，structuredClone(Proxy) 会抛 DataCloneError。
// 条件快照是后端 JSON 数据，使用 JSON 克隆可稳定去除响应式代理后再交给页面回填。
const cloneSnapshot = (value: QuickConditionSnapshot): QuickConditionSnapshot =>
  JSON.parse(JSON.stringify(value)) as QuickConditionSnapshot
const dirty = computed(() => !!active.value && !applying.value && appliedSignature.value !== signature(props.snapshot))
const estimateItemWidth = (item: QuickConditionVO) =>
  Math.min(160, Array.from(item.name).length * 14) + 38 + (item.visibility === 'SHARED' ? 48 : 0) + (item.userId === userStore.user.id ? 20 : 0)
const updateCollapsedCount = () => {
  const width = itemsEl.value?.clientWidth || 0
  if (!width) return
  let used = 0
  let count = 0
  for (const item of items.value) {
    const next = estimateItemWidth(item) + 8
    if (count && used + next > width) break
    used += next
    count += 1
  }
  collapsedCount.value = Math.max(1, count)
}
const visibleItems = computed(() => expanded.value ? items.value : items.value.slice(0, collapsedCount.value))
const hiddenCount = computed(() => Math.max(0, items.value.length - visibleItems.value.length))
const visibleSnapshotChips = computed(() => snapshotExpanded.value ? props.snapshotChips : props.snapshotChips.slice(0, 6))
const hiddenSnapshotCount = computed(() => Math.max(0, props.snapshotChips.length - visibleSnapshotChips.value.length))

const load = async () => {
  items.value = await getQuickConditionList()
  nextTick(updateCollapsedCount)
}
const apply = (item: QuickConditionVO) => {
  // 再次点击同一个常用查询 = 取消选中，并还原成应用前的条件。
  if (active.value?.id === item.id) {
    cancel(item)
    return
  }
  snapshotBeforeApply.value = cloneSnapshot(props.snapshot)
  active.value = item
  applying.value = true
  emit('apply', cloneSnapshot(item.conditionSnapshot), finishApply)
}

/** 取消选中：还原到应用前的条件快照，若没有快照则保持当前条件。 */
const cancel = (item: QuickConditionVO) => {
  const restoreSnapshot = snapshotBeforeApply.value
  active.value = undefined
  appliedSignature.value = ''
  snapshotBeforeApply.value = undefined
  if (!restoreSnapshot) return
  applying.value = true
  emit('apply', restoreSnapshot, () => {
    applying.value = false
    message.info(`已取消常用查询「${item.name}」`)
  })
}
const restore = () => {
  if (!active.value) return
  applying.value = true
  emit('apply', cloneSnapshot(active.value.conditionSnapshot), finishApply)
}
const finishApply = () => nextTick(() => {
  appliedSignature.value = signature(props.snapshot)
  applying.value = false
})

const openSave = (saveAs = false) => {
  form.name = saveAs && active.value ? `${active.value.name}_修改` : ''
  form.visibility = saveAs && active.value ? active.value.visibility : 'USER'
  snapshotExpanded.value = false
  saveVisible.value = true
}
const save = async () => {
  const name = form.name.trim()
  if (!name) return message.warning('请输入查询名称')
  saving.value = true
  try {
    await createQuickCondition({ name, visibility: form.visibility, conditionSnapshot: props.snapshot })
    message.success('常用查询保存成功')
    saveVisible.value = false
    await load()
  } finally { saving.value = false }
}
const remove = async (item: QuickConditionVO) => {
  if (item.userId !== userStore.user.id) return
  await message.confirm(`确认删除常用查询“${item.name}”吗？`)
  await deleteQuickCondition(item.id)
  if (active.value?.id === item.id) {
    active.value = undefined
    appliedSignature.value = ''
  }
  message.success('删除成功')
  await load()
}

onMounted(() => {
  void load()
  resizeObserver = new ResizeObserver(updateCollapsedCount)
  if (itemsEl.value) resizeObserver.observe(itemsEl.value)
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

/**
 * 清空当前选中的常用查询。
 *
 * 由父组件的「重置」按钮显式调用：重置会把筛选条件清空，
 * 若不一起清掉 active，按钮会继续高亮，用户以为查询仍生效；
 * 此时再点一次会走「取消」分支，反而把应用前的旧条件回填回来。
 */
const resetActive = () => {
  active.value = undefined
  appliedSignature.value = ''
  snapshotBeforeApply.value = undefined
}

defineExpose({ resetActive })
</script>

<template>
  <div class="common-query">
    <div class="common-query__label">常用查询</div>
    <div ref="itemsEl" class="common-query__items" :class="{ 'is-expanded': expanded }">
      <button
        v-for="item in visibleItems" :key="item.id" type="button"
        class="common-query__item" :class="{ 'is-active': active?.id === item.id }"
        :title="active?.id === item.id ? `再次点击取消「${item.name}」并还原条件` : `应用常用查询「${item.name}」`"
        @click="apply(item)"
      >
        <span class="common-query__name">{{ item.name }}</span>
        <el-tag v-if="item.visibility === 'SHARED'" size="small" effect="plain">共享</el-tag>
        <el-tag v-if="active?.id === item.id && dirty" size="small" type="warning">已修改</el-tag>
        <span
          v-if="item.userId === userStore.user.id" class="common-query__delete"
          title="删除" @click.stop="remove(item)"
        >×</span>
      </button>
      <span v-if="!items.length" class="common-query__empty">暂无常用查询</span>
    </div>
    <el-button v-if="hiddenCount || expanded" link type="primary" @click="expanded = !expanded">
      {{ expanded ? '收起' : `展开 +${hiddenCount}` }}
    </el-button>
    <div v-if="dirty" class="common-query__dirty">
      条件已修改
      <el-button link type="primary" @click="restore">还原</el-button>
      <el-button link type="primary" @click="openSave(true)">另存为</el-button>
    </div>
    <el-button class="common-query__save" type="primary" plain @click="openSave(false)">
      <Icon icon="ep:star" />存当前为常用
    </el-button>
  </div>

  <AppDialog v-model="saveVisible" title="存为常用查询" width="620px" :loading="saving">
    <el-form label-position="top">
      <el-form-item label="查询名称" required>
        <el-input v-model="form.name" maxlength="128" show-word-limit placeholder="请输入查询名称" />
      </el-form-item>
      <el-form-item label="可见范围" required>
        <el-radio-group v-model="form.visibility" class="visibility-options">
          <el-radio value="USER">
            <span>私人</span><small>只有你可以查看和使用该常用查询</small>
          </el-radio>
          <el-radio value="SHARED">
            <span>共享</span><small>团队成员都可以查看和使用该常用查询</small>
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="当前检索条件">
        <div class="snapshot-box">
          <div class="snapshot-chips">
            <el-tag v-for="(chip, index) in visibleSnapshotChips" :key="`${chip}-${index}`" type="info" effect="light">{{ chip }}</el-tag>
            <span v-if="!snapshotChips.length" class="common-query__empty">无筛选条件</span>
          </div>
          <el-button v-if="snapshotChips.length > 6" link type="primary" @click="snapshotExpanded = !snapshotExpanded">
            {{ snapshotExpanded ? '收起' : `展开 +${hiddenSnapshotCount}` }}
          </el-button>
        </div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="saving" @click="saveVisible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
    </template>
  </AppDialog>
</template>

<style scoped lang="scss">
.common-query { display: flex; align-items: center; gap: var(--app-space-8); min-width: 0; padding-top: var(--app-space-12); border-top: 1px solid var(--app-color-border-secondary); }
.common-query__label { flex: none; font-weight: var(--app-font-weight-strong); color: var(--app-color-text); }
.common-query__items { display: flex; flex: 1; min-width: 0; gap: var(--app-space-8); overflow: hidden; white-space: nowrap; }
.common-query__items.is-expanded { flex-wrap: wrap; overflow: visible; white-space: normal; }
.common-query__item { display: inline-flex; align-items: center; gap: var(--app-space-4); height: 30px; padding: 0 var(--app-space-8); color: var(--app-color-text-secondary); cursor: pointer; background: var(--app-color-bg-elevated); border: 1px solid var(--app-color-border); border-radius: var(--app-radius); }
.common-query__item:hover, .common-query__item.is-active { color: var(--app-color-primary); border-color: var(--app-color-primary-light-5); background: var(--app-color-primary-bg); }
.common-query__name { max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
.common-query__delete { font-size: var(--app-font-size-xl); line-height: 1; color: var(--app-color-text-quaternary); }
.common-query__delete:hover { color: var(--app-color-error); }
.common-query__empty { color: var(--app-color-text-quaternary); }
.common-query__dirty { display: inline-flex; flex: none; align-items: center; color: var(--app-color-warning); }
.common-query__save { flex: none; margin-left: auto; }
.visibility-options { display: grid; width: 100%; gap: var(--app-space-8); }
.visibility-options :deep(.el-radio) { height: auto; margin: 0; padding: var(--app-space-12); border: 1px solid var(--app-color-border); border-radius: var(--app-radius); }
.visibility-options small { display: block; margin-top: var(--app-space-4); color: var(--app-color-text-tertiary); }
.snapshot-box { box-sizing: border-box; width: 100%; min-width: 0; padding: var(--app-space-12); overflow: hidden; background: var(--app-color-bg-layout); border: 1px solid var(--app-color-border-secondary); border-radius: var(--app-radius); }
.snapshot-chips { display: flex; flex-wrap: wrap; min-width: 0; gap: var(--app-space-8); }
.snapshot-chips :deep(.el-tag) { box-sizing: border-box; max-width: 100%; height: auto; min-height: var(--app-control-height-sm); padding-top: var(--app-space-4); padding-bottom: var(--app-space-4); white-space: normal; overflow-wrap: anywhere; }
.snapshot-chips :deep(.el-tag__content) { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
@media (max-width: 900px) { .common-query { align-items: flex-start; flex-wrap: wrap; } .common-query__items { order: 3; flex-basis: 100%; } }
</style>
