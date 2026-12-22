<template>
  <el-drawer
    v-model="visible"
    class="ds-detail"
    :title="clip ? `CLIP 台账详情 · ${clip.id}` : 'CLIP 台账详情'"
    size="960px"
    destroy-on-close
    @open="onOpen"
  >
    <div v-loading="loading" class="clip-drawer">
      <template v-if="clip">
        <div class="clip-section">
          <div class="clip-sec-title">台账信息</div>
          <div class="clip-kv-card">
            <div class="clip-kv">
              <div class="clip-kv-row">
                <div class="clip-kv-k">CLIP 编号</div>
                <div class="clip-kv-v ds-mono">
                  <span class="clip-mono-text" :title="clip.clipId">{{ truncate(clip.clipId, 60) }}</span>
                  <button class="clip-copy-btn" type="button" @click="copy('CLIP 编号', clip.clipId)">复制</button>
                </div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">车编号</div>
                <div class="clip-kv-v"><span class="ds-chip">{{ clip.vehicleNo }}</span></div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">业务日期</div>
                <div class="clip-kv-v ds-mono">{{ formatDate(clip.bizDate) }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">开始时间</div>
                <div class="clip-kv-v ds-mono">{{ formatTimeMs(clip.startTime) }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">结束时间</div>
                <div class="clip-kv-v ds-mono">{{ formatTimeMs(clip.endTime) }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">时长</div>
                <div class="clip-kv-v ds-mono">{{ formatDur(clip.durationMs) }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">匹配状态</div>
                <div class="clip-kv-v">
                  <span class="ds-tag" :class="MATCH_STATUS_TAG_CLASS[clip.matchStatus]">{{ MATCH_STATUS_TEXT[clip.matchStatus] }}</span>
                </div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">结果行数</div>
                <div class="clip-kv-v">{{ clip.matchTagCount }} 条</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">失败原因</div>
                <div class="clip-kv-v">
                  <span v-if="clip.matchError" class="ds-err-text">{{ clip.matchError }}</span>
                  <span v-else class="ds-muted">—</span>
                </div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">来源系统</div>
                <div class="clip-kv-v"><span v-if="clip.clipSource" class="ds-chip">{{ clip.clipSource }}</span><span v-else class="ds-muted">—</span></div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">消息 ID</div>
                <div class="clip-kv-v ds-mono">
                  <span v-if="clip.msgId">{{ clip.msgId }}</span>
                  <span v-else class="ds-muted">—</span>
                  <button v-if="clip.msgId" class="clip-copy-btn" type="button" @click="copy('消息 ID', clip.msgId)">复制</button>
                </div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">消息创建时间</div>
                <div class="clip-kv-v ds-mono">{{ formatDateTime(clip.createTime) }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">接收时间</div>
                <div class="clip-kv-v ds-mono">{{ formatDateTime(clip.receiveTime) }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">接收延迟</div>
                <div class="clip-kv-v ds-mono">{{ clip.receiveDelayMs != null ? clip.receiveDelayMs + ' ms' : '—' }}</div>
              </div>
              <div class="clip-kv-row">
                <div class="clip-kv-k">匹配时间</div>
                <div class="clip-kv-v ds-mono">{{ clip.matchTime ? formatDateTime(clip.matchTime) : '—' }}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="clip-section">
          <div class="clip-sec-title">上游报文原文 msg_body</div>
          <pre class="clip-msg mono"><code class="hljs" v-html="msgBodyHtml"></code></pre>
        </div>

        <div class="clip-section">
          <div class="clip-sec-title">打标结果（{{ (clip.results || []).length }} 条）</div>
          <p class="ds-muted clip-rule">
            匹配规则：同车且起止时间段存在正重叠（交集时长 &gt; 0）；跨午夜可匹配，结果开始/结束时间取 CLIP 与打标记录的交集。
          </p>
          <el-table v-if="(clip.results || []).length" :data="clip.results" size="small" max-height="400" border>
            <el-table-column label="标签" prop="tagName" width="120" show-overflow-tooltip />
            <el-table-column label="标签值" prop="tagValue" min-width="140" show-overflow-tooltip />
            <el-table-column label="开始时间" width="196">
              <template #default="{ row }"><span class="ds-mono">{{ fmtTime(row.startTime) }}</span></template>
            </el-table-column>
            <el-table-column label="结束时间" width="196">
              <template #default="{ row }"><span class="ds-mono">{{ fmtTime(row.endTime) }}</span></template>
            </el-table-column>
            <el-table-column label="值类型" width="90">
              <template #default="{ row }"><span class="ds-tag" :class="VALUE_TYPE_TAG_CLASS[row.valueType]">{{ VALUE_TYPE_TEXT[row.valueType] || row.valueType }}</span></template>
            </el-table-column>
            <el-table-column label="置信度" width="80">
              <template #default="{ row }">{{ formatConfidence(row.confidence) }}</template>
            </el-table-column>
            <el-table-column label="来源" width="120">
              <template #default="{ row }"><span class="ds-chip">{{ row.source }}</span></template>
            </el-table-column>
            <el-table-column label="来源记录" width="100">
              <template #default="{ row }">
                <span v-if="row.sourceId" class="ds-chip">{{ row.sourceId }}</span>
                <span v-else class="ds-muted">—</span>
              </template>
            </el-table-column>
            <el-table-column label="标签编码" prop="tagCode" min-width="180" show-overflow-tooltip />
            <el-table-column label="实体类型" width="100">
              <template #default="{ row }"><span class="ds-chip">{{ dash(row.entityType) }}</span></template>
            </el-table-column>
            <el-table-column label="实体ID" min-width="220">
              <template #default="{ row }">
                <span class="ds-mono" :title="row.entityId">{{ truncate(row.entityId, 40) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="车架号" width="140">
              <template #default="{ row }"><span class="ds-chip">{{ dash(row.entityVin) }}</span></template>
            </el-table-column>
            <el-table-column label="目标ID" width="100">
              <template #default="{ row }"><span class="ds-mono">{{ dash(row.targetId) }}</span></template>
            </el-table-column>
            <el-table-column label="值单位" width="90">
              <template #default="{ row }"><span class="ds-muted">{{ dash(row.valueUnit) }}</span></template>
            </el-table-column>
            <el-table-column label="标签数值" width="100">
              <template #default="{ row }"><span class="ds-mono">{{ dash(row.tagValueNum) }}</span></template>
            </el-table-column>
            <el-table-column label="结果来源" width="120">
              <template #default="{ row }"><span class="ds-chip">{{ dash(row.resultSource) }}</span></template>
            </el-table-column>
            <el-table-column label="标签树版本" width="120">
              <template #default="{ row }"><span class="ds-mono">{{ dash(row.tagTreeVersion) }}</span></template>
            </el-table-column>
            <el-table-column label="状态" width="80">
              <template #default="{ row }">{{ dash(row.status) }}</template>
            </el-table-column>
            <el-table-column label="创建人" width="100">
              <template #default="{ row }">{{ dash(row.creator) }}</template>
            </el-table-column>
            <el-table-column label="创建时间" width="180">
              <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.createTime) }}</span></template>
            </el-table-column>
            <el-table-column label="更新人" width="100">
              <template #default="{ row }">{{ dash(row.updater) }}</template>
            </el-table-column>
            <el-table-column label="更新时间" width="180">
              <template #default="{ row }"><span class="ds-mono">{{ formatDateTime(row.updateTime) }}</span></template>
            </el-table-column>
          </el-table>
          <div v-else class="ds-empty-tip">
            {{ emptyResultTip }}
          </div>
        </div>
      </template>
      <div v-else-if="!loading" class="ds-empty-tip">CLIP 不存在</div>
    </div>

    <template #footer>
      <button class="ds-btn" type="button" @click="close">关闭</button>
      <button class="ds-btn primary" type="button" :disabled="!clip" @click="onRematch">重算该 CLIP</button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import '../collect-tag.scss'
import * as CollectTagApi from '@/api/label/collect-tag'
import type { CollectClip } from '@/types/label/collect-tag'
import { MATCH_STATUS_TEXT, MATCH_STATUS_TAG_CLASS, VALUE_TYPE_TEXT, VALUE_TYPE_TAG_CLASS } from '../constants'
import { formatDate, formatDateTime, formatTimeMs, formatDur, truncate, copyText, toMilliseconds } from '../formatters'
import hljs from 'highlight.js'
import 'highlight.js/styles/vs2015.min.css'

defineOptions({ name: 'ClipDetailDrawer' })

const props = defineProps<{ modelValue: boolean; clipId: number }>()
const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'rematch', id: number): void
}>()

const message = useMessage()

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v)
})

