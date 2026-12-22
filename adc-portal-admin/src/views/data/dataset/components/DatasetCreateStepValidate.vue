<template>
  <!-- Step 3：Clip 确认与校验（结构与设计稿 1483-1495 行一致） -->
  <div>
    <!-- 入集校验规则 -->
    <div class="ds-alert info" style="margin-bottom: var(--app-space-12)">
      <span class="ds-alert-icon">
        <Icon icon="ep:info-filled" />
      </span>
      <div class="ds-alert-content">
        入集校验规则：Clip 须满足 process_status=STANDARDIZED 且 lifecycle_status=ACTIVE；同一版本内
        Clip 去重。
      </div>
    </div>

    <!-- KPI 3 卡：待入集 / 校验通过 / 跳过 -->
    <div class="ds-kpi-grid-3">
      <div class="ds-kpi-card">
        <div class="ds-kpi-label">待入集 Clip</div>
        <!-- 加载中 / 错误都显示 —；成功显示 API 返回的 total -->
        <div class="ds-kpi-value">{{
          overview ? overview.total : overviewLoading || overviewError ? '—' : 0
        }}</div>
      </div>
      <div class="ds-kpi-card">
        <div class="ds-kpi-label">校验通过</div>
        <div class="ds-kpi-value" style="color: var(--app-color-success)">
          {{ overview ? overview.passCount : overviewLoading || overviewError ? '—' : 0 }}
        </div>
      </div>
      <div class="ds-kpi-card">
        <div class="ds-kpi-label">跳过（状态不满足）</div>
        <div class="ds-kpi-value" style="color: var(--app-color-warning)">
          {{ overview ? overview.failedCount : overviewLoading || overviewError ? '—' : 0 }}
        </div>
      </div>
    </div>

    <!-- 校验结果表（6 列：编号 / 生命周期 / 质量状态 / 真值标注 / 标注项目 / 校验结果） -->
    <!-- ds-tbl-scroll 提供最大高度 + 内部滚动条，避免 50/页时撑长页面挡住 footer 操作按钮 -->
    <div class="ds-tbl-scroll" v-loading="pageLoading">
      <table class="ds-tbl">
        <thead>
          <tr>
            <th style="width: 200px">Clip 编号</th>
            <th>生命周期</th>
            <th>质量状态</th>
            <th>真值标注</th>
            <th style="width: 440px">标注项目</th>
            <th>校验结果</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in pageClips" :key="row.clipId">
            <td>
              <code class="ds-code ds-clipno-code" :title="row.clipNo || ''">{{
                row.clipNo || '-'
              }}</code>
            </td>
            <td>
              <span class="ds-pill" :class="lifecyclePillClass(row.lifecycleStatus)">
                {{ row.lifecycleStatus || 'UNKNOWN' }}
              </span>
            </td>
            <td>
              <span class="ds-pill" :class="qualityPillClass(row.qualityStatus)">
                {{ row.qualityStatus || 'UNKNOWN' }}
              </span>
            </td>
            <!-- 第 4 列：真值标注（API 暂未提供） -->
            <td>-</td>
            <!-- 第 5 列：标注项目（根据 labelStatus 解析，参考详情页版本 tab） -->
            <td>
              <template v-if="getLabelProjectItems(row).length">
                <div
                  v-for="item in getLabelProjectItems(row)"
                  :key="item.key"
                  class="ds-proj-uri-row"
                >
                  <span class="ds-tag-chip" :class="item.gtPath ? '' : 'yellow'">{{
                    item.key
                  }}</span>
                  <span v-if="item.deliveryDate" class="ds-label-project-date">{{
                    item.deliveryDate
                  }}</span>
                  <a
                    v-if="item.gtPath"
                    class="ds-clip-path-link ds-label-project-path"
                    :title="item.gtPath"
                    @click="handleCopy(item.gtPath)"
                  >{{ item.gtPath }}</a
                  >
                  <span
                    v-else-if="item.status === 1 || item.status === 2"
                    class="ds-label-project-labeling"
                  >标注中</span
                  >
                  <span v-else class="ds-tag-chip gray">未经标注</span>
                </div>
              </template>
              <span v-else class="ds-tag-chip gray">未经标注</span>
            </td>
            <td>
              <!-- 校验结果：valid=true → 可入集(绿)；false → 跳过（状态不满足）(橙)，hover 看 remark -->
              <el-tooltip
                v-if="!row.valid && row.remark"
                :content="row.remark"
                placement="top"
                :show-after="200"
              >
                <span class="ds-status-dot orange">跳过（状态不满足）</span>
              </el-tooltip>
              <span v-else-if="row.valid" class="ds-status-dot green">可入集</span>
              <span v-else class="ds-status-dot orange">跳过（状态不满足）</span>
            </td>
          </tr>
          <tr v-if="!pageClips.length && !pageLoading">
            <td
              colspan="6"
              style="
                text-align: center;
                color: var(--app-color-text-tertiary);
                padding: var(--app-space-32);
              "
            >
              暂无数据
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 分页 -->
    <Pagination
      v-model:page="localPageNo"
      v-model:limit="localPageSize"
      :total="pageTotal"
      :page-sizes="[10, 20, 50]"
      @pagination="onPagination"
    />

    <!-- 警告：v1 状态说明 -->
    <div class="ds-alert warn" style="margin-top: var(--app-space-12)">
      <span class="ds-alert-icon">
        <Icon icon="ep:warning-filled" />
      </span>
      <div class="ds-alert-content">
        创建后将生成 v1（BUILDING），不再增加数据时可以修改为 RELEASED 状态。
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useMessage } from '@/hooks/web/useMessage'
import type { ClipLifecycleStatus, ClipQualityStatus } from '@/api/data/slice'
import type { DatasetOverviewRespVO, PreviewClipVO } from '@/api/data/dataset'

