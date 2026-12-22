<template>
  <div v-if="visible" class="catalog-node">
    <div class="catalog-node__row">
      <button
        type="button"
        class="catalog-node__toggle"
        :aria-expanded="expanded"
        :aria-label="`${expanded ? '收起' : '展开'}目录 ${node.category.categoryName}`"
        @click="emit('toggle', node.categoryCode)"
      >
        <span class="catalog-node__symbol" aria-hidden="true">{{ expanded ? '－' : '＋' }}</span>
        <span class="catalog-node__name" :title="node.category.categoryName">
          {{ node.category.categoryName }}
        </span>
        <span class="catalog-node__count">{{ countText }}</span>
      </button>
      <span v-if="editable" class="catalog-node__actions">
        <el-button
          v-if="isLeaf"
          link
          type="primary"
          size="small"
          @click="emit('add-tag', node)"
        >
          新增标签
        </el-button>
        <el-button link type="primary" size="small" @click="emit('add-directory', node)">
          新增子目录
        </el-button>
        <el-button link type="primary" size="small" @click="emit('edit-category', node)">
          编辑
        </el-button>
        <el-button
          link
          :type="node.category.status === 1 ? 'danger' : 'primary'"
          size="small"
          @click="emit('toggle-status', node)"
        >
          {{ node.category.status === 1 ? '下线' : '启用' }}
        </el-button>
        <el-button link type="danger" size="small" @click="emit('delete-category', node)">
          删除
        </el-button>
      </span>
    </div>

    <div v-if="expanded" class="catalog-node__body">
      <div v-if="!isLeaf" class="catalog-node__children">
        <CatalogCategoryNode
          v-for="child in visibleChildren"
          :key="child.categoryCode"
          :node="child"
          :collapsed="collapsed"
          :search="search"
          :editable="editable"
          :ancestor-matched="descendantAncestorMatched"
          v-on="forward"
        />
      </div>
      <template v-else>
        <CatalogTagRow
          v-for="tag in visibleTags"
          :key="tag.key"
          :tag="tag"
          :editable="editable"
          @edit="emit('edit-tag', $event)"
          @delete="emit('delete-tag', $event)"
        />
        <p v-if="!node.tags.length" class="catalog-empty">该目录下暂无标签</p>
      </template>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import CatalogTagRow from './CatalogTagRow.vue'
import type {
  CatalogNode,
  CatalogSearchState,
  CatalogTagRow as CatalogTagRowModel
} from '../composables/useCatalogData'

defineOptions({ name: 'CatalogCategoryNode' })

const props = defineProps<{
  node: CatalogNode
  collapsed: Set<string>
  search: CatalogSearchState
  editable: boolean
  ancestorMatched: boolean
}>()

const emit = defineEmits<{
  toggle: [categoryCode: string]
  'add-directory': [node: CatalogNode]
  'add-tag': [node: CatalogNode]
  'edit-category': [node: CatalogNode]
  'toggle-status': [node: CatalogNode]
  'delete-category': [node: CatalogNode]
  'edit-tag': [tag: CatalogTagRowModel]
  'delete-tag': [tag: CatalogTagRowModel]
}>()

const forward = {
  toggle: (categoryCode: string) => emit('toggle', categoryCode),
  'add-directory': (node: CatalogNode) => emit('add-directory', node),
  'add-tag': (node: CatalogNode) => emit('add-tag', node),
  'edit-category': (node: CatalogNode) => emit('edit-category', node),
  'toggle-status': (node: CatalogNode) => emit('toggle-status', node),
  'delete-category': (node: CatalogNode) => emit('delete-category', node),
  'edit-tag': (tag: CatalogTagRowModel) => emit('edit-tag', tag),
  'delete-tag': (tag: CatalogTagRowModel) => emit('delete-tag', tag)
}

const selfMatched = computed(
  () => !props.search.active || props.search.categorySelf.has(props.node.categoryCode)
)
const descendantAncestorMatched = computed(
  () => props.ancestorMatched || selfMatched.value
)
const visible = computed(
  () =>
    !props.search.active ||
    props.ancestorMatched ||
    props.search.categorySubtree.has(props.node.categoryCode)
)
const isLeaf = computed(() => props.node.children.length === 0)
const expanded = computed(
  () => props.search.active || !props.collapsed.has(props.node.categoryCode)
)
const countText = computed(() =>
  isLeaf.value
    ? `${props.node.tags.length} 标签`
    : `${props.node.children.length} 个子目录`
)
const visibleChildren = computed(() => {
  if (!props.search.active) return props.node.children
  return props.node.children.filter(
    (child) =>
      descendantAncestorMatched.value ||
      props.search.categorySubtree.has(child.categoryCode)
  )
})
const visibleTags = computed(() => {
  if (!props.search.active) return props.node.tags
  return props.node.tags.filter(
    (tag) => descendantAncestorMatched.value || props.search.tagKeys.has(tag.key)
  )
})
</script>

<style scoped lang="scss">
.catalog-node {
  min-width: 0;
  /* 稿：details.cat margin 7px 0 */
  margin: 7px 0;

  &__row {
    display: flex;
    align-items: center;
    gap: var(--app-space-4);
    min-width: 0;
    /* 稿：details.cat>summary font-size 13px、font-weight 400、color #0b5cad、padding 4px 0 */
    padding: 4px 0;
    color: var(--catalog-accent);
    font-size: 13px;
    font-weight: 400;
    line-height: 1.65;
    flex-wrap: wrap;
    border-radius: var(--app-radius);

    &:hover {
      background: var(--app-color-fill-quaternary);
    }
  }

  &__toggle {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--app-space-6);
    min-width: 0;
    padding: 0;
    color: var(--app-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    background: transparent;
    border: 0;
    border-radius: var(--app-radius);

    &:focus-visible {
      outline: 2px solid var(--app-color-primary);
      outline-offset: 2px;
    }
  }

  &__symbol {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 13px;
    color: var(--app-color-text-tertiary);
    font-size: 13px;
    line-height: 1;
    text-align: center;
  }

  &__name {
    min-width: 0;
    overflow: hidden;
    /* 稿：details.cat>summary font-size 13px、font-weight 400、color #0b5cad */
    color: var(--catalog-accent);
    font-size: 13px;
    line-height: 1.65;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__count {
    flex: none;
    /* 稿：details.cat>summary .small font-size 12px、color #656d76 */
    color: var(--catalog-text-secondary);
    font-size: 12px;
    line-height: 1.65;
    white-space: nowrap;
  }

  &__actions {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--app-space-4);
    align-items: center;
    margin-left: auto;

    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }

  &__children {
    display: flex;
    flex-direction: column;
    /* 子目录相对当前目录行缩进 16px；目录间间距由 .catalog-node + .catalog-node 统一控制 */
    padding-left: var(--app-space-16);
  }

  &__body {
    padding-top: var(--app-space-4);

    /* 末级目录下的标签相对目录行缩进 20px；竖线随标签行一起移动 */
    &:has(> .catalog-tag) {
      padding-left: var(--app-space-20);
    }

    /* 空标签提示同样跟随标签行缩进，避免重复叠加 */
    &:has(> .catalog-empty) {
      padding-left: var(--app-space-20);
    }
  }
}

.catalog-empty {
  margin: 0;
  padding: var(--app-space-4) 0;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
}
</style>
