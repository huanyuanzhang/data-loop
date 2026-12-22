<template>
  <ContentWrap>
    <div class="scene-label-page">
      <!-- 顶部操作区 -->
      <div class="flex items-center justify-between mb-4">
        <h3 class="text-lg font-semibold m-0">场景标签识别</h3>
        <el-button type="primary" @click="loadHistory">
          <Icon icon="ep:refresh" class="mr-5px" /> 刷新历史
        </el-button>
      </div>

      <!-- 上传 & 参数区 -->
      <el-card shadow="never" class="mb-4">
        <el-row :gutter="24">
          <!-- 左侧：图片上传 -->
          <el-col :span="14">
            <el-upload
              ref="uploadRef"
              v-model:file-list="fileList"
              action=""
              :auto-upload="false"
              :on-change="handleFileChange"
              :on-remove="handleFileRemove"
              :on-preview="handlePreview"
              list-type="picture-card"
              accept="image/*"
              multiple
            >
              <el-icon><Plus /></el-icon>
              <template #tip>
                <div class="text-sm text-[var(--app-color-text-tertiary)] mt-2">支持 JPG/PNG，可多选上传</div>
              </template>
            </el-upload>
          </el-col>

          <!-- 右侧：参数配置 -->
          <el-col :span="10">
            <el-form label-position="top">
              <el-form-item label="识别模式">
                <el-radio-group v-model="mode">
                  <el-radio-button value="scene">场景识别（默认）</el-radio-button>
                  <el-radio-button value="cornercase">CornerCase</el-radio-button>
                </el-radio-group>
              </el-form-item>
              <el-form-item label="自定义 Prompt（可选）">
                <el-input
                  v-model="prompt"
                  type="textarea"
                  :rows="3"
                  placeholder="输入自定义场景描述 prompt，不填则使用服务端默认"
                />
              </el-form-item>
              <el-form-item>
                <el-button
                  type="primary"
                  :loading="submitting"
                  :disabled="fileList.length === 0"
                  @click="handleSubmit"
                  style="width: 100%;"
                >
                  <Icon icon="ep:upload" class="mr-5px" />
                  开始识别（{{ fileList.length }} 张）
                </el-button>
              </el-form-item>
            </el-form>
          </el-col>
        </el-row>
      </el-card>

      <!-- 当前批次结果 -->
      <el-card v-if="currentResults.length > 0" shadow="never" class="mb-4">
        <template #header>
          <span class="font-semibold">本次识别结果</span>
        </template>
        <div class="result-grid">
          <div v-for="(item, idx) in currentResults" :key="idx" class="result-card">
            <div class="result-header">
              <span class="font-semibold">{{ item.imageName }}</span>
              <el-tag class="portal-status-chip" :type="item.mode === 'cornercase' ? 'warning' : 'primary'" size="small">
                {{ item.mode }}
              </el-tag>
            </div>
            <div class="result-body">
              <pre class="label-json">{{ formatJson(item.labelResult) }}</pre>
            </div>
          </div>
        </div>
      </el-card>

      <!-- 最近一次识别结果（方块展示） -->
      <el-card v-if="historyList.length > 0" shadow="never" class="mb-4">
        <template #header>
          <div class="flex items-center justify-between">
            <span class="font-semibold">最近一次识别结果</span>
            <div class="flex items-center gap-8px">
              <el-tag class="portal-status-chip" v-if="historyList[0].imagePreview" type="info" size="small">
                {{ historyList[0].imagePreview }}
              </el-tag>
              <el-tag class="portal-status-chip" :type="historyList[0].mode === 'cornercase' ? 'warning' : 'primary'" size="small">
                {{ historyList[0].mode }}
              </el-tag>
            </div>
          </div>
        </template>
        <div class="result-grid">
          <div
            v-for="(name, idx) in (historyList[0].imageNames || '').split(',').filter(Boolean)"
            :key="idx"
            class="result-card"
          >
            <div class="result-header">
              <span class="font-semibold">{{ name.trim() }}</span>
              <el-tag class="portal-status-chip" :type="historyList[0].mode === 'cornercase' ? 'warning' : 'primary'" size="small">
                {{ historyList[0].mode }}
              </el-tag>
            </div>
          </div>
        </div>
        <div v-if="historyList[0].labelResult" class="mt-12px">
          <div class="text-xs text-[var(--app-color-text-secondary)] mb-4px">标签结果：</div>
          <pre class="label-json">{{ formatJson(historyList[0].labelResult) }}</pre>
        </div>
      </el-card>

      <!-- 历史记录表格 -->
      <el-card shadow="never">
        <template #header>
          <span class="font-semibold">历史识别记录</span>
        </template>
        <el-table v-loading="historyLoading" :data="historyList" stripe border>
          <el-table-column label="ID" align="center" prop="id" width="80" />
          <el-table-column label="图片" align="center" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">
              <div>{{ row.imagePreview || '-' }}</div>
              <div class="text-xs text-[var(--app-color-text-tertiary)] mt-2px">{{ row.imageNames || '-' }}</div>
            </template>
          </el-table-column>
          <el-table-column label="模式" align="center" prop="mode" width="100">
            <template #default="{ row }">
              <el-tag class="portal-status-chip" :type="row.mode === 'cornercase' ? 'warning' : 'primary'" size="small">
                {{ row.mode }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="标签结果" align="center" min-width="260">
            <template #default="{ row }">
              <el-popover placement="bottom" :width="400" trigger="click">
                <template #reference>
                  <el-button type="primary" link size="small">查看详情</el-button>
                </template>
                <pre class="label-json">{{ formatJson(row.labelResult) }}</pre>
              </el-popover>
            </template>
          </el-table-column>
          <el-table-column label="创建时间" align="center" prop="createTime" width="170" :formatter="dateFormatter" />
        </el-table>
      </el-card>
    </div>
  </ContentWrap>

  <!-- 图片预览 -->
  <AppDialog v-model="previewVisible" title="图片预览" width="600px" append-to-body>
    <img :src="previewUrl" style="width: 100%;" />
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { ref, onMounted } from 'vue'
import { Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { sceneLabel, getSceneLabelHistory } from '@/api/label/scene'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'LabelSceneList' })

