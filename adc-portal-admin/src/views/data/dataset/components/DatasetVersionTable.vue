<!--
  数据集版本列表（设计稿 dataset_v1.html 1289-1296 行）
  5 列：版本 / 状态 / Clip数 / 变更说明 / 冻结时间
  纯展示，点击事件透传给父组件
-->
<script setup lang="ts">
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'
import { formatCount, formatDateTime } from '../formatters'
import { VERSION_STATUS_DOT_CLASS, VERSION_STATUS_TEXT } from '../constants'

const props = defineProps<{
  versions: DatasetVersionRespVO[]
  loading?: boolean
  /** 最新版本 id（用于「latest」标签标记） */
  latestVersionId?: number
  /** 仿真用途才展示使用类型列 */
  showUseType?: boolean
  /** 送标用途才展示「新建送标任务」操作列 */
  showCreateTask?: boolean
  /** 仿真用途才展示「创建仿真任务」操作列 */
  showSimulationTask?: boolean
}>()

const emit = defineEmits<{
  'select-version': [versionId: number]
  /** 点击状态列 ✎ 按钮 → 请求打开「变更版本状态」弹框 */
  'change-status': [version: DatasetVersionRespVO]
  /** 点击变更说明列 ✎ 按钮 → 请求打开「编辑变更说明」弹框 */
  'edit-description': [version: DatasetVersionRespVO]
  /** 新建送标任务（仅已发布版本） */
  'create-task': [version: DatasetVersionRespVO]
  /** 创建仿真任务（仅已发布版本） */
  'create-simulation-task': [version: DatasetVersionRespVO]
}>()

/** 状态 → 颜色 dot class */
const statusDotClass = (status?: string) => VERSION_STATUS_DOT_CLASS[status || ''] || 'gray'
const statusLabel = (status?: string) =>
  getDictLabel(DICT_TYPE.DATASET_VERSION_STATUS, status) ||
  VERSION_STATUS_TEXT[status || ''] ||
  status ||
  '-'

const isLatest = (row: DatasetVersionRespVO) =>
  props.latestVersionId != null && row.id === props.latestVersionId

/** 非 DEPRECATED 状态才可流转，展示编辑按钮 */
const canChangeStatus = (row: DatasetVersionRespVO) => row.status !== 'DEPRECATED'

/** 行点击 → 选中版本 */
const onRowClick = (row: DatasetVersionRespVO) => {
  emit('select-version', row.id)
}

/** ✎ 按钮点击（stopPropagation 已在模板处理，这里只透传版本） */
const onEditStatus = (row: DatasetVersionRespVO) => {
  emit('change-status', row)
}

/** 变更说明 ✎ 按钮点击 → 打开编辑弹框 */
const onEditDescription = (row: DatasetVersionRespVO) => {
  emit('edit-description', row)
}
</script>

<template>
  <div v-loading="props.loading" class="ds-version">
    <div class="ds-version-scroll">
      <table v-if="props.versions.length" class="ds-tbl">
        <thead>
          <tr>
            <th>版本</th>
            <th>状态</th>
            <th v-if="showUseType">使用类型</th>
            <th style="text-align: right">Clip数</th>
            <th>变更说明</th>
            <th>发布时间</th>
            <th v-if="showCreateTask || showSimulationTask">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in props.versions"
            :key="row.id"
            @click="onRowClick(row)"
          >
            <td>
              <strong>{{ row.versionNo || '-' }}</strong>
              <span v-if="isLatest(row)" class="ds-tag blue ds-version-latest">latest</span>
            </td>
            <td>
              <span :class="['ds-status-dot', statusDotClass(row.status)]">
                <span>{{ statusLabel(row.status) }}</span>
              </span>
              <button
                v-if="canChangeStatus(row)"
                type="button"
                class="ds-version-edit"
                title="变更状态"
                @click.stop="onEditStatus(row)"
              >
                ✎
              </button>
            </td>
            <td v-if="showUseType">
              {{ getDictLabel(DICT_TYPE.DATASET_VERSION_USAGE_TYPE, row.useType) || row.useType || '-' }}
            </td>
            <td class="num">{{ formatCount(row.itemCount) }}</td>
            <td>
              <span class="ds-version-desc">
                <span class="ds-version-desc__text">{{ row.description || row.changeSummary || '-' }}</span>
                <button
                  type="button"
                  class="ds-version-edit"
                  title="编辑变更说明"
                  @click.stop="onEditDescription(row)"
                >
                  ✎
                </button>
              </span>
            </td>
            <td>{{ formatDateTime(row.freezeTime) }}</td>
            <td v-if="showCreateTask || showSimulationTask">
              <template v-if="showCreateTask">
                <el-button
                  v-if="row.status === 'RELEASED'"
                  link
                  type="primary"
                  @click.stop="emit('create-task', row)"
                >新建送标任务</el-button>
                <span v-else>-</span>
              </template>
              <el-tooltip
                v-else
                :disabled="row.status === 'RELEASED'"
                content="仅已发布版本支持创建仿真任务"
                placement="top"
              >
                <span @click.stop>
                  <el-button
                    link
                    type="primary"
                    :disabled="row.status !== 'RELEASED'"
                    @click="emit('create-simulation-task', row)"
                  >创建仿真任务</el-button>
                </span>
              </el-tooltip>
            </td>
          </tr>
        </tbody>
      </table>

      <div v-else class="ds-version-empty">暂无版本</div>
    </div>
  </div>
</template>
