<template>
  <div class="ct" :class="{ 'ct--readonly': readonly }">
    <div class="ct__panel">

      <div class="ct__header">
        <div class="ct__title-row">
          <Icon icon="ep:folder-opened" class="ct__title-icon" />
          <span class="ct__title">目录结构</span>
          <el-tag v-if="tagTreeVersionCode" size="small" class="ct__version-tag portal-status-chip" type="primary" effect="light">
            {{ tagTreeVersionCode }}
          </el-tag>
        </div>
        <div v-if="!readonly && !versionCode" class="ct__header-actions">
          <el-switch
            v-model="scopeValue"
            active-value="CURRENT_CHANGE"
            inactive-value="ACTIVE"
            active-text="草稿"
            inline-prompt
          />
          <el-tooltip content="新增一级目录" placement="top">
            <el-button size="small" :icon="Plus" circle @click="$emit('add-top-level')" />
          </el-tooltip>
        </div>
      </div>

      <el-input
        v-model="searchValue"
        placeholder="搜索目录..."
        clearable
        class="ct__search"
        :prefix-icon="Search"
      />

      <div class="ct__body">
        <el-tree
          ref="treeRef"
          :key="treeKey"
          v-loading="false"
          lazy
          :load="loadNode"
          :props="treeProps"
          :filter-node-method="filterNode"
          node-key="categoryCode"
          :expand-on-click-node="false"
          :highlight-current="true"
          :indent="20"
          @node-click="handleNodeClick"
        >
          <template #default="{ data }">
            <div class="ct__node" :class="`ct__node--l${data.level}`">
              <div class="ct__node-left-bar" :class="{ 'ct__node-left-bar--active': activeCode === data.categoryCode }"></div>
              <Icon :icon="getNodeIcon(data)" class="ct__node-icon" :class="iconClass(data)" />
              <span class="ct__node-name">{{ data.categoryName }}</span>
              <span v-if="isOffStatus(data.status)" class="ct__node-status-dot ct__node-status-dot--off" title="已下线"></span>
            </div>
          </template>
        </el-tree>
      </div>

      <div class="ct__footer">
        <span class="ct__footer-count">{{ footerText }}</span>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, watch, nextTick } from 'vue'
import { Plus, Search } from '@element-plus/icons-vue'
import type { LoadFunction } from 'element-plus'
import type { CatalogCategory, TagTreeScope } from '@/types/label/catalog'
import { getCategoryChildren, getCategoryTreeWithVersion } from '@/api/label/catalog'

defineOptions({ name: 'CategoryTree' })

const props = defineProps<{
  scope?: TagTreeScope
  /** 只读模式：隐藏 header 操作区（草稿开关、新增按钮），节点点击不触发 select */
  readonly?: boolean
  /** 指定版本编码（传入后 scope 自动设为 VERSION，用于查看历史版本目录树） */
  versionCode?: string
}>()

const emit = defineEmits<{
  select: [node: CatalogCategory]
  'add-top-level': []
  'scope-change': [scope: TagTreeScope]
}>()

const searchValue = ref('')
const treeRef = ref()
const activeCode = ref<string>('')
const treeKey = ref(0)
const rootCount = ref(0)
const tagTreeVersionCode = ref('')

// el-tree 懒加载配置
const treeProps = {
  label: 'categoryName',
  children: 'children',
  isLeaf: (data: CatalogCategory) => !data.hasChildren
}

// 当前 scope：优先 versionCode（强制 VERSION），其次父组件 prop
const currentScope = computed<TagTreeScope>(() => {
  if (props.versionCode) return 'VERSION'
  return props.scope ?? 'ACTIVE'
})

// switch 的 v-model：get 读 props，set 触发 emit 让父组件更新（readonly 模式禁用）
const scopeValue = computed<TagTreeScope>({
  get: () => props.scope ?? 'ACTIVE',
  set: (val: TagTreeScope) => {
    if (props.readonly || props.versionCode) return
    emit('scope-change', val)
  }
})

