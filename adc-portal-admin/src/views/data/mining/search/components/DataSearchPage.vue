<template>
  <div class="data-search-page">
    <!-- 从需求管理「数据挖掘」跳入时携带的需求上下文（仅提示筛选来源，不做强制过滤） -->
    <el-alert
      v-if="requirementContext && requirementContextVisible"
      type="info"
      closable
      show-icon
      class="requirement-context-alert"
      @close="requirementContextVisible = false"
    >
      <template #title>
        来自需求：{{ requirementContext.name }}（ID: {{ requirementContext.id }}）
      </template>
    </el-alert>

    <ContentWrap class="filter-card">
      <div class="time-filter-row">
        <span class="filter-label">采集时间</span>
        <el-button-group>
          <el-button
            v-for="preset in datePresets"
            :key="preset.value"
            :type="datePreset === preset.value ? 'primary' : 'default'"
            @click="setDatePreset(preset.value)"
          >{{ preset.label }}</el-button
          >
        </el-button-group>
        <el-date-picker
          v-model="dateRange"
          type="datetimerange"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          :default-time="defaultTimes"
          class="date-range-picker"
          @change="datePreset = 'custom'"
        />
      </div>

      <div class="metadata-filter-grid">
        <div class="filter-item">
          <span class="filter-label">Clip 编码</span>
          <el-input
            :model-value="clipNoInput"
            :class="{ 'pc-applied': clipNoApplied }"
            clearable
            placeholder="请输入 Clip 编码"
            @update:model-value="onClipNoInput"
            @keyup.enter="handleQuery"
          >
            <template #suffix>
              <el-button
                link
                type="primary"
                class="pc-batch-btn"
                :class="{ 'is-applied': clipNoApplied }"
                @click="openClipNoBatch"
              >
                {{ clipNoApplied ? clipNos.length + ' 个' : '批量' }}
              </el-button>
            </template>
          </el-input>
        </div>
        <div class="filter-item">
          <span class="filter-label">车辆 ID</span>
          <el-input
            v-model="filters.vehicleIds"
            clearable
            placeholder="请输入车辆 ID，多个用逗号分隔"
            @keyup.enter="handleQuery"
          />
        </div>
        <div class="filter-item">
          <span class="filter-label">PingCode 编号</span>
          <el-input
            :model-value="pingcodeInput"
            :class="{ 'pc-applied': pingcodeApplied }"
            clearable
            placeholder="请输入 PingCode 编号"
            @update:model-value="onPingcodeInput"
            @keyup.enter="handleQuery"
          >
            <template #suffix>
              <el-button
                link
                type="primary"
                class="pc-batch-btn"
                :class="{ 'is-applied': pingcodeApplied }"
                @click="openPingcodeBatch"
              >
                {{ pingcodeApplied ? pingcodes.length + ' 个' : '批量' }}
              </el-button>
            </template>
          </el-input>
        </div>
        <div class="filter-item">
          <span class="filter-label">业务来源</span>
          <el-select
            v-model="filters.sourceTypes"
            multiple
            collapse-tags
            collapse-tags-tooltip
            clearable
            placeholder="请选择业务来源"
          >
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_SOURCE_TYPE)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">业务来源 ID</span>
          <el-input
            :model-value="sourceRefIdInput"
            :class="{ 'pc-applied': sourceRefIdApplied }"
            clearable
            placeholder="多个用逗号分隔"
            @update:model-value="onSourceRefIdInput"
            @keyup.enter="handleQuery"
          >
            <template #suffix>
              <el-button
                link
                type="primary"
                class="pc-batch-btn"
                :class="{ 'is-applied': sourceRefIdApplied }"
                @click="openSourceRefIdBatch"
              >
                {{ sourceRefIdApplied ? sourceRefIdList.length + ' 个' : '批量' }}
              </el-button>
            </template>
          </el-input>
        </div>
        <div class="filter-item">
          <span class="filter-label">数据来源</span>
          <el-select v-model="filters.cutSourceType" clearable placeholder="请选择数据来源类型">
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_CUT_SOURCE_TYPE)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">数据来源 ID</span>
          <el-input
            :model-value="cutSourceIdInput"
            :class="{ 'pc-applied': cutSourceIdApplied }"
            clearable
            placeholder="多个用逗号分隔"
            @update:model-value="onCutSourceIdInput"
            @keyup.enter="handleQuery"
          >
            <template #suffix>
              <el-button
                link
                type="primary"
                class="pc-batch-btn"
                :class="{ 'is-applied': cutSourceIdApplied }"
                @click="openCutSourceIdBatch"
              >
                {{ cutSourceIdApplied ? cutSourceIdList.length + ' 个' : '批量' }}
              </el-button>
            </template>
          </el-input>
        </div>
        <div class="filter-item">
          <span class="filter-label">处理状态</span>
          <el-select v-model="filters.processStatus" placeholder="请选择处理状态">
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_PROCESS_STATUS)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
              :disabled="item.value !== 'STANDARDIZED'"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">生命周期</span>
          <el-select v-model="filters.lifecycleStatus" clearable placeholder="请选择生命周期">
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.CLIP_LIFECYCLE_STATUS)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">标注项目</span>
          <el-select
            v-model="filters.taskType"
            multiple
            filterable
            collapse-tags
            clearable
            placeholder="请选择标注项目"
          >
            <!-- 固定首项：未标注（约定值 no_label，不来自项目接口） -->
            <el-option :label="NO_LABEL_PROJECT_NAME" :value="NO_LABEL_PROJECT_CODE" />
            <el-option
              v-for="p in annotationProjectOptions"
              :key="p.code"
              :label="`${p.name}（${p.code}）`"
              :value="p.code"
            />
          </el-select>
        </div>
        <div class="filter-item">
          <span class="filter-label">标签来源</span>
          <el-select
            v-model="filters.resultSources"
            multiple
            filterable
            collapse-tags
            clearable
            placeholder="请选择标签来源"
          >
            <el-option
              v-for="item in getStrDictOptions(DICT_TYPE.TAG_SOURCE_TYPE)"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </div>
        <!-- 产物类型：暂隐藏 -->
        <div v-if="false" class="filter-item">
          <span class="filter-label">产物类型</span>
          <el-select
            v-model="filters.artifactTypes"
            multiple
            filterable
            allow-create
            default-first-option
            collapse-tags
            clearable
            placeholder="输入并选择产物类型"
          />
        </div>
        <!-- 后续后端上线后启用 -->
        <div v-if="false" class="filter-item">
          <span class="filter-label">标注状态</span>
          <el-select v-model="filters.labelingStatus" clearable placeholder="全部">
            <el-option label="已标注" :value="true" />
            <el-option label="未标注" :value="false" />
          </el-select>
        </div>
        <!-- 后续后端上线后启用 -->
        <div v-if="false" class="filter-item">
          <span class="filter-label">数据集状态</span>
          <el-select v-model="filters.datasetStatus" clearable placeholder="全部">
            <el-option label="已进入数据集" :value="true" />
            <el-option label="未进入数据集" :value="false" />
          </el-select>
        </div>
      </div>

      <div class="smart-search-area">
        <div class="smart-tabs">
          <button class="smart-tab is-active" type="button" @click="tagFilterVisible = true">
            <Icon icon="ep:collection-tag" />标签查询
            <span v-if="tagConditionCount" class="tab-badge">{{ tagConditionCount }}</span>
          </button>
          <el-tooltip content="接口暂未提供，后续开放" placement="top">
            <button class="smart-tab is-disabled" type="button">
              <Icon icon="ep:magic-stick" />AI 语义查询 <small>即将上线</small>
            </button>
          </el-tooltip>
        </div>
        <div class="smart-search-bar" @click="tagFilterVisible = true">
          <button class="add-tag-button" type="button" title="添加标签条件">
            <Icon icon="ep:plus" />
          </button>
          <div v-if="tagChips.length" class="tag-chip-list">
            <template v-for="chip in tagChips" :key="chip.id">
              <span v-if="chip.kind === 'parenthesis'" class="tag-group-parenthesis">{{
                chip.label
              }}</span>
              <el-tag
                class="portal-status-chip"
                v-else
                :closable="chip.kind === 'condition'"
                :type="chip.kind === 'relation' ? 'warning' : 'primary'"
                effect="light"
                @close.stop="chip.kind === 'condition' && removeChip(chip.id)"
              >
                <template v-if="chip.kind === 'condition'">
                  <span class="tag-chip-field">{{ chip.fieldLabel }}</span>
                  <span>{{ chip.expressionLabel }}</span>
                </template>
                <template v-else>{{ chip.label }}</template>
              </el-tag>
            </template>
          </div>
          <span v-else class="smart-placeholder">点击添加标签筛选条件</span>
        </div>
      </div>

      <CommonQueryFavorites
        ref="commonQueryRef"
        :snapshot="quickConditionSnapshot"
        :snapshot-chips="conditionSnapshotChips"
        @apply="applyQuickCondition"
      />

      <div class="filter-actions">
        <el-button type="primary" :loading="loading" @click="handleQuery">查询</el-button>
        <el-button @click="resetQuery">重置</el-button>
        <el-button type="primary" plain @click="openSaveMiningTask"><Icon icon="ep:document-add" />存为挖掘任务</el-button>
      </div>
    </ContentWrap>

    <el-alert
      v-if="queryMessages.length"
      :type="hasQueryErrors ? 'error' : 'warning'"
      :closable="false"
      show-icon
      class="query-alert"
    >
      <template #title>{{ queryMessages.join('；') }}</template>
    </el-alert>

    <DataTablePage class="clip-list-panel" auto-height>
        <template #toolbar><div class="panel-header">
                             <div>
                               <div class="panel-title"
                                 >Clip 列表<span class="panel-title-total">{{
                                   statisticsLoading ? '统计中…' : '共 '
                                 }}<strong
                                     v-if="!statisticsLoading"
                                     class="panel-title-total-num"
                                     >{{ formatNumber(total) }}</strong
                                   >{{ statisticsLoading ? '' : ' 条' }}</span></div>
                               <div class="panel-subtitle">
                                 <span v-if="queryId">查询 ID：{{ queryId }}</span>
                               </div>
                             </div>
                             <div class="panel-header-actions">
                               <el-button size="small" plain @click="openOfflineImport">
                                 <Icon icon="ep:upload-filled" class="mr-4px" />长兴数据登记
                               </el-button>
                               <el-button size="small" plain @click="openClipEvalConfigImport">
                                 <Icon icon="ep:upload" class="mr-4px" />导入评价配置
                               </el-button>
                               <el-dropdown trigger="click" @command="handleExportCommand">
                                 <el-button size="small" plain :disabled="exportRunning || searchJsonExporting"
                                 ><Icon icon="ep:download" class="mr-4px" />导出</el-button
                                 >
                                 <template #dropdown>
                                   <el-dropdown-menu>
                                     <el-dropdown-item command="list">导出 Clip 列表</el-dropdown-item>
                                     <el-dropdown-item command="tagSummary">导出标签汇总</el-dropdown-item>
                                     <el-dropdown-item command="searchJson" divided>仿真导出</el-dropdown-item>
                                   </el-dropdown-menu>
                                 </template>
                               </el-dropdown>
                               <el-popover
                                 v-if="sourceExecutions.length || tagQuerySql"
                                 placement="bottom-end"
                                 width="340"
                                 trigger="click"
                               >
                                 <template #reference>
                                   <el-button size="small" plain
                                   ><Icon icon="ep:operation" class="mr-4px" />查询执行信息</el-button
                                   >
                                 </template>
                                 <div v-for="item in sourceExecutions" :key="item.sourceName" class="execution-item">
                                   <div
                                   ><strong>{{ item.sourceName || '未知数据源' }}</strong
                                   ><span>{{ item.hitCount || 0 }} 条</span></div
                                   >
                                   <div
                                   >{{ item.costMs || 0 }} ms<span v-if="item.isTimeout" class="timeout-text">
                                     · 超时</span
                                   ></div
                                   >
                                   <div v-if="item.errorMsg" class="error-text">{{ item.errorMsg }}</div>
                                 </div>
                                 <div v-if="tagQuerySql" class="execution-item">
                                   <div><strong>标签检索sql</strong></div>
                                   <pre class="execution-sql">{{ tagQuerySql }}</pre>
                                 </div>
                               </el-popover>
                             </div>
                           </div>
          <div class="pick-bar">
            <span>
              <template v-if="selectedClips.length">
                已圈选 <strong>{{ selectedClips.length }}</strong> 个 Clip，可新建数据集
              </template>
              <template v-else>圈选 Clip 后，可新建数据集</template>
            </span>
            <div class="pick-actions">
              <el-button
                size="small"
                :type="selectAllStatus === 'done' ? 'success' : 'default'"
                :disabled="selectAllDisabled"
                :loading="selectAllStatus === 'loading'"
                @click="handleSelectAllClips"
              >
                <Icon v-if="selectAllStatus === 'done'" icon="ep:check" class="mr-4px" />
                {{ selectAllStatus === 'done' ? '已全选' : '全选' }}
              </el-button>
              <el-button size="small" :disabled="!selectedClips.length" @click="clearSelectedClips">
                清空
              </el-button>
              <el-button size="small" :disabled="!selectedClips.length" @click="openJoinDataset">加入数据集</el-button>
              <el-button
                type="primary"
                size="small"
                :disabled="!selectedClips.length"
                @click="createDatasetFromSelection"
              >新建数据集</el-button>
            </div>
          </div></template>
        <template #default><el-table
          ref="clipTableRef"
          v-loading="loading"
          :data="list"
          border
          :row-key="clipSelectionKey"
          class="clip-table"
          @selection-change="handleSelectionChange"
          @sort-change="handleSortChange"
        >
          <el-table-column type="selection" width="48" reserve-selection />
          <el-table-column
            label="Clip 编号"
            prop="clipNo"
            min-width="180"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <span>{{ row.clipNo || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="车辆 ID" prop="vehicleId" min-width="145" show-overflow-tooltip />
          <el-table-column label="业务来源" prop="sourceType" width="120" align="center">
            <template #default="{ row }"
            ><el-tag class="portal-status-chip" size="small" effect="light">{{
              sourceTypeLabel(row.sourceType)
            }}</el-tag></template
            >
          </el-table-column>
          <el-table-column
            label="业务来源 ID"
            min-width="145"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <a
                v-if="isPingcode(row.sourceType) && row.pingCodeUrl"
                class="clip-path-link"
                :href="row.pingCodeUrl"
                target="_blank"
                rel="noopener noreferrer"
              >{{ row.sourceRefId || '-' }}</a>
              <span v-else>{{ row.sourceRefId || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="数据来源" prop="cutSourceType" width="120" align="center">
            <template #default="{ row }">
              {{ getDictLabel(DICT_TYPE.CLIP_CUT_SOURCE_TYPE, row.cutSourceType) || row.cutSourceType || '-' }}
            </template>
          </el-table-column>
          <el-table-column
            label="数据来源 ID"
            prop="cutSourceId"
            min-width="145"
            show-overflow-tooltip
          />
          <el-table-column
            label="时长"
            prop="durationSec"
            width="100"
            align="center"
            sortable="custom"
          >
            <template #default="{ row }">{{ formatDuration(row.durationSec) }}</template>
          </el-table-column>
          <el-table-column label="处理状态" prop="processStatus" width="120" align="center">
            <template #default="{ row }">
              <el-tag class="portal-status-chip" :type="processStatusType(row.processStatus)" size="small">{{
                processStatusLabel(row.processStatus)
              }}</el-tag>
            </template>
          </el-table-column>
          <!-- <el-table-column label="Clip 预热状态" prop="preheatStatus" width="130" align="center">
            <template #default="{ row }">
              <el-tag
                v-if="row.preheatStatus"
                class="portal-status-chip"
                :type="getDictTagType(DICT_TYPE.CLIP_PREHEAT_STATUS, row.preheatStatus)"
                size="small"
                effect="light"
              >{{ getDictLabel(DICT_TYPE.CLIP_PREHEAT_STATUS, row.preheatStatus) || row.preheatStatus }}</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="GT 预热状态" prop="gtPreheatStatus" min-width="260" align="left">
            <template #default="{ row }">
              <template v-if="row.gtPreheatStatus && Object.keys(row.gtPreheatStatus).length">
                <div v-for="(item, project) in row.gtPreheatStatus" :key="project">
                  <el-tag class="portal-status-chip" size="small" effect="light">{{ project }}</el-tag>
                  <el-tag
                    v-if="item.status"
                    class="portal-status-chip"
                    :type="getDictTagType(DICT_TYPE.CLIP_PREHEAT_STATUS, item.status)"
                    size="small"
                    effect="light"
                  >{{ getDictLabel(DICT_TYPE.CLIP_PREHEAT_STATUS, item.status) || item.status }}</el-tag>
                  <span v-else>-</span>
                  <PreheatErrorIcon v-if="item.error" :error="item.error" />
                </div>
              </template>
              <span v-else>-</span>
            </template>
          </el-table-column> -->
          <el-table-column label="质量状态" prop="qualityStatus" width="110" align="center">
            <template #default="{ row }">
              <el-tag class="portal-status-chip" :type="qualityStatusType(row.qualityStatus)" size="small">{{
                qualityStatusLabel(row.qualityStatus)
              }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="标签" min-width="180" align="center">
            <template #default="{ row }">
              <div v-if="getTagDisplayItems(row).length" class="tag-cell" @click="openTagDetail(row)">
                <el-tag
                  class="portal-status-chip"
                  v-for="(tag, tagIndex) in getTagDisplayItems(row).slice(0, 2)"
                  :key="`${tag}-${tagIndex}`"
                  size="small"
                  effect="light"
                >{{ tag }}</el-tag>
                <span v-if="getTagDisplayItems(row).length > 2" class="tag-more">
                  <Icon icon="ep:collection-tag" />
                  +{{ getTagDisplayItems(row).length - 2 }}
                </span>
                <!-- 鼠标悬浮展示全部标签数据，暂时下线，需要时放开
                <el-tooltip
                  :content="getTagDisplayItems(row).slice(2).join('、')"
                  :disabled="getTagDisplayItems(row).length <= 2"
                  placement="top"
                >
                  <span v-if="getTagDisplayItems(row).length > 2" class="tag-more">
                    <Icon icon="ep:collection-tag" />
                    +{{ getTagDisplayItems(row).length - 2 }}
                  </span>
                </el-tooltip>
                -->
              </div>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <!-- 命中帧入口：仅当前查询可计算标签条件命中首尾帧时展示，直接打开弹窗的命中帧 tab -->
          <el-table-column v-if="tagFrameRangeAvailable" label="命中帧" width="100" align="center">
            <template #default="{ row }">
              <el-button
                v-if="row.clipNo"
                link
                type="primary"
                size="small"
                @click="openTagDetail(row, 'hit-frame')"
              >查看</el-button>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="标注项目" min-width="340" align="left">
            <template #default="{ row }">
              <div v-if="getLabelProjectItems(row).length" class="label-project-cell">
                <div v-for="item in getLabelProjectItems(row)" :key="item.key" class="label-project-row">
                  <el-tag class="portal-status-chip" size="small" effect="light" :type="item.gtPath ? 'primary' : 'warning'">{{ item.key }}</el-tag>
                  <span v-if="item.deliveryDate" class="label-project-date">{{ item.deliveryDate }}</span>
                  <a
                    v-if="item.gtPath"
                    class="clip-path-link label-project-path"
                    :title="item.gtPath"
                    @click="handleCopy(item.gtPath)"
                  >{{ item.gtPath }}</a>
                  <span
                    v-else-if="getDictLabel(DICT_TYPE.CLIP_LABEL_STATUS, String(item.status))"
                    class="label-project-labeling"
                  >{{ getDictLabel(DICT_TYPE.CLIP_LABEL_STATUS, String(item.status)) }}</span>
                  <el-tag class="portal-status-chip" v-else size="small" type="info">未经标注</el-tag>
                </div>
              </div>
              <el-tag class="portal-status-chip" v-else size="small" type="info">未经标注</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="产物数" width="100" align="center">
            <template #default="{ row }">
              <span>{{ row.artifactCount || row.artifacts?.length ? `${row.artifactCount || row.artifacts?.length}个` : '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="Clip 路径" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">
              <a v-if="row.clipPath" class="clip-path-link" @click="handleCopy(row.clipPath)">{{ row.clipPath }}</a>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column label="生命周期" prop="lifecycleStatus" width="105" align="center">
            <template #default="{ row }">{{ lifecycleLabel(row.lifecycleStatus) }}</template>
          </el-table-column>
          <el-table-column label="开始时间" prop="startTime" width="170" sortable="custom">
            <template #default="{ row }">{{ formatTimestamp(row.startTime) }}</template>
          </el-table-column>
          <el-table-column label="结束时间" prop="endTime" width="170" sortable="custom">
            <template #default="{ row }">{{ formatTimestamp(row.endTime) }}</template>
          </el-table-column>
          <el-table-column label="创建时间" prop="createTime" width="170">
            <template #default="{ row }">{{ formatTimestamp(row.createTime) }}</template>
          </el-table-column>
          <el-table-column label="操作" align="center" width="260" fixed="right">
            <template #default="{ row }">
              <div class="action-cell">
                <el-button link type="primary" size="small" @click="openArtifacts(row)">产物清单</el-button>
                <el-button
                  v-if="row.cutSourceType === 'raw'"
                  link
                  type="primary"
                  size="small"
                  @click="openBagFile(row)"
                >BagFile</el-button>
                <el-button
                  v-if="row.clipPath && row.processStatus === 'STANDARDIZED'"
                  link
                  type="primary"
                  size="small"
                  @click="openClipViewer(row)"
                >ClipView</el-button>
                <el-dropdown trigger="click" @command="handleMoreAction($event, row)">
                  <el-button link type="primary" size="small">
                    更多<Icon icon="ep:arrow-down" />
                  </el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="eval-config">功能级评价配置</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
            </template>
          </el-table-column>
        </el-table></template>
        <template #pagination><div class="clip-pagination">
          <div class="pagination-buttons">
            <el-button
              :disabled="!hasPrev || loading"
              @click="handlePrevPage"
            >上一页</el-button>
            <span class="current-page">第 {{ page.pageNum }} 页</span>
            <el-button
              :disabled="!hasMore || loading"
              @click="handleNextPage"
            >下一页</el-button>
          </div>
          <el-select
            v-model="page.pageSize"
            class="page-size-select"
            @change="handlePageSizeChange"
          >
            <el-option
              v-for="size in [10, 20, 30, 50, 100, 200]"
              :key="size"
              :label="`${size} 条/页`"
              :value="size"
            />
          </el-select>
        </div></template>
      </DataTablePage>

    <TagFilterDialog v-model="tagFilterVisible" :groups="tagGroups" @apply="applyTagGroups" />
    <ClipDetailDialog v-model="detailVisible" :clip-no="currentClipNo" />
    <ClipEvalConfigDialog ref="clipEvalConfigDialogRef" />
    <ClipEvalConfigImportDialog ref="clipEvalConfigImportDialogRef" />
    <AppDialog v-model="saveTaskVisible" title="存为挖掘任务" width="520px" destroy-on-close class="save-task-dialog" :loading="(savingTask)">
      <el-form label-position="top" class="save-task-form">
        <el-form-item label="任务名称" required><el-input v-model="saveTaskForm.name" maxlength="64" placeholder="如：雨天_行人_0821" /></el-form-item>
        <el-form-item label="采集时间模式">
          <el-radio-group v-model="saveTaskForm.timeMode" class="time-mode-group">
            <el-radio value="ABS">绝对时间 <small>固定日期范围</small></el-radio>
            <el-radio value="REL">相对时间 <small>定时滚动查询</small></el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="saveTaskForm.timeMode === 'ABS'" label="采集时间（绝对范围）">
          <el-date-picker
            v-model="saveTaskForm.absDateRange"
            type="daterange"
            range-separator="~"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            :default-time="defaultTimes"
          />
        </el-form-item>
        <el-form-item v-else label="相对窗口 & 定时策略">
          <div class="relative-time-row">
            <el-select v-model="saveTaskForm.relativeDays"><el-option label="近 1 日" :value="1" /><el-option label="近 7 日" :value="7" /><el-option label="近 30 日" :value="30" /><el-option label="近 3 个月" :value="90" /><el-option label="近 6 个月" :value="180" /></el-select>
            <div class="schedule-display">每日 02:00 定时执行</div>
          </div>
          <div class="schedule-hint">每次定时执行时，按执行当日为终点查询近 N 日数据，增量命中自动累计。 <el-tag class="portal-status-chip" size="small" type="warning" effect="light">定时策略接口未提供</el-tag></div>
        </el-form-item>
        <el-form-item label="备注（选填）"><el-input v-model="saveTaskForm.remark" maxlength="500" placeholder="为什么要挖这批数据…" /></el-form-item>
        <el-form-item label="条件快照（当前检索条件）" class="condition-snapshot-item">
          <div class="save-condition-snapshot">
            <el-tag class="portal-status-chip" v-for="(condition, index) in conditionSnapshotChips" :key="`${condition}-${index}`" size="small" type="info" effect="light">{{ condition }}</el-tag>
            <span v-if="!conditionSnapshotChips.length" class="empty-snapshot">（无筛选条件，将命中全量数据）</span>
          </div>
        </el-form-item>
      </el-form>
      <template #footer><el-button :disabled="(savingTask)" @click="saveTaskVisible = false">取消</el-button><el-button :disabled="(savingTask)" type="primary" :loading="savingTask" @click="saveMiningTask">创建任务</el-button></template>
    </AppDialog>
    <AppDialog v-model="pcBatchVisible" title="批量查询 PingCode 编号" width="560px" destroy-on-close class="pc-batch-dialog">
      <div class="pc-batch-hint">粘贴多个 PingCode 编号，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
      <el-input
        v-model="pcBatchText"
        type="textarea"
        :rows="8"
        placeholder="PC-1024&#10;PC-1028&#10;PC-1032"
      />
      <div class="pc-batch-stat">{{ pcBatchStat }}</div>
      <template #footer>
        <div class="pc-batch-footer">
          <el-button @click="pcBatchText = ''">清空</el-button>
          <span class="pc-batch-footer-right">
            <el-button @click="pcBatchVisible = false">取消</el-button>
            <el-button type="primary" @click="confirmPingcodeBatch">确定并查询</el-button>
          </span>
        </div>
      </template>
    </AppDialog>
    <AppDialog v-model="clipBatchVisible" title="批量查询 Clip 编码" width="560px" destroy-on-close class="pc-batch-dialog">
      <div class="pc-batch-hint">粘贴多个 Clip 编码，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
      <el-input
        v-model="clipBatchText"
        type="textarea"
        :rows="8"
        placeholder="clip_E2520_0038_20260812_110002&#10;clip_E2520_0039_20260812_110210"
      />
      <div class="pc-batch-stat">{{ clipBatchStat }}</div>
      <template #footer>
        <div class="pc-batch-footer">
          <el-button @click="clipBatchText = ''">清空</el-button>
          <span class="pc-batch-footer-right">
            <el-button @click="clipBatchVisible = false">取消</el-button>
            <el-button type="primary" @click="confirmClipNoBatch">确定并查询</el-button>
          </span>
        </div>
      </template>
    </AppDialog>
    <AppDialog v-model="sourceRefBatchVisible" title="批量查询业务来源 ID" width="560px" destroy-on-close class="pc-batch-dialog">
      <div class="pc-batch-hint">粘贴多个业务来源 ID，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
      <el-input
        v-model="sourceRefBatchText"
        type="textarea"
        :rows="8"
        placeholder="10086&#10;10087&#10;10088"
      />
      <div class="pc-batch-stat">{{ sourceRefBatchStat }}</div>
      <template #footer>
        <div class="pc-batch-footer">
          <el-button @click="sourceRefBatchText = ''">清空</el-button>
          <span class="pc-batch-footer-right">
            <el-button @click="sourceRefBatchVisible = false">取消</el-button>
            <el-button type="primary" @click="confirmSourceRefIdBatch">确定并查询</el-button>
          </span>
        </div>
      </template>
    </AppDialog>
    <AppDialog v-model="cutSourceBatchVisible" title="批量查询数据来源 ID" width="560px" destroy-on-close class="pc-batch-dialog">
      <div class="pc-batch-hint">粘贴多个数据来源 ID，支持换行 / 逗号 / 空格分隔，自动去重，一次查询全部命中。</div>
      <el-input
        v-model="cutSourceBatchText"
        type="textarea"
        :rows="8"
        placeholder="20001&#10;20002&#10;20003"
      />
      <div class="pc-batch-stat">{{ cutSourceBatchStat }}</div>
      <template #footer>
        <div class="pc-batch-footer">
          <el-button @click="cutSourceBatchText = ''">清空</el-button>
          <span class="pc-batch-footer-right">
            <el-button @click="cutSourceBatchVisible = false">取消</el-button>
            <el-button type="primary" @click="confirmCutSourceIdBatch">确定并查询</el-button>
          </span>
        </div>
      </template>
    </AppDialog>
    <AppDialog
      v-model="joinVisible"
      title="加入数据集"
      width="640px"
      destroy-on-close
      class="join-dataset-dialog"
      :loading="joinSubmitting"
    >
      <div v-loading="joinLoading" class="join-dialog-body">
        <div class="join-mode-label">加入方式</div>
        <div class="join-mode-toggle">
          <button type="button" class="join-mode-btn" :class="{ 'is-active': joinPublish }" @click="joinPublish = true">
            加入即发布
          </button>
          <button type="button" class="join-mode-btn" :class="{ 'is-active': !joinPublish }" @click="joinPublish = false">
            加入草稿
          </button>
        </div>
        <div class="join-mode-tip">{{ joinModeTip }}</div>
        <div
          v-if="joinPublish && selectedJoinCandidate?.usageType === 'SIMULATION'"
          class="join-use-type-row"
        >
          <span class="join-use-type-label">版本使用类型</span>
          <el-radio-group v-model="joinPublishUseType" size="small">
            <el-radio
              v-for="item in getStrDictOptions(DICT_TYPE.DATASET_VERSION_USAGE_TYPE)"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </el-radio>
          </el-radio-group>
          <div v-if="joinPublishUseType === 'SIMULATION'" class="join-use-type-hint">仿真测试可预热数据</div>
        </div>
        <div class="join-candidate-list">
          <div
            v-for="candidate in joinCandidates"
            :key="candidate.id"
            class="join-candidate-item"
            :class="{ 'is-selected': selectedJoinCandidate?.id === candidate.id }"
            @click="selectedJoinCandidate = candidate"
          >
            <div class="join-candidate-main">
              <span class="join-candidate-name">{{ candidate.name }}</span>
              <span class="join-candidate-no">{{ candidate.datasetNo }}</span>
            </div>
            <div class="join-candidate-meta">
              <el-tag class="portal-status-chip" size="small" effect="light">{{ usageTypeLabel(candidate.usageType) }}</el-tag>
              <span class="join-candidate-count">{{ formatNumber(candidate.itemCount || 0) }} 条</span>
              <el-tag class="portal-status-chip" size="small" :type="candidate.buildingExists ? 'success' : 'warning'">
                {{ candidate.buildingExists ? '加入' : '创建' }} {{ candidate.targetVersionNo }}
              </el-tag>
            </div>
          </div>
          <el-empty v-if="!joinLoading && !joinCandidates.length" description="暂无可加入的数据集" :image-size="60" />
        </div>
      </div>
      <template #footer>
        <el-button :disabled="joinSubmitting" @click="joinVisible = false">取消</el-button>
        <el-button
          type="primary"
          :disabled="joinSubmitting || !selectedJoinCandidate"
          :loading="joinSubmitting"
          @click="confirmJoinDataset"
        >确定加入</el-button>
      </template>
    </AppDialog>
    <ClipTagSummaryDialog
      v-model="tagDetailVisible"
      :clip-no="tagDetailRow?.clipNo || ''"
      :clip-path="tagDetailRow?.clipPath || ''"
      :hit-frame-request="tagDetailHitFrameRequest"
      :initial-tab="tagDetailInitialTab"
    />

    <AppDialog
      v-model="exportConfirmVisible"
      title="导出数据"
      width="480px"
      destroy-on-close
      class="export-dialog"
    >
      <div class="export-confirm-body">
        <div class="export-info-row"><span>导出内容</span><strong>{{ exportTypeLabel }}</strong></div>
        <div class="export-info-row"><span>数据范围</span><strong>{{ exportScopeText }}</strong></div>
        <div class="export-info-row"><span>文件格式</span><strong>CSV（UTF-8，含表头）</strong></div>
        <div v-if="!exportStreamSupported" class="export-fallback-tip">
          当前浏览器不支持流式导出，将一次性拉取全部数据后再下载，数据量大时请耐心等待。
        </div>
        <div v-else-if="exportType === 'tagSummary'" class="export-fallback-tip">
          标签汇总需逐个 Clip 获取，耗时与 Clip 数量相关，导出过程中请勿关闭页面。
        </div>
      </div>
      <template #footer>
        <el-button @click="exportConfirmVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmExport">开始导出</el-button>
      </template>
    </AppDialog>
    <AppDialog
      v-model="exportProgressVisible"
      title="正在导出"
      width="480px"
      class="export-dialog"
      :loading="exportRunning"
    >
      <div class="export-progress-body">
        <el-progress :percentage="exportPercentage" :stroke-width="8" />
        <div class="export-progress-text">
          已处理 {{ formatNumber(exportDoneCount) }} / {{ formatNumber(exportTotalCount) }}
          {{ exportType === 'list' ? '条 Clip' : '个 Clip' }}
        </div>
        <div v-if="exportFailedCount" class="export-progress-failed">
          {{ exportFailedCount }} 个 Clip 的标签汇总获取失败，已跳过并继续导出
        </div>
      </div>
      <template #footer>
        <el-button :disabled="!exportRunning" @click="cancelExport">取消导出</el-button>
      </template>
    </AppDialog>
    <AppDialog
      v-model="searchJsonProgressVisible"
      title="正在仿真导出"
      width="480px"
      class="export-dialog"
      :close-on-click-modal="false"
    >
      <div class="export-progress-body">
        <el-progress
          v-if="searchJsonTotalCount"
          :percentage="searchJsonPercentage"
          :stroke-width="8"
        />
        <div class="export-progress-text">
          已处理 {{ formatNumber(searchJsonDoneCount) }} 条<template v-if="searchJsonTotalCount"> / {{ formatNumber(searchJsonTotalCount) }} 条</template>
        </div>
      </div>
      <template #footer>
        <el-button @click="cancelSearchJsonExport">取消导出</el-button>
      </template>
    </AppDialog>

    <AppDialog
      v-model="offlineImportVisible"
      title="长兴数据登记"
      width="920px"
      destroy-on-close
      @closed="resetOfflineImport"
    >
      <div class="offline-import-body">
        <el-upload
          v-if="!offlineImportResult"
          class="offline-import-upload"
          drag
          accept=".json,application/json"
          :auto-upload="false"
          :show-file-list="false"
          :on-change="handleOfflineImportFile"
        >
          <Icon icon="ep:upload-filled" class="offline-import-upload-icon" />
          <div class="el-upload__text">将 JSON 文件拖到此处，或<em>点击选择文件</em></div>
          <template #tip>
            <div class="el-upload__tip">
              文件内容须为 JSON 数组，每批最多 10000 条；clip_no、ebag_bos_path、ebag_path 必填。
            </div>
          </template>
        </el-upload>

        <template v-if="!offlineImportResult && offlineImportFileName">
          <el-alert type="success" :closable="false" show-icon>
            <template #title>
              已读取 {{ offlineImportFileName }}，共 {{ formatNumber(offlineImportRows.length) }} 条记录
            </template>
          </el-alert>
        </template>

        <template v-if="offlineImportResult">
          <div class="offline-import-stats">
            <div><span>总数</span><strong>{{ offlineImportResult.total }}</strong></div>
            <div class="is-success"><span>成功</span><strong>{{ offlineImportResult.succeeded }}</strong></div>
            <div class="is-danger"><span>失败</span><strong>{{ offlineImportResult.failed }}</strong></div>
          </div>
          <el-table :data="offlineImportResult.rows || []" border max-height="430">
            <el-table-column prop="line" label="行号" width="72" align="center" />
            <el-table-column label="Clip 编号" min-width="210" show-overflow-tooltip>
              <template #default="scope">{{ scope.row.input?.clip_no || '-' }}</template>
            </el-table-column>
            <el-table-column label="状态" width="110" align="center">
              <template #default="scope">
                <el-tag :type="scope.row.status === 'REGISTERED' ? 'success' : 'danger'">
                  {{ scope.row.status === 'REGISTERED' ? '登记成功' : '登记失败' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="resourceId" label="资源 ID" min-width="130" show-overflow-tooltip>
              <template #default="scope">{{ scope.row.resourceId || '-' }}</template>
            </el-table-column>
            <el-table-column prop="message" label="结果说明" min-width="220" show-overflow-tooltip>
              <template #default="scope">{{ scope.row.message || '-' }}</template>
            </el-table-column>
          </el-table>
        </template>
      </div>
      <template #footer>
        <el-button
          v-if="offlineImportResult?.retryRows?.length"
          @click="downloadOfflineImportRetryRows"
        >下载失败记录</el-button>
        <el-button @click="offlineImportVisible = false">关闭</el-button>
        <el-button
          v-if="!offlineImportResult"
          type="primary"
          :loading="offlineImportSubmitting"
          :disabled="!offlineImportRows.length"
          @click="submitOfflineImport"
        >开始登记</el-button>
      </template>
    </AppDialog>

    <AppDialog v-model="artifactVisible" title="Clip 产物清单" width="820px" destroy-on-close>
      <div class="dialog-body-scroll">
        <div class="artifact-summary">
          共 <strong>{{ artifactTotal }}</strong> 个可用产物
        </div>
        <div v-loading="artifactLoading">
          <div v-for="group in artifactGroups" :key="group.groupKey" class="artifact-group">
            <div class="artifact-group-header">
              {{ group.groupName }}
              <span class="group-count">{{ group.items.length }} 个</span>
            </div>
            <el-table :data="group.items" border size="small">
              <el-table-column :label="'产物类型'" align="center" prop="type" min-width="140" show-overflow-tooltip />
              <el-table-column :label="'名称'" align="center" prop="name" min-width="150" show-overflow-tooltip />
              <template v-if="group.items.some((item) => item.topic)">
                <el-table-column :label="'帧数'" align="center" width="90" show-overflow-tooltip>
                  <template #default="scope">
                    <span>{{ scope.row.frameCount ?? '-' }}</span>
                  </template>
                </el-table-column>
                <el-table-column :label="'帧率(Hz)'" align="center" width="100" show-overflow-tooltip>
                  <template #default="scope">
                    <span>{{ scope.row.frequencyHz ?? '-' }}</span>
                  </template>
                </el-table-column>
              </template>
              <el-table-column :label="'格式'" align="center" width="120" show-overflow-tooltip>
                <template #default="scope">
                  <el-tag class="portal-status-chip" size="small" type="info">{{ scope.row.format || '-' }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="'大小'" align="center" width="110" show-overflow-tooltip>
                <template #default="scope">
                  <span>{{ formatFileSize(scope.row.size) || '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="'状态'" align="center" width="100" show-overflow-tooltip>
                <template #default="scope">
                  <el-tag class="portal-status-chip" size="small" :type="artifactStatusType(scope.row.status)">
                    {{ scope.row.status || '-' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="'存储路径'" align="center" min-width="200" show-overflow-tooltip>
                <template #default="scope">
                  <a v-if="scope.row.storageUri" class="clip-path-link" @click="handleCopy(scope.row.storageUri)">
                    {{ scope.row.storageUri }}
                  </a>
                  <span v-else>-</span>
                </template>
              </el-table-column>
            </el-table>
          </div>
          <el-empty v-if="!artifactLoading && artifactGroups.length === 0" description="暂无可用产物" />
        </div>
      </div>
      <template #footer>
        <el-button @click="artifactVisible = false">关闭</el-button>
      </template>
    </AppDialog>

    <AppDialog v-model="bagFileVisible" title="Clip BagFile 关联" width="960px" destroy-on-close>
      <div class="dialog-body-scroll">
        <div class="artifact-summary" v-if="bagFileRow">
          Clip <strong>{{ bagFileRow.clipNo }}</strong> 关联
          <strong>{{ bagFileList.length }}</strong> 个 BagFile
        </div>
        <el-table v-loading="bagFileLoading" :data="bagFileList" border>
          <el-table-column :label="'分片序号'" align="center" prop="seqIndex" width="90" />
          <el-table-column :label="'文件路径'" align="center" min-width="240" show-overflow-tooltip>
            <template #default="scope">
              <a v-if="scope.row.fileUri" class="clip-path-link" @click="handleCopy(scope.row.fileUri)">
                {{ scope.row.fileUri }}
              </a>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column :label="'开始时间'" align="center" min-width="190" show-overflow-tooltip>
            <template #default="scope">
              <span>{{ formatNsTimestamp(scope.row.startNs) }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="'结束时间'" align="center" min-width="190" show-overflow-tooltip>
            <template #default="scope">
              <span>{{ formatNsTimestamp(scope.row.endNs) }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="'起始时间戳 (ns)'" align="center" prop="startNs" min-width="180" show-overflow-tooltip />
          <el-table-column :label="'结束时间戳 (ns)'" align="center" prop="endNs" min-width="180" show-overflow-tooltip />
        </el-table>
        <el-empty v-if="!bagFileLoading && bagFileList.length === 0" description="暂无关联 BagFile" />
      </div>
      <template #footer>
        <el-button @click="bagFileVisible = false">关闭</el-button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import type { Ref } from 'vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import CommonQueryFavorites from '@/components/CommonQueryFavorites/index.vue'
import type { QuickConditionSnapshot } from '@/api/data/mining/quickCondition'
import PreheatErrorIcon from '@/components/PreheatErrorIcon/index.vue'
import * as SliceApi from '@/api/data/slice'
import * as ClipApi from '@/api/data/clip'
import * as MiningTaskApi from '@/api/data/mining/task'
import type {
  ClipLifecycleStatus,
  ClipMetadataFilter,
  ClipProcessStatus,
  ClipQualityStatus,
  ClipQueryMessage,
  ClipSourceExecution,
  ClipSourceType,
  ClipTagHitFrameRangeRequest,
  ClipVO
} from '@/api/data/slice'
import { ElMessage, ElMessageBox } from 'element-plus'
import { formatDate, formatNsTimestamp } from '@/utils/formatTime'
import { formatToDateTime } from '@/utils/dateUtil'
import { formatFileSize } from '@/utils/file'
import { createJsonExportTarget } from './clipJson'
import { DICT_TYPE, getDictLabel, getDictTagType, getStrDictOptions } from '@/utils/dict'
import { saveManualDatasetDraft } from '@/views/data/dataset/draft-transfer'
import {
  batchAddClips,
  getJoinCandidates,
  type DatasetJoinCandidateVO,
  type DatasetVersionUseType
} from '@/api/data/dataset'
import { USAGE_LABELS } from '@/views/data/dataset/constants'
import {
  getDataLabelProjectPage,
  NO_LABEL_PROJECT_CODE,
  NO_LABEL_PROJECT_NAME,
  withFzQuickLabel,
  type DataLabelProjectVO
} from '@/api/data/label'
import { useClipSearchPresetStore } from '@/store/modules/clipSearchPreset'
import ClipDetailDialog from './ClipDetailDialog.vue'
import ClipTagSummaryDialog from './ClipTagSummaryDialog.vue'
import ClipEvalConfigDialog from '@/views/data/dataset/components/ClipEvalConfigDialog.vue'
import ClipEvalConfigImportDialog from '@/views/data/dataset/components/ClipEvalConfigImportDialog.vue'
import { useClipExport } from './useClipExport'
import {
  importOfflineDatasetRows,
  type OfflineDatasetImportResult,
  type OfflineDatasetImportRow
} from '@/api/logsim/offlineDataset'
import type { UploadFile } from 'element-plus'
import TagFilterDialog from '@/components/TagFilter/TagFilterDialog.vue'
import {
  buildTagChips,
  deserializeTagGroups,
  removeTagCondition,
  serializeTagGroups,
  type TagGroupDraft
} from '@/components/TagFilter/tag-filter'

const loading = ref(false)
const router = useRouter()
const route = useRoute()
const message = useMessage()
const clipEvalConfigDialogRef = ref<InstanceType<typeof ClipEvalConfigDialog>>()
const clipEvalConfigImportDialogRef = ref<InstanceType<typeof ClipEvalConfigImportDialog>>()
const openClipEvalConfigImport = () => clipEvalConfigImportDialogRef.value?.open()

// ─── 需求上下文（来自需求管理「数据挖掘」入口） ──────────────
/** 关闭态：用户手动关掉提示后不再显示，切换需求重新进入时重置 */
const requirementContextVisible = ref(true)
const requirementContext = computed(() => {
  const id = Number(route.query.requirementId)
  const name = String(route.query.requirementName ?? '')
  if (!Number.isFinite(id) || id <= 0 || !name) return null
  return { id, name }
})
watch(
  () => route.query.requirementId,
  () => {
    requirementContextVisible.value = true
  }
)
const saveTaskVisible = ref(false)
const savingTask = ref(false)
const saveTaskForm = reactive<{ name: string; remark: string; timeMode: 'ABS' | 'REL'; relativeDays: number; absDateRange?: [Date, Date] }>({ name: '', remark: '', timeMode: 'ABS', relativeDays: 7, absDateRange: undefined })
const clipTableRef = ref()
const selectedClipMap = ref(new Map<string, ClipVO>())
/** 「全选」命中的 clipNo 集合（/clipNoList 全量返回，仅编号不含明细字段） */
const selectAllClipNos = ref<string[]>([])
/** 全选按钮状态：idle 未全选 / loading 请求中 / done 已全选（绿色 ✓） */
const selectAllStatus = ref<'idle' | 'loading' | 'done'>('idle')
/** 全选请求序号：条件变化/清空时自增，丢弃迟到的 /clipNoList 响应 */
let selectAllSeq = 0
/** 批量同步表格勾选期间挂起「取消勾选移除全选编号」逻辑，避免翻页恢复勾选时误删 */
let selectAllSyncing = false
/** 圈选集合 = 手动勾选（完整 ClipVO） + 全选编号（按 clipNo 去重后补占位） */
const selectedClips = computed(() => {
  const manual = Array.from(selectedClipMap.value.values())
  if (!selectAllClipNos.value.length) return manual
  const manualNos = new Set(
    manual.map((clip) => clip.clipNo).filter((no): no is string => Boolean(no))
  )
  const extras = selectAllClipNos.value
    .filter((no) => !manualNos.has(no))
    .map((no): ClipVO => ({ clipNo: no }))
  return [...manual, ...extras]
})
const list = ref<ClipVO[]>([])
/** 重置全选：清空编号集合、按钮回初始态，并作废在途请求 */
const resetSelectAll = () => {
  selectAllSeq += 1
  selectAllClipNos.value = []
  selectAllStatus.value = 'idle'
}
/** 全选按钮禁用：请求中 / 已全选 / 列表无数据 / 已有圈选 */
const selectAllDisabled = computed(
  () => selectAllStatus.value !== 'idle' || !list.value.length || selectedClips.value.length > 0
)
const total = ref(0)
const queryId = ref('')
const sourceExecutions = ref<ClipSourceExecution[]>([])
/** 标签检索生成的 SQL（/query 响应中的 tagQuerySql） */
const tagQuerySql = ref('')
const queryErrors = ref<ClipQueryMessage[]>([])
const queryWarnings = ref<ClipQueryMessage[]>([])
const hasMore = ref(false)
const hasPrev = ref(false)
const firstClipId = ref('')
const lastClipId = ref('')
const detailVisible = ref(false)
const currentClipNo = ref('')
const tagDetailVisible = ref(false)
const tagDetailRow = ref<ClipVO>()
/** 标签汇总弹窗打开时默认激活的 tab，命中帧列可直接打开命中帧 tab */
const tagDetailInitialTab = ref<'summary' | 'hit-frame'>('summary')
/** 当前查询是否可查条件命中首尾帧（查询级开关，随 /clips/query 响应更新） */
const tagFrameRangeAvailable = ref(false)
/** 「标签汇总」弹窗内命中帧 tab 的请求条件；未定义时不展示该 tab */
const tagDetailHitFrameRequest = ref<ClipTagHitFrameRangeRequest>()
const tagFilterVisible = ref(false)
/** 常用查询组件引用：「重置」时需要清掉它的选中态 */
const commonQueryRef = ref<InstanceType<typeof CommonQueryFavorites>>()
const tagGroups = ref<TagGroupDraft[]>([])
const datePreset = ref('6months')
const dateRange = ref<[Date, Date]>()
const defaultTimes: [Date, Date] = [new Date(2000, 0, 1, 0, 0, 0), new Date(2000, 0, 1, 23, 59, 59)]

const page = reactive({ pageNum: 1, pageSize: 200 })
const sort = reactive<{ field: string; direction?: 'ASC' | 'DESC' }>({ field: '' })
const filters = reactive<{
  clipNo: string
  vehicleIds: string
  pingcode: string
  sourceTypes: ClipSourceType[]
  sourceRefIds: string
  cutSourceType?: string
  cutSourceIds: string
  qualityStatus?: ClipQualityStatus
  processStatus?: ClipProcessStatus
  artifactTypes: string[]
  lifecycleStatus?: ClipLifecycleStatus
  taskType: string[]
  /** 标签来源（字典 tag_source_type），与 metadataFilter / tagFilter 同级传给后端 */
  resultSources: string[]
  labelingStatus?: boolean
  datasetStatus?: boolean
}>({
  clipNo: '',
  vehicleIds: '',
  pingcode: '',
  sourceTypes: [],
  sourceRefIds: '',
  cutSourceType: undefined,
  cutSourceIds: '',
  qualityStatus: undefined,
  processStatus: 'STANDARDIZED',
  artifactTypes: [],
  lifecycleStatus: undefined,
  taskType: [],
  resultSources: [],
  labelingStatus: undefined,
  datasetStatus: undefined
})

// ── PingCode 批量查询 ───────────────────────────────
const pingcodes = ref<string[]>([])
const pingcodeApplied = computed(() => pingcodes.value.length > 0)
/** 输入框展示文本：批量态显示「首个 等 N 个编号」，否则显示手动输入 */
const pingcodeInput = computed(() =>
  pingcodes.value.length
    ? pingcodes.value[0] + (pingcodes.value.length > 1 ? ` 等 ${pingcodes.value.length} 个编号` : '')
    : filters.pingcode
)

// ── Clip 编码批量查询 ───────────────────────────────
const clipNos = ref<string[]>([])
const clipNoApplied = computed(() => clipNos.value.length > 0)
/** 输入框展示文本：批量态显示「首个 等 N 个编码」，否则显示手动输入 */
const clipNoInput = computed(() =>
  clipNos.value.length
    ? clipNos.value[0] + (clipNos.value.length > 1 ? ` 等 ${clipNos.value.length} 个编码` : '')
    : filters.clipNo
)

// ── 业务来源 ID 批量查询 ─────────────────────────────
const sourceRefIdList = ref<string[]>([])
const sourceRefIdApplied = computed(() => sourceRefIdList.value.length > 0)
/** 输入框展示文本：批量态显示「首个 等 N 个 ID」，否则显示手动输入 */
const sourceRefIdInput = computed(() =>
  sourceRefIdList.value.length
    ? sourceRefIdList.value[0] +
      (sourceRefIdList.value.length > 1 ? ` 等 ${sourceRefIdList.value.length} 个 ID` : '')
    : filters.sourceRefIds
)

// ── 数据来源 ID 批量查询 ─────────────────────────────
const cutSourceIdList = ref<string[]>([])
const cutSourceIdApplied = computed(() => cutSourceIdList.value.length > 0)
/** 输入框展示文本：批量态显示「首个 等 N 个 ID」，否则显示手动输入 */
const cutSourceIdInput = computed(() =>
  cutSourceIdList.value.length
    ? cutSourceIdList.value[0] +
      (cutSourceIdList.value.length > 1 ? ` 等 ${cutSourceIdList.value.length} 个 ID` : '')
    : filters.cutSourceIds
)

const datePresets = [
  { label: '今日', value: 'today' },
  { label: '昨日', value: 'yesterday' },
  { label: '近 7 日', value: '7days' },
  { label: '近 30 天', value: '30days' },
  { label: '近 3 个月', value: '3months' },
  { label: '近 6 个月', value: '6months' }
]
const qualityStatusOptions: Array<{ label: string; value: ClipQualityStatus }> = [
  { label: '未知', value: 'UNKNOWN' },
  { label: '通过', value: 'PASS' },
  { label: '问题', value: 'WARNING' },
  { label: '不通过', value: 'FAIL' }
]
// ── 标注项目（多选，接口 /data-label/project/page，与数据集列表一致） ──
const annotationProjectOptions = ref<DataLabelProjectVO[]>([])

const loadAnnotationProjects = async () => {
  try {
    const data = await getDataLabelProjectPage({
      pageNo: 1,
      pageSize: 100,
      status: 'ENABLED'
    })
    annotationProjectOptions.value = withFzQuickLabel(data?.list)
  } catch {
    annotationProjectOptions.value = []
  }
}

const sourceTypeLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.CLIP_SOURCE_TYPE, value) || value || '-'

/** 判断业务来源是否为 PINGCODE（大小写不敏感） */
const isPingcode = (sourceType?: string) =>
  !!sourceType && sourceType.toLowerCase() === 'pingcode'
const processStatusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.CLIP_PROCESS_STATUS, value) || value || '-'
const qualityStatusLabel = (value?: string) =>
  qualityStatusOptions.find((item) => item.value === value)?.label || value || '-'
const lifecycleLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.CLIP_LIFECYCLE_STATUS, value) || value || '-'
const resultSourceLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.TAG_SOURCE_TYPE, value) || value || '-'
const processStatusType = (value?: string) =>
  value === 'FAILED'
    ? 'danger'
    : value === 'STANDARDIZED'
      ? 'success'
      : value === 'STANDARDIZING'
        ? 'primary'
        : 'info'
const qualityStatusType = (value?: string) =>
  value === 'PASS'
    ? 'success'
    : value === 'WARNING'
      ? 'warning'
      : value === 'FAIL'
        ? 'danger'
        : 'info'

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0)
const endOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999)
const subtractMonths = (date: Date, months: number) => {
  const result = new Date(date)
  const day = result.getDate()
  result.setDate(1)
  result.setMonth(result.getMonth() - months)
  result.setDate(Math.min(day, new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()))
  return result
}
const setDatePreset = (preset: string) => {
  datePreset.value = preset
  const today = new Date()
  if (preset === 'today') {
    dateRange.value = [startOfDay(today), endOfDay(today)]
  } else if (preset === 'yesterday') {
    const yesterday = new Date(today)
    yesterday.setDate(today.getDate() - 1)
    dateRange.value = [startOfDay(yesterday), endOfDay(yesterday)]
  } else if (preset === '3months' || preset === '6months') {
    const start = subtractMonths(today, preset === '3months' ? 3 : 6)
    dateRange.value = [startOfDay(start), endOfDay(today)]
  } else {
    const days = preset === '30days' ? 30 : 7
    const start = new Date(today)
    start.setDate(today.getDate() - days + 1)
    dateRange.value = [startOfDay(start), endOfDay(today)]
  }
}

/** 兼容未携带 datePreset 的历史链接，根据日期边界恢复快捷选项高亮。 */
const inferDatePreset = (range?: [Date, Date]) => {
  if (!range) return 'custom'
  const sameDate = (left: Date, right: Date) =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDate(range[0], today) && sameDate(range[1], today)) return 'today'
  if (sameDate(range[0], yesterday) && sameDate(range[1], yesterday)) return 'yesterday'
  if (!sameDate(range[1], today)) return 'custom'
  const candidates = [
    ['7days', new Date(today)],
    ['30days', new Date(today)],
    ['3months', subtractMonths(today, 3)],
    ['6months', subtractMonths(today, 6)]
  ] as const
  candidates[0][1].setDate(today.getDate() - 6)
  candidates[1][1].setDate(today.getDate() - 29)
  return candidates.find(([, start]) => sameDate(range[0], start))?.[0] || 'custom'
}

const splitVehicleIds = () =>
  filters.vehicleIds
    .split(/[，,\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
/** 把 ID 输入按中文逗号、英文逗号拆分成数组（去空、去首尾空格），与版本 tab 保持一致 */
const splitIds = (value: string): string[] =>
  value
    .split(/[，,]/)
    .map((item) => item.trim())
    .filter(Boolean)
/** 把批量输入（PingCode 编号 / Clip 编码）按 换行/逗号/空格/分号 拆分成数组（去空、去重、忽略大小写重复） */
const parseCodes = (value: string): string[] => {
  const seen = new Set<string>()
  const out: string[] = []
  ;(value || '').split(/[\s,;，、；]+/).forEach((token) => {
    const key = token.trim()
    if (key && !seen.has(key.toLowerCase())) {
      seen.add(key.toLowerCase())
      out.push(key)
    }
  })
  return out
}
/** 统计批量输入识别到的编号数与去重数 */
const countCodes = (value: string): { count: number; dup: number } => {
  const rawCount = (value || '').split(/[\s,;，、；]+/).filter((t) => t.trim()).length
  const ids = parseCodes(value)
  return { count: ids.length, dup: rawCount - ids.length }
}
const buildMetadataFilter = (): ClipMetadataFilter => ({
  // 批量态只传 clipNos 数组，手动输入仍传单个 clipNo
  clipNo: clipNos.value.length ? undefined : filters.clipNo || undefined,
  clipNos: clipNos.value.length ? [...clipNos.value] : undefined,
  vehicleIds: splitVehicleIds(),
  sourceTypes: filters.sourceTypes,
  // 批量态只传 sourceRefIds 数组，手动输入仍按逗号拆分
  sourceRefIds: sourceRefIdList.value.length
    ? [...sourceRefIdList.value]
    : splitIds(filters.sourceRefIds),
  pingcodes:
    pingcodes.value.length
      ? [...pingcodes.value]
      : filters.pingcode.trim()
        ? parseCodes(filters.pingcode)
        : undefined,
  qualityStatus: undefined,
  standardizationStatus: 'STANDARDIZED',
  artifactTypes: filters.artifactTypes,
  cutSourceType: filters.cutSourceType || undefined,
  cutSourceIds: cutSourceIdList.value.length
    ? [...cutSourceIdList.value]
    : splitIds(filters.cutSourceIds),
  lifecycleStatus: filters.lifecycleStatus,
  taskTypeList: filters.taskType.length ? [...filters.taskType] : undefined,
  labelingStatus: filters.labelingStatus,
  datasetStatus: filters.datasetStatus
})
const buildTimeRange = () => ({
  start: dateRange.value?.[0] ? formatToDateTime(dateRange.value[0]) : undefined,
  end: dateRange.value?.[1] ? formatToDateTime(dateRange.value[1]) : undefined
})
/** 标签来源：与 metadataFilter / tagFilter 同级，未选时不传（避免后端按空数组过滤） */
const buildResultSources = () =>
  filters.resultSources.length ? [...filters.resultSources] : undefined
const quickConditionSnapshot = computed<QuickConditionSnapshot>(() => ({
  collectTime: buildTimeRange(),
  metadataFilter: buildMetadataFilter(),
  tagFilter: serializeTagGroups(tagGroups.value),
  resultSources: buildResultSources()
}))
const conditionSnapshotChips = computed(() => {
  const parts: string[] = []
  if (dateRange.value) parts.push(`时间 ${dateRange.value[0].toLocaleDateString('zh-CN')} ~ ${dateRange.value[1].toLocaleDateString('zh-CN')}`)
  if (clipNos.value.length || filters.clipNo) parts.push(`Clip：${clipNos.value.join('/') || filters.clipNo}`)
  if (splitVehicleIds().length) parts.push(`车辆：${splitVehicleIds().join('/')}`)
  if (pingcodes.value.length || filters.pingcode) parts.push(`PingCode：${pingcodes.value.join('/') || filters.pingcode}`)
  if (filters.sourceTypes.length) parts.push(`业务来源：${filters.sourceTypes.map(sourceTypeLabel).join('/')}`)
  if (sourceRefIdList.value.length || filters.sourceRefIds)
    parts.push(`业务来源 ID：${sourceRefIdList.value.join('/') || filters.sourceRefIds}`)
  if (filters.cutSourceType) parts.push(`数据来源：${filters.cutSourceType}`)
  if (cutSourceIdList.value.length || filters.cutSourceIds)
    parts.push(`数据来源 ID：${cutSourceIdList.value.join('/') || filters.cutSourceIds}`)
  if (filters.qualityStatus) parts.push(`质量：${qualityStatusLabel(filters.qualityStatus)}`)
  if (filters.processStatus) parts.push(`处理：${processStatusLabel(filters.processStatus)}`)
  if (filters.lifecycleStatus) parts.push(`生命周期：${lifecycleLabel(filters.lifecycleStatus)}`)
  if (filters.artifactTypes.length) parts.push(`产物类型：${filters.artifactTypes.join('/')}`)
  if (filters.taskType.length) parts.push(`标注项目：${filters.taskType.join('/')}`)
  if (filters.resultSources.length)
    parts.push(`标签来源：${filters.resultSources.map(resultSourceLabel).join('/')}`)
  return [...parts, ...tagChips.value.map((chip) => chip.label)]
})
const applyQuickCondition = async (snapshot: QuickConditionSnapshot, done?: () => void) => {
  try {
    const metadata = snapshot.metadataFilter || {}
    const start = snapshot.collectTime?.start ? new Date(snapshot.collectTime.start) : undefined
    const end = snapshot.collectTime?.end ? new Date(snapshot.collectTime.end) : undefined
    dateRange.value = start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())
      ? [start, end]
      : undefined
    datePreset.value = 'custom'
    filters.clipNo = metadata.clipNo || ''
    clipNos.value = [...(metadata.clipNos || [])]
    filters.vehicleIds = (metadata.vehicleIds || []).join(',')
    filters.pingcode = ''
    pingcodes.value = [...(metadata.pingcodes || [])]
    filters.sourceTypes = [...(metadata.sourceTypes || [])]
    filters.sourceRefIds = ''
    sourceRefIdList.value = [...(metadata.sourceRefIds || [])]
    filters.cutSourceType = metadata.cutSourceType
    filters.cutSourceIds = ''
    cutSourceIdList.value = [...(metadata.cutSourceIds || [])]
    filters.lifecycleStatus = metadata.lifecycleStatus
    filters.taskType = [...(metadata.taskTypeList || [])]
    filters.resultSources = [...(snapshot.resultSources || [])]
    filters.artifactTypes = [...(metadata.artifactTypes || [])]
    filters.labelingStatus = metadata.labelingStatus
    filters.datasetStatus = metadata.datasetStatus
    tagGroups.value = await deserializeTagGroups(snapshot.tagFilter || [])
    handleQuery()
  } finally {
    done?.()
  }
}
const openSaveMiningTask = () => {
  // 弹窗默认『绝对时间』；preset 推断的相对天数仅作为手动切换 REL 时的初值
  const relativeDays = ({ today: 1, yesterday: 1, '7days': 7, '30days': 30, '3months': 90, '6months': 180 } as Record<string, number>)[datePreset.value]
  const seed = conditionSnapshotChips.value.find((item) => !item.startsWith('时间'))?.replace(/[=：\s/]+/g, '_').slice(0, 12) || '挖掘任务'
  const now = new Date()
  Object.assign(saveTaskForm, { name: `${seed}_${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`, remark: '', timeMode: 'ABS', relativeDays: relativeDays || 7, absDateRange: dateRange.value ? [...dateRange.value] : undefined })
  saveTaskVisible.value = true
}
const saveMiningTask = async () => {
  if (!saveTaskForm.name.trim()) return message.warning('请输入任务名称')
  savingTask.value = true
  try {
    const task = await MiningTaskApi.createMiningTask({
      name: saveTaskForm.name.trim(),
      remark: saveTaskForm.remark.trim() || undefined,
      condition: {
        collectTime: saveTaskForm.timeMode === 'REL' ? { days: saveTaskForm.relativeDays } : { start: saveTaskForm.absDateRange?.[0] ? formatToDateTime(startOfDay(saveTaskForm.absDateRange[0])) : undefined, end: saveTaskForm.absDateRange?.[1] ? formatToDateTime(endOfDay(saveTaskForm.absDateRange[1])) : undefined },
        metadataFilter: buildMetadataFilter(),
        tagFilter: serializeTagGroups(tagGroups.value),
        resultSources: buildResultSources()
      }
    })
    message.success(`挖掘任务「${task.taskName || saveTaskForm.name}」创建成功`)
    saveTaskVisible.value = false
  } finally { savingTask.value = false }
}
const buildQueryRequest = (direction?: 'NEXT' | 'PREV') => ({
  collectTime: buildTimeRange(),
  metadataFilter: buildMetadataFilter(),
  tagFilter: serializeTagGroups(tagGroups.value),
  resultSources: buildResultSources(),
  page: {
    pageNum: page.pageNum,
    pageSize: page.pageSize,
    startClipId: direction === 'PREV' ? firstClipId.value : '',
    endClipId: direction === 'NEXT' ? lastClipId.value : '',
    direction
  },
  sort: sort.field && sort.direction ? [{ field: sort.field, direction: sort.direction }] : []
})

const buildStatisticsRequest = (): SliceApi.ClipNoListRequest => ({
  collectTime: buildTimeRange(),
  metadataFilter: buildMetadataFilter(),
  tagFilter: serializeTagGroups(tagGroups.value),
  resultSources: buildResultSources()
})
/** 总量卡 / 分页总数的独立加载态：只被 /statistics 驱动，不再阻塞列表渲染 */
const statisticsLoading = ref(false)
/** 请求序号：并发查询时丢弃过期响应，避免旧总数覆盖新总数 */
let statisticsSeq = 0
/** 拉取检索结果总数：失败时总数保持上次值 */
const refreshStatistics = async () => {
  const seq = ++statisticsSeq
  statisticsLoading.value = true
  try {
    const resp = await SliceApi.getClipStatistics(buildStatisticsRequest())
    if (seq !== statisticsSeq) return
    total.value = resp.total ?? 0
  } finally {
    if (seq === statisticsSeq) statisticsLoading.value = false
  }
}
// 保存筛选及每页条数；游标为服务端会话数据，恢复链接时从首批结果开始。
setDatePreset('30days')

/**
 * URL 只保存恢复搜索栏所需的数据。
 * tagOptions / valueOptions 是标签弹框运行时的候选项，体积很大，打开弹框时会根据标签树重新回填。
 */
const toUrlTagGroups = (groups: TagGroupDraft[]) =>
  groups
    .map((group) => ({
      relationToPrevious: group.relationToPrevious,
      conditions: group.conditions
        .filter((condition) =>
          serializeTagGroups([{ ...group, conditions: [condition] }]).length > 0
        )
        .map((condition) => ({
          categoryCode: condition.categoryCode,
          categoryName: condition.categoryName,
          field: condition.field,
          fieldName: condition.fieldName,
          tagPath: condition.tagPath,
          operator: condition.operator,
          value: condition.value,
          valueType: condition.valueType,
          ...(condition.valueUnit ? { valueUnit: condition.valueUnit } : {})
        }))
    }))
    .filter((group) => group.conditions.length > 0)
    .map((group, groupIndex) => ({
      ...group,
      relationToPrevious: groupIndex === 0 ? 'AND' as const : group.relationToPrevious
    }))

const fromUrlTagGroups = (value: unknown): TagGroupDraft[] => {
  if (!Array.isArray(value)) return []
  return value
    .map((rawGroup, groupIndex): TagGroupDraft | null => {
      if (!rawGroup || typeof rawGroup !== 'object') return null
      const group = rawGroup as Record<string, unknown>
      if (!Array.isArray(group.conditions)) return null
      const conditions = group.conditions
        .map((rawCondition, conditionIndex): TagGroupDraft['conditions'][number] | null => {
          if (!rawCondition || typeof rawCondition !== 'object') return null
          const condition = rawCondition as Record<string, unknown>
          if (
            typeof condition.categoryCode !== 'string' ||
            typeof condition.field !== 'string' ||
            typeof condition.operator !== 'string'
          ) return null
          return {
            id: `url-condition-${groupIndex}-${conditionIndex}`,
            categoryCode: condition.categoryCode,
            categoryName:
              typeof condition.categoryName === 'string'
                ? condition.categoryName
                : condition.categoryCode,
            field: condition.field,
            fieldName:
              typeof condition.fieldName === 'string' ? condition.fieldName : condition.field,
            tagPath:
              typeof condition.tagPath === 'string' ? condition.tagPath : condition.field,
            operator: condition.operator as TagGroupDraft['conditions'][number]['operator'],
            value: condition.value as TagGroupDraft['conditions'][number]['value'],
            valueType:
              (typeof condition.valueType === 'string' ? condition.valueType : 'STRING') as
                TagGroupDraft['conditions'][number]['valueType'],
            valueUnit: typeof condition.valueUnit === 'string' ? condition.valueUnit : undefined,
            tagOptions: [],
            valueOptions: []
          }
        })
        .filter((condition): condition is TagGroupDraft['conditions'][number] => !!condition)
      if (!conditions.length) return null
      return {
        id: `url-group-${groupIndex}`,
        relationToPrevious:
          groupIndex === 0 ? 'AND' : group.relationToPrevious === 'AND' ? 'AND' : 'OR',
        conditions
      }
    })
    .filter((group): group is TagGroupDraft => !!group)
}

/** 批量 ID 在 URL 中用逗号串持久化；恢复链接时多条自动回到批量摘要态 */
const urlBatchIds = (
  list: Ref<string[]>,
  getSingle: () => string,
  setSingle: (value: string) => void
) =>
  computed({
    get: () => (list.value.length ? list.value.join(',') : getSingle()),
    set: (value: string) => {
      const ids = splitIds(value || '')
      list.value = ids.length > 1 ? ids : []
      setSingle(ids.length > 1 ? '' : value || '')
    }
  })

const searchUrlState = reactive({
  ...toRefs(filters),
  // 批量态覆盖普通字符串字段的 URL 序列化，刷新/分享链接后条件不丢
  sourceRefIds: urlBatchIds(
    sourceRefIdList,
    () => filters.sourceRefIds,
    (value) => (filters.sourceRefIds = value)
  ),
  cutSourceIds: urlBatchIds(
    cutSourceIdList,
    () => filters.cutSourceIds,
    (value) => (filters.cutSourceIds = value)
  ),
  pageSize: toRef(page, 'pageSize'),
  sortField: toRef(sort, 'field'),
  sortDirection: toRef(sort, 'direction'),
  datePreset: computed({
    get: () => datePreset.value,
    set: (value: string) => {
      if (datePresets.some((preset) => preset.value === value) || value === 'custom') {
        datePreset.value = value
      }
    }
  }),
  rangeStart: computed({ get: () => dateRange.value?.[0]?.toISOString() || '', set: (value: string) => {
    const start = new Date(value)
    if (value && !Number.isNaN(start.getTime())) dateRange.value = [start, dateRange.value?.[1] || start]
  }}),
  rangeEnd: computed({ get: () => dateRange.value?.[1]?.toISOString() || '', set: (value: string) => {
    const end = new Date(value)
    if (value && !Number.isNaN(end.getTime())) dateRange.value = [dateRange.value?.[0] || end, end]
  }}),
  tagConditions: computed({ get: () => JSON.stringify(toUrlTagGroups(tagGroups.value)), set: (value: string) => {
    try {
      const parsed: unknown = JSON.parse(value)
      const restored = fromUrlTagGroups(parsed)
      if (Array.isArray(parsed)) tagGroups.value = restored
    } catch { /* 忽略无效的筛选链接 */ }
  }})
})
const { syncToUrl: syncSearchToUrl, reset: resetSearchUrl } = useUrlTableState(searchUrlState, {
  booleanKeys: ['labelingStatus', 'datasetStatus'],
  alwaysKeys: ['datePreset'],
  // 挖掘任务「查看命中」重进本页时 URL 已被清空，restore 会把条件重置为默认值并触发一次
  // 空条件查询，与随后 applySearchPreset 的查询竞速；有 preset 待消费时跳过本次触发
  onRestore: () => {
    page.pageNum = 1
    queryId.value = ''
    firstClipId.value = ''
    lastClipId.value = ''
    if (useClipSearchPresetStore().miningTaskId != null) return
    void loadData(true)
  }
})
const savedDateRange = !!useRoute().query.rangeStart
if (savedDateRange && typeof useRoute().query.datePreset !== 'string') {
  datePreset.value = inferDatePreset(dateRange.value)
}

const loadData = async (withStatistics = false, direction?: 'NEXT' | 'PREV') => {
  syncSearchToUrl()
  // 条件变化触发的重新查询（非翻页）：清空全选结果，按钮恢复初始态
  if (!direction) resetSelectAll()
  loading.value = true
  if (withStatistics) void refreshStatistics()
  try {
    // /query 返回即渲染列表、结束表格 loading 与翻页按钮禁用，不再被 /statistics 拖住
    applyQueryResult(await SliceApi.queryClips(buildQueryRequest(direction)))
  } finally {
    loading.value = false
  }
}
const applyQueryResult = (data: SliceApi.ClipQueryResponse) => {
  // 全选态下翻页：先挂起「取消勾选移除」逻辑，待表格勾选同步完成再恢复，避免新页未勾选行被误删
  const hadSelectAll = selectAllClipNos.value.length > 0
  if (hadSelectAll) selectAllSyncing = true
  list.value = data.clips || []
  queryId.value = data.queryId || ''
  sourceExecutions.value = data.sourceExecutions || []
  tagQuerySql.value = data.tagQuerySql || ''
  tagFrameRangeAvailable.value = data.tagFrameRangeAvailable ?? false
  queryErrors.value = data.errors || []
  queryWarnings.value = data.warnings || []
  hasMore.value = data.pageInfo?.hasMore ?? false
  hasPrev.value = data.pageInfo?.hasPrev ?? false
  firstClipId.value = data.pageInfo?.firstClipId || ''
  lastClipId.value = data.pageInfo?.lastClipId || ''
  if (hadSelectAll) void syncSelectAllToTable()
}
const clipSelectionKey = (clip: ClipVO) => clip.clipId || clip.clipNo || ''
const handleSelectionChange = (rows: ClipVO[]) => {
  const currentPageKeys = new Set(list.value.map(clipSelectionKey).filter(Boolean))
  const next = new Map(selectedClipMap.value)
  currentPageKeys.forEach((key) => next.delete(key))
  const checkedKeys = new Set<string>()
  rows.forEach((row) => {
    const key = clipSelectionKey(row)
    if (key) {
      next.set(key, row)
      checkedKeys.add(key)
    }
  })
  selectedClipMap.value = next
  // 全选后手动取消勾选当前页行：同步从全选集合移除（批量同步勾选期间跳过，避免翻页恢复时误删）
  if (!selectAllSyncing && selectAllClipNos.value.length) {
    const uncheckedNos = new Set(
      list.value
        .filter((row) => row.clipNo && !checkedKeys.has(clipSelectionKey(row)))
        .map((row) => row.clipNo as string)
    )
    if (uncheckedNos.size) {
      selectAllClipNos.value = selectAllClipNos.value.filter((no) => !uncheckedNos.has(no))
    }
  }
}
/** 将全选集合中属于当前页的行勾选到表格，保持复选框与圈选计数一致 */
const syncSelectAllToTable = async () => {
  selectAllSyncing = true
  try {
    const table = clipTableRef.value
    if (!table || !selectAllClipNos.value.length) return
    await nextTick()
    const noSet = new Set(selectAllClipNos.value)
    list.value.forEach((row) => {
      if (row.clipNo && noSet.has(row.clipNo)) table.toggleRowSelection(row, true)
    })
  } finally {
    selectAllSyncing = false
  }
}
/** 全选：按当前检索条件全量拉取 clipNo，纳入圈选集合供加入/新建数据集 */
const handleSelectAllClips = async () => {
  if (selectAllDisabled.value) return
  const seq = ++selectAllSeq
  selectAllStatus.value = 'loading'
  try {
    const resp = await SliceApi.getClipNoList({
      collectTime: buildTimeRange(),
      metadataFilter: buildMetadataFilter(),
      tagFilter: serializeTagGroups(tagGroups.value),
      resultSources: buildResultSources()
    })
    // 条件已变化或已清空：丢弃迟到响应
    if (seq !== selectAllSeq) return
    const clipNoList = (resp.clipNoList || []).filter(Boolean)
    if (!clipNoList.length) {
      message.warning('当前检索条件未命中有效 Clip')
      selectAllStatus.value = 'idle'
      return
    }
    selectAllClipNos.value = clipNoList
    selectAllStatus.value = 'done'
    message.success(`已全选 ${clipNoList.length} 个 Clip`)
    await syncSelectAllToTable()
  } catch {
    // 错误提示由请求层统一弹出，这里仅恢复按钮状态
    if (seq === selectAllSeq) selectAllStatus.value = 'idle'
  }
}
const clearSelectedClips = () => {
  selectedClipMap.value = new Map()
  resetSelectAll()
  clipTableRef.value?.clearSelection()
}
// 全选后逐行取消直至圈选清空：按钮恢复初始态
watch(
  () => selectedClips.value.length,
  (len) => {
    if (!len && selectAllStatus.value === 'done') resetSelectAll()
  }
)
const createDatasetFromSelection = () => {
  if (!selectedClips.value.length) {
    message.warning('请先勾选 Clip')
    return
  }
  if (!saveManualDatasetDraft(selectedClips.value, 'SEARCH')) {
    message.error('勾选数据暂存失败，请减少勾选数量或清理浏览器存储后重试')
    return
  }
  router.push({ path: '/dataset', query: { view: 'create' } })
}

/** 勾选 Clip 加入已有数据集：候选 = ACTIVE 且非挖掘来源的数据集 */
const usageTypeLabel = (value?: string) => USAGE_LABELS[value || ''] || value || '-'
const joinVisible = ref(false)
const joinLoading = ref(false)
const joinCandidates = ref<DatasetJoinCandidateVO[]>([])
const selectedJoinCandidate = ref<DatasetJoinCandidateVO>()
/** 加入方式：默认加入即发布 */
const joinPublish = ref(true)
/** 发布使用类型：仅仿真数据集选择发布时必填 */
const joinPublishUseType = ref<'' | DatasetVersionUseType>('')
/** 加入方式说明（与弹窗内固定文案一致） */
const joinModeTip = computed(() => {
  const count = selectedClips.value.length
  return joinPublish.value
    ? `加入即发布：目标有草稿版本则加入该草稿并直接发布；目标均已发布则自动创建新版本（含本次 ${count} 个 Clip）并发布。`
    : `加入草稿：目标有草稿版本则加入该草稿；目标均已发布则自动创建新草稿版本（含本次 ${count} 个 Clip）。`
})
const openJoinDataset = async () => {
  if (!selectedClips.value.length) return
  selectedJoinCandidate.value = undefined
  joinPublish.value = true
  joinPublishUseType.value = ''
  joinVisible.value = true
  joinLoading.value = true
  try {
    joinCandidates.value = (await getJoinCandidates('CLIP')) || []
  } catch {
    joinCandidates.value = []
  } finally {
    joinLoading.value = false
  }
}
const joinSubmitting = ref(false)
const confirmJoinDataset = async () => {
  const candidate = selectedJoinCandidate.value
  if (!candidate) return
  const clipNoList = selectedClips.value.map((clip) => clip.clipNo).filter((v): v is string => Boolean(v))
  if (!clipNoList.length) return
  if (joinPublish.value && candidate.usageType === 'SIMULATION' && !joinPublishUseType.value) {
    message.warning('仿真数据集加入即发布时请选择版本使用类型')
    return
  }
  joinSubmitting.value = true
  try {
    const resp = await batchAddClips({
      datasetId: candidate.id,
      clipNoList,
      ...(joinPublish.value ? { publish: true } : {}),
      ...(joinPublish.value && candidate.usageType === 'SIMULATION' && joinPublishUseType.value
        ? { publishUseType: joinPublishUseType.value }
        : {})
    })
    let tip = `已向「${candidate.name}」${candidate.buildingExists ? '加入' : '创建'} ${candidate.targetVersionNo}，共 ${clipNoList.length} 个 Clip`
    // 提示下移到页面中部并延长展示，避免长文案贴顶一闪而过
    const joinTip = (type: 'success' | 'warning', text: string) =>
      ElMessage({ type, message: text, offset: 120 })
    if (joinPublish.value && resp?.published === false) {
      joinTip('warning', `${tip}；发布失败：${resp.publishFailedReason || '未知原因'}，可稍后手动发布`)
    } else {
      if (joinPublish.value) tip += '，并已发布'
      joinTip('success', tip)
    }
    joinVisible.value = false
    clearSelectedClips()
  } finally {
    joinSubmitting.value = false
  }
}
const handleQuery = () => {
  clearSelectedClips()
  page.pageNum = 1
  loadData(true)
}

// ── PingCode 批量查询弹窗 ───────────────────────────
const pcBatchVisible = ref(false)
const pcBatchText = ref('')
const pcBatchStat = computed(() => {
  const { count, dup } = countCodes(pcBatchText.value)
  return count ? `已识别 ${count} 个编号${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
/** 手动输入 PingCode：清空批量态 */
const onPingcodeInput = (value: string | number) => {
  pingcodes.value = []
  filters.pingcode = String(value)
}
const openPingcodeBatch = () => {
  pcBatchText.value = pingcodes.value.length ? pingcodes.value.join('\n') : filters.pingcode
  pcBatchVisible.value = true
}
const confirmPingcodeBatch = () => {
  const ids = parseCodes(pcBatchText.value)
  if (!ids.length) {
    message.warning('请输入至少一个 PingCode 编号')
    return
  }
  pingcodes.value = ids
  // 批量态优先于单值输入：清空单值，避免 URL 残留旧条件绕开批量筛选
  filters.pingcode = ''
  pcBatchVisible.value = false
  message.success(`已按 ${ids.length} 个 PingCode 编号查询`)
  handleQuery()
}
// ── Clip 编码批量查询弹窗 ───────────────────────────
const clipBatchVisible = ref(false)
const clipBatchText = ref('')
const clipBatchStat = computed(() => {
  const { count, dup } = countCodes(clipBatchText.value)
  return count ? `已识别 ${count} 个编码${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
/** 手动输入 Clip 编码：清空批量态 */
const onClipNoInput = (value: string | number) => {
  clipNos.value = []
  filters.clipNo = String(value)
}
const openClipNoBatch = () => {
  clipBatchText.value = clipNos.value.length ? clipNos.value.join('\n') : filters.clipNo
  clipBatchVisible.value = true
}
const confirmClipNoBatch = () => {
  const codes = parseCodes(clipBatchText.value)
  if (!codes.length) {
    message.warning('请输入至少一个 Clip 编码')
    return
  }
  clipNos.value = codes
  // 批量态优先于单值输入：清空单值，避免 URL 残留旧条件绕开批量筛选
  filters.clipNo = ''
  clipBatchVisible.value = false
  message.success(`已按 ${codes.length} 个 Clip 编码查询`)
  handleQuery()
}
// ── 业务来源 ID 批量查询弹窗 ─────────────────────────
const sourceRefBatchVisible = ref(false)
const sourceRefBatchText = ref('')
const sourceRefBatchStat = computed(() => {
  const { count, dup } = countCodes(sourceRefBatchText.value)
  return count ? `已识别 ${count} 个 ID${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
/** 手动输入业务来源 ID：清空批量态 */
const onSourceRefIdInput = (value: string | number) => {
  sourceRefIdList.value = []
  filters.sourceRefIds = String(value)
}
const openSourceRefIdBatch = () => {
  sourceRefBatchText.value = sourceRefIdList.value.length
    ? sourceRefIdList.value.join('\n')
    : filters.sourceRefIds
  sourceRefBatchVisible.value = true
}
const confirmSourceRefIdBatch = () => {
  const ids = parseCodes(sourceRefBatchText.value)
  if (!ids.length) {
    message.warning('请输入至少一个业务来源 ID')
    return
  }
  sourceRefIdList.value = ids
  // 批量态优先于单值输入：清空单值，避免 URL 残留旧条件绕开批量筛选
  filters.sourceRefIds = ''
  sourceRefBatchVisible.value = false
  message.success(`已按 ${ids.length} 个业务来源 ID 查询`)
  handleQuery()
}
// ── 数据来源 ID 批量查询弹窗 ─────────────────────────
const cutSourceBatchVisible = ref(false)
const cutSourceBatchText = ref('')
const cutSourceBatchStat = computed(() => {
  const { count, dup } = countCodes(cutSourceBatchText.value)
  return count ? `已识别 ${count} 个 ID${dup > 0 ? `（已自动去重 ${dup} 个）` : ''}` : ''
})
/** 手动输入数据来源 ID：清空批量态 */
const onCutSourceIdInput = (value: string | number) => {
  cutSourceIdList.value = []
  filters.cutSourceIds = String(value)
}
const openCutSourceIdBatch = () => {
  cutSourceBatchText.value = cutSourceIdList.value.length
    ? cutSourceIdList.value.join('\n')
    : filters.cutSourceIds
  cutSourceBatchVisible.value = true
}
const confirmCutSourceIdBatch = () => {
  const ids = parseCodes(cutSourceBatchText.value)
  if (!ids.length) {
    message.warning('请输入至少一个数据来源 ID')
    return
  }
  cutSourceIdList.value = ids
  // 批量态优先于单值输入：清空单值，避免 URL 残留旧条件绕开批量筛选
  filters.cutSourceIds = ''
  cutSourceBatchVisible.value = false
  message.success(`已按 ${ids.length} 个数据来源 ID 查询`)
  handleQuery()
}
const handlePrevPage = () => {
  if (!hasPrev.value) return
  page.pageNum = Math.max(1, page.pageNum - 1)
  loadData(false, 'PREV')
}
const handleNextPage = () => {
  if (!hasMore.value) return
  page.pageNum += 1
  loadData(false, 'NEXT')
}
const handlePageSizeChange = () => {
  page.pageNum = 1
  loadData(true)
}
const handleSortChange = ({
  prop,
  order
}: {
  prop: string
  order?: 'ascending' | 'descending'
}) => {
  sort.field = order ? prop : ''
  sort.direction = order === 'ascending' ? 'ASC' : order === 'descending' ? 'DESC' : undefined
  page.pageNum = 1
  loadData(false)
}
const resetQuery = () => {
  resetSearchUrl()
  Object.assign(filters, {
    clipNo: '',
    vehicleIds: '',
    pingcode: '',
    sourceTypes: [],
    sourceRefIds: '',
    cutSourceType: undefined,
    cutSourceIds: '',
    qualityStatus: undefined,
    processStatus: 'STANDARDIZED',
    artifactTypes: [],
    lifecycleStatus: undefined,
    taskType: [],
    resultSources: [],
    labelingStatus: undefined,
    datasetStatus: undefined
  })
  pingcodes.value = []
  clipNos.value = []
  sourceRefIdList.value = []
  cutSourceIdList.value = []
  tagGroups.value = []
  sort.field = ''
  sort.direction = undefined
  page.pageNum = 1
  setDatePreset('6months')
  // 重置会清空全部筛选条件，常用查询的选中态必须同步清掉，
  // 否则按钮继续高亮、再点一次会把旧条件回填回来。
  commonQueryRef.value?.resetActive()
  loadData(true)
}

const tagChips = computed(() => buildTagChips(tagGroups.value))
const tagConditionCount = computed(
  () => tagChips.value.filter((chip) => chip.kind === 'condition').length
)
const applyTagGroups = (groups: TagGroupDraft[]) => {
  tagGroups.value = groups
}
const removeChip = (conditionId: string) => {
  tagGroups.value = removeTagCondition(tagGroups.value, conditionId)
}

const formatNumber = (value: number) => Number(value || 0).toLocaleString('zh-CN')
const formatDuration = (seconds?: number) => (seconds == null ? '-' : `${seconds} 秒`)
const formatTimestamp = (value?: number) => {
  if (value == null) return '-'
  const timestamp = value < 1_000_000_000_000 ? value * 1000 : value
  return formatDate(new Date(timestamp))
}
const queryMessages = computed(
  () =>
    [...queryErrors.value, ...queryWarnings.value]
      .map((item) => item.message)
      .filter(Boolean) as string[]
)
const hasQueryErrors = computed(() => queryErrors.value.length > 0)
const openDetail = (row: ClipVO) => {
  currentClipNo.value = row.clipNo || ''
  detailVisible.value = true
}
const getTagDisplayItems = (row: ClipVO) => {
  if (row.tagDetails?.length) {
    return row.tagDetails.map(
      (tag) => tag.tagValue || tag.tagName || tag.tagCode || '-'
    )
  }
  return row.tags || []
}

/** 将 labelStatus 对象转为 [{ key, status, gtPath, deliveryDate }] 列表 */
const getLabelProjectItems = (row: ClipVO) => {
  const ls = row.labelStatus
  if (!ls || typeof ls !== 'object') return []
  return Object.entries(ls).map(([key, value]) => ({
    key,
    status: value?.status,
    gtPath: value?.gtPath,
    deliveryDate: value?.deliveryDate
  }))
}

const openTagDetail = (row: ClipVO, initialTab: 'summary' | 'hit-frame' = 'summary') => {
  tagDetailInitialTab.value = initialTab
  tagDetailRow.value = row
  /** 命中帧 tab 仅在查询级开关开启且 Clip 有效时展示，条件随打开时点冻结 */
  tagDetailHitFrameRequest.value =
    tagFrameRangeAvailable.value && row.clipNo
      ? {
          clipNo: row.clipNo,
          collectTime: buildTimeRange(),
          tagFilter: serializeTagGroups(tagGroups.value)
        }
      : undefined
  tagDetailVisible.value = true
}

/** 复制到剪贴板 */
const handleCopy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

/** 打开 Clip Viewer：跳转到查看器，raw 为 Clip 路径 */
const openClipViewer = (row: ClipVO) => {
  if (!row.clipPath) return
  const base = import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  window.open(`${base}?src=standard&raw=${encodeURIComponent(row.clipPath)}`)
}

const handleMoreAction = (command: string, row: ClipVO) => {
  if (command !== 'eval-config' || !row.clipId) return
  if ((row.preheatStatus || '').toUpperCase() !== 'READY') {
    message.warning('数据未预热到仿真平台')
    return
  }
  clipEvalConfigDialogRef.value?.open({ clipId: row.clipId, clipNo: row.clipNo })
}

// 产物清单
const artifactVisible = ref(false)
const artifactLoading = ref(false)
const artifactGroups = ref<ClipApi.ClipArtifactGroupRespVO[]>([])
const artifactTotal = ref(0)
const openArtifacts = async (row: ClipVO) => {
  artifactVisible.value = true
  artifactGroups.value = []
  artifactTotal.value = 0
  artifactLoading.value = true
  try {
    const data = await ClipApi.getClipArtifacts(row.clipId as string)
    artifactGroups.value = data
    artifactTotal.value = data.reduce((sum, g) => sum + (g.items?.length || 0), 0)
  } catch {
    message.error('产物清单加载失败')
  } finally {
    artifactLoading.value = false
  }
}
const artifactStatusType = (status: string) => {
  const map: Record<string, string> = {
    AVAILABLE: 'success',
    EXPIRED: 'info',
    CORRUPTED: 'danger',
    DEPRECATED: 'warning'
  }
  return (map[status] || 'info') as
    | 'success'
    | 'info'
    | 'warning'
    | 'danger'
    | 'primary'
    | undefined
}

// BagFile
const bagFileVisible = ref(false)
const bagFileLoading = ref(false)
const bagFileList = ref<ClipApi.ClipBagFileRefRespVO[]>([])
const bagFileRow = ref<ClipVO | null>(null)
const openBagFile = async (row: ClipVO) => {
  bagFileVisible.value = true
  bagFileRow.value = row
  bagFileList.value = []
  bagFileLoading.value = true
  try {
    bagFileList.value = await ClipApi.getClipBagFileRefs(row.clipId as string)
  } catch {
    message.error('BagFile 关联加载失败')
  } finally {
    bagFileLoading.value = false
  }
}

/** 相对天数 → 检索页时间快捷项；与 openSaveMiningTask 的 preset→relativeDays 映射互逆（昨日与今日都折算为 1，取今日） */
const RELATIVE_DAYS_TO_PRESET: Record<number, string> = {
  1: 'today',
  7: '7days',
  30: '30days',
  90: '3months',
  180: '6months'
}

/** 消费「挖掘任务 → 查看命中」携带的预设条件，返回是否有 preset */
const applySearchPreset = async (): Promise<boolean> => {
  const presetStore = useClipSearchPresetStore()
  if (presetStore.miningTaskId == null) return false
  const { collectTime, metadataFilter, tagFilter, resultSources } = presetStore
  if (collectTime?.start && collectTime?.end) {
    const start = new Date(collectTime.start)
    const end = new Date(collectTime.end)
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      dateRange.value = [start, end]
      datePreset.value = 'custom'
    }
  } else if (typeof collectTime?.days === 'number' && collectTime.days > 0) {
    // 相对时间「近 N 天」：执行时由后端以执行日为终点物化；查看命中时以当日为终点复现
    const preset = RELATIVE_DAYS_TO_PRESET[collectTime.days]
    if (preset) {
      setDatePreset(preset)
    } else {
      const today = new Date()
      const start = startOfDay(today)
      start.setDate(start.getDate() - (collectTime.days - 1))
      dateRange.value = [start, endOfDay(today)]
      datePreset.value = 'custom'
    }
  }
  if (metadataFilter) {
    if (metadataFilter.vehicleIds?.length) filters.vehicleIds = metadataFilter.vehicleIds.join(' ')
    if (metadataFilter.sourceTypes?.length) filters.sourceTypes = [...metadataFilter.sourceTypes]
    if (metadataFilter.sourceRefIds?.length) {
      sourceRefIdList.value = [...metadataFilter.sourceRefIds]
      filters.sourceRefIds = ''
    }
    if (metadataFilter.cutSourceType) filters.cutSourceType = metadataFilter.cutSourceType
    if (metadataFilter.cutSourceIds?.length) {
      cutSourceIdList.value = [...metadataFilter.cutSourceIds]
      filters.cutSourceIds = ''
    }
    filters.qualityStatus = undefined
    filters.processStatus = 'STANDARDIZED'
    if (metadataFilter.artifactTypes?.length) filters.artifactTypes = [...metadataFilter.artifactTypes]
    if (metadataFilter.lifecycleStatus) filters.lifecycleStatus = metadataFilter.lifecycleStatus
    if (metadataFilter.labelingStatus !== undefined) filters.labelingStatus = metadataFilter.labelingStatus
    if (metadataFilter.datasetStatus !== undefined) filters.datasetStatus = metadataFilter.datasetStatus
    if (metadataFilter.taskTypeList?.length) filters.taskType = [...metadataFilter.taskTypeList]
    if (metadataFilter.pingcodes?.length) pingcodes.value = [...metadataFilter.pingcodes]
    // 快照里单个 Clip 编码是 clipNo 字符串（批量态才是 clipNos 数组），两种形态都要回填
    if (metadataFilter.clipNo) filters.clipNo = metadataFilter.clipNo
    if (metadataFilter.clipNos?.length) clipNos.value = [...metadataFilter.clipNos]
  }
  if (resultSources?.length) filters.resultSources = [...resultSources]
  const groups = await deserializeTagGroups(tagFilter)
  if (groups.length) tagGroups.value = groups
  presetStore.clear()
  return true
}

// ── 数据导出：Clip 列表 / 标签汇总，File System Access 流式 CSV + 内存兜底 ──
const {
  confirmVisible: exportConfirmVisible,
  exportType,
  scope: exportScope,
  streamSupported: exportStreamSupported,
  progressVisible: exportProgressVisible,
  running: exportRunning,
  doneCount: exportDoneCount,
  totalCount: exportTotalCount,
  failedClipCount: exportFailedCount,
  percentage: exportPercentage,
  openExport,
  confirmExport,
  cancelExport
} = useClipExport({
  buildCondition: () => ({
    collectTime: buildTimeRange(),
    metadataFilter: buildMetadataFilter(),
    tagFilter: serializeTagGroups(tagGroups.value),
    resultSources: buildResultSources(),
    sort: sort.field && sort.direction ? [{ field: sort.field, direction: sort.direction }] : []
  }),
  getTotal: () => total.value,
  getSelectedClips: () => selectedClips.value,
  formatQualityStatus: qualityStatusLabel,
  formatTimestamp
})
const exportTypeLabel = computed(() =>
  exportType.value === 'list'
    ? 'Clip 列表（Clip 编号、车辆 ID、业务来源 ID、质量状态、标注项目、Clip 路径、开始时间、结束时间）'
    : 'Clip 标签汇总（每个 Clip 的标签值、打标级别与帧区间明细）'
)
const exportScopeText = computed(() =>
  exportScope.value === 'selected'
    ? `已圈选的 ${selectedClips.value.length} 个 Clip`
    : `当前检索条件命中的全部 Clip（约 ${formatNumber(total.value)} 条）`
)
const handleExportCommand = (command: string | number | object) => {
  if (command === 'searchJson') {
    void handleExportSearchJson()
    return
  }
  openExport(command === 'tagSummary' ? 'tagSummary' : 'list')
}

const offlineImportVisible = ref(false)
const offlineImportSubmitting = ref(false)
const offlineImportFileName = ref('')
const offlineImportRows = ref<OfflineDatasetImportRow[]>([])
const offlineImportResult = ref<OfflineDatasetImportResult | null>(null)

const openOfflineImport = () => {
  resetOfflineImport()
  offlineImportVisible.value = true
}

const resetOfflineImport = () => {
  offlineImportSubmitting.value = false
  offlineImportFileName.value = ''
  offlineImportRows.value = []
  offlineImportResult.value = null
}

const parseOfflineImportRows = (value: unknown): OfflineDatasetImportRow[] => {
  if (!Array.isArray(value)) throw new Error('JSON 顶层内容必须是数组')
  if (!value.length) throw new Error('JSON 数组不能为空')
  if (value.length > 10000) throw new Error('单批最多登记 10000 条数据')
  return value.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`第 ${index + 1} 条数据必须是对象`)
    }
    const item = raw as Record<string, unknown>
    for (const field of ['clip_no', 'ebag_bos_path', 'ebag_path'] as const) {
      if (typeof item[field] !== 'string' || !item[field].trim()) {
        throw new Error(`第 ${index + 1} 条数据缺少必填字段 ${field}`)
      }
    }
    return {
      clip_no: String(item.clip_no).trim(),
      ebag_bos_path: String(item.ebag_bos_path).trim(),
      ebag_path: String(item.ebag_path).trim(),
      gt_bos_path: typeof item.gt_bos_path === 'string' ? item.gt_bos_path : null,
      gt_path: typeof item.gt_path === 'string' ? item.gt_path : null
    }
  })
}

const handleOfflineImportFile = async (uploadFile: UploadFile) => {
  const file = uploadFile.raw
  if (!file) return
  offlineImportResult.value = null
  offlineImportRows.value = []
  offlineImportFileName.value = ''
  try {
    const parsed = JSON.parse(await file.text()) as unknown
    offlineImportRows.value = parseOfflineImportRows(parsed)
    offlineImportFileName.value = file.name
  } catch (error) {
    message.error(error instanceof Error ? error.message : 'JSON 文件解析失败')
  }
}

const submitOfflineImport = async () => {
  if (!offlineImportRows.value.length || offlineImportSubmitting.value) return
  offlineImportSubmitting.value = true
  try {
    offlineImportResult.value = await importOfflineDatasetRows(offlineImportRows.value)
    const result = offlineImportResult.value
    if (result.failed > 0) {
      message.warning(`登记完成：成功 ${result.succeeded} 条，失败 ${result.failed} 条`)
    } else {
      message.success(`登记成功，共 ${result.succeeded} 条`)
    }
  } catch (error) {
    message.error(error instanceof Error ? error.message : '长兴数据登记失败')
  } finally {
    offlineImportSubmitting.value = false
  }
}

const downloadOfflineImportRetryRows = () => {
  const rows = offlineImportResult.value?.retryRows || []
  if (!rows.length) return
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `长兴数据登记失败记录-${Date.now()}.json`
  link.click()
  URL.revokeObjectURL(url)
}


// ── 仿真导出（JSON）：游标分批拉取 /data/clip/export-search（标签条件后端忽略），
// 流式/分块写入单个 JSON 文件，全程内存只持有当前批次，避免大数据量 OOM ──
const EXPORT_SEARCH_BATCH_SIZE = 5000
const searchJsonExporting = ref(false)
const searchJsonProgressVisible = ref(false)
const searchJsonDoneCount = ref(0)
/** 可导出总数：仅首批响应返回（后端已剔除 db3 Clip，与导出行同口径） */
const searchJsonTotalCount = ref<number | undefined>(undefined)
const searchJsonPercentage = computed(() =>
  searchJsonTotalCount.value
    ? Math.min(100, Math.round((searchJsonDoneCount.value / searchJsonTotalCount.value) * 100))
    : 0
)
/** 取消标记：循环每批边界检查，优雅终止并丢弃半成品文件 */
const searchJsonCancelRequested = ref(false)
const cancelSearchJsonExport = () => {
  searchJsonCancelRequested.value = true
}
// 进度弹窗被右上角 X 关闭时同样视为取消
watch(searchJsonProgressVisible, (visible) => {
  if (!visible && searchJsonExporting.value) searchJsonCancelRequested.value = true
})
const handleExportSearchJson = async () => {
  // 勾选导出：圈选了 Clip 时只导出勾选集合（后端按 clipNos 精确匹配，其余筛选条件仍然生效）
  const pickedClipNos = selectedClips.value
    .map((c) => c.clipNo)
    .filter((no): no is string => !!no)
  const scopeTip = pickedClipNos.length
    ? `已勾选 ${pickedClipNos.length} 个 Clip，仅导出勾选集合；`
    : ''
  try {
    await ElMessageBox.confirm(
      `注意：${scopeTip}标签查询条件不参与导出，仅按非标签条件命中；`
        + '导出内容为 ebag 形态 Clip 的编号、PingCode 编号、ebag 路径、GT 路径及任务类型，分批合并写入一份 JSON 文件。',
      '仿真导出',
      { confirmButtonText: '开始导出', cancelButtonText: '取消', type: 'info' }
    )
  } catch {
    return
  }
  searchJsonExporting.value = true
  searchJsonCancelRequested.value = false
  searchJsonDoneCount.value = 0
  searchJsonTotalCount.value = undefined
  searchJsonProgressVisible.value = true
  try {
    const fileName = `simulation_export_clip_${formatToDateTime(new Date()).replace(/[^0-9]/g, '-')}.json`
    const target = await createJsonExportTarget(fileName)
    let cancelled = false
    try {
      let lastClipId = 0
      let first = true
      let exported = 0
      let hasMore = true
      while (hasMore) {
        if (searchJsonCancelRequested.value) {
          cancelled = true
          break
        }
        const queryRequest = buildQueryRequest()
        const resp = await ClipApi.exportSearchClips({
          ...queryRequest,
          // 勾选导出：圈选集合覆盖到 metadataFilter.clipNos；未勾选时保留批量编码筛选
          metadataFilter: {
            ...queryRequest.metadataFilter,
            ...(pickedClipNos.length ? { clipNos: pickedClipNos } : {})
          },
          cursor: { lastClipId, limit: EXPORT_SEARCH_BATCH_SIZE }
        })
        const batch = resp.clips ?? []
        const fragment = JSON.stringify(batch).slice(1, -1)
        if (fragment) {
          await target.append(fragment, first)
          first = false
        }
        exported += batch.length
        searchJsonDoneCount.value = exported
        if (searchJsonTotalCount.value == null && resp.total != null) {
          searchJsonTotalCount.value = resp.total
        }
        // 游标以服务端返回的最后扫描 id 推进；游标未前进（异常响应）时终止，防死循环
        const nextClipId = resp.lastClipId
        hasMore = !!resp.hasMore && nextClipId != null && nextClipId > lastClipId
        lastClipId = nextClipId ?? lastClipId
      }
      if (cancelled) {
        await target.cancel()
        message.info(`仿真导出已取消，已处理 ${exported} 条`)
      } else {
        await target.finish()
        message.success(`已导出 ${exported} 条仿真清单：${fileName}`)
      }
    } catch (error) {
      await target.cancel()
      throw error
    }
  } catch {
    message.error('仿真导出失败，请稍后重试')
  } finally {
    searchJsonExporting.value = false
    searchJsonProgressVisible.value = false
  }
}

onMounted(async () => {
  void loadAnnotationProjects()
  let applied = false
  try {
    applied = await applySearchPreset()
  } catch {
    applied = false
  }
  if (!applied && !savedDateRange) setDatePreset('6months')
  loadData(true)
})

// 页面被 keep-alive 缓存，再次进入（如从挖掘任务点「查看命中」）不会触发 onMounted，
// 需在 onActivated 里消费新带入的 preset；首次激活时 onMounted 已处理，跳过
const activatedOnce = ref(false)
onActivated(async () => {
  if (!activatedOnce.value) {
    activatedOnce.value = true
    return
  }
  const presetStore = useClipSearchPresetStore()
  if (presetStore.miningTaskId == null) return
  try {
    await applySearchPreset()
  } catch {
    return
  }
  loadData(true)
})
</script>

<style scoped>
.data-search-page {
  padding: 0 var(--app-space-4) var(--app-space-20);
}

.filter-card :deep(.el-card__body) {
  padding-bottom: var(--app-space-16);
}

.time-filter-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-16);
}

.filter-label {
  width: 96px;
  flex: 0 0 96px;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  text-align: right;
  white-space: nowrap;
}

.date-range-picker {
  width: 390px !important;
}

.metadata-filter-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--app-space-12) var(--app-space-20);

  @media (min-width: 1920px) {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  @media (max-width: 1280px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @media (max-width: 1024px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.filter-item {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--app-space-8);

  > .el-input,
  > .el-select,
  > .el-date-editor,
  > .el-cascader {
    flex: 1;
    min-width: 0;
  }
}

.filter-item > :deep(.el-select),
.filter-item > :deep(.el-input) {
  min-width: 0;
  flex: 1;
}

/* 批量应用态（PingCode 编号 / Clip 编码）：蓝字 + 浅蓝背景（参照设计稿 pc-applied） */
.filter-item :deep(.el-input.pc-applied .el-input__wrapper) {
  background: var(--app-color-bg-container);
  box-shadow: 0 0 0 1px var(--app-color-primary) inset;
}
.filter-item :deep(.el-input.pc-applied .el-input__inner) {
  color: var(--app-color-primary);
}

/* 批量查询按钮（el-input suffix） */
.filter-item :deep(.pc-batch-btn) {
  height: 22px;
  padding: 0 var(--app-space-8);
  font-size: var(--app-font-size-sm);
  white-space: nowrap;
}
.filter-item :deep(.pc-batch-btn.is-applied) {
  background: var(--app-color-primary);
  color: var(--app-color-white);
  border-radius: var(--app-radius);
}

/* 批量查询弹窗（PingCode 编号 / Clip 编码） */
.pc-batch-hint {
  margin: 0 0 var(--app-space-10);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}
.pc-batch-stat {
  margin-top: var(--app-space-8);
  min-height: 16px;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
}
.pc-batch-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.pc-batch-footer-right {
  display: inline-flex;
  gap: var(--app-space-8);
}

.smart-search-area {
  margin-top: var(--app-space-16);
}

.smart-tabs {
  display: flex;
  border-bottom: 2px solid var(--app-color-border-secondary);
}

.smart-tab {
  display: inline-flex;
  height: 34px;
  padding: 0 var(--app-space-16);
  margin-bottom: calc(-1 * var(--app-space-2));
  color: var(--app-color-text-secondary);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  align-items: center;
  gap: var(--app-space-4);
}

.smart-tab.is-active {
  color: var(--app-color-primary);
  border-bottom-color: var(--app-color-primary);
}

.smart-tab.is-disabled {
  color: var(--app-color-text-tertiary);
  cursor: not-allowed;
}

.smart-tab small {
  font-size: var(--app-font-size-sm);
}

.tab-badge {
  height: 17px;
  min-width: 17px;
  padding: 0 var(--app-space-4);
  font-size: var(--app-font-size-sm);
  line-height: 17px;
  color: var(--app-color-white);
  text-align: center;
  background: var(--app-color-primary);
  border-radius: var(--app-radius);
}

.smart-search-bar {
  display: flex;
  min-height: 42px;
  margin-top: var(--app-space-10);
  overflow: hidden;
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: 1.5px solid var(--app-color-primary);
  border-radius: var(--app-radius);
  box-shadow: var(--app-shadow-none);
  align-items: center;
}

.add-tag-button {
  display: grid;
  width: 42px;
  color: var(--app-color-text-tertiary);
  cursor: pointer;
  background: transparent;
  border: 0;
  align-self: stretch;
  flex: 0 0 42px;
  place-items: center;
}

.add-tag-button:hover {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.tag-chip-list {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
  gap: var(--app-space-6);
  padding: var(--app-space-6) var(--app-space-10) var(--app-space-6) 0;
}

.tag-chip-field {
  margin-right: var(--app-space-6);
  color: var(--app-color-text-tertiary);
}

.tag-group-parenthesis {
  align-self: center;
  font-size: var(--app-font-size-xl);
  line-height: 1;
  color: var(--app-color-text-secondary);
}

.smart-placeholder {
  color: var(--app-color-text-tertiary);
}

.filter-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--app-space-8);
  margin-top: var(--app-space-12);
}

.requirement-context-alert {
  margin-bottom: var(--app-space-16);
}

.query-alert {
  margin-bottom: var(--app-space-16);
}

.panel-header {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-12);
}

.panel-title {
  display: flex;
  align-items: baseline;
  gap: var(--app-space-8);
  font-size: var(--app-font-size-card);
  font-weight: 600;
  color: var(--app-color-text);
}

.panel-title-total {
  font-size: var(--app-font-size-description);
  font-weight: 400;
  color: var(--app-color-text-tertiary);
}

.panel-title-total-num {
  margin: 0 var(--app-space-6);
  font-size: var(--app-font-size-lg);
  font-weight: 600;
  color: var(--app-color-text);
}

.panel-subtitle {
  margin-top: var(--app-space-4);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.panel-header-actions {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
}

.clip-pagination {
  position: relative;
  display: flex;
  padding: var(--app-space-8) 0;
  margin-top: var(--app-space-16);
  align-items: center;
  justify-content: flex-end;
  gap: var(--app-space-12);
}

.pagination-buttons {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
  transform: translate(-50%, -50%);
}

.current-page {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text);
}

.page-size-select {
  width: 130px;
}

.clip-table {
  width: 100%;
  font-size: var(--app-font-size-description);
}

.pick-bar {
  display: flex;
  width: 100%;
  align-items: center;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-12);
  padding: var(--app-space-8) var(--app-space-12);
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-light-5);
  border-radius: var(--app-radius);
}

.pick-bar strong {
  color: var(--app-color-primary);
}

.pick-actions {
  display: flex;
  gap: var(--app-space-8);
  margin-left: auto;
}

.tag-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-4);
  cursor: pointer;
  flex-wrap: wrap;
}

.tag-more {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-2);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-primary);
}

.execution-item {
  padding: var(--app-space-8) 0;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.execution-item:last-child {
  border-bottom: 0;
}

.execution-item > div:first-child {
  display: flex;
  justify-content: space-between;
  color: var(--app-color-text);
}

.timeout-text,
.error-text {
  color: var(--app-color-error);
}

.execution-sql {
  max-height: 200px;
  margin: var(--app-space-6) 0 0;
  padding: var(--app-space-8);
  overflow: auto;
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height-description);
  color: var(--app-code-text);
  white-space: pre-wrap;
  word-break: break-all;
  background: var(--app-code-bg);
  border-radius: var(--app-radius);
}

:deep(.save-task-dialog) {
  border-radius: var(--app-radius);
}

:deep(.save-task-dialog .el-dialog__header) {
  padding: var(--app-space-12) var(--app-space-16);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

:deep(.save-task-dialog .el-dialog__title) {
  font-size: var(--app-font-size);
  font-weight: 600;
}

:deep(.save-task-dialog .el-dialog__body) {
  padding: var(--app-space-16);
}

:deep(.save-task-dialog .el-dialog__footer) {
  padding: var(--app-space-12) var(--app-space-16);
  border-top: 1px solid var(--app-color-border-secondary);
}

.save-task-form :deep(.el-form-item) {
  margin-bottom: var(--app-space-12);
}

.save-task-form :deep(.el-form-item__label) {
  height: auto;
  margin-bottom: var(--app-space-6);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
}

.save-task-form :deep(.el-input__wrapper),
.save-task-form :deep(.el-select__wrapper),
.save-task-form :deep(.el-date-editor) {
  min-height: 30px;
}

.time-mode-group {
  display: flex;
  gap: var(--app-space-16);
}

.time-mode-group small {
  margin-left: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.relative-time-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  width: 100%;
  gap: var(--app-space-8);
}

.schedule-display {
  display: flex;
  align-items: center;
  min-height: 30px;
  padding: 0 var(--app-space-10);
  background: var(--app-color-fill-alter);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.schedule-hint {
  width: 100%;
  margin-top: var(--app-space-6);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
}

.condition-snapshot-item {
  margin-bottom: 0 !important;
}

.save-condition-snapshot {
  display: flex;
  width: 100%;
  min-height: 42px;
  padding: var(--app-space-10) var(--app-space-12);
  background: var(--app-color-fill-alter);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  gap: var(--app-space-4);
  flex-wrap: wrap;
}

.empty-snapshot {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

@media (width <= 1400px) {
  .metadata-filter-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (width <= 1100px) {
  .metadata-filter-grid {
    grid-template-columns: 1fr;
  }

  .time-filter-row {
    flex-wrap: wrap;
  }
}

.join-dialog-body {
  min-height: 200px;
}
.join-mode-label {
  margin-bottom: var(--app-space-8);
  font-weight: 600;
  color: var(--app-color-text);
}
.join-mode-label::before {
  content: '*';
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}
.join-mode-toggle {
  display: flex;
  gap: var(--app-space-10);
  margin-bottom: var(--app-space-12);
}
.join-mode-btn {
  padding: 2px var(--app-space-10);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  transition: all 0.15s;
}
.join-mode-btn:hover {
  border-color: var(--app-color-primary-light-5);
}
.join-mode-btn.is-active {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
}
.join-mode-tip {
  padding: var(--app-space-6) var(--app-space-10);
  margin-bottom: var(--app-space-12);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
}
.join-use-type-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--app-space-10);
  margin-bottom: var(--app-space-20);
}
.join-use-type-hint {
  width: 100%;
  padding: var(--app-space-6) var(--app-space-10);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
}
.join-use-type-label {
  font-weight: 600;
  color: var(--app-color-text);
}
.join-use-type-label::before {
  content: '*';
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}
.join-candidate-list {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  min-height: 120px;
  max-height: 420px;
  overflow: auto;
}
.join-candidate-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-12);
  padding: var(--app-space-10) var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  cursor: pointer;
}
.join-candidate-item:hover {
  border-color: var(--app-color-primary-light-5);
}
.join-candidate-item.is-selected {
  border-color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}
.join-candidate-main {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  min-width: 0;
}
.join-candidate-name {
  font-weight: 600;
  color: var(--app-color-text);
}
.join-candidate-no {
  color: var(--app-color-text-tertiary);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
}
.join-candidate-meta {
  display: flex;
  align-items: center;
  gap: var(--app-space-10);
  flex-shrink: 0;
}
.join-candidate-count {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
}

.action-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}

.clip-path-link {
  color: var(--app-color-primary);
  cursor: pointer;
  text-decoration: none;
}

.clip-path-link:hover {
  text-decoration: underline;
}

.label-project-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-4);
}

.label-project-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
  max-width: 100%;
}

.label-project-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 260px;
}

.label-project-labeling {
  color: var(--app-color-warning);
}

.label-project-date {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-success);
  white-space: nowrap;
}

.dialog-body-scroll {
  max-height: 60vh;
  overflow-y: auto;
  padding-right: var(--app-space-4);
}

.artifact-summary {
  margin-bottom: var(--app-space-12);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.artifact-summary strong {
  color: var(--app-color-primary);
  font-weight: 600;
}

.artifact-group {
  margin-bottom: var(--app-space-12);
}

.artifact-group-header {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  padding: var(--app-space-8) var(--app-space-12);
  background: var(--app-color-fill-tertiary);
  border-radius: var(--app-radius) var(--app-radius) 0 0;
  font-size: var(--app-font-size-description);
  font-weight: 500;
  color: var(--app-color-text);
}

.artifact-group-header .group-count {
  margin-left: auto;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  font-weight: 400;
}

.export-confirm-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-10);
}

.export-info-row {
  display: flex;
  gap: var(--app-space-12);
  font-size: var(--app-font-size-description);
}

.export-info-row > span {
  flex: 0 0 72px;
  color: var(--app-color-text-tertiary);
}

.export-info-row > strong {
  font-weight: 400;
  color: var(--app-color-text);
}

.export-fallback-tip {
  padding: var(--app-space-6) var(--app-space-10);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
  color: var(--app-color-warning);
  background: var(--app-color-warning-bg);
  border-radius: var(--app-radius);
}

.export-progress-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-10);
}

.export-progress-text {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-secondary);
}

.export-progress-failed {
  font-size: var(--app-font-size-description);
  color: var(--app-color-warning);
}

.offline-import-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16);
}

.offline-import-upload {
  width: 100%;
}

.offline-import-upload :deep(.el-upload),
.offline-import-upload :deep(.el-upload-dragger) {
  width: 100%;
}

.offline-import-upload-icon {
  width: 40px;
  height: 40px;
  margin-bottom: var(--app-space-8);
  color: var(--app-color-primary);
}

.offline-import-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--app-space-12);
}

.offline-import-stats > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--app-space-12) var(--app-space-16);
  background: var(--app-color-fill-tertiary);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
}

.offline-import-stats span {
  color: var(--app-color-text-secondary);
}

.offline-import-stats strong {
  font-size: var(--app-font-size-xl);
  color: var(--app-color-text);
}

.offline-import-stats .is-success strong {
  color: var(--app-color-success);
}

.offline-import-stats .is-danger strong {
  color: var(--app-color-error);
}
</style>
