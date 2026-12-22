# Task 6: VersionFlow 组件

**Files:**
- Create: `src/views/label/workbench/components/VersionFlow.vue`

- [ ] **Step 1: 创建 VersionFlow 组件**

```vue
<template>
  <div class="version-flow">
    <div class="version-flow__header">
      <span class="version-flow__title">版本流转</span>
    </div>
    <el-steps :active="steps.filter(s => s.active).length" align-center>
      <el-step
        v-for="step in steps"
        :key="step.title"
        :title="step.title"
        :description="step.description"
        :status="step.active ? 'process' : step.completed ? 'finish' : 'wait'"
      />
    </el-steps>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'VersionFlow' })

interface VersionFlowStep {
  title: string
  description: string
  active: boolean
  completed: boolean
}

const steps: VersionFlowStep[] = [
  { title: '创建版本', description: '基于当前目录数据创建标签版本，初始化版本内容', active: false, completed: true },
  { title: '数据标注', description: '对版本内的数据进行标注和修订，完善标签质量', active: false, completed: true },
  { title: '版本审核', description: '提交审核，由审核人员检查标签准确性和完整性', active: true, completed: false },
  { title: '发布上线', description: '审核通过后发布版本，供下游场景消费使用', active: false, completed: false }
]
</script>

<style scoped lang="scss">
.version-flow {
  &__header {
    margin-bottom: 24px;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