// 切换 scope 时由父组件更新 prop，这里监听 prop 变化重载树
watch(currentScope, () => {
  activeCode.value = ''
  searchValue.value = ''
  treeKey.value++
  emit('select', null as unknown as CatalogCategory)
})

// 切换版本时（弹框场景）：versionCode 变化触发整树重载
// 目录管理不传 versionCode（始终 undefined），此 watch 不会触发，无副作用
watch(
  () => props.versionCode,
  () => {
    activeCode.value = ''
    searchValue.value = ''
    tagTreeVersionCode.value = ''
    treeKey.value++
  }
)

// 懒加载核心：根据节点加载子数据
const loadNode: LoadFunction = async (node, resolve) => {
  try {
    const parentCode = node.level === 0 ? '' : (node.data as CatalogCategory).categoryCode
    const vCode = props.versionCode
    if (node.level === 0) {
      // 根节点：用完整接口获取版本号等元信息
      const treeData = await getCategoryTreeWithVersion(parentCode, currentScope.value, vCode)
      tagTreeVersionCode.value = treeData.tagTreeVersionCode || ''
      rootCount.value = treeData.categories.length
      resolve(treeData.categories)
      // 自动选中第一个节点（仅在非只读模式生效，避免弹框内误触发 select）
      if (treeData.categories.length > 0 && !props.readonly) {
        const firstNode = treeData.categories[0]
        activeCode.value = firstNode.categoryCode
        await nextTick()
        treeRef.value?.setCurrentKey(firstNode.categoryCode)
        emit('select', firstNode)
      }
    } else {
      const children = await getCategoryChildren(parentCode, currentScope.value, vCode)
      resolve(children)
    }
  } catch (e) {
    console.error('[CategoryTree] loadNode error:', e)
    resolve([])
  }
}

// 搜索：懒加载下仅过滤已加载节点
watch(searchValue, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value: string, data: CatalogCategory) => {
  if (!value) return true
  return data.categoryName.toLowerCase().includes(value.toLowerCase())
}

const footerText = computed(() => `共 ${rootCount.value} 个一级目录`)

// 刷新整棵树（用 key 强制重渲染，会清空展开/选中状态）
async function refresh() {
  activeCode.value = ''
  await nextTick()
  treeKey.value++
  emit('select', null as unknown as CatalogCategory)
}

// 刷新指定父节点的子节点
// 懒加载模式下 updateKeyChildren 不生效，改为强制整树重渲染
async function refreshNode(_parentCategoryCode?: string) {
  activeCode.value = ''
  await nextTick()
  treeKey.value++
  emit('select', null as unknown as CatalogCategory)
}

// 状态判断：status 非 1 视为下线（具体枚举值待后端确认）
function isOffStatus(status: number): boolean {
  return status !== 1
}

const getNodeIcon = (data: CatalogCategory) => {
  if (isOffStatus(data.status)) return 'ep:circle-close'
  if (data.hasChildren) return 'ep:folder-opened'
  return 'ep:collection-tag'
}

const iconClass = (data: CatalogCategory) => {
  if (isOffStatus(data.status)) return 'ct__node-icon--off'
  if (data.hasChildren) return 'ct__node-icon--folder'
  return 'ct__node-icon--leaf'
}

const handleNodeClick = (data: CatalogCategory) => {
  activeCode.value = data.categoryCode
  if (!props.readonly) {
    emit('select', data)
  }
}

defineExpose({
  refresh,
  refreshNode,
  filterNode,
  treeRef
})
</script>