const loading = ref(false)
const clip = ref<CollectClip | null>(null)

const msgBodyHtml = computed(() => {
  if (clip.value?.msgBody == null) return '—'
  let raw = clip.value.msgBody
  try {
    if (typeof raw === 'string') raw = JSON.parse(raw)
  } catch {
    // 不是 JSON 字符串，保持原样
  }
  const code = JSON.stringify(raw, null, 2)
  return hljs.highlight(code, { language: 'json' }).value
})

const emptyResultTip = computed(() => {
  if (!clip.value) return ''
  return clip.value.matchStatus === 1
    ? '匹配还没跑，或没有「已筛选」的打标记录与它时间正重叠'
    : '比对完成但没有任何标签值命中'
})

const fmtTime = (v: number | string | null) => {
  const ms = toMilliseconds(v)
  return ms == null ? '—' : formatDateTime(ms)
}

const formatConfidence = (c: number | null | undefined) =>
  c == null ? '—' : `${Math.round(c * 100)}%`

/** 空值（null / undefined / 空串）统一显示为 — */
const dash = (v: unknown) => (v == null || v === '' ? '—' : v)

const onOpen = async () => {
  loading.value = true
  clip.value = null
  try {
    clip.value = await CollectTagApi.getClip(props.clipId)
  } catch {
    clip.value = null
  } finally {
    loading.value = false
  }
}

