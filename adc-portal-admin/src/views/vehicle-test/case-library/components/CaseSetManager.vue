<template>
  <AppDialog v-model="visible" title="用例集管理" width="900px" @closed="handleClosed">
    <div class="set-manager">
      <aside class="set-manager__side">
        <div class="set-manager__side-head">
          <span>用例集</span>
          <el-button v-hasPermi="['tc:set:create']" link type="primary" @click="openSetDialog('create')">+ 新建用例集</el-button>
        </div>
        <el-scrollbar class="set-manager__list">
          <div
            v-for="set in sets"
            :key="set.id"
            class="set-item"
            :class="{ 'is-active': set.id === activeSetId }"
            @click="selectSet(set.id)"
          >
            <span class="set-item__name" :title="set.name">{{ set.name }}</span>
            <el-tag size="small" type="info">{{ set.caseCount }}</el-tag>
          </div>
          <el-empty v-if="sets.length === 0" description="暂无用例集" :image-size="60" />
        </el-scrollbar>
      </aside>

      <section class="set-manager__main">
        <div class="set-manager__main-head">
          <div class="set-manager__actions">
            <el-button v-hasPermi="['tc:set:update']"
              v-if="activeSet"
              size="small"
              @click="openSetDialog('update')"
            >
              用例集改名
            </el-button>
            <el-button v-hasPermi="['tc:set:delete']"
              v-if="activeSet"
              size="small"
              type="danger"
              plain
              @click="handleDeleteSet"
            >
              删除用例集
            </el-button>
            <el-button v-hasPermi="['tc:category:create']"
              v-if="activeSet"
              size="small"
              type="primary"
              plain
              @click="openCategoryDialog('create', null, null)"
            >
              + 新建一级类别
            </el-button>
          </div>
          <span class="set-manager__tip">存在用例的类别不支持删除</span>
        </div>

        <el-scrollbar class="set-manager__tree">
          <el-tree
            v-if="activeSet"
            :data="categories"
            node-key="id"
            :props="{ label: 'name', children: 'children' }"
            default-expand-all
            :expand-on-click-node="false"
          >
            <template #default="{ data }">
              <div class="category-node">
                <span class="category-node__label">
                  <b>{{ data.code }}</b> {{ data.name }}
                  <span class="category-node__count">（{{ data.caseCount }}）</span>
                </span>
                <span class="category-node__ops">
                  <el-button v-hasPermi="['tc:category:create']"
                    v-if="!data.parentId"
                    link
                    type="primary"
                    @click.stop="openCategoryDialog('create', data.id, data)"
                  >
                    加子级
                  </el-button>
                  <el-button v-hasPermi="['tc:category:update']"
                    link
                    type="primary"
                    @click.stop="openCategoryDialog('update', data.parentId, data)"
                  >
                    编辑
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    :disabled="data.caseCount > 0"
                    @click.stop="handleDeleteCategory(data)"
                  >
                    删除
                  </el-button>
                </span>
              </div>
            </template>
          </el-tree>
          <el-empty v-else description="请先选择用例集" :image-size="80" />
        </el-scrollbar>
      </section>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>
  </AppDialog>

  <AppDialog
    v-model="setDialogVisible"
    :title="setFormType === 'create' ? '新建用例集' : '用例集改名'"
    width="520px"
    :loading="setSubmitting"
  >
    <el-form ref="setFormRef" :model="setForm" :rules="setRules" label-width="90px">
      <el-form-item label="用例集名" prop="name">
        <el-input v-model="setForm.name" maxlength="50" show-word-limit placeholder="请输入用例集名称" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="setSubmitting" @click="setDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="setSubmitting" @click="submitSet">保存</el-button>
    </template>
  </AppDialog>

  <AppDialog
    v-model="categoryDialogVisible"
    :title="categoryFormType === 'create' ? '新建层级类别' : '编辑层级类别'"
    width="560px"
    :loading="categorySubmitting"
  >
    <el-form
      ref="categoryFormRef"
      :model="categoryForm"
      :rules="categoryRules"
      label-width="100px"
    >
      <el-form-item label="上级类别">
        <el-input :model-value="categoryParentLabel" disabled />
      </el-form-item>
      <el-form-item label="类别编码" prop="code">
        <el-input v-model="categoryForm.code" placeholder="请输入类别编码，集内不能重复" />
      </el-form-item>
      <el-form-item label="类别名称" prop="name">
        <el-input v-model="categoryForm.name" placeholder="请输入类别名称" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="categorySubmitting" @click="categoryDialogVisible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="categorySubmitting" @click="submitCategory">
        保存
      </el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import * as CaseSetApi from '@/api/tc/set'
import * as CategoryApi from '@/api/tc/category'

defineOptions({ name: 'CaseSetManager' })

const message = useMessage()
const emit = defineEmits<{ changed: [] }>()

const visible = ref(false)
const sets = ref<CaseSetApi.CaseSetVO[]>([])
const activeSetId = ref<number>()
const loading = ref(false)

const activeSet = computed(() => sets.value.find((item) => item.id === activeSetId.value))
const categories = computed<CaseSetApi.CategoryNode[]>(() => activeSet.value?.categories || [])