<style scoped lang="scss">
.ct {
  &__panel {
    background: var(--app-color-bg-container);
    border-radius: var(--app-radius-surface);
    border: 1px solid var(--app-color-border);
    box-shadow: none;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
    height: calc(100dvh - var(--top-tool-height) - var(--tags-view-height) - 2 * var(--app-content-padding));
    min-height: 0;
  }

  /* 只读模式（弹框内使用）：去掉面板装饰，融入弹框*/
  &--readonly {
    .ct__panel {
      border: none;
      border-radius: var(--app-radius);
      box-shadow: none;
      min-height: auto;
      height: auto;
    }

    .ct__accent-bar {
      display: none;
    }
  }


  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--app-space-16) var(--app-space-16) 0;
  }

  &__header-actions {
    display: flex;
    align-items: center;
    gap: var(--app-space-12);
  }

  &__title-row {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
  }

  &__title-icon {
    font-size: var(--app-font-size-lg);
    color: var(--app-color-primary);
  }

  &__title {
    font-size: var(--app-font-size-card);
    font-weight: 600;
    color: var(--app-color-text);
  }

  &__version-tag {
    margin-left: var(--app-space-4);
    font-weight: 600;
    font-size: var(--app-font-size-sm);
    letter-spacing: 0.2px;
  }

  &__search {
    padding: var(--app-space-12) var(--app-space-16) 0;
  }

  &__body {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
    padding: var(--app-space-8) 0;
  }

  /* ── el-tree ──*/

  :deep(.el-tree) {
    background: transparent;
  }

  :deep(.el-tree-node__content) {
    height: auto;
    min-height: 38px;
    padding: 0 var(--app-space-12) 0 var(--app-space-8);
    border-radius: 0;
    transition: background 0.12s ease;
    position: relative;
    margin: 0;

    &:hover {
      background: var(--app-color-bg-container);

      .ct__node-left-bar {
        opacity: 1;
      }
    }

    &.is-current {
      background: var(--app-color-primary-bg);

      .ct__node-left-bar {
        opacity: 1;
        background: var(--app-color-primary);
        width: 3px;
      }

      .ct__node-name {
        color: var(--app-color-primary);
        font-weight: 600;
      }
    }
  }

  :deep(.el-tree-node__expand-icon) {
    font-size: var(--app-font-size);
    padding: var(--app-space-6);
    color: var(--app-color-text-tertiary);

    &.expanded {
      color: var(--app-color-primary);
    }
  }

  /* ── Node ──*/

  &__node {
    display: flex;
    align-items: center;
    gap: var(--app-space-8);
    padding: var(--app-space-6) 0;
    width: 100%;
    position: relative;
  }

  &__node-left-bar {
    position: absolute;
    left: -8px;
    top: 4px;
    bottom: 4px;
    width: 0;
    background: var(--app-color-primary);
    border-radius: 0 var(--app-radius) var(--app-radius) 0;
    opacity: 0;
    transition: all 0.15s ease;
  }

  &__node-icon {
    font-size: var(--app-font-size-card);
    flex-shrink: 0;

    &--folder { color: var(--app-color-primary); }
    &--leaf   { color: var(--app-color-primary); }
    &--off    { color: var(--app-color-error); }
  }

  &__node-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--app-font-size);
    color: var(--app-color-text);
    transition: color 0.15s ease;

    &--l1 { font-weight: 500; }
  }

  &__node--l1 &__node-name {
    font-weight: 500;
  }

  &__node--l2 {
    .ct__node-icon--folder { color: var(--app-color-primary); }
  }

  &__node--l3 {
    .ct__node-icon--folder { color: var(--app-color-warning); }
  }

  &__node-status-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--app-radius-circle);
    flex-shrink: 0;

    &--off {
      background: var(--app-color-error);
    }
  }

  &__footer {
    padding: var(--app-space-10) var(--app-space-16) var(--app-space-12);
    border-top: 1px solid var(--app-color-border-secondary);
  }

  &__footer-count {
    font-size: var(--app-font-size-sm);
    color: var(--app-color-text-secondary);
  }
}
@media (max-width: 960px) {
  .ct:not(.ct--readonly) .ct__panel { height: 300px; }
}
</style>