const close = () => emit('update:modelValue', false)

const copy = async (label: string, text: string) => {
  const ok = await copyText(text)
  ok ? message.success(`${label}已复制`) : message.warning('复制失败，请手动复制')
}

const onRematch = () => {
  if (clip.value) emit('rematch', clip.value.id)
}
</script>

<style scoped>
.clip-drawer {
  min-height: 200px;
}
.clip-section {
  margin-bottom: var(--app-space-20);
}
.clip-sec-title {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  font-size: var(--app-font-size-description);
  font-weight: 700;
  color: var(--app-color-text);
  margin: var(--app-space-12) 0 var(--app-space-8);
}
.clip-sec-title::before {
  content: '';
  width: 3px;
  height: 14px;
  border-radius: var(--app-radius);
  background: var(--app-color-purple);
}
.clip-kv-card {
  background: var(--app-color-bg-container);
  border-radius: var(--app-radius);
  padding: var(--app-space-6) var(--app-space-12);
}
.clip-kv {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
}
.clip-kv-row {
  padding: var(--app-space-10) var(--app-space-4);
  border-bottom: 1px solid var(--app-color-border-secondary);
  min-width: 0;
}
.clip-kv-k {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  margin-bottom: var(--app-space-4);
}
.clip-kv-v {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
  word-break: break-all;
  line-height: var(--app-line-height);
}
.clip-copy-btn {
  border: none;
  background: none;
  padding: 0;
  margin-left: var(--app-space-6);
  color: var(--app-color-primary);
  font-size: var(--app-font-size-sm);
  cursor: pointer;
}
.clip-copy-btn:hover {
  color: var(--app-color-primary-active);
}
.clip-mono-text {
  display: inline-block;
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.ds-err-text {
  color: var(--app-color-error);
}
.clip-msg {
  background: var(--app-code-bg);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  padding: var(--app-space-12) var(--app-space-12);
  color: var(--app-code-text);
  overflow: auto;
  max-height: 280px;
  line-height: var(--app-line-height);
  margin: 0;
  font-size: var(--app-font-size-sm);
  white-space: pre-wrap;
  word-break: break-all;
}
.clip-msg code.hljs {
  padding: 0;
  background: transparent;
  font-family: var(--app-font-mono);
}
.clip-rule {
  margin: 0 0 var(--app-space-10);
}
</style>