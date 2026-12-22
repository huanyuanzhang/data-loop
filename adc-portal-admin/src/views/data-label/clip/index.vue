<template>
  <!-- 搜索工作栏 -->
  <DataTablePage>
    <template #filter>
      <el-form :model="queryParams" :inline="true" label-width="auto" @submit.prevent>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.taskId')"
          prop="taskId"
        >
          <el-input
            v-model.number="queryParams.taskId"
            :placeholder="t('dataLabelClip.searchPlaceholder.taskId')"
            clearable
            type="number"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.taskName')"
          prop="taskName"
        >
          <el-input
            v-model="queryParams.taskName"
            :placeholder="t('dataLabelClip.searchPlaceholder.taskName')"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.projectCode')"
          prop="projectCode"
        >
          <el-select
            v-model="queryParams.projectCode"
            :placeholder="t('dataLabelClip.searchPlaceholder.projectCode')"
            clearable
            filterable
          >
            <el-option
              v-for="item in projectList"
              :key="item.id"
              :label="`${item.name}（${item.code}）`"
              :value="item.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.projectName')"
          prop="projectName"
        >
          <el-input
            v-model="queryParams.projectName"
            :placeholder="t('dataLabelClip.searchPlaceholder.projectName')"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.batchNo')"
          prop="batchNo"
        >
          <el-input
            v-model="queryParams.batchNo"
            :placeholder="t('dataLabelClip.searchPlaceholder.batchNo')"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.requirementName')"
          prop="requirementName"
        >
          <el-input
            v-model="queryParams.requirementName"
            :placeholder="t('dataLabelClip.searchPlaceholder.requirementName')"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.clipNo')"
        >
          <el-input
            v-model="clipNoInput"
            :placeholder="t('dataLabelClip.searchPlaceholder.clipNoPlaceholder')"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.pingCodeNo')"
        >
          <el-input
            v-model="pingCodeNoInput"
            :placeholder="t('dataLabelClip.searchPlaceholder.pingCodeNoPlaceholder')"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.status')"
        >
          <!-- 状态多选（批量筛选），SQL IN 查询；不折叠，选中项全部平铺展示 -->
          <el-select
            v-model="queryParams.statuses"
            :placeholder="t('dataLabelClip.statusAll')"
            clearable
            multiple
          >
            <el-option :label="t('dataLabelClip.statusParsing')" value="PARSING" />
            <el-option :label="t('dataLabelClip.statusParsed')" value="PARSED" />
            <el-option :label="t('dataLabelClip.statusParseFailed')" value="PARSE_FAILED" />
            <el-option :label="t('dataLabelClip.statusLabeling')" value="LABELING" />
            <el-option :label="t('dataLabelClip.statusLabeled')" value="LABELED" />
            <el-option :label="t('dataLabelClip.statusChecking')" value="CHECKING" />
            <el-option :label="t('dataLabelClip.statusChecked')" value="CHECKED" />
            <el-option :label="t('dataLabelClip.statusReflowed')" value="REFLOWED" />
            <el-option :label="t('dataLabelClip.statusDelivering')" value="DELIVERING" />
            <el-option :label="t('dataLabelClip.statusDelivered')" value="DELIVERED" />
            <el-option :label="t('dataLabelClip.statusDeliveryFailed')" value="DELIVERY_FAILED" />
            <el-option :label="t('dataLabelClip.statusQcing')" value="QCING" />
            <el-option :label="t('dataLabelClip.statusQced')" value="QCED" />
            <el-option :label="t('dataLabelClip.statusPassed')" value="PASSED" />
            <el-option :label="t('dataLabelClip.statusRejected')" value="REJECTED" />
            <el-option :label="t('dataLabelClip.statusInvalid')" value="INVALID" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.sendTime')"
        >
          <el-date-picker
            v-model="sendTimeRange"
            type="datetimerange"
            value-format="YYYY-MM-DDTHH:mm:ss"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="t('dataLabelClip.timeStartPlaceholder')"
            :end-placeholder="t('dataLabelClip.timeEndPlaceholder')"
            clearable
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.reflowTime')"
        >
          <el-date-picker
            v-model="reflowTimeRange"
            type="datetimerange"
            value-format="YYYY-MM-DDTHH:mm:ss"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="t('dataLabelClip.timeStartPlaceholder')"
            :end-placeholder="t('dataLabelClip.timeEndPlaceholder')"
            clearable
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelClip.searchPlaceholder.deliveryDate')"
        >
          <el-date-picker
            v-model="deliveryDateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="t('dataLabelClip.timeStartPlaceholder')"
            :end-placeholder="t('dataLabelClip.timeEndPlaceholder')"
            clearable
          />
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />
            {{ t('dataLabelClip.btnSearch') }}
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />
            {{ t('dataLabelClip.btnReset') }}
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button @click="deliveryRecordMasterVisible = true">
          {{ t('dataLabelClip.btnDeliveryRecordPage') }}
        </el-button>
        <el-button @click="reflowRecordVisible = true">
          {{ t('dataLabelClip.btnReflowRecordPage') }}
        </el-button>
        <el-dropdown trigger="click" class="ml-12px" @command="handleToolbarCommand">
          <el-button plain type="primary">
            {{ t('dataLabelClip.btnMoreActions') }}
            <el-icon class="el-icon--right"><ArrowDown /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="deliver">
                {{ t('dataLabelClip.btnAcceptExport')
                }}<span v-if="selectedRows.length > 0"> ({{ selectedRows.length }})</span>
              </el-dropdown-item>
              <el-dropdown-item command="exportCsv">
                {{ t('dataLabelClip.btnExportCsv')
                }}<span v-if="selectedRows.length > 0"> ({{ selectedRows.length }})</span>
              </el-dropdown-item>
              <el-dropdown-item command="exportOdd">
                {{ t('dataLabelClip.btnExportOdd')
                }}<span v-if="selectedRows.length > 0"> ({{ selectedRows.length }})</span>
              </el-dropdown-item>
              <el-dropdown-item divided command="invalid">
                {{ t('dataLabelClip.btnInvalid')
                }}<span v-if="selectedRows.length > 0"> ({{ selectedRows.length }})</span>
              </el-dropdown-item>
              <el-dropdown-item command="recover">
                {{ t('dataLabelClip.btnInvalidRecover')
                }}<span v-if="selectedRows.length > 0"> ({{ selectedRows.length }})</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table
        :height="tableHeight"
        v-loading="loading"
        :data="list"
        style="width: 100%"
        border
        row-key="id"
        ref="clipTableRef"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="55" align="center" reserve-selection />
        <el-table-column
          :label="t('dataLabelClip.tableColumn.clipNo')"
          align="center"
          min-width="200"
          prop="clipNo"
        />
        <el-table-column
          :label="t('dataLabelClip.tableColumn.taskId')"
          align="center"
          min-width="120"
          prop="taskId"
        >
          <template #default="{ row }">
            <el-button v-if="row.taskId" link type="primary" @click="goTaskList(row)">
              {{ row.taskId }}
            </el-button>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.taskName')"
          align="center"
          min-width="160"
          prop="taskName"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <el-button v-if="row.taskName" link type="primary" @click="goTaskList(row)">
              {{ row.taskName }}
            </el-button>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.projectCode')"
          align="center"
          min-width="120"
          prop="projectCode"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span v-if="row.projectCode">{{ row.projectCode }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.projectName')"
          align="center"
          min-width="160"
          prop="projectName"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span v-if="row.projectName">{{ row.projectName }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.providerName')"
          align="center"
          min-width="120"
          prop="providerName"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span v-if="row.providerName">{{ row.providerName }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.batchNo')"
          align="center"
          min-width="140"
          prop="batchNo"
        >
          <template #default="{ row }">
            <el-button v-if="row.batchNo" link type="primary" @click="goBatchList(row.batchNo)">
              {{ row.batchNo }}
            </el-button>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <!-- PingCode 编号：存量数据由 dm_clip（source_type='PINGCODE'）刷入，后续交付时回写 -->
        <el-table-column
          :label="t('dataLabelClip.tableColumn.pingCodeNo')"
          align="center"
          min-width="120"
          prop="pingCodeNo"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span v-if="row.pingCodeNo">{{ row.pingCodeNo }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.status')"
          align="center"
          min-width="100"
        >
          <template #default="{ row }">
            <!-- 解析失败状态 hover 展示最近一次运行记录的失败原因 -->
            <el-tooltip
              v-if="row.status === 'PARSE_FAILED'"
              :content="row.parseErrorMessage || t('dataLabelClip.parseErrorFallback')"
              placement="top"
              :show-after="300"
            >
              <el-tag class="portal-status-chip" :type="clipStatusTagType(row.status)">{{
                clipStatusLabel(row.status)
              }}</el-tag>
            </el-tooltip>
            <el-tag class="portal-status-chip" v-else :type="clipStatusTagType(row.status)">{{
              clipStatusLabel(row.status)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.frameCount')"
          align="center"
          min-width="90"
          prop="frameCount"
        >
          <template #default="{ row }">
            <span v-if="row.frameCount != null">{{ row.frameCount }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.labelFrameCount')"
          align="center"
          min-width="100"
          prop="labelFrameCount"
        >
          <template #default="{ row }">
            <span v-if="row.labelFrameCount != null">{{ row.labelFrameCount }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <!-- 标签：与数据搜索列表同款——平铺前 2 个，余下 +N（hover 看全部），点击打开完整汇总弹窗 -->
        <el-table-column
          :label="t('dataLabelClip.tableColumn.tags')"
          align="center"
          min-width="140"
        >
          <template #default="{ row }">
            <div
              v-if="clipTagsOf(row).length"
              class="flex flex-wrap items-center justify-center gap-4px cursor-pointer"
              @click="openTagSummary(row)"
            >
              <el-tag
                v-for="(tag, tagIndex) in clipTagsOf(row).slice(0, 2)"
                :key="`${row.clipNo}-${tag}-${tagIndex}`"
                class="portal-status-chip"
                size="small"
                effect="light"
              >{{ tag }}</el-tag>
              <el-tooltip
                :content="clipTagsOf(row).slice(2).join('、')"
                :disabled="clipTagsOf(row).length <= 2"
                placement="top"
              >
                <span
                  v-if="clipTagsOf(row).length > 2"
                  class="flex items-center text-[length:var(--app-font-size-sm)] text-[var(--app-color-primary)]"
                >
                  <Icon icon="ep:collection-tag" class="mr-2px" />
                  +{{ clipTagsOf(row).length - 2 }}
                </span>
              </el-tooltip>
            </div>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.gtVersion')"
          align="center"
          min-width="120"
          prop="gtVersion"
        >
          <template #default="{ row }">
            <span v-if="row.gtVersion">{{ row.gtVersion }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.gtPath')"
          align="center"
          min-width="300"
          prop="gtPath"
        >
          <template #default="{ row }">
            <div v-if="row.gtPath" style="display: flex; align-items: center; gap: var(--app-space-4)">
              <span
                style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1"
              >{{ row.gtPath }}</span
              >
              <el-button link type="primary" size="small" @click="copyPath(row.gtPath)">
                <Icon icon="ep:document-copy" />
              </el-button>
            </div>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.clipRawData')"
          align="center"
          min-width="300"
          prop="clipRawData"
        >
          <template #default="{ row }">
            <div v-if="row.clipRawData" style="display: flex; align-items: center; gap: var(--app-space-4)">
              <span
                style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1"
              >{{ row.clipRawData }}</span
              >
              <el-button link type="primary" size="small" @click="copyPath(row.clipRawData)">
                <Icon icon="ep:document-copy" />
              </el-button>
              <el-button
                link
                type="primary"
                size="small"
                @click="openJsonPreviewDialog(row.clipRawData)"
              >
                <Icon icon="ep:view" />
              </el-button>
            </div>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.labelRawData')"
          align="center"
          min-width="300"
          prop="labelRawData"
        >
          <template #default="{ row }">
            <div v-if="row.labelRawData" style="display: flex; align-items: center; gap: var(--app-space-4)">
              <span
                style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1"
              >{{ row.labelRawData }}</span
              >
              <el-button link type="primary" size="small" @click="copyPath(row.labelRawData)">
                <Icon icon="ep:document-copy" />
              </el-button>
              <el-button
                link
                type="primary"
                size="small"
                @click="openJsonPreviewDialog(row.labelRawData)"
              >
                <Icon icon="ep:view" />
              </el-button>
            </div>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.createTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ formatDate(row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.sendTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span v-if="row.sendTime">{{ formatDate(row.sendTime) }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.reflowTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span v-if="row.reflowTime">{{ formatDate(row.reflowTime) }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.deliveryDate')"
          align="center"
          min-width="120"
        >
          <template #default="{ row }">
            <span v-if="row.deliveryDate">{{ row.deliveryDate }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelClip.tableColumn.updateTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ formatDate(row.updateTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('table.action')" align="center" width="240" fixed="right">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="!row.clipRawData"
              @click="openClipViewer(row)"
            >
              {{ t('dataLabelClip.btnClipViewer') }}
            </el-button>
            <el-button link type="primary" @click="handleGtHistory(row)">
              {{ t('dataLabelClip.btnGtHistory') }}
            </el-button>
            <el-button link type="primary" @click="handleDeliveryRecord(row)">
              {{ t('dataLabelClip.btnDeliveryRecord') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        :page-sizes="[10, 20, 50, 100, 200, 500]"
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 交付弹窗：可输入交付日期（留空按默认规则） -->
  <AppDialog
    v-model="deliveryDialogVisible"
    :title="t('dataLabelClip.acceptExport.dialogTitle')"
    width="460px"
    destroy-on-close
    :loading="(acceptExportLoading)">
    <el-form label-width="90px">
      <el-form-item :label="t('dataLabelClip.acceptExport.clipCount')">
        <span>{{ selectedRows.length }}</span>
      </el-form-item>
      <el-form-item :label="t('dataLabelClip.acceptExport.deliveryPurpose')">
        <el-radio-group v-model="deliveryPurposeInput">
          <el-radio value="PERCEPTION">
            {{ t('dataLabelClip.acceptExport.purposePerception') }}
          </el-radio>
          <el-radio value="SIMULATION">
            {{ t('dataLabelClip.acceptExport.purposeSimulation') }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item :label="t('dataLabelClip.acceptExport.deliveryPipeline')">
        <el-select
          v-model="deliveryPipelineId"
          :placeholder="t('dataLabelClip.acceptExport.selectPipeline')"
          filterable
          clearable
          style="width: 100%"
        >
          <el-option
            v-for="p in pipelineList"
            :key="String(p.id)"
            :label="p.name"
            :value="String(p.id)"
          />
        </el-select>
        <div class="text-[var(--app-color-text-tertiary)]" style="font-size: var(--app-font-size-sm)">
          {{ t('dataLabelClip.acceptExport.pipelineTip') }}
        </div>
      </el-form-item>
      <el-form-item :label="t('dataLabelClip.acceptExport.tagCsvLabel')">
        <div style="display: flex; gap: 8px; align-items: center">
          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            :on-change="onTagCsvChange"
            accept=".csv,text/csv"
          >
            <el-button>{{ t('dataLabelClip.acceptExport.tagCsvSelect') }}</el-button>
          </el-upload>
          <span v-if="tagCsvFileName" style="font-size: var(--app-font-size-sm)">{{ tagCsvFileName }}</span>
          <el-button v-if="tagCsvFileName" link type="danger" @click="clearTagCsv">
            {{ t('dataLabelClip.acceptExport.tagCsvClear') }}
          </el-button>
        </div>
        <div class="text-[var(--app-color-text-tertiary)]" style="font-size: var(--app-font-size-sm)">
          {{ t('dataLabelClip.acceptExport.tagCsvTip') }}
        </div>
      </el-form-item>
      <el-form-item :label="t('dataLabelClip.acceptExport.deliveryDate')">
        <el-date-picker
          v-model="deliveryDateInput"
          type="date"
          value-format="YYYY-MM-DD"
          :placeholder="t('dataLabelClip.acceptExport.datePlaceholder')"
          clearable
          style="width: 100%"
        />
      </el-form-item>
    </el-form>
    <div class="text-[var(--app-color-text-tertiary)]" style="font-size: var(--app-font-size-sm); margin-left: var(--app-space-10)">
      {{ t('dataLabelClip.acceptExport.dateTip') }}
    </div>
    <template #footer>
      <el-button :disabled="(acceptExportLoading)" @click="deliveryDialogVisible = false">
        {{ t('dataLabelClip.acceptExport.btnCancel') }}
      </el-button>
      <el-button :disabled="(acceptExportLoading)" type="primary" :loading="acceptExportLoading" @click="confirmDelivery">
        {{ t('dataLabelClip.acceptExport.btnConfirm') }}
      </el-button>
    </template>
  </AppDialog>

  <!-- JSON 预览弹窗 -->
  <AppDialog
    v-model="jsonPreviewDialogVisible"
    :title="t('dataLabelClip.jsonPreviewDialog.title')"
    width="900px"
  >
    <div v-loading="jsonPreviewLoading" style="max-height: 560px; overflow: auto">
      <pre
        v-if="jsonPreviewContent"
        style="
          margin: 0;
          font-size: var(--app-font-size-sm);
          line-height: var(--app-line-height);
          white-space: pre-wrap;
          word-break: break-all;
        "
      >{{ jsonPreviewContent }}</pre
      >
    </div>
  </AppDialog>

  <!-- GT 历史弹窗 -->
  <AppDialog
    v-model="gtHistoryVisible"
    :title="gtHistoryTitle"
    width="70%"
    top="8vh"
    destroy-on-close
  >
    <!-- Clip 信息卡片 -->
    <el-descriptions :column="3" border class="mb-16px">
      <el-descriptions-item :label="t('dataLabelClip.gtHistoryColumn.clipNo')">
        <el-tag class="portal-status-chip" type="primary">{{ gtHistoryClipNo }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataLabelClip.gtHistoryColumn.projectCode')">
        {{ gtHistoryProjectCode }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataLabelClip.gtHistoryColumn.batchNo')">
        {{ gtHistoryBatchNo }}
      </el-descriptions-item>
    </el-descriptions>

    <!-- GT 历史表格 -->
    <el-table :data="gtHistoryList" v-loading="gtHistoryLoading" style="width: 100%" border>
      <el-table-column
        :label="t('dataLabelClip.gtHistoryColumn.gtVersion')"
        align="center"
        prop="gtVersion"
        width="120"
      >
        <template #default="{ row }">
          <el-tag class="portal-status-chip" type="success" size="small">{{ row.gtVersion }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.gtHistoryColumn.gtPath')"
        align="left"
        prop="gtPath"
        min-width="360"
      >
        <template #default="{ row }">
          <div v-if="row.gtPath" style="display: flex; align-items: center; gap: var(--app-space-4)">
            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1">{{
              row.gtPath
            }}</span>
            <el-button link type="primary" size="small" @click="copyPath(row.gtPath)">
              <Icon icon="ep:document-copy" />
            </el-button>
          </div>
          <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.gtHistoryColumn.batchNo')"
        align="center"
        prop="batchNo"
        width="180"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelClip.gtHistoryColumn.providerCode')"
        align="center"
        prop="providerCode"
        width="120"
      />
      <el-table-column
        :label="t('dataLabelClip.gtHistoryColumn.createTime')"
        align="center"
        width="180"
      >
        <template #default="{ row }">
          <span>{{ formatDate(row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.gtHistoryColumn.createBy')"
        align="center"
        prop="createBy"
        width="120"
      >
        <template #default="{ row }">
          {{ getUserNickname(row.createBy) || '-' }}
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelClip.gtHistoryEmpty')" :image-size="80" />
        </div>
      </template>
    </el-table>
  </AppDialog>

  <!-- 交付记录弹窗 -->
  <AppDialog
    v-model="deliveryRecordVisible"
    :title="deliveryRecordTitle"
    width="960px"
    top="8vh"
    destroy-on-close
  >
    <!-- Clip 信息卡片 -->
    <el-descriptions :column="3" border class="mb-16px">
      <el-descriptions-item :label="t('dataLabelClip.deliveryRecordColumn.clipNo')">
        <el-tag class="portal-status-chip" type="primary">{{ deliveryRecordClipNo }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataLabelClip.deliveryRecordColumn.projectCode')">
        {{ deliveryRecordProjectCode }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataLabelClip.deliveryRecordColumn.deliveryDate')">
        {{ deliveryRecordLatestDate || '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <!-- 交付记录表格 -->
    <el-table
      :data="deliveryRecordList"
      v-loading="deliveryRecordLoading"
      style="width: 100%"
      border
    >
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.deliveryPurpose')"
        align="center"
        prop="deliveryPurpose"
        width="100"
      >
        <template #default="{ row }">
          <el-tag
            v-if="row.deliveryPurpose"
            class="portal-status-chip"
            size="small"
            :type="row.deliveryPurpose === 'SIMULATION' ? 'warning' : 'primary'"
          >
            {{
              row.deliveryPurpose === 'SIMULATION'
                ? t('dataLabelClip.acceptExport.purposeSimulation')
                : t('dataLabelClip.acceptExport.purposePerception')
            }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.deliveryDate')"
        align="center"
        prop="deliveryDate"
        width="120"
      >
        <template #default="{ row }">
          <el-tag class="portal-status-chip" type="success" size="small">{{ row.deliveryDate }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.deliveryStatus')"
        align="center"
        prop="deliveryStatus"
        width="100"
      >
        <template #default="{ row }">
          <el-tag
            class="portal-status-chip"
            size="small"
            :type="row.deliveryStatus === 'FAILED' ? 'danger' : 'success'"
          >
            {{
              row.deliveryStatus === 'FAILED'
                ? t('dataLabelClip.deliveryStatusFailed')
                : t('dataLabelClip.deliveryStatusSuccess')
            }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.tags')"
        align="center"
        min-width="160"
      >
        <template #default="{ row }">
          <template v-if="(row.tags || []).length > 0">
            <el-tag
              v-for="tag in row.tags"
              :key="tag"
              class="mr-4px mb-2px"
              size="small"
              type="info"
            >
              {{ tag }}
            </el-tag>
          </template>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <!-- 推送路径=zip_addr（交付流水线推送后回调回填的产物 zip）；gt_path 快照为交付产物地址，见交付记录主表弹窗明细 -->
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.pushAddr')"
        align="center"
        prop="zipAddr"
        min-width="220"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.zipAddr || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.batchNo')"
        align="center"
        prop="batchNo"
        min-width="180"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.errorMsg')"
        align="center"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span v-if="row.deliveryStatus === 'FAILED' && row.errorMsg">{{ row.errorMsg }}</span>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.createTime')"
        align="center"
        width="180"
      >
        <template #default="{ row }">
          <span>{{ formatDate(row.createTime || '') }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordColumn.createBy')"
        align="center"
        prop="createBy"
        width="120"
      >
        <template #default="{ row }">
          {{ getUserNickname(row.createBy) || '-' }}
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelClip.deliveryRecordEmpty')" :image-size="80" />
        </div>
      </template>
    </el-table>
  </AppDialog>

  <!-- 标签汇总弹窗：复用数据搜索的 Clip 标签查询组件（同 mining 服务 tagSummary 接口） -->
  <ClipTagSummaryDialog
    v-model="tagSummaryVisible"
    :clip-no="tagSummaryClipNo"
    :clip-path="tagSummaryClipPath"
  />

  <!-- 交付记录主表弹窗（操作级，含交付明细子弹窗） -->
  <ClipDeliveryRecordModal v-model="deliveryRecordMasterVisible" />

  <!-- GT 回流记录主表弹窗（操作级，含请求参数查看，便于回溯） -->
  <ClipReflowRecordModal v-model="reflowRecordVisible" />
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, onActivated } from 'vue'
import type { UploadFile } from 'element-plus'
import { ElTable } from 'element-plus'
import { ArrowDown } from '@element-plus/icons-vue'
import { useRoute, useRouter } from 'vue-router'
import * as ClipApi from '@/api/data-label/clip'
import type { ClipRespVO, ClipGtRespVO, ClipDeliveryRecordRespVO } from '@/api/data-label/clip'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO } from '@/api/data-label/project'
import ClipTagSummaryDialog from '@/views/data/mining/search/components/ClipTagSummaryDialog.vue'
import ClipDeliveryRecordModal from './DeliveryRecordModal.vue'
import ClipReflowRecordModal from './ReflowRecordModal.vue'
import * as SliceApi from '@/api/data/slice'
import { getPipelines } from '@/api/label/pipeline'
import type { PipelineItem } from '@/api/label/pipeline'
import { formatDate } from '@/utils/formatTime'
import { useUserNickname } from '@/hooks/web/useUserNickname'

defineOptions({ name: 'DataLabelClipList' })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const message = useMessage()
const { getUserNickname, loadUserNicknameMap } = useUserNickname()

/** 跳转任务列表（按任务名称预填筛选；任务列表无 ID 筛选） */
const goTaskList = (row: ClipRespVO) => {
  router.push({
    path: '/data-labeling/taskManage',
    query: row.taskName ? { name: row.taskName } : {}
  })
}

/** 跳转批次列表（按批次编号预填筛选） */
const goBatchList = (batchNo: string) => {
  router.push({ path: '/data-labeling/taskManage/batch', query: { batchNo } })
}

const loading = ref(true)
const total = ref(0)
const list = ref<ClipRespVO[]>([])
const projectList = ref<ProjectRespVO[]>([])
const selectedRows = ref<ClipRespVO[]>([])
// 表格 ref：清空跨页保留勾选（reserve-selection）用
const clipTableRef = ref<InstanceType<typeof ElTable>>()

// GT 历史弹窗
const gtHistoryVisible = ref(false)
const gtHistoryLoading = ref(false)
const gtHistoryTitle = ref('')
const gtHistoryList = ref<ClipGtRespVO[]>([])
const gtHistoryClipNo = ref('')
const gtHistoryProjectCode = ref('')
const gtHistoryBatchNo = ref('')

// 标签汇总弹窗（复用数据搜索的 Clip 标签查询）
const tagSummaryVisible = ref(false)
const tagSummaryClipNo = ref('')
const tagSummaryClipPath = ref('')

// 行内标签展示：clipNo → 标签列表（列表加载后并行拉取 tagSummary，取去重后的标签值）
const clipTagsMap = ref<Record<string, string[]>>({})

const clipTagsOf = (row: ClipRespVO) => clipTagsMap.value[row.clipNo] || []

/** 打开标签汇总弹窗：clipRawData 作为 clipPath 供帧级标签详情跳转 Clip Viewer */
const openTagSummary = (row: ClipRespVO) => {
  tagSummaryClipNo.value = row.clipNo
  tagSummaryClipPath.value = row.clipRawData || ''
  tagSummaryVisible.value = true
}

/**
 * 批量接口单次最多 50 个 clipNo（超限后端会截断），超出时按 50 个一组分组请求
 */
const TAG_BATCH_SIZE = 50

/**
 * 批量拉取当前页 Clip 的标签（数据搜索同款 tagSummary 批量接口 batchByNo，
 * 每页一次调用而非逐 clip 调用；单组失败不影响其余组；空结果展示 '-'）。
 */
const loadClipTags = async (rows: ClipRespVO[]) => {
  const clipNos = rows.map((row) => row.clipNo)
  if (clipNos.length === 0) {
    clipTagsMap.value = {}
    return
  }
  // 按 50 个一组拆分后并行请求（当前页 10 条实际只发 1 次）
  const groups: string[][] = []
  for (let i = 0; i < clipNos.length; i += TAG_BATCH_SIZE) {
    groups.push(clipNos.slice(i, i + TAG_BATCH_SIZE))
  }
  const results = await Promise.allSettled(
    groups.map((batch) => SliceApi.getClipTagSummaryBatch(batch))
  )
  const map: Record<string, string[]> = {}
  // 未返回的 clip（接口跳过不存在的编号）也置空数组，保证列内展示 '-'
  clipNos.forEach((clipNo) => {
    map[clipNo] = []
  })
  results.forEach((res) => {
    if (res.status !== 'fulfilled') {
      return
    }
    ;(res.value || []).forEach((summary) => {
      if (!summary?.clipNo) {
        return
      }
      const tags: string[] = []
      ;(summary.groups || []).forEach((group) => {
        const label = group.tagValue || group.tagName || group.tagCode
        if (label && !tags.includes(label)) {
          tags.push(label)
        }
      })
      map[summary.clipNo] = tags
    })
  })
  clipTagsMap.value = map
}

const queryParams = reactive<ClipApi.ClipPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  taskId: undefined,
  requirementId: undefined,
  requirementName: '',
  taskName: '',
  projectCode: undefined,
  projectName: '',
  batchNo: '',
  clipNos: [],
  pingCodeNos: [],
  statuses: []
})

// 时间/日期范围筛选（查询时拆解到 queryParams 的 Start/End 字段）
const sendTimeRange = ref<[string, string] | null>(null)
const reflowTimeRange = ref<[string, string] | null>(null)
const deliveryDateRange = ref<[string, string] | null>(null)

/** Clip 编号批量输入（逗号/换行分隔），查询时拆解到 queryParams.clipNos */
const clipNoInput = ref('')

/** Clip 编号输入 → 数组 */
const applyClipNoInput = () => {
  queryParams.clipNos = clipNoInput.value
    .split(/[,，;；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/** PingCode 编号批量输入（逗号/换行分隔），查询时拆解到 queryParams.pingCodeNos */
const pingCodeNoInput = ref('')

/** PingCode 编号输入 → 数组 */
const applyPingCodeNoInput = () => {
  queryParams.pingCodeNos = pingCodeNoInput.value
    .split(/[,，;；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/** 时间范围 → 查询参数（起/止） */
const applyTimeRange = () => {
  queryParams.sendTimeStart = sendTimeRange.value?.[0]
  queryParams.sendTimeEnd = sendTimeRange.value?.[1]
  queryParams.reflowTimeStart = reflowTimeRange.value?.[0]
  queryParams.reflowTimeEnd = reflowTimeRange.value?.[1]
  queryParams.deliveryDateStart = deliveryDateRange.value?.[0]
  queryParams.deliveryDateEnd = deliveryDateRange.value?.[1]
}

/** Clip 状态 Tag 类型 */
const clipStatusTagType = (
  status: string
): 'primary' | 'success' | 'warning' | 'info' | 'danger' => {
  const map: Record<string, 'primary' | 'success' | 'warning' | 'info' | 'danger'> = {
    PARSING: 'primary',
    PARSED: 'success',
    PARSE_FAILED: 'danger',
    LABELING: 'warning',
    LABELED: 'success',
    CHECKING: 'warning',
    CHECKED: 'success',
    REFLOWED: 'primary',
    DELIVERING: 'warning',
    DELIVERED: 'success',
    DELIVERY_FAILED: 'danger',
    QCING: 'warning',
    QCED: 'success',
    PASSED: 'success',
    REJECTED: 'danger',
    INVALID: 'info'
  }
  return map[status] || 'info'
}

/** Clip 状态文本 */
const clipStatusLabel = (status: string) => {
  const map: Record<string, string> = {
    PARSING: t('dataLabelClip.statusParsing'),
    PARSED: t('dataLabelClip.statusParsed'),
    PARSE_FAILED: t('dataLabelClip.statusParseFailed'),
    LABELING: t('dataLabelClip.statusLabeling'),
    LABELED: t('dataLabelClip.statusLabeled'),
    CHECKING: t('dataLabelClip.statusChecking'),
    CHECKED: t('dataLabelClip.statusChecked'),
    REFLOWED: t('dataLabelClip.statusReflowed'),
    DELIVERING: t('dataLabelClip.statusDelivering'),
    DELIVERED: t('dataLabelClip.statusDelivered'),
    DELIVERY_FAILED: t('dataLabelClip.statusDeliveryFailed'),
    QCING: t('dataLabelClip.statusQcing'),
    QCED: t('dataLabelClip.statusQced'),
    PASSED: t('dataLabelClip.statusPassed'),
    REJECTED: t('dataLabelClip.statusRejected'),
    INVALID: t('dataLabelClip.statusInvalid')
  }
  return map[status] || status
}

/** 查询列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, {
  onRestore: () => {
    // URL 还原的 clipNos / pingCodeNos 数组回填到输入框，避免刷新后丢筛选条件
    clipNoInput.value = (queryParams.clipNos || []).join(', ')
    pingCodeNoInput.value = (queryParams.pingCodeNos || []).join(', ')
    void getList()
  }
})

const getList = async () => {
  applyClipNoInput()
  applyPingCodeNoInput()
  applyTimeRange()
  syncTableToUrl()
  loading.value = true
  try {
    const res = await ClipApi.getClipPage(queryParams)
    list.value = res.data?.list || []
    total.value = res.data?.total || 0
    // 行内标签平铺展示：并行拉取当前页 Clip 的标签（不阻塞列表渲染）
    void loadClipTags(list.value)
  } finally {
    loading.value = false
  }
}

/** 加载项目列表（下拉筛选用） */
const loadProjectList = async () => {
  try {
    const res = await ProjectApi.getProjectPage({ pageNo: 1, pageSize: 100 })
    projectList.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 搜索 */
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

/** 重置（保留从 URL 预填的 batchNo / requirementId / requirementName） */
const resetQuery = () => {
  resetTableState()
  // 重置时清空所有筛选条件；如果 URL 带 batchNo / requirementId / requirementName，重新预填
  const fixedBatchNo = route.query.batchNo ? String(route.query.batchNo) : ''
  const fixedRequirementId = route.query.requirementId
    ? Number(route.query.requirementId)
    : undefined
  const fixedRequirementName = route.query.requirementName
    ? String(route.query.requirementName)
    : ''
  queryParams.taskId = undefined
  queryParams.taskName = ''
  queryParams.projectCode = undefined
  queryParams.projectName = ''
  queryParams.batchNo = fixedBatchNo
  queryParams.requirementId = fixedRequirementId
  queryParams.requirementName = fixedRequirementName
  queryParams.clipNos = []
  clipNoInput.value = ''
  queryParams.pingCodeNos = []
  pingCodeNoInput.value = ''
  queryParams.statuses = []
  sendTimeRange.value = null
  reflowTimeRange.value = null
  deliveryDateRange.value = null
  // 重置同时清空跨页保留的勾选（与交付/导出/标记/恢复后的清空逻辑一致）
  clearClipSelection()
  queryParams.pageNo = 1
  getList()
}

/** 打开 Clip Viewer：跳转到标注查看器，raw 为 Clip 原始数据地址 */
const openClipViewer = (row: ClipRespVO) => {
  if (!row.clipRawData) return
  const base =
    import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  window.open(`${base}?src=label&raw=${row.clipRawData}`)
}

/** 查看 Clip GT 历史记录 */
const handleGtHistory = async (row: ClipRespVO) => {
  gtHistoryVisible.value = true
  gtHistoryTitle.value = `${t('dataLabelClip.gtHistoryTitle')} - ${row.clipNo}`
  gtHistoryClipNo.value = row.clipNo
  gtHistoryProjectCode.value = row.projectCode || ''
  gtHistoryBatchNo.value = row.batchNo || ''
  gtHistoryLoading.value = true
  try {
    const res = await ClipApi.getClipGtHistory(row.projectCode || '', row.clipNo)
    gtHistoryList.value = res.data || []
  } finally {
    gtHistoryLoading.value = false
  }
}

// 交付记录弹窗
const deliveryRecordVisible = ref(false)

// 交付记录主表弹窗（工具栏「交付记录」按钮，操作级列表 + 明细子弹窗）
const deliveryRecordMasterVisible = ref(false)

// GT 回流记录主表弹窗（工具栏「更多操作 → 回流记录」，操作级列表 + 请求参数查看）
const reflowRecordVisible = ref(false)
const deliveryRecordLoading = ref(false)
const deliveryRecordTitle = ref('')
const deliveryRecordClipNo = ref('')
const deliveryRecordProjectCode = ref('')
const deliveryRecordLatestDate = ref('')
const deliveryRecordList = ref<ClipDeliveryRecordRespVO[]>([])

/** 查看 Clip 交付记录 */
const handleDeliveryRecord = async (row: ClipRespVO) => {
  deliveryRecordVisible.value = true
  deliveryRecordTitle.value = `${t('dataLabelClip.deliveryRecordTitle')} - ${row.clipNo}`
  deliveryRecordClipNo.value = row.clipNo
  deliveryRecordProjectCode.value = row.projectCode || ''
  deliveryRecordLatestDate.value = row.deliveryDate || ''
  deliveryRecordLoading.value = true
  try {
    const res = await ClipApi.getClipDeliveryRecords(row.projectCode || '', row.clipNo)
    deliveryRecordList.value = res.data || []
    // 记录按交付时间倒序，第一条即最近一次交付日期（优先于列表行的冗余值）
    if (deliveryRecordList.value.length > 0) {
      deliveryRecordLatestDate.value = deliveryRecordList.value[0].deliveryDate
    }
  } finally {
    deliveryRecordLoading.value = false
  }
}

/** 复制路径到剪贴板 */
const copyPath = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('复制成功')
  } catch {
    message.error('复制失败')
  }
}

// JSON 预览弹窗
const jsonPreviewDialogVisible = ref(false)
const jsonPreviewLoading = ref(false)
const jsonPreviewContent = ref('')

/** 打开 JSON 预览弹窗（拉取链接内容并格式化展示） */
const openJsonPreviewDialog = async (url: string) => {
  jsonPreviewDialogVisible.value = true
  jsonPreviewLoading.value = true
  jsonPreviewContent.value = ''
  try {
    const res = await fetch(url)
    const text = await res.text()
    try {
      jsonPreviewContent.value = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      // 非 JSON 内容原样展示
      jsonPreviewContent.value = text
    }
  } catch {
    jsonPreviewContent.value = t('dataLabelClip.jsonPreviewDialog.loadFailed')
  } finally {
    jsonPreviewLoading.value = false
  }
}

/** 表格勾选变更 */
const handleSelectionChange = (rows: ClipRespVO[]) => {
  selectedRows.value = rows
}

/** 清空跨页保留的勾选（reserve-selection 状态 + selectedRows 兜底置空） */
const clearClipSelection = () => {
  clipTableRef.value?.clearSelection()
  selectedRows.value = []
}

// 交付
const acceptExportLoading = ref(false)
const deliveryDialogVisible = ref(false)
const deliveryDateInput = ref<string | null>(null)
/** 交付用途：PERCEPTION-感知交付（默认），SIMULATION-仿真交付（必选，随请求传给后端） */
const deliveryPurposeInput = ref<'PERCEPTION' | 'SIMULATION'>('PERCEPTION')

/** 交付流水线：可空（空则不触发交付流水线，仅推送 GT 数据集） */
const deliveryPipelineId = ref<string | undefined>(undefined)
/** 标签 CSV 文件内容（列：clip_no, tag；可选；随交付请求传入后端按 clip_no 匹配存入明细 tags） */
const tagCsvContent = ref('')
const tagCsvFileName = ref('')

/** 交付流水线列表（与提交任务同款：直连流水线平台） */
const pipelineList = ref<PipelineItem[]>([])

/** 加载交付流水线列表（打开弹窗时拉一次，失败不阻断交付） */
const loadPipelineList = async () => {
  if (pipelineList.value.length > 0) return
  try {
    pipelineList.value = await getPipelines()
  } catch {
    /* ignore */
  }
}

const exportCsvLoading = ref(false)

/**
 * 导出 CSV：有选中行导出选中（可选导出），否则按当前筛选条件全量导出（默认全量）
 * 后端返回文件流（UTF-8 BOM，Excel 可直接打开），前端 blob 触发下载
 */
const handleExportCsv = async () => {
  exportCsvLoading.value = true
  try {
    // 先同步输入框中的筛选条件到 queryParams（Clip 编号输入 / 时间范围）
    applyClipNoInput()
    applyTimeRange()
    const data: ClipApi.ClipPageReqVO =
      selectedRows.value.length > 0
        ? { pageNo: 1, pageSize: 10, ids: selectedRows.value.map((row) => row.id) }
        : { ...queryParams, pageNo: 1, pageSize: 10 }
    const blob = await ClipApi.exportClipCsv(data)
    // 触发浏览器下载
    const fileName = `clip_list_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.csv`
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
    message.success(t('dataLabelClip.exportCsv.success'))
    clearClipSelection()
  } finally {
    exportCsvLoading.value = false
  }
}

/**
 * 导出 odd 项目 Clip 数据 CSV（多选跨页加入，选中 ids 必传；暂时使用）
 * 后端仅导出 odd 项目 Clip，固定列结构，文件流触发下载
 */
const exportOddLoading = ref(false)
const handleExportOddCsv = async () => {
  if (selectedRows.value.length === 0) {
    message.warning(t('dataLabelClip.acceptExport.noSelection'))
    return
  }
  exportOddLoading.value = true
  try {
    const blob = await ClipApi.exportOddClipCsv({ ids: selectedRows.value.map((row) => row.id) })
    // 触发浏览器下载
    const fileName = `odd_clip_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.csv`
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
    message.success(t('dataLabelClip.exportCsv.success'))
    clearClipSelection()
  } finally {
    exportOddLoading.value = false
  }
}

/** 可标记无效的前置状态（与后端 INVALIDABLE_STATUSES 一致）：仅解析完成 */
const INVALIDABLE_STATUSES = ['PARSED']

/**
 * 标记无效：选中 Clip 批量置为无效（无效 Clip 不参与交付、回流与送标）
 */
const invalidLoading = ref(false)
const handleInvalidClips = async () => {
  if (selectedRows.value.length === 0) {
    message.warning(t('dataLabelClip.acceptExport.noSelection'))
    return
  }
  const illegal = selectedRows.value.filter((row) => !INVALIDABLE_STATUSES.includes(row.status))
  if (illegal.length > 0) {
    message.warning(t('dataLabelClip.invalid.illegalStatus'))
    return
  }
  try {
    await message.confirm(t('dataLabelClip.invalid.confirm', { count: selectedRows.value.length }))
  } catch {
    return
  }
  invalidLoading.value = true
  try {
    await ClipApi.invalidBatchClips({ ids: selectedRows.value.map((row) => row.id) })
    message.success(t('dataLabelClip.invalid.success'))
    clearClipSelection()
    getList()
  } finally {
    invalidLoading.value = false
  }
}

/**
 * 恢复无效：无效 Clip 批量恢复为解析完成
 */
const recoverLoading = ref(false)
const handleRecoverClips = async () => {
  if (selectedRows.value.length === 0) {
    message.warning(t('dataLabelClip.acceptExport.noSelection'))
    return
  }
  const illegal = selectedRows.value.filter((row) => row.status !== 'INVALID')
  if (illegal.length > 0) {
    message.warning(t('dataLabelClip.invalid.illegalRecover'))
    return
  }
  try {
    await message.confirm(t('dataLabelClip.invalid.recoverConfirm', { count: selectedRows.value.length }))
  } catch {
    return
  }
  recoverLoading.value = true
  try {
    await ClipApi.recoverBatchClips({ ids: selectedRows.value.map((row) => row.id) })
    message.success(t('dataLabelClip.invalid.recoverSuccess'))
    clearClipSelection()
    getList()
  } finally {
    recoverLoading.value = false
  }
}

/** 工具栏「更多操作」下拉分发（收敛次要操作，保持工具栏简洁） */
const handleToolbarCommand = (command: string) => {
  switch (command) {
    case 'deliver':
      handleAcceptExport()
      break
    case 'exportCsv':
      void handleExportCsv()
      break
    case 'exportOdd':
      void handleExportOddCsv()
      break
    case 'reflowRecord':
      reflowRecordVisible.value = true
      break
    case 'deliveryRecord':
      deliveryRecordMasterVisible.value = true
      break
    case 'invalid':
      void handleInvalidClips()
      break
    case 'recover':
      void handleRecoverClips()
      break
  }
}

/** 交付：校验勾选后打开交付弹窗（可输入交付日期、选择交付用途与交付流水线） */
const handleAcceptExport = () => {
  if (selectedRows.value.length === 0) {
    message.warning(t('dataLabelClip.acceptExport.noSelection'))
    return
  }
  deliveryDateInput.value = null
  deliveryPurposeInput.value = 'PERCEPTION'
  deliveryPipelineId.value = undefined
  tagCsvContent.value = ''
  tagCsvFileName.value = ''
  void loadPipelineList()
  deliveryDialogVisible.value = true
}

/** 读取选中的 tag_csv 文件文本（列：clip_no, tag） */
const onTagCsvChange = async (file: UploadFile) => {
  const raw = file.raw
  if (!raw) return
  try {
    tagCsvContent.value = await raw.text()
    tagCsvFileName.value = file.name
  } catch {
    message.error(t('dataLabelClip.acceptExport.tagCsvReadFail'))
  }
}

/** 清除已选标签 CSV */
const clearTagCsv = () => {
  tagCsvContent.value = ''
  tagCsvFileName.value = ''
}

/** 确认交付：将选中 Clip 的真值数据交付到对应项目的 GT 数据集（按项目编码分组处理）
 * 标签仅取 tag_csv 文件按 clip_no 匹配的结果，随请求传入存入交付记录明细 */
const confirmDelivery = async () => {
  acceptExportLoading.value = true
  try {
    const ids = selectedRows.value.map((row) => row.id)
    const res = await ClipApi.acceptExportClips({
      ids,
      deliveryDate: deliveryDateInput.value || undefined,
      deliveryPurpose: deliveryPurposeInput.value,
      pipelineId: deliveryPipelineId.value || undefined,
      tagCsv: tagCsvContent.value || undefined
    })
    const results = res.data || []
    const failList = results.filter((item) => !item.success)
    if (failList.length === 0) {
      message.success(t('dataLabelClip.acceptExport.success'))
    } else {
      const failMsg = failList
        .map(
          (item) =>
            `${item.projectCode}: ${item.errorMsg || t('dataLabelClip.acceptExport.unknownError')}`
        )
        .join('；')
      message.error(t('dataLabelClip.acceptExport.fail', { fail: failMsg }))
    }
    deliveryDialogVisible.value = false
    clearClipSelection()
    getList()
  } finally {
    acceptExportLoading.value = false
  }
}

/** 从路由参数初始化 batchNo / taskId / requirementId / requirementName */
const initFromRoute = () => {
  const batchNo = route.query.batchNo
  if (batchNo) {
    queryParams.batchNo = String(batchNo)
  }
  const taskId = route.query.taskId
  if (taskId) {
    queryParams.taskId = Number(taskId)
  }
  const requirementId = route.query.requirementId
  if (requirementId) {
    queryParams.requirementId = Number(requirementId)
  }
  const requirementName = route.query.requirementName
  if (requirementName) {
    queryParams.requirementName = String(requirementName)
  }
}

onMounted(() => {
  initFromRoute()
  loadProjectList()
  getList()
  loadUserNicknameMap()
})

onActivated(() => {
  initFromRoute()
  loadProjectList()
  getList()
})
</script>
