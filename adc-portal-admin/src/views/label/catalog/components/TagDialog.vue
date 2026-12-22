<template>
  <AppDialog
    :model-value="visible"
    :title="mode === 'create' ? '新增标签' : '编辑标签'"
    width="520px"
    @close="handleClose"
    :loading="(submitting)">
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="100px"
      label-position="right"
    >
      <el-form-item label="所属目录">
        <el-input :model-value="categoryName" disabled />
      </el-form-item>
      <el-form-item label="标签名称" prop="tagName">
        <el-input v-model="form.tagName" placeholder="请输入标签名称" maxlength="50" />
      </el-form-item>
      <el-form-item v-if="mode === 'create'" label="标签编码" prop="tagCode">
        <el-input v-model="form.tagCode" placeholder="请输入标签编码，如 tag_xxx" maxlength="30" />
      </el-form-item>
      <el-form-item label="值类型" prop="valueType">
        <el-select v-model="form.valueType" placeholder="选择值类型" style="width: 100%">
          <el-option
            v-for="dict in valueTypeOptions"
            :key="dict.value"
            :label="dict.label"
            :value="dict.value"
          />
        </el-select>
      </el-form-item>
      <template v-if="form.valueType === 'NUMBER'">
        <el-form-item label="数值范围">
          <div class="tag-dialog__range">
            <el-input-number v-model="form.numMin" placeholder="最小值" :controls="false" style="flex: 1" />
            <span class="tag-dialog__range-sep">~</span>
            <el-input-number v-model="form.numMax" placeholder="最大值" :controls="false" style="flex: 1" />
          </div>
        </el-form-item>
        <el-form-item label="值单位">
          <el-input v-model="form.valueUnit" placeholder="可选，请输入值单位" maxlength="20" />
        </el-form-item>
      </template>
      <el-form-item v-if="form.valueType === 'BOOL'" label="示例值">
        <el-select v-model="form.boolValue" placeholder="布尔标签取值固定为 true / false" style="width: 100%">
          <el-option label="true" value="true" />
          <el-option label="false" value="false" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="form.valueType === 'STRING'" label="示例值">
        <el-input
          v-model="form.stringExample"
          placeholder="可选，自由文本无需配置值域"
          maxlength="50"
        />
      </el-form-item>
      <el-form-item v-if="form.valueType === 'ENUM'" label="枚举值">
        <div class="tag-dialog__enum-wrap">
          <div class="tag-dialog__enum-list">
            <div v-for="(_, index) in form.enumValues" :key="index" class="tag-dialog__enum-row">
              <el-input v-model="form.enumValues[index]" placeholder="输入枚举值" size="small" style="flex: 1" />
              <el-button size="small" type="danger" :icon="Delete" circle @click="removeEnum(index)" />
            </div>
          </div>
          <el-button size="small" type="primary" plain @click="addEnum">
            + 添加枚举值
          </el-button>
        </div>
      </el-form-item>
      <el-form-item v-if="mode === 'edit'" label="状态">
        <el-switch
          :model-value="form.status === 1"
          active-text="启用"
          inactive-text="下线"
          @change="(val: boolean) => form.status = val ? 1 : 2"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(submitting)" @click="handleClose">取消</el-button>
      <el-button :disabled="(submitting)" type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, reactive, watch, computed } from 'vue'
import { Delete } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import type { CatalogTag, TagSaveReq, ValueType, TagValueConfig } from '@/types/label/catalog'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { normalizeValueConfig } from '../composables/useCatalogData'

defineOptions({ name: 'TagDialog' })

/** 值类型展示名：下拉统一渲染为「中文(CODE)」，如 布尔(BOOL)、字符串(STRING)。 */
const VALUE_TYPE_NAMES: Record<string, string> = {
  ENUM: '枚举',
  NUMBER: '数值',
  STRING: '字符串',
  BOOL: '布尔'
}

/** 字典 tag_value_type 未配置 / 未就绪时的兜底选项，value 必须与后端 ValueType 一致。 */
const VALUE_TYPE_FALLBACK: Array<{ label: string; value: string }> = ['ENUM', 'NUMBER', 'STRING', 'BOOL'].map(
  (value) => ({ label: `${VALUE_TYPE_NAMES[value]}(${value})`, value })
)

const props = withDefaults(defineProps<{
  visible: boolean
  mode: 'create' | 'edit'
  categoryCode: string
  categoryName: string
  tag?: CatalogTag | null
}>(), {
  categoryCode: '',
  categoryName: '',
  tag: null
})

const emit = defineEmits<{
  submit: [data: TagSaveReq]
  close: []
}>()

const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = reactive({
  tagName: '',
  tagCode: '',
  valueType: '' as ValueType | '',
  valueUnit: '',
  status: 1 as number,
  enumValues: [''] as string[],
  numMin: undefined as number | undefined,
  numMax: undefined as number | undefined,
  // STRING / BOOL 的示例值仅作展示说明，不参与 valueConfig 提交（两类无值域配置）。
  stringExample: '',
  boolValue: '' as '' | 'true' | 'false'
})

