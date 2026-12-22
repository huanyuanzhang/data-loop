<template>
  <AppDialog
    v-model="visible"
    title="音频详情"
    width="760px"
    append-to-body
    destroy-on-close
    @closed="resetPlayer"
  >
    <el-descriptions :column="2" border class="audio-meta">
      <el-descriptions-item label="音频状态">可播放</el-descriptions-item>
      <el-descriptions-item label="车辆VIN">{{ record?.vin || '-' }}</el-descriptions-item>
      <el-descriptions-item label="车辆身份">{{ formatVehicleRole(record?.vehicleRole) }}</el-descriptions-item>
      <el-descriptions-item label="录音开始时间">{{ record?.startTime || '-' }}</el-descriptions-item>
      <el-descriptions-item label="文件名">{{ record?.fileName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="文件大小">{{ record?.fileSizeDisplay || '-' }}</el-descriptions-item>
    </el-descriptions>

    <div v-if="record?.downloadUrl" v-loading="audioLoading" class="audio-player">
      <el-alert v-if="audioError" :title="audioError" type="error" :closable="false" show-icon />
      <audio
        v-else
        ref="audioRef"
        :src="audioUrl"
        controls
        preload="metadata"
        @play="playing = true"
        @pause="playing = false"
        @ended="playing = false"
      ></audio>
      <div class="audio-actions">
        <el-button :disabled="!audioUrl" @click="seek(-10)"><Icon icon="ep:d-arrow-left" />快退10s</el-button>
        <el-button type="primary" :disabled="!audioUrl" @click="togglePlay">
          <Icon :icon="playing ? 'ep:video-pause' : 'ep:video-play'" />
          {{ playing ? '暂停' : '播放' }}
        </el-button>
        <el-button :disabled="!audioUrl" @click="seek(10)"><Icon icon="ep:d-arrow-right" />快进10s</el-button>
        <el-button :loading="audioLoading" @click="downloadAudio"><Icon icon="ep:download" />下载</el-button>
      </div>
    </div>
    <el-empty v-else description="暂无可用的音频地址" :image-size="80" />
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import type { DriverAudioRecordVO } from '@/api/trigger/event'

const props = defineProps<{ modelValue: boolean; record?: DriverAudioRecordVO }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})
const audioRef = ref<HTMLAudioElement>()
const playing = ref(false)
const audioLoading = ref(false)
const audioUrl = ref('')
const audioError = ref('')
const message = useMessage()

interface CachedAudio {
  wavBlob: Blob
  wavUrl: string
}
const audioCache = new Map<string, CachedAudio>()

// CDCU 车端录音 PCM 参数，与 fe-road-testing 驾驶员录音保持一致。
const PCM_SAMPLE_RATE = 8000
const PCM_CHANNELS = 1
const PCM_BITS_PER_SAMPLE = 16

const writeAscii = (view: DataView, offset: number, value: string) => {
  for (let index = 0; index < value.length; index++) {
    view.setUint8(offset + index, value.charCodeAt(index))
  }
}

/** 为裸 PCM 数据补充 WAV 容器头，交由浏览器原生 audio 播放。 */
const pcmToWavBlob = (pcm: ArrayBuffer) => {
  const blockAlign = PCM_CHANNELS * (PCM_BITS_PER_SAMPLE / 8)
  const byteRate = PCM_SAMPLE_RATE * blockAlign
  const wav = new ArrayBuffer(44 + pcm.byteLength)
  const view = new DataView(wav)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + pcm.byteLength, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, PCM_CHANNELS, true)
  view.setUint32(24, PCM_SAMPLE_RATE, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, PCM_BITS_PER_SAMPLE, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, pcm.byteLength, true)
  new Uint8Array(wav, 44).set(new Uint8Array(pcm))
  return new Blob([wav], { type: 'audio/wav' })
}

const loadAudio = async () => {
  const record = props.record
  const downloadUrl = record?.downloadUrl
  resetPlayer()
  audioUrl.value = ''
  audioError.value = ''
  if (!record || !downloadUrl) return
  const cached = audioCache.get(downloadUrl)
  if (cached) {
    audioUrl.value = cached.wavUrl
    return
  }
  audioLoading.value = true
  try {
    const response = await fetch(downloadUrl, { mode: 'cors' })
    if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`)
    const rawBlob = await response.blob()
    const pcm = await rawBlob.arrayBuffer()
    const wavBlob = pcmToWavBlob(pcm)
    const wavUrl = URL.createObjectURL(wavBlob)
    audioCache.set(downloadUrl, { wavBlob, wavUrl })
    audioUrl.value = wavUrl
  } catch (error) {
    audioError.value = error instanceof Error ? error.message : '语音文件加载失败'
  } finally {
    audioLoading.value = false
  }
}

const formatVehicleRole = (role?: number) => {
  if (role == null) return '-'
  return ({ 0: '未知', 1: '领航车', 2: '跟随车' } as Record<number, string>)[role] || String(role)
}
const seek = (seconds: number) => {
  const audio = audioRef.value
  if (!audio) return
  const duration = Number.isFinite(audio.duration) ? audio.duration : Infinity
  audio.currentTime = Math.max(0, Math.min(duration, audio.currentTime + seconds))
}
const togglePlay = async () => {
  const audio = audioRef.value
  if (!audio) return
  if (audio.paused) await audio.play()
  else audio.pause()
  playing.value = !audio.paused
}
const downloadAudio = async () => {
  const record = props.record
  if (!record?.downloadUrl) return
  if (!audioCache.has(record.downloadUrl)) await loadAudio()
  const cached = audioCache.get(record.downloadUrl)
  if (!cached) {
    message.error('语音文件下载失败')
    return
  }
  const wavDownloadUrl = URL.createObjectURL(cached.wavBlob)
  const link = document.createElement('a')
  link.href = wavDownloadUrl
  link.download = (record.fileName || 'audio.pcm').replace(/\.pcm$/i, '.wav')
  link.click()
  URL.revokeObjectURL(wavDownloadUrl)
}
const resetPlayer = () => {
  audioRef.value?.pause()
  playing.value = false
}

watch(
  () => [props.modelValue, props.record?.downloadUrl] as const,
  ([isVisible]) => {
    if (isVisible) loadAudio()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  audioCache.forEach((item) => URL.revokeObjectURL(item.wavUrl))
  audioCache.clear()
})
</script>

<style scoped>
.audio-meta {
  margin-bottom: var(--app-space-24);
}

.audio-player,
.audio-actions {
  display: flex;
  align-items: center;
}

.audio-player {
  min-height: 110px;
  flex-direction: column;
  gap: var(--app-space-20);
}

.audio-player audio {
  width: 100%;
}

.audio-actions {
  justify-content: center;
  gap: var(--app-space-8);
}
</style>