const message = useMessage()

const props = defineProps<{
  /** Step 3 KPI 概览：成功时携带 total/passCount/failedCount */
  overview: DatasetOverviewRespVO | null
  /** 加载中/失败时显示 — */
  overviewLoading: boolean
  overviewError: boolean
  /** Step 3 Clip 分页列表：当前页数据 */
  pageClips: PreviewClipVO[]
  pageNo: number
  pageSize: number
  pageTotal: number
  pageLoading: boolean
}>()

const emit = defineEmits<{
  /** 切页（pageNo 变化） */
  'page-no-change': [page: number]
  /** 切页大小（pageSize 变化） */
  'page-size-change': [size: number]
}>()

// 公共 Pagination 使用 v-model 维护页码，这里用本地 ref 承接并同步父级 props
const localPageNo = ref(props.pageNo)
const localPageSize = ref(props.pageSize)
watch(
  () => props.pageNo,
  (value) => {
    localPageNo.value = value
  }
)
watch(
  () => props.pageSize,
  (value) => {
    localPageSize.value = value
  }
)

// 公共 Pagination 只回传一次 { page, limit }，这里换算成父级的两个事件，避免重复请求
const onPagination = ({ page, limit }: { page: number; limit: number }) => {
  if (limit !== props.pageSize) {
    // 切每页条数时父级会回到第 1 页
    emit('page-size-change', limit)
    return
  }
  if (page !== props.pageNo) emit('page-no-change', page)
}

/** 生命周期 tag：ACTIVE = 绿，其他 = 灰 */
const lifecyclePillClass = (s: ClipLifecycleStatus | string | undefined) => {
  return s === 'ACTIVE' ? 'green' : ''
}

/** 质量状态 tag：PASS=绿 / WARNING=橙 / FAIL=红 / UNKNOWN=灰 */
const qualityPillClass = (s: ClipQualityStatus | string | undefined) => {
  switch (s) {
    case 'PASS':
      return 'green'
    case 'WARNING':
      return 'orange'
    case 'FAIL':
      return 'red'
    default:
      return ''
  }
}

/** 将 labelStatus 对象转为 [{ key, status, gtPath, deliveryDate }] 列表 */
const getLabelProjectItems = (row: PreviewClipVO) => {
  const ls = row.labelStatus
  if (!ls || typeof ls !== 'object') return []
  return Object.entries(ls).map(([key, value]) => ({
    key,
    status: value?.status,
    gtPath: value?.gtPath,
    deliveryDate: value?.deliveryDate
  }))
}

const handleCopy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}
</script>

<style scoped>
/* Clip 编号等宽字体 */
.ds-code {
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  background: var(--app-color-bg-layout);
  padding: var(--app-border-width) var(--app-space-6);
  border-radius: var(--app-radius);
  color: var(--app-color-text);
}

/* Clip 编号列：固定宽度 + 超长省略（配合表头 width:200px） */
.ds-clipno-code {
  display: block;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
