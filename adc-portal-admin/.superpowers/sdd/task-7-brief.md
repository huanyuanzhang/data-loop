# Task 7: 页面入口 — `src/views/label/workbench/index.vue`

**Files:**
- Create: `src/views/label/workbench/index.vue`

**Interfaces:**
- Consumes: `getWorkbenchDashboard` from `@/api/label/workbench`, `DashboardResponse` from `@/types/label/workbench`, and all 4 components

- [ ] **Step 1: 创建页面入口**

```vue
<template>
  <div class="workbench">
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      show-icon
      closable
      class="mb-16px"
    >
      <template #action>
        <el-button size="small" type="danger" @click="fetchData">重试</el-button>
      </template>
    </el-alert>

    <div class="workbench__stats">
      <StatCard
        accent-color="#1890ff"
        icon="ep:folder-opened"
        label="标签目录"
        :value="data?.stats.labelCatalogCount"
        suffix="个"
        :loading="loading"
      />
      <StatCard
        accent-color="#52c41a"
        icon="ep:data-board"
        label="打标数据"
        :value="data?.stats.labeledDataCount"
        suffix="条"
        :loading="loading"
        :trend="{ value: 12.5, direction: 'up' }"
      />
      <StatCard
        accent-color="#722ed1"
        icon="ep:collection-tag"
        label="标签版本"
        :value="data?.stats.labelVersionCount"
        suffix="个"
        :loading="loading"
        :trend="{ value: 3.2, direction: 'up' }"
      />
      <StatCard
        accent-color="#fa8c16"
        icon="ep:connection"
        label="关联场景"
        :value="data?.stats.relatedSceneCount"
        suffix="个"
        :loading="loading"
      />
    </div>

    <div class="workbench__main">
      <div class="workbench__overview">
        <OverviewTable
          :data="data?.overviews ?? []"
          :loading="loading"
          height="auto"
        />
      </div>
      <div class="workbench__side">
        <RecentTimeline
          :data="data?.recentOperations ?? []"
          :loading="loading"
          :max-items="5"
        />
      </div>
    </div>

    <div class="workbench__flow">
      <VersionFlow />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, onMounted, onActivated } from 'vue'
import { getWorkbenchDashboard } from '@/api/label/workbench'
import type { DashboardResponse } from '@/types/label/workbench'
import StatCard from './components/StatCard.vue'
import OverviewTable from './components/OverviewTable.vue'
import RecentTimeline from './components/RecentTimeline.vue'
import VersionFlow from './components/VersionFlow.vue'

defineOptions({ name: 'LabelWorkbench' })

const loading = ref(true)
const error = ref<string | null>(null)
const data = ref<DashboardResponse | null>(null)

const fetchData = async () => {
  loading.value = true
  error.value = null
  try {
    data.value = await getWorkbenchDashboard()
  } catch (e) {
    error.value = '加载工作台数据失败'
    console.error('[LabelWorkbench] fetchData error:', e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  fetchData()
})

onActivated(() => {
  fetchData()
})
</script>

<style scoped lang="scss">
.workbench {
  display: flex;
  flex-direction: column;
  gap: 20px;

  &__stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
  }

  &__main {
    display: grid;
    grid-template-columns: 1fr 360px;
    gap: 16px;
    align-items: start;
  }

  &__overview {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
  }

  &__side {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
  }

  &__flow {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
  }
}

@media (max-width: 1200px) {
  .workbench {
    &__stats {
      grid-template-columns: repeat(2, 1fr);
    }

    &__main {
      grid-template-columns: 1fr;
    }
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
