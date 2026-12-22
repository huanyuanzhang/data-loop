<script setup lang="ts">
import { ref } from 'vue'
import AppDialog from '@/components/AppDialog/index.vue'
import {
  getClipEvalConfig,
  saveClipEvalConfig,
  type SceneEvalCatalogItem,
  type SceneEvalRow
} from '@/api/logsim/scenario'
import { useMessage } from '@/hooks/web/useMessage'
import {
  createEmptySceneEvalRow,
  previewSceneEval,
  requiresSceneEvalCustom,
  validateSceneEvalRow
} from './scene-eval'

defineOptions({ name: 'ClipEvalConfigDialog' })

const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const saving = ref(false)
const clipId = ref<string | number>()
const clipTitle = ref('')
const catalog = ref<SceneEvalCatalogItem[]>([])
const rows = ref<SceneEvalRow[]>([])

const open = async (target: { clipId: string | number; clipNo?: string }) => {
  clipId.value = target.clipId
  clipTitle.value = target.clipNo || String(target.clipId)
  catalog.value = []
  rows.value = []
  visible.value = true
  loading.value = true
  try {
    const config = await getClipEvalConfig(target.clipId)
    clipTitle.value = config.pingcodeNumber || config.bagName || clipTitle.value
    catalog.value = config.catalog || []
    rows.value = (config.rows || []).map((row) => ({ ...createEmptySceneEvalRow(), ...row }))
  } catch (error) {
    message.error(error instanceof Error ? error.message : '加载评价项配置失败')
  } finally {
    loading.value = false
  }
}

const addRow = () => rows.value.push(createEmptySceneEvalRow())
const removeRow = (index: number) => rows.value.splice(index, 1)

const submit = async () => {
  if (clipId.value == null) return
  try {
    rows.value.forEach((row, index) => {
      try {
        validateSceneEvalRow(row)
      } catch (error) {
        throw new Error(`第 ${index + 1} 行：${error instanceof Error ? error.message : '配置无效'}`)
      }
    })
  } catch (error) {
    message.error(error instanceof Error ? error.message : '配置无效')
    return
  }
  saving.value = true
  try {
    await saveClipEvalConfig(clipId.value, rows.value)
    message.success('评价项配置已保存')
    visible.value = false
  } catch (error) {
    message.error(error instanceof Error ? error.message : '保存评价项配置失败')
  } finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>

<template>
  <AppDialog
    v-model="visible"
    :title="`评价项配置：${clipTitle}`"
    width="1120px"
    destroy-on-close
    :loading="saving"
  >
    <div v-loading="loading" class="clip-eval-config">
      <div class="clip-eval-toolbar">
        <span class="clip-eval-tip">配置功能级仿真评价命令、时间段及阈值</span>
        <el-button type="primary" size="small" :disabled="loading" @click="addRow">
          <Icon icon="ep:plus" class="mr-5px" />新增评价
        </el-button>
      </div>

      <div v-if="rows.length" class="clip-eval-columns" aria-hidden="true">
        <span>评价项</span>
        <span>评价时间段</span>
        <span>自定义</span>
        <span>阈值</span>
        <span>误报/漏报</span>
        <span></span>
      </div>

      <div v-for="(row, index) in rows" :key="index" class="clip-eval-row">
        <el-select v-model="row.evalCmd" filterable placeholder="选择评价项">
          <el-option
            v-for="item in catalog"
            :key="item.id ?? item.evalCmd"
            :label="item.evalCmd"
            :value="item.evalCmd"
          >
            <div class="clip-eval-option">
              <span>{{ item.evalCmd }}</span>
              <span class="clip-eval-option-desc">{{ item.evalDesc }}</span>
            </div>
          </el-option>
        </el-select>

        <div class="clip-eval-time">
          <el-input v-model="row.startTime" placeholder="yyyyMMddHHmmss">
            <template #prepend>开始</template>
          </el-input>
          <el-input v-model="row.endTime" placeholder="yyyyMMddHHmmss">
            <template #prepend>结束</template>
          </el-input>
        </div>

        <el-input
          v-model="row.custom"
          :disabled="!requiresSceneEvalCustom(row.evalCmd)"
          :placeholder="requiresSceneEvalCustom(row.evalCmd) ? '如 0 / 1 / -1' : '无需自定义'"
        />

        <div class="clip-eval-threshold">
          <div class="clip-eval-bound">
            <span>下限</span>
            <el-select v-model="row.lowerOp" :disabled="row.lowerInfinite" class="clip-eval-operator">
              <el-option label="≥" value="gte" />
              <el-option label=">" value="gt" />
            </el-select>
            <el-input v-model="row.lowerValue" :disabled="row.lowerInfinite" placeholder="数值" />
            <el-checkbox v-model="row.lowerInfinite">负无穷</el-checkbox>
          </div>
          <div class="clip-eval-bound">
            <span>上限</span>
            <el-select v-model="row.upperOp" :disabled="row.upperInfinite" class="clip-eval-operator">
              <el-option label="<" value="lt" />
              <el-option label="≤" value="lte" />
            </el-select>
            <el-input v-model="row.upperValue" :disabled="row.upperInfinite" placeholder="数值" />
            <el-checkbox v-model="row.upperInfinite">正无穷</el-checkbox>
          </div>
        </div>

        <el-select v-model="row.leak">
          <el-option label="漏报" :value="true" />
          <el-option label="误报" :value="false" />
        </el-select>

        <el-button link type="danger" aria-label="删除评价项" @click="removeRow(index)">
          <Icon icon="ep:remove" />
        </el-button>
        <div class="clip-eval-preview">预览：{{ previewSceneEval(row) || '—' }}</div>
      </div>

      <el-empty
        v-if="!loading && !rows.length"
        description="暂无评价项，可点击右上角新增"
        :image-size="72"
      />
    </div>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" :disabled="loading" @click="submit">确认</el-button>
    </template>
  </AppDialog>
</template>

<style scoped lang="scss">
.clip-eval-config {
  min-height: 180px;
}

.clip-eval-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--app-space-12);
}

.clip-eval-tip,
.clip-eval-option-desc {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.clip-eval-columns,
.clip-eval-row {
  display: grid;
  grid-template-columns: 180px 210px 140px minmax(260px, 1fr) 100px 24px;
  gap: var(--app-space-8) var(--app-space-12);
}

.clip-eval-columns {
  margin-bottom: var(--app-space-8);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.clip-eval-row {
  align-items: start;
  margin-bottom: var(--app-space-16);
}

.clip-eval-time,
.clip-eval-threshold {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
}

.clip-eval-bound,
.clip-eval-option {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
}

.clip-eval-option {
  justify-content: space-between;
}

.clip-eval-bound > span {
  flex: 0 0 auto;
}

.clip-eval-operator {
  flex: 0 0 64px;
}

.clip-eval-preview {
  grid-column: 1 / -1;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  overflow-wrap: anywhere;
}
</style>
