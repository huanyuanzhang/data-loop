<template>
  <div class="wb">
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

    <!-- Stats -->
    <div class="wb__stats">
      <StatCard
        accent-color="var(--app-color-primary)"
        icon="ep:folder-opened"
        label="一级目录"
        :value="data?.overview.rootCategoryCount ?? 0"
        suffix="个"
        :loading="loading"
      />
      <StatCard
        accent-color="var(--app-color-primary)"
        icon="ep:data-board"
        label="标签总数"
        :value="data?.overview.totalTagCount ?? 0"
        suffix="条"
        :loading="loading"
      />
      <StatCard
        accent-color="var(--app-color-success)"
        icon="ep:collection-tag"
        label="当前版本"
        :value="data?.overview.activeVersionCode ?? '--'"
        :loading="loading"
      />
      <StatCard
        accent-color="var(--app-color-warning)"
        icon="ep:connection"
        label="打标结果"
        :value="data?.overview.tagResultCount ?? 0"
        suffix="个"
        :loading="loading"
      />
    </div>

    <!-- Main: table + timeline -->
    <div class="wb__main">
      <OverviewTable :data="data?.overview.categoryOverviewList ?? []" :loading="loading" />
      <RecentTimeline :data="data?.recentOperations ?? []" :loading="loading" />
    </div>

    <!-- Flow -->
    <VersionFlow
      :overviews="data?.overview.categoryOverviewList ?? []"
      :operations="data?.recentOperations ?? []"
      :loading="loading"
    />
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
  } finally {
    loading.value = false
  }
}

onMounted(() => { fetchData() })
onActivated(() => { fetchData() })
</script>

<style scoped lang="scss">
.wb {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-20);

  &__stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--app-space-16);
  }

  &__main {
    display: grid;
    grid-template-columns: 7fr 3fr;
    gap: var(--app-space-16);
    align-items: start;

    > * {
      min-width: 0;
    }
  }
}

@media (max-width: 1200px) {
  .wb {
    &__stats {
      grid-template-columns: repeat(2, 1fr);
    }

    &__main {
      grid-template-columns: 1fr;
    }
  }
}
</style>