// ========== 图片上传 ==========
const uploadRef = ref()
const fileList = ref<any[]>([])
const base64List = ref<{ name: string; base64: string }[]>([])

const RESIZE_TARGET = 1024

/** 将图片文件缩放至 RESIZE_TARGET×RESIZE_TARGET 后返回纯 base64 字符串 */
const resizeImageToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const canvas = document.createElement('canvas')
      canvas.width = RESIZE_TARGET
      canvas.height = RESIZE_TARGET
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, RESIZE_TARGET, RESIZE_TARGET)
      // 导出 dataURL 并去掉前缀 data:image/xxx;base64,
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
      const base64 = dataUrl.split(',')[1]
      resolve(base64)
    }
    img.onerror = (err) => {
      URL.revokeObjectURL(url)
      reject(err)
    }
    img.src = url
  })
}

const handleFileChange = async (file: any) => {
  const raw = file.raw
  if (!raw) return
  try {
    const base64 = await resizeImageToBase64(raw)
    base64List.value.push({ name: raw.name, base64 })
  } catch {
    ElMessage.error(`图片 ${raw.name} 处理失败`)
  }
}

const handleFileRemove = (file: any) => {
  const idx = base64List.value.findIndex((b) => b.name === file.name)
  if (idx !== -1) base64List.value.splice(idx, 1)
}

const previewVisible = ref(false)
const previewUrl = ref('')
const handlePreview = (file: any) => {
  previewUrl.value = file.url
  previewVisible.value = true
}

// ========== 参数 ==========
const mode = ref('scene')
const prompt = ref('')
const submitting = ref(false)

// ========== 结果 ==========
const currentResults = ref<any[]>([])

const handleSubmit = async () => {
  if (base64List.value.length === 0) {
    ElMessage.warning('请先上传图片')
    return
  }
  submitting.value = true
  try {
    const categories = mode.value === 'cornercase' ? ['cornercase'] : []
    const res: any = await sceneLabel({
      images: base64List.value.map((b) => b.base64),
      imageNames: base64List.value.map((b) => b.name),
      prompt: prompt.value || undefined,
      categories: categories.length > 0 ? categories : undefined
    })
    currentResults.value = res || []
    ElMessage.success(`识别完成，共 ${currentResults.value.length} 张图片`)
    // 清空上传
    fileList.value = []
    base64List.value = []
    // 刷新历史
    loadHistory()
  } catch (e: any) {
    ElMessage.error(e?.message || '识别失败')
  } finally {
    submitting.value = false
  }
}

// ========== 历史记录 ==========
const historyLoading = ref(false)
const historyList = ref<any[]>([])

const loadHistory = async () => {
  historyLoading.value = true
  try {
    const res: any = await getSceneLabelHistory()
    // 接口现在返回单个对象，包装为数组供表格展示
    if (res && !Array.isArray(res)) {
      historyList.value = [res]
    } else {
      historyList.value = res || []
    }
  } catch {
    /* ignore */
  } finally {
    historyLoading.value = false
  }
}

// ========== 工具 ==========
const formatJson = (str: string) => {
  if (!str) return ''
  try {
    return JSON.stringify(JSON.parse(str), null, 2)
  } catch {
    return str
  }
}

onMounted(() => {
  loadHistory()
})
</script>

<style scoped>
.scene-label-page {
  padding: var(--app-space-4);
}

.result-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: var(--app-space-16);
}

.result-card {
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  overflow: hidden;
}

.result-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--app-space-10) var(--app-space-12);
  background: var(--app-color-bg-container);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.result-body {
  padding: var(--app-space-10) var(--app-space-12);
  max-height: 200px;
  overflow-y: auto;
}

.label-json {
  margin: 0;
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--app-color-text-secondary);
}
</style>
