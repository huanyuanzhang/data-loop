<!-- 分页组件 -->
<template>
  <el-pagination
    v-show="total > 0"
    v-model:current-page="currentPage"
    v-model:page-size="pageSize"
    :background="false"
    :page-sizes="pageSizes"
    :pager-count="pagerCount"
    :total="total"
    :small="isSmall"
    class="v-pagination"
    layout="total, prev, pager, next, sizes, jumper"
    @size-change="handleSizeChange"
    @current-change="handleCurrentChange"
  />
</template>
<script lang="ts" setup>
import { computed, watchEffect } from 'vue'
import type { PropType } from 'vue'
import { useAppStore } from '@/store/modules/app'

defineOptions({ name: 'Pagination' })

// 此处解决了当全局size为small的时候分页组件样式太大的问题
const appStore = useAppStore()
const layoutCurrentSize = computed(() => appStore.currentSize)
const isSmall = ref<boolean>(layoutCurrentSize.value !== 'large')
watchEffect(() => {
  isSmall.value = layoutCurrentSize.value !== 'large'
})

const props = defineProps({
  // 总条目数
  total: {
    required: true,
    type: Number
  },
  // 当前页数：pageNo
  page: {
    type: Number,
    default: 1
  },
  // 每页显示条目个数：pageSize
  limit: {
    type: Number,
    default: 20
  },
  // 每页显示个数选择器的选项列表
  pageSizes: {
    type: Array as PropType<number[]>,
    default: () => [10, 20, 30, 50, 100]
  },
  // 设置最大页码按钮数。 页码按钮的数量，当总页数超过该值时会折叠
  // 移动端页码按钮的数量端默认值 5
  pagerCount: {
    type: Number,
    default: document.body.clientWidth < 992 ? 5 : 7
  }
})

const emit = defineEmits(['update:page', 'update:limit', 'pagination'])
const currentPage = computed({
  get() {
    return props.page
  },
  set(val) {
    // 触发 update:page 事件，更新 limit 属性，从而更新 pageNo
    emit('update:page', val)
  }
})
const pageSize = computed({
  get() {
    return props.limit
  },
  set(val) {
    // 触发 update:limit 事件，更新 limit 属性，从而更新 pageSize
    emit('update:limit', val)
  }
})
const handleSizeChange = (val) => {
  // 如果修改后超过最大页面，强制跳转到第 1 页
  if (currentPage.value * val > props.total) {
    currentPage.value = 1
  }
  // 触发 pagination 事件，重新加载列表
  emit('pagination', { page: currentPage.value, limit: val })
}
const handleCurrentChange = (val) => {
  // 触发 pagination 事件，重新加载列表
  emit('pagination', { page: val, limit: pageSize.value })
}
</script>

<style scoped>
.v-pagination {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  margin-top: var(--app-space-16);
}

.v-pagination :deep(.el-pagination__total) {
  margin-right: auto;
  font-size: var(--app-font-size);
  color: var(--app-color-text-tertiary);
}

.v-pagination :deep(.el-pager li.number) {
  border: var(--app-border-width) solid transparent;
  border-radius: var(--app-radius);
}
.v-pagination :deep(.el-pager li.number.is-active) {
  border-color: var(--app-color-primary);
}

@media (max-width: 768px) {
  .v-pagination :deep(.el-pagination__total),
  .v-pagination :deep(.el-pagination__jump),
  .v-pagination :deep(.el-pagination__sizes) {
    display: none;
  }
}
</style>