/** 值类型选项：字典 tag_value_type 优先，未配置 / 未就绪时用前端兜底；
 * 展示文案统一由前端映射为「中文(CODE)」，不依赖字典 label 格式。 */
const valueTypeOptions = computed(() => {
  const options = getStrDictOptions(DICT_TYPE.TAG_VALUE_TYPE)
  const source = options.length ? options : VALUE_TYPE_FALLBACK
  return source.map((item) => {
    const name = VALUE_TYPE_NAMES[String(item.value)]
    return { value: String(item.value), label: name ? `${name}(${item.value})` : item.label }
  })
})

const rules: FormRules = {
  tagName: [
    { required: true, message: '请输入标签名称', trigger: 'blur' },
    { max: 50, message: '标签名称不超过 50 个字符', trigger: 'blur' }
  ],
  tagCode: [
    { required: true, message: '请输入标签编码', trigger: 'blur' },
    { pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/, message: '编码以字母开头，只能包含字母、数字、下划线', trigger: 'blur' }
  ],
  valueType: [
    { required: true, message: '请选择值类型', trigger: 'change' }
  ]
}

watch(() => props.visible, (val) => {
  if (!val) return
  if (props.mode === 'edit' && props.tag) {
    form.tagName = props.tag.tagName ?? ''
    form.valueType = props.tag.valueType ?? '' as ValueType
    form.valueUnit = props.tag.valueUnit || ''
    form.status = props.tag.status ?? 1
    form.tagCode = ''
    form.enumValues = ['']
    form.numMin = undefined
    form.numMax = undefined
    form.stringExample = ''
    form.boolValue = ''
    const cfg = normalizeValueConfig(props.tag.valueConfig)
    if (props.tag.valueType === 'ENUM' && Array.isArray(cfg)) {
      form.enumValues = cfg.length ? [...cfg] : ['']
    } else if (props.tag.valueType === 'NUMBER' && cfg && !Array.isArray(cfg)) {
      form.numMin = cfg.min
      form.numMax = cfg.max
    }
  } else {
    form.tagName = ''
    form.tagCode = ''
    form.valueType = ''
    form.valueUnit = ''
    form.status = 1
    form.enumValues = ['']
    form.numMin = undefined
    form.numMax = undefined
    form.stringExample = ''
    form.boolValue = ''
  }
})

function addEnum() {
  form.enumValues.push('')
}

function removeEnum(index: number) {
  form.enumValues.splice(index, 1)
}

function handleClose() {
  formRef.value?.resetFields()
  emit('close')
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    let valueConfig: TagValueConfig | undefined
    if (form.valueType === 'ENUM') {
      valueConfig = form.enumValues.filter(v => v.trim())
    } else if (form.valueType === 'NUMBER') {
      const cfg: { min?: number; max?: number } = {}
      if (form.numMin !== undefined && form.numMin !== null) cfg.min = form.numMin
      if (form.numMax !== undefined && form.numMax !== null) cfg.max = form.numMax
      valueConfig = Object.keys(cfg).length ? cfg : undefined
    }

    const payload: TagSaveReq = {
      categoryCode: props.categoryCode,
      tagName: form.tagName,
      valueType: form.valueType as ValueType,
      valueConfig,
      valueUnit: form.valueType === 'NUMBER' ? (form.valueUnit || undefined) : undefined,
      status: form.status,
      saveMode: props.mode === 'create' ? 'CREATE' : 'UPDATE'
    }
    if (props.mode === 'create') {
      payload.tagCode = form.tagCode
    } else if (props.tag) {
      payload.tagCode = props.tag.tagCode  // 编辑时传原始 tagCode
    }
    emit('submit', payload)
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped lang="scss">
.tag-dialog__enum-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  width: 100%;
}

.tag-dialog__enum-list {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  width: 100%;
  max-height: 320px;
  overflow-y: auto;
  padding-right: var(--app-space-8);

  /* 自定义滚动条（隐藏上下箭头）*/
  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--app-color-primary);
    border-radius: var(--app-radius);

    &:hover {
      background: var(--app-color-primary);
    }
  }

  /* 隐藏滚动条上下箭头按钮*/
  &::-webkit-scrollbar-button {
    display: none;
    height: 0;
    width: 0;
  }

  &::-webkit-scrollbar-button:start,
  &::-webkit-scrollbar-button:end {
    display: none;
    height: 0;
  }

  /* Firefox*/
  scrollbar-width: thin;
  scrollbar-color: var(--app-color-primary) transparent;
}

.tag-dialog__enum-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
}

.tag-dialog__range {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  width: 100%;
}

.tag-dialog__range-sep {
  color: var(--app-color-primary);
}
</style>