const loadSets = async (keepActive = true) => {
  loading.value = true
  try {
    const data = await CaseSetApi.getCaseSetTree({ pageNo: 1, pageSize: 200 })
    sets.value = data.list || []
    if (!keepActive || !sets.value.some((item) => item.id === activeSetId.value)) {
      activeSetId.value = sets.value[0]?.id
    }
  } finally {
    loading.value = false
  }
}

const open = async () => {
  visible.value = true
  activeSetId.value = undefined
  await loadSets(false)
}
defineExpose({ open })

const handleClosed = () => emit('changed')
const selectSet = (id: number) => (activeSetId.value = id)

// ========== 用例集 ==========
const setDialogVisible = ref(false)
const setFormType = ref<'create' | 'update'>('create')
const setSubmitting = ref(false)
const setFormRef = ref()
const setForm = reactive({ name: '' })
const setRules = {
  name: [{ required: true, message: '请输入用例集名称', trigger: 'blur' }]
}

const openSetDialog = (type: 'create' | 'update') => {
  setFormType.value = type
  setForm.name = type === 'update' ? activeSet.value?.name || '' : ''
  setDialogVisible.value = true
  nextTick(() => setFormRef.value?.clearValidate())
}

const submitSet = async () => {
  const valid = await setFormRef.value?.validate()
  if (!valid) return
  setSubmitting.value = true
  try {
    if (setFormType.value === 'create') {
      await CaseSetApi.createCaseSet({ name: setForm.name })
      message.success('新建成功')
    } else {
      await CaseSetApi.updateCaseSet(activeSetId.value!, { name: setForm.name })
      message.success('保存成功')
    }
    setDialogVisible.value = false
    await loadSets()
  } finally {
    setSubmitting.value = false
  }
}

const handleDeleteSet = async () => {
  if (!activeSet.value) return
  try {
    await message.delConfirm(`确认删除用例集「${activeSet.value.name}」吗？`)
    await CaseSetApi.deleteCaseSet(activeSet.value.id)
    message.success('删除成功')
    activeSetId.value = undefined
    await loadSets(false)
  } catch {}
}

// ========== 层级类别 ==========
const categoryDialogVisible = ref(false)
const categoryFormType = ref<'create' | 'update'>('create')
const categorySubmitting = ref(false)
const categoryFormRef = ref()
const categoryForm = reactive({ code: '', name: '' })
const editingCategoryId = ref<number>()
const categoryParentId = ref<number | null>(null)
const categoryParentLabel = computed(() =>
  categoryParentId.value ? '二级类别（挂在所选一级类别下）' : '一级类别'
)

const categoryRules = {
  code: [{ required: true, message: '请输入类别编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入类别名称', trigger: 'blur' }]
}

const openCategoryDialog = (
  type: 'create' | 'update',
  parentId: number | null,
  node: CaseSetApi.CategoryNode | null
) => {
  categoryFormType.value = type
  editingCategoryId.value = node?.id
  categoryParentId.value = parentId ?? null
  categoryForm.code = node?.code || ''
  categoryForm.name = node?.name || ''
  categoryDialogVisible.value = true
  nextTick(() => categoryFormRef.value?.clearValidate())
}

const submitCategory = async () => {
  const valid = await categoryFormRef.value?.validate()
  if (!valid) return
  categorySubmitting.value = true
  try {
    if (categoryFormType.value === 'create') {
      await CategoryApi.createCategory({
        setId: activeSetId.value!,
        parentId: categoryParentId.value,
        code: categoryForm.code,
        name: categoryForm.name
      })
      message.success('新建成功')
    } else {
      await CategoryApi.updateCategory(editingCategoryId.value!, {
        code: categoryForm.code,
        name: categoryForm.name
      })
      message.success('保存成功')
    }
    categoryDialogVisible.value = false
    await loadSets()
  } finally {
    categorySubmitting.value = false
  }
}

const handleDeleteCategory = async (node: CaseSetApi.CategoryNode) => {
  try {
    await message.delConfirm(`确认删除类别「${node.code} ${node.name}」吗？`)
    await CategoryApi.deleteCategory(node.id)
    message.success('删除成功')
    await loadSets()
  } catch {}
}
</script>

<style lang="scss" scoped>
.set-manager {
  display: flex;
  gap: var(--app-space-16);
  min-height: 420px;
}

.set-manager__side {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: var(--app-space-8);
  width: 240px;
  padding-right: var(--app-space-12);
  border-right: var(--app-border-width) solid var(--app-color-border-secondary);
}

.set-manager__side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
}

.set-manager__list {
  flex: 1;
  min-height: 0;
}

.set-item {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-6) var(--app-space-8);
  border-radius: var(--app-radius);
  cursor: pointer;

  &:hover {
    background: var(--app-color-fill-quaternary);
  }

  &.is-active {
    color: var(--app-color-primary);
    background: var(--app-color-primary-bg);
  }
}

.set-item__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.set-manager__main {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: var(--app-space-8);
  min-width: 0;
}

.set-manager__main-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
}

.set-manager__actions {
  display: flex;
  gap: var(--app-space-8);
}

.set-manager__tip {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}

.set-manager__tree {
  flex: 1;
  min-height: 0;
}

.category-node {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
  width: 100%;
  padding-right: var(--app-space-8);
}

.category-node__label {
  font-size: var(--app-font-size);
}

.category-node__count {
  color: var(--app-color-text-secondary);
}

.category-node__ops {
  display: flex;
  gap: var(--app-space-4);
  opacity: 0.9;
}
</style>