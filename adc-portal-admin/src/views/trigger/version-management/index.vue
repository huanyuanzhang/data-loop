<template>
  <div>
    <ContentWrap v-if="!embedded">
      <el-form ref="queryFormRef" :model="queryParams" inline class="trigger-query-form">
        <el-form-item label="配置 ID" prop="configId"
        ><el-input
          v-model="queryParams.configId"
          placeholder="请输入配置 ID"
          clearable
          class="!w-200px"
          @keyup.enter="handleQuery"
        /></el-form-item>
        <el-form-item label="版本号" prop="version"
        ><el-input-number
          v-model="queryParams.version"
          placeholder="请输入版本号"
          :min="1"
          controls-position="right"
          class="!w-140px"
        /></el-form-item>
        <el-form-item label="状态" prop="status"
        ><el-select
          v-model="queryParams.status"
          clearable
          multiple
          collapse-tags
          :max-collapse-tags="1"
          placeholder="请选择状态"
          class="!w-220px"
        ><el-option
          v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS)"
          :key="item.value"
          :label="item.label"
          :value="item.value" /></el-select
        ></el-form-item>
        <el-form-item label="创建人" prop="creator"
        ><el-input
          v-model="queryParams.creator"
          clearable
          placeholder="请输入创建人"
          class="!w-160px"
        /></el-form-item>
        <el-form-item label="创建时间"
        ><el-date-picker
          v-model="timeRange"
          type="datetimerange"
          :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
          value-format="YYYY-MM-DD HH:mm:ss"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          class="!w-360px"
        /></el-form-item>
        <el-form-item class="trigger-query-form__actions"
        ><el-button type="primary" @click="handleQuery">查询</el-button
        ><el-button @click="resetQuery">重置</el-button
        ><el-button
          type="primary"
          plain
          @click="openCreate"
          v-hasPermi="['trigger:version:create']"
        ><Icon icon="ep:plus" class="mr-5px" />新建版本</el-button
        ></el-form-item
        >
      </el-form>
    </ContentWrap>
    <template v-if="embedded">
      <JsonVersionDiff
        v-if="compareVersion && selectedVersion"
        :left="selectedVersion"
        :right="compareVersion"
        @close="compareVersion = undefined"
      />
      <template v-else>
        <div class="version-page-header" :class="{ 'is-operation-sticky': isInlineForm }">
          <div>
            <div class="version-page-title">{{ isInlineCreating ? '新建版本' : isInlineEditing ? '编辑版本' : '版本详情' }}</div>
            <div class="version-page-tip">{{ isInlineForm ? '完成版本配置后保存，或取消返回只读详情。' : '查看配置的全部版本并切换版本详情。' }}</div>
          </div>
          <div class="version-page-actions">
            <template v-if="isInlineForm">
              <el-button @click="closeVersionEditor">取消</el-button>
              <el-button type="primary" :loading="saving" @click="submitVersionForm">保存</el-button>
            </template>
            <template v-else>
              <el-button
                type="primary"
                @click="openCreate"
                v-hasPermi="['trigger:version:create']"
              >
                <Icon icon="ep:plus" class="mr-5px" />新建版本
              </el-button>
              <el-button @click="emit('close')"><Icon icon="ep:back" class="mr-5px" />返回列表</el-button>
            </template>
          </div>
        </div>

        <ContentWrap>
          <div class="section-title">Trigger 配置基础信息</div>
          <el-descriptions :column="2" border class="config-base-info-table">
            <el-descriptions-item label="配置 ID">{{ config?.configId || '-' }}</el-descriptions-item>
            <el-descriptions-item label="配置名称">{{ config?.configName || '-' }}</el-descriptions-item>
            <el-descriptions-item label="车型">{{ config?.vehicleType || '-' }}</el-descriptions-item>
            <el-descriptions-item label="最新版本">{{ config?.currentVersion == null ? '-' : `V${config.currentVersion}` }}</el-descriptions-item>
            <el-descriptions-item :span="2">
              <template #label>
                <span class="description-label">
                  <span>适用软件版本</span>
                  <el-button
                    v-if="!isInlineEditing && !softwareVersionEditing"
                    link
                    type="primary"
                    class="description-label-edit"
                    @click="startSoftwareVersionEdit"
                  ><Icon icon="ep:edit" />编辑</el-button>
                </span>
              </template>
              <div v-if="isInlineEditing" class="software-version-editor">
                <el-select v-model="createData.softwareVersionCompareOperator" class="compare-operator-select">
                  <el-option v-for="item in compareOperatorOptions" :key="item" :label="item" :value="item" />
                </el-select>
                <el-select v-model="createData.minSoftwareVersion" filterable clearable placeholder="请选择最低版本">
                  <el-option v-for="item in softwareVersionList" :key="item" :label="item" :value="item" />
                </el-select>
                <el-select v-model="createData.softwareVersion" placeholder="请选择适用范围">
                  <el-option v-for="item in softwareVersionOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
              <div v-else-if="softwareVersionEditing" class="software-version-edit-row">
                <div class="software-version-editor">
                  <el-select v-model="softwareVersionForm.softwareVersionCompareOperator" class="compare-operator-select">
                    <el-option v-for="item in compareOperatorOptions" :key="item" :label="item" :value="item" />
                  </el-select>
                  <el-select v-model="softwareVersionForm.minSoftwareVersion" filterable clearable placeholder="请选择最低版本">
                    <el-option v-for="item in softwareVersionList" :key="item" :label="item" :value="item" />
                  </el-select>
                  <el-select v-model="softwareVersionForm.softwareVersion" placeholder="请选择适用范围">
                    <el-option v-for="item in softwareVersionOptions" :key="item.value" :label="item.label" :value="item.value" />
                  </el-select>
                </div>
                <div class="software-version-actions">
                  <el-button @click="cancelSoftwareVersionEdit">取消</el-button>
                  <el-button type="primary" :loading="softwareVersionSaving" @click="saveSoftwareVersion">保存</el-button>
                </div>
              </div>
              <span v-else class="software-version-value">{{ formatApplicableSoftwareVersion(config) }}</span>
            </el-descriptions-item>
            <el-descriptions-item :span="2">
              <template #label>
                <span class="description-label">
                  <span>描述</span>
                  <el-button
                    v-if="!descriptionEditing"
                    link
                    type="primary"
                    class="description-label-edit"
                    @click="startDescriptionEdit"
                  ><Icon icon="ep:edit" />编辑</el-button>
                </span>
              </template>
              <div class="description-editor">
                <template v-if="descriptionEditing">
                  <el-input
                    v-model="descriptionText"
                    type="textarea"
                    :rows="2"
                    maxlength="500"
                    show-word-limit
                    placeholder="请输入配置描述"
                  />
                  <div class="description-actions">
                    <el-button @click="cancelDescriptionEdit">取消</el-button>
                    <el-button
                      type="primary"
                      :loading="descriptionSaving"
                      @click="saveDescription"
                    >保存</el-button>
                  </div>
                </template>
                <template v-else>
                  <span class="description-text">{{ displayedDescription || '-' }}</span>
                </template>
              </div>
            </el-descriptions-item>
          </el-descriptions>
        </ContentWrap>

        <ContentWrap>
          <div class="version-list-header">
            <div class="section-title">Trigger 版本列表</div>
            <div class="version-page-actions">
              <el-dropdown
                trigger="click"
                :disabled="!selectedVersion || compareCandidates.length === 0"
                @command="startVersionCompare"
              >
                <el-button :disabled="!selectedVersion || compareCandidates.length === 0">
                  版本对比<Icon icon="ep:arrow-down" class="ml-5px" />
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="item in compareCandidates"
                      :key="getVersionKey(item)"
                      :command="item"
                    >
                      <span class="compare-version-option">V{{ item.version ?? '-' }}</span>
                      <span>{{ item.createTime ? formatDate(item.createTime) : '-' }}</span>
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <el-button type="primary" plain @click="openImportDialog">
                <Icon icon="ep:upload" class="mr-5px" />导入完整配置 JSON
              </el-button>
            </div>
          </div>
          <div v-loading="loading" class="version-card-list">
            <div v-if="isInlineCreating" class="version-card is-selected version-card--preview">
              <span class="version-badge">V{{ nextVersionNumber }}</span>
              <span class="version-card-status">
                <DictTag :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS" value="draft" />
              </span>
              <span class="version-card-creator">待保存</span>
              <span class="version-card-time">保存后由后端确认版本号</span>
              <span class="version-check"><Icon icon="ep:check" /></span>
            </div>
            <button
              v-for="item in list"
              :key="item.id || `${item.configId}-${item.version}`"
              type="button"
              class="version-card"
              :class="{ 'is-selected': !isInlineCreating && getVersionKey(selectedVersion) === getVersionKey(item) }"
              @click="selectVersion(item)"
            >
              <span class="version-badge">V{{ item.version ?? '-' }}</span>
              <span class="version-card-status">
                <DictTag v-if="item.status" :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS" :value="item.status" />
                <span v-else>-</span>
                <el-tooltip v-if="item.status === 'draft'" content="修改版本状态" placement="top">
                  <el-button
                    link
                    type="primary"
                    :disabled="!item.id"
                    @click.stop="activateVersion(item)"
                  >
                    <Icon icon="ep:edit" />
                  </el-button>
                </el-tooltip>
              </span>
              <span class="version-card-creator">{{ item.creator || '-' }}</span>
              <span class="version-card-time">{{ item.createTime ? formatDate(item.createTime) : '-' }}</span>
              <span class="version-check"><Icon icon="ep:check" /></span>
            </button>
            <el-empty
              v-if="!loading && !list.length && !isInlineCreating"
              class="version-empty"
              description="暂无配置版本"
            />
          </div>
        </ContentWrap>

        <ContentWrap v-if="selectedVersion || isInlineCreating" ref="versionDetailRef">
          <div class="detail-header">
            <div>
              <div class="section-title">{{ isInlineCreating ? '新建版本' : 'Trigger 配置详情' }}</div>
              <div class="embedded-tip">{{ isInlineCreating ? '填写规则与 JSON 配置，保存后自动生成草稿版本。' : `当前查看 V${selectedVersion?.version ?? '-'}` }}</div>
            </div>
            <div v-if="!isInlineForm" class="version-page-actions">
              <el-button
                v-if="selectedVersion?.status === 'draft'"
                @click="openEdit(selectedVersion)"
              >编辑版本</el-button>
              <el-button v-if="selectedVersion" type="primary" :loading="saving" @click="openCopy(selectedVersion)">复制版本</el-button>
            </div>
          </div>
          <el-descriptions v-if="!isInlineCreating && selectedVersion" :column="2" border class="mb-18px">
            <el-descriptions-item label="版本">V{{ selectedVersion.version ?? '-' }}</el-descriptions-item>
            <el-descriptions-item label="Checksum">{{ selectedVersion.checksum || '-' }}</el-descriptions-item>
            <el-descriptions-item label="创建人">{{ selectedVersion.creator || '-' }}</el-descriptions-item>
            <el-descriptions-item label="操作人">{{ selectedVersion.updater || '-' }}</el-descriptions-item>
            <el-descriptions-item label="创建时间">{{ selectedVersion.createTime ? formatDate(selectedVersion.createTime) : '-' }}</el-descriptions-item>
            <el-descriptions-item label="更新时间">{{ selectedVersion.updateTime ? formatDate(selectedVersion.updateTime) : '-' }}</el-descriptions-item>
            <el-descriptions-item label="备注" :span="2">{{ selectedVersion.comment || '-' }}</el-descriptions-item>
          </el-descriptions>
          <template v-if="!isSelectedImportedVersion">
            <div class="config-section">
              <div class="config-section-title">
                <span v-if="isInlineForm" class="required-mark">*</span>Trigger 规则（{{
                  isInlineForm ? createData.triggerIds.length : configRules.length
                }}）
              </div>
              <el-select
                v-if="isInlineForm"
                v-model="createData.triggerIds"
                multiple
                filterable
                collapse-tags
                collapse-tags-tooltip
                :max-collapse-tags="5"
                class="inline-rule-select inline-rule-select--above"
                placeholder="请选择 Trigger 规则（至少一条）"
                @visible-change="handleRuleSelectVisibleChange"
              >
                <template #header>
                  <div class="rule-select-toolbar">
                    <el-checkbox
                      :model-value="isAllRulesSelected"
                      :indeterminate="isRuleSelectionIndeterminate"
                      @change="toggleAllRules"
                    >全选（{{ selectedAvailableRuleCount }}/{{ allRuleIds.length }}）</el-checkbox>
                    <el-button v-if="createData.triggerIds.length" link type="primary" @click="clearAllRules">清空</el-button>
                  </div>
                </template>
                <el-option
                  v-for="item in ruleOptions"
                  :key="item.triggerId"
                  :label="`${item.name} (${item.triggerId})`"
                  :value="item.triggerId"
                >
                  <div class="rule-option">
                    <span class="rule-option__label">{{ item.name }} ({{ item.triggerId }})</span>
                    <span class="rule-option__actions" @click.stop @mousedown.stop @pointerdown.stop>
                      <el-tag class="portal-status-chip" v-if="item.currentVersion != null" type="primary" effect="light" size="small">
                        最新版本 V{{ item.currentVersion }}，{{
                          selectedRuleVersions[item.triggerId] != null ? '当前选择' : '默认选择'
                        }}
                        {{ (selectedRuleVersions[item.triggerId] ?? item.currentActiveVersion) != null
                          ? `V${selectedRuleVersions[item.triggerId] ?? item.currentActiveVersion}`
                          : '-' }}
                      </el-tag>
                      <el-popover
                        v-if="item.currentVersion != null"
                        placement="right-start"
                        :width="360"
                        :visible="
                          editingRuleVersionId === item.triggerId &&
                            editingRuleVersionSource === 'select'
                        "
                        :teleported="true"
                        persistent
                      >
                        <template #reference>
                          <el-button link type="primary" @click.stop="openRuleVersionSelector(item)">
                            <Icon icon="ep:edit" />
                          </el-button>
                        </template>
                        <div
                          v-loading="ruleVersionLoadingId === item.triggerId"
                          @click.stop
                          @mousedown.stop
                          @pointerdown.stop
                        >
                          <div class="rule-version-popover__header">
                            <span>选择规则版本</span>
                            <el-button link type="primary" @click.stop="closeRuleVersionSelector">
                              关闭
                            </el-button>
                          </div>
                          <el-radio-group
                            v-model="selectedRuleVersions[item.triggerId]"
                            class="rule-version-popover__list"
                            @change="handleRuleVersionChange(item.triggerId)"
                          >
                            <el-radio
                              v-for="version in ruleVersionOptions[item.triggerId] || []"
                              :key="version.id || version.version"
                              :value="version.version"
                              :disabled="version.status !== 'effective'"
                            >
                              V{{ version.version }}
                              <el-tag
                                class="portal-status-chip"
                                :type="version.status === 'effective' ? 'success' : 'info'"
                                size="small"
                              >
                                {{ version.status === 'effective' ? '已生效' : '不可选择' }}
                              </el-tag>
                            </el-radio>
                          </el-radio-group>
                        </div>
                      </el-popover>
                    </span>
                  </div>
                </el-option>
              </el-select>
              <ReleaseRuleCards
                v-if="!isInlineForm"
                :rules="configRules"
                :loading="ruleLoading"
                @open="goToRule"
              />
              <el-table v-else v-loading="ruleLoading" :data="editingRuleRows" border>
                <el-table-column label="规则 ID" prop="triggerId" min-width="170" />
                <el-table-column label="规则名称" prop="name" min-width="140" />
                <el-table-column label="最新版本" width="110" align="center">
                  <template #default="{ row }">
                    <el-tag class="portal-status-chip" v-if="row.currentVersion != null" type="primary" effect="light">
                      V{{ row.currentVersion }}
                    </el-tag>
                    <span v-else>-</span>
                  </template>
                </el-table-column>
                <el-table-column label="当前选择版本" width="150" align="center">
                  <template #default="{ row }">
                    <span class="selected-rule-version">
                      <el-tag class="portal-status-chip" v-if="selectedRuleVersions[row.triggerId] != null" type="primary">
                        V{{ selectedRuleVersions[row.triggerId] }}
                      </el-tag>
                      <span v-else>-</span>
                      <el-popover
                        placement="right-start"
                        :width="360"
                        :visible="
                          editingRuleVersionId === row.triggerId &&
                            editingRuleVersionSource === 'table'
                        "
                        :teleported="true"
                        persistent
                      >
                        <template #reference>
                          <el-button link type="primary" @click.stop="openRuleVersionSelector(row, 'table')">
                            <Icon icon="ep:edit" />
                          </el-button>
                        </template>
                        <div v-loading="ruleVersionLoadingId === row.triggerId" @click.stop>
                          <div class="rule-version-popover__header">
                            <span>选择规则版本</span>
                            <el-button link type="primary" @click.stop="closeRuleVersionSelector">
                              关闭
                            </el-button>
                          </div>
                          <el-radio-group
                            v-model="selectedRuleVersions[row.triggerId]"
                            class="rule-version-popover__list"
                            @change="handleRuleVersionChange(row.triggerId)"
                          >
                            <el-radio
                              v-for="version in ruleVersionOptions[row.triggerId] || []"
                              :key="version.id || version.version"
                              :value="version.version"
                              :disabled="version.status !== 'effective'"
                            >
                              V{{ version.version }}
                              <el-tag
                                class="portal-status-chip"
                                :type="version.status === 'effective' ? 'success' : 'info'"
                                size="small"
                              >
                                {{ version.status === 'effective' ? '已生效' : '不可选择' }}
                              </el-tag>
                            </el-radio>
                          </el-radio-group>
                        </div>
                      </el-popover>
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="类型" width="110"><template #default="{ row }"><DictTag v-if="row.triggerType" :type="DICT_TYPE.TRIGGER_DEF_TYPE" :value="row.triggerType" /><span v-else>-</span></template></el-table-column>
                <el-table-column label="优先级" width="100"><template #default="{ row }"><DictTag v-if="row.priority" :type="DICT_TYPE.TRIGGER_PRIORITY" :value="row.priority" /><span v-else>-</span></template></el-table-column>
                <el-table-column label="负责团队" prop="ownerTeam" min-width="120" />
                <el-table-column label="说明" prop="description" min-width="160" show-overflow-tooltip />
                <el-table-column fixed="right" v-if="isInlineForm" label="操作" width="80" align="center">
                  <template #default="{ row }">
                    <el-button link type="danger" @click="removeEditingRule(row.triggerId)">移除</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </div>
            <div class="config-section"><div class="config-section-title">全局配置</div><JsonCodeBlock v-if="isInlineForm" v-model="globalSettingText" :rows="7" title="全局配置" /><JsonCodeBlock v-else :model-value="selectedVersion?.globalSetting" readonly title="全局配置" /></div>
            <div class="config-section"><div class="config-section-title">信号源配置</div><JsonCodeBlock v-if="isInlineForm" v-model="signalSourcesText" :rows="7" title="信号源配置" /><JsonCodeBlock v-else :model-value="selectedVersion?.signalSources" readonly title="信号源配置" /></div>
            <div class="config-section"><div class="config-section-title">灰度配置</div><JsonCodeBlock v-if="isInlineForm" v-model="grayRulesText" :rows="7" title="灰度配置" /><JsonCodeBlock v-else :model-value="selectedVersion?.grayReleaseRules" readonly title="灰度配置" /></div>
            <div v-if="isInlineForm" class="config-section"><div class="config-section-title">版本备注</div><el-input v-model="createData.comment" type="textarea" :rows="3" placeholder="请输入版本备注" /></div>
          </template>
          <template v-if="isSelectedImportedVersion">
            <div class="config-section">
              <div class="config-section-title">完整配置 JSON</div>
              <JsonCodeBlock
                v-if="isInlineForm"
                v-model="fullConfigText"
                :rows="24"
                title="完整配置 JSON"
                placeholder="请输入合法的完整配置 JSON"
              />
              <JsonCodeBlock v-else :model-value="selectedVersion?.configJson" readonly title="完整配置 JSON" />
            </div>
            <div v-if="isInlineForm" class="config-section">
              <div class="config-section-title">版本备注</div>
              <el-input v-model="createData.comment" type="textarea" :rows="3" placeholder="请输入版本备注" />
            </div>
          </template>
          <div v-if="!isInlineCreating && selectedVersion && !isSelectedImportedVersion" class="config-section"><div class="config-section-title">完整配置 JSON</div><JsonCodeBlock :model-value="selectedVersion.configJson" readonly title="完整配置 JSON" /></div>
        </ContentWrap>
      </template>
    </template>

    <DataTablePage v-else>
      <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column label="配置 ID" prop="configId" min-width="180"
        ><template #default="{ row }"
        ><el-link v-if="row.configId" type="primary" @click="openDetail(row)">{{
          row.configId
        }}</el-link
        ><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="车型" prop="vehicleType" min-width="140" />
        <el-table-column label="版本" prop="version" width="90" />
        <el-table-column label="Checksum" prop="checksum" min-width="220" show-overflow-tooltip />
        <el-table-column label="状态" prop="status" width="100"
        ><template #default="{ row }"
        ><div class="version-status-cell">
          <DictTag
            v-if="row.status"
            :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS"
            :value="row.status"
          />
          <span v-else>-</span>
        </div></template
        ></el-table-column>
        <el-table-column label="备注" prop="comment" min-width="160" show-overflow-tooltip />
        <el-table-column label="创建人" prop="creator" width="110" />
        <el-table-column label="操作人" prop="updater" width="110" />
        <el-table-column
          label="创建时间"
          prop="createTime"
          width="180"
          :formatter="dateFormatter"
        />
        <el-table-column
          label="更新时间"
          prop="updateTime"
          width="180"
          :formatter="dateFormatter"
        />
        <el-table-column label="操作" fixed="right" width="130"
        ><template #default="{ row }"
        ><el-button link type="primary" @click="openDetail(row)">详情</el-button
        ><el-button
          v-if="row.status === 'draft'"
          link
          type="primary"
          @click="openEdit(row)"
        >编辑</el-button
        ></template
        ></el-table-column
        >
      </el-table></template>
      <template #pagination><Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      /></template>
    </DataTablePage>

    <div v-if="createVisible && !embedded" ref="versionEditorRef" class="version-editor-page">
      <div class="detail-header version-editor-header">
        <div>
          <div class="section-title">{{ isEditingVersion ? '编辑版本' : '新建版本' }}</div>
          <div class="embedded-tip">
            {{ isEditingVersion ? '编辑当前草稿版本的基础信息、规则和 JSON 配置。' : '基于当前配置新建草稿版本。' }}
          </div>
        </div>
        <div class="version-page-actions">
          <el-button @click="closeVersionEditor">取消</el-button>
          <el-button type="primary" :loading="saving" @click="submitVersionForm">保存</el-button>
        </div>
      </div>
      <ContentWrap>
        <el-form ref="createFormRef" :model="createData" :rules="createRules" label-width="110px">
          <el-form-item v-if="!embedded" label="所属配置" prop="configId"
          ><el-select
            v-model="createData.configId"
            filterable
            :disabled="isEditingVersion || embedded"
            class="w-100%"
            placeholder="请选择配置"
            @change="handleConfigChange"
          ><el-option
            v-for="item in configOptions"
            :key="item.configId"
            :label="`${item.configName} (${item.configId}) - ${item.vehicleType || '未配置车型'}`"
            :value="item.configId"
          ><div class="config-option">
            <span class="config-option-name"
            >{{ item.configName }}（{{ item.configId }}） ·
              {{ item.vehicleType || '-' }}</span
            >
          </div></el-option
          ></el-select
          ></el-form-item
          >
          <template v-if="isEditingVersion">
            <el-form-item label="车型" prop="vehicleType">
              <el-select
                v-model="createData.vehicleType"
                filterable
                disabled
                class="w-100%"
                placeholder="请选择车型"
              >
                <el-option
                  v-for="item in vehicleTypeOptions"
                  :key="item"
                  :label="getVehicleTypeOptionLabel(item)"
                  :value="item"
                  :disabled="isVehicleTypeOccupied(item)"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="配置名称" prop="configName">
              <el-input v-model="createData.configName" disabled placeholder="请输入配置名称" />
            </el-form-item>
            <el-form-item label="描述">
              <el-input
                v-model="createData.description"
                type="textarea"
                :rows="3"
                placeholder="请输入配置描述"
              />
            </el-form-item>
          </template>
          <el-form-item label="适用软件版本">
            <div class="software-version-editor">
              <el-select v-model="createData.softwareVersionCompareOperator" class="compare-operator-select">
                <el-option v-for="item in compareOperatorOptions" :key="item" :label="item" :value="item" />
              </el-select>
              <el-select v-model="createData.minSoftwareVersion" filterable clearable placeholder="请选择最低版本">
                <el-option v-for="item in softwareVersionList" :key="item" :label="item" :value="item" />
              </el-select>
              <el-select v-model="createData.softwareVersion" placeholder="请选择适用范围">
                <el-option v-for="item in softwareVersionOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </div>
          </el-form-item>
          <el-form-item label="关联规则" prop="triggerIds">
            <el-select
              v-model="createData.triggerIds"
              multiple
              filterable
              collapse-tags
              collapse-tags-tooltip
              :max-collapse-tags="3"
              class="w-100%"
              placeholder="请选择 Trigger 规则（至少一条）"
              @visible-change="handleRuleSelectVisibleChange"
            >
              <template #header>
                <div class="rule-select-toolbar">
                  <el-checkbox
                    :model-value="isAllRulesSelected"
                    :indeterminate="isRuleSelectionIndeterminate"
                    @change="toggleAllRules"
                  >
                    全选（{{ selectedAvailableRuleCount }}/{{ allRuleIds.length }}）
                  </el-checkbox>
                  <el-button
                    v-if="createData.triggerIds.length"
                    link
                    type="primary"
                    @click="clearAllRules"
                  >清空</el-button>
                </div>
              </template>
              <el-option
                v-for="item in ruleOptions"
                :key="item.triggerId"
                :label="`${item.name} (${item.triggerId})`"
                :value="item.triggerId"
              >
                <div class="rule-option">
                  <span class="rule-option__label">{{ item.name }} ({{ item.triggerId }})</span>
                  <span class="rule-option__actions" @click.stop @mousedown.stop @pointerdown.stop>
                    <el-tag class="portal-status-chip" v-if="item.currentVersion != null" type="primary" effect="light" size="small">
                      最新版本 V{{ item.currentVersion }}，{{
                        selectedRuleVersions[item.triggerId] != null ? '当前选择' : '默认选择'
                      }}
                      {{ (selectedRuleVersions[item.triggerId] ?? item.currentActiveVersion) != null
                        ? `V${selectedRuleVersions[item.triggerId] ?? item.currentActiveVersion}`
                        : '-' }}
                    </el-tag>
                    <el-popover
                      v-if="item.currentVersion != null"
                      placement="right-start"
                      :width="360"
                      :visible="
                        editingRuleVersionId === item.triggerId &&
                          editingRuleVersionSource === 'select'
                      "
                      :teleported="true"
                      persistent
                    >
                      <template #reference>
                        <el-button link type="primary" @click.stop="openRuleVersionSelector(item)">
                          <Icon icon="ep:edit" />
                        </el-button>
                      </template>
                      <div v-loading="ruleVersionLoadingId === item.triggerId" @click.stop>
                        <div class="rule-version-popover__header">
                          <span>选择规则版本</span>
                          <el-button link type="primary" @click.stop="closeRuleVersionSelector">关闭</el-button>
                        </div>
                        <el-radio-group
                          v-model="selectedRuleVersions[item.triggerId]"
                          class="rule-version-popover__list"
                          @change="handleRuleVersionChange(item.triggerId)"
                        >
                          <el-radio
                            v-for="version in ruleVersionOptions[item.triggerId] || []"
                            :key="version.id || version.version"
                            :value="version.version"
                            :disabled="version.status !== 'effective'"
                          >
                            V{{ version.version }}
                            <el-tag class="portal-status-chip" :type="version.status === 'effective' ? 'success' : 'info'" size="small">
                              {{ version.status === 'effective' ? '已生效' : '不可选择' }}
                            </el-tag>
                          </el-radio>
                        </el-radio-group>
                      </div>
                    </el-popover>
                  </span>
                </div>
              </el-option>
            </el-select>
          </el-form-item>
          <el-form-item label="全局配置">
            <JsonCodeBlock
              v-model="globalSettingText"
              :rows="7"
              title="全局配置"
              placeholder="请输入合法的 JSON 对象，例如：{&quot;minEventIntervalSec&quot;: 30}"
            />
          </el-form-item>
          <el-form-item label="信号源配置">
            <JsonCodeBlock
              v-model="signalSourcesText"
              :rows="7"
              title="信号源配置"
              placeholder="请输入合法的 JSON 对象，例如：{&quot;camera&quot;: {&quot;topic&quot;: &quot;/camera/front&quot;}}"
            />
          </el-form-item>
          <el-form-item label="灰度规则"
          ><JsonCodeBlock
            v-model="grayRulesText"
            :rows="7"
            title="灰度规则"
            placeholder="请输入 JSON 对象"
          /></el-form-item>
          <el-form-item label="备注"
          ><el-input v-model="createData.comment" type="textarea" :rows="3"
          /></el-form-item>
        </el-form>
      </ContentWrap>
    </div>
    <el-drawer
      v-model="detailVisible"
      :title="`版本详情 - ${detailRow?.configId || ''} v${detailRow?.version || ''}`"
      size="760px"
    >
      <el-descriptions v-if="detailRow" :column="2" border
      ><el-descriptions-item label="配置 ID">{{ detailRow.configId }}</el-descriptions-item
      ><el-descriptions-item label="车型">{{ detailRow.vehicleType || '-' }}</el-descriptions-item
      ><el-descriptions-item label="版本">{{ detailRow.version }}</el-descriptions-item
      ><el-descriptions-item label="Checksum" :span="2">{{
        detailRow.checksum || '-'
      }}</el-descriptions-item
      ><el-descriptions-item label="状态"
      ><div class="version-status-cell version-status-cell--detail">
        <DictTag
          v-if="detailRow.status"
          :type="DICT_TYPE.TRIGGER_CONFIG_VERSION_STATUS"
          :value="detailRow.status" />
        <span v-else>-</span>
      </div></el-descriptions-item
      ><el-descriptions-item label="创建人">{{ detailRow.creator || '-' }}</el-descriptions-item
      ><el-descriptions-item label="操作人">{{ detailRow.updater || '-' }}</el-descriptions-item
      ><el-descriptions-item label="创建时间">{{
        detailRow.createTime ? formatDate(detailRow.createTime) : '-'
      }}</el-descriptions-item
      ><el-descriptions-item label="更新时间">{{
        detailRow.updateTime ? formatDate(detailRow.updateTime) : '-'
      }}</el-descriptions-item
      ><el-descriptions-item label="备注" :span="2">{{
        detailRow.comment || '-'
      }}</el-descriptions-item></el-descriptions
      >
      <el-divider content-position="left">配置 JSON</el-divider
      ><JsonCodeBlock :model-value="detailRow?.configJson" readonly title="配置 JSON" />
      <el-divider content-position="left">全局配置</el-divider
      ><JsonCodeBlock :model-value="detailRow?.globalSetting" readonly title="全局配置" />
      <el-divider content-position="left">信号源配置</el-divider
      ><JsonCodeBlock :model-value="detailRow?.signalSources" readonly title="信号源配置" />
      <el-divider content-position="left">灰度发布规则</el-divider
      ><JsonCodeBlock :model-value="detailRow?.grayReleaseRules" readonly title="灰度规则" />
    </el-drawer>
    <AppDialog v-model="importDialogVisible" title="导入配置 JSON" width="640px" append-to-body destroy-on-close :loading="(importing)">
      <el-form label-width="100px">
        <el-form-item label="配置文件" required>
          <el-upload
            drag
            action="#"
            accept=".json,application/json"
            :auto-upload="false"
            :limit="1"
            :show-file-list="false"
            :on-change="handleImportFileChange"
            class="config-json-upload"
          >
            <div v-if="importFile" class="selected-import-file">
              已选择文件：<strong>{{ importFile.name }}</strong>
              <span>（点击可重新选择）</span>
            </div>
            <template v-else>
              <Icon icon="ep:upload-filled" class="upload-icon" />
              <div>点击或拖拽选择 JSON 配置文件</div>
            </template>
          </el-upload>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="importComment" maxlength="500" placeholder="请输入版本备注" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="(importing)" @click="importDialogVisible = false">取消</el-button>
        <el-button :disabled="(importing)" type="primary" :loading="importing" @click="submitImport">确认导入</el-button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import { dateFormatter, formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import * as Api from '@/api/trigger/config'
import type { TriggerConfigVO, TriggerConfigVersionVO } from '@/api/trigger/config'
import ReleaseRuleCards from '@/views/trigger/release-management/components/ReleaseRuleCards.vue'
import JsonVersionDiff from './JsonVersionDiff.vue'
defineOptions({ name: 'TriggerVersionManagement' })
const props = withDefaults(
  defineProps<{ embedded?: boolean; config?: TriggerConfigVO }>(),
  {
    embedded: false,
    config: undefined
  }
)
const emit = defineEmits<{ close: []; changed: [] }>()
const message = useMessage()
const router = useRouter()
const route = useRoute()
const loading = ref(false)
const ruleLoading = ref(false)
const saving = ref(false)
const descriptionSaving = ref(false)
const softwareVersionSaving = ref(false)
const softwareVersionEditing = ref(false)
const softwareVersionForm = reactive({
  softwareVersion: 'RD_STABLE' as Api.TriggerConfigSoftwareVersion,
  minSoftwareVersion: '',
  softwareVersionCompareOperator: '>' as Api.TriggerSoftwareVersionCompareOperator
})
const descriptionEditing = ref(false)
const descriptionText = ref('')
const displayedDescription = ref('')
const total = ref(0)
const list = ref<TriggerConfigVersionVO[]>([])
const selectedVersion = ref<TriggerConfigVersionVO>()
const compareVersion = ref<TriggerConfigVersionVO>()
const compareCandidates = computed(() =>
  list.value.filter((item) => getVersionKey(item) !== getVersionKey(selectedVersion.value))
)
const startVersionCompare = (row: TriggerConfigVersionVO) => {
  if (!selectedVersion.value) return
  compareVersion.value = row
}
const importDialogVisible = ref(false)
const importing = ref(false)
const importFile = ref<File>()
const importComment = ref('')
const importedConfigJson = ref<Api.JsonObject>()
const fullConfigText = ref('{}')
const isImportedVersion = (row?: TriggerConfigVersionVO) => row?.jsonImport === true
const isSelectedImportedVersion = computed(() => isImportedVersion(selectedVersion.value))
type ConfigRuleView = Api.TriggerDefVO & { selectedVersion?: number }
const configRules = ref<ConfigRuleView[]>([])
const configOptions = ref<TriggerConfigVO[]>([])
const ruleOptions = ref<Api.TriggerDefVO[]>([])
const ruleVersionOptions = reactive<Record<string, Api.TriggerDefVersionVO[]>>({})
const ruleVersionLoadingId = ref('')
const editingRuleVersionId = ref('')
const editingRuleVersionSource = ref<'select' | 'table'>()
const selectedRuleVersions = reactive<Record<string, number | undefined>>({})
const vehicleTypeOptions = ref<string[]>([])
const softwareVersionList = ref<string[]>([])
const queryFormRef = ref()
const createFormRef = ref()
const versionEditorRef = ref<HTMLElement>()
const versionDetailRef = ref<any>()
const createVisible = ref(false)
const editingVersionId = ref<number>()
const isEditingVersion = computed(() => editingVersionId.value !== undefined)
const isInlineEditing = computed(() => props.embedded && isEditingVersion.value)
const isInlineCreating = computed(
  () => props.embedded && createVisible.value && !isEditingVersion.value
)
const isInlineForm = computed(() => isInlineEditing.value || isInlineCreating.value)
const nextVersionNumber = computed(
  () => Math.max(0, ...list.value.map((item) => Number(item.version) || 0)) + 1
)
const editingRuleRows = computed(() => {
  const rules = new Map(
    [...configRules.value, ...ruleOptions.value].map((item) => [item.triggerId, item])
  )
  return createData.triggerIds.map(
    (triggerId) => rules.get(triggerId) || { triggerId, name: '-' }
  )
})
const detailVisible = ref(false)
const detailRow = ref<TriggerConfigVersionVO>()
const timeRange = ref<string[]>([])
const queryParams = reactive<Api.TriggerConfigVersionPageParam>({
  pageNo: 1,
  pageSize: 10,
  configId: '',
  version: undefined,
  status: [],
  creator: '',
  createTimeStart: '',
  createTimeEnd: ''
})
const createData = reactive({
  configId: '',
  configName: '',
  vehicleType: '',
  description: '',
  softwareVersion: 'RD_STABLE' as 'RD_STABLE' | 'RD' | 'STABLE',
  minSoftwareVersion: '',
  softwareVersionCompareOperator: '>' as Api.TriggerSoftwareVersionCompareOperator,
  triggerIds: [] as string[],
  comment: '',
  globalSetting: {} as Api.JsonObject,
  signalSources: {} as Api.JsonObject,
  grayReleaseRules: {} as Api.JsonObject
})
const softwareVersionOptions = [
  { label: 'RD+STABLE 通用', value: 'RD_STABLE' },
  { label: '仅 RD', value: 'RD' },
  { label: '仅 STABLE', value: 'STABLE' }
] as const
const compareOperatorOptions = ['>', '>=', '=', '<=', '<'] as const
const formatApplicableSoftwareVersion = (config?: TriggerConfigVO) => {
  if (!config) return '-'
  const scope = softwareVersionOptions.find((item) => item.value === config.softwareVersion)?.label
    || config.softwareVersion
    || '-'
  return (config.minSoftwareVersion
    ? `${config.softwareVersionCompareOperator || '>'} ${config.minSoftwareVersion}，`
    : '') + scope
}
const globalSettingText = ref('{}')
const signalSourcesText = ref('{}')
const grayRulesText = ref('{}')
const createRules = {
  configId: [{ required: true, message: '请选择配置', trigger: 'change' }],
  configName: [{ required: true, message: '配置名称不能为空', trigger: 'blur' }],
  vehicleType: [{ required: true, message: '请选择车型', trigger: 'change' }],
  triggerIds: [
    {
      type: 'array',
      required: true,
      min: 1,
      message: '请至少选择一条 Trigger 规则',
      trigger: 'change'
    }
  ]
}
const allRuleIds = computed(() =>
  ruleOptions.value
    .map((item) => item.triggerId)
    .filter((triggerId): triggerId is string => !!triggerId)
)
const selectedAvailableRuleCount = computed(() => {
  const selected = new Set(createData.triggerIds)
  return allRuleIds.value.filter((triggerId) => selected.has(triggerId)).length
})
const isAllRulesSelected = computed(
  () => allRuleIds.value.length > 0 && selectedAvailableRuleCount.value === allRuleIds.value.length
)
const isRuleSelectionIndeterminate = computed(
  () => selectedAvailableRuleCount.value > 0 && !isAllRulesSelected.value
)
const toggleAllRules = (checked: boolean | string | number) => {
  const available = new Set(allRuleIds.value)
  const unavailableSelected = createData.triggerIds.filter((triggerId) => !available.has(triggerId))
  createData.triggerIds = checked
    ? Array.from(new Set([...unavailableSelected, ...allRuleIds.value]))
    : unavailableSelected
}
const clearAllRules = () => {
  createData.triggerIds = []
}
const removeEditingRule = (triggerId: string) => {
  createData.triggerIds = createData.triggerIds.filter((item) => item !== triggerId)
}
const formatJson = (v: any) => JSON.stringify(v || {}, null, 2)
const goToRule = (triggerId: string) => {
  if (!router.hasRoute('TriggerRuleManagement')) return
  router.push({
    name: 'TriggerRuleManagement',
    query: { triggerId }
  })
}
const startSoftwareVersionEdit = async () => {
  softwareVersionForm.softwareVersion = props.config?.softwareVersion || 'RD_STABLE'
  softwareVersionForm.minSoftwareVersion = props.config?.minSoftwareVersion || ''
  softwareVersionForm.softwareVersionCompareOperator =
    props.config?.softwareVersionCompareOperator || '>'
  await loadSoftwareVersionOptions(softwareVersionForm.minSoftwareVersion)
  softwareVersionEditing.value = true
}
const cancelSoftwareVersionEdit = () => {
  softwareVersionEditing.value = false
}
const saveSoftwareVersion = async () => {
  if (!props.config?.id) {
    message.error('未找到配置基础信息，请刷新页面后重试')
    return
  }
  softwareVersionSaving.value = true
  try {
    await Api.updateTriggerConfig(props.config.id, {
      configName: props.config.configName,
      vehicleType: props.config.vehicleType,
      softwareVersion: softwareVersionForm.softwareVersion,
      minSoftwareVersion: softwareVersionForm.minSoftwareVersion || undefined,
      softwareVersionCompareOperator: softwareVersionForm.softwareVersionCompareOperator || '>',
      status: props.config.status,
      description: props.config.description
    })
    props.config.softwareVersion = softwareVersionForm.softwareVersion
    props.config.minSoftwareVersion = softwareVersionForm.minSoftwareVersion || undefined
    props.config.softwareVersionCompareOperator =
      softwareVersionForm.softwareVersionCompareOperator || '>'
    softwareVersionEditing.value = false
    message.success('适用软件版本更新成功')
    emit('changed')
  } finally {
    softwareVersionSaving.value = false
  }
}
const startDescriptionEdit = () => {
  descriptionText.value = displayedDescription.value
  descriptionEditing.value = true
}
const cancelDescriptionEdit = () => {
  descriptionText.value = displayedDescription.value
  descriptionEditing.value = false
}
const saveDescription = async () => {
  if (!props.config?.id) {
    message.error('未找到配置基础信息，请刷新页面后重试')
    return
  }
  descriptionSaving.value = true
  try {
    await Api.updateTriggerConfig(props.config.id, {
      configName: props.config.configName,
      vehicleType: props.config.vehicleType,
      softwareVersion: props.config.softwareVersion,
      minSoftwareVersion: props.config.minSoftwareVersion,
      softwareVersionCompareOperator: props.config.softwareVersionCompareOperator || '>',
      status: props.config.status,
      description: descriptionText.value.trim()
    })
    displayedDescription.value = descriptionText.value.trim()
    descriptionEditing.value = false
    message.success('配置描述更新成功')
    emit('changed')
  } finally {
    descriptionSaving.value = false
  }
}
const syncTime = () => {
  queryParams.createTimeStart = timeRange.value?.[0] || ''
  queryParams.createTimeEnd = timeRange.value?.[1] || ''
}
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  if (props.embedded) {
    queryParams.configId = props.config?.configId
    queryParams.pageNo = 1
    queryParams.pageSize = 200
  }
  syncTime()
  syncTableToUrl()
  loading.value = true
  try {
    const data = await Api.getConfigVersionPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
    if (props.embedded) {
      const currentId = selectedVersion.value?.id
      selectedVersion.value =
        list.value.find((item) => item.id === currentId) ||
        list.value.find((item) => item.version === props.config?.currentVersion) ||
        list.value[0]
      await loadConfigRules(selectedVersion.value)
    }
  } finally {
    loading.value = false
  }
}
const loadRuleVersions = async (rule: Api.TriggerDefVO) => {
  if (!rule.triggerId || ruleVersionOptions[rule.triggerId]) return
  ruleVersionLoadingId.value = rule.triggerId
  try {
    const data = await Api.getTriggerDefVersionPage({
      pageNo: 1,
      pageSize: 200,
      triggerId: rule.triggerId
    })
    ruleVersionOptions[rule.triggerId] = [...(data.list || [])].sort(
      (a, b) => (b.version || 0) - (a.version || 0)
    )
  } finally {
    ruleVersionLoadingId.value = ''
  }
}
const handleRuleSelectVisibleChange = (visible: boolean) => {
  if (!visible && editingRuleVersionSource.value === 'select') {
    editingRuleVersionId.value = ''
    editingRuleVersionSource.value = undefined
  }
}
const openRuleVersionSelector = async (
  rule: Api.TriggerDefVO,
  source: 'select' | 'table' = 'select'
) => {
  editingRuleVersionId.value = rule.triggerId
  editingRuleVersionSource.value = source
  await loadRuleVersions(rule)
}
const closeRuleVersionSelector = () => {
  editingRuleVersionId.value = ''
  editingRuleVersionSource.value = undefined
}
const handleRuleVersionChange = (triggerId: string) => {
  if (!createData.triggerIds.includes(triggerId)) {
    createData.triggerIds = [...createData.triggerIds, triggerId]
  }
  closeRuleVersionSelector()
}
const loadConfigs = async () => {
  const data = await Api.getTriggerConfigPage({ pageNo: 1, pageSize: 200 })
  configOptions.value = data.list || []
}
const loadRuleOptions = async () => {
  const rules = await Api.getAllTriggerDefs({ enabled: true })
  ruleOptions.value = rules
}
const loadVehicleTypeOptions = async () => {
  const types = await Api.getVehicleTypes()
  vehicleTypeOptions.value = Array.from(
    new Set([...(types || []), createData.vehicleType].filter(Boolean))
  )
}
const loadSoftwareVersionOptions = async (selectedVersion = createData.minSoftwareVersion) => {
  const versions = await Api.getVehicleSoftwareVersions()
  softwareVersionList.value = Array.from(
    new Set([...(versions || []), selectedVersion].filter(Boolean))
  )
}
const getSelectedConfig = () =>
  configOptions.value.find((item) => item.configId === createData.configId) ||
  (props.config?.configId === createData.configId ? props.config : undefined)
const getVehicleTypeBinding = (vehicleType: string) =>
  configOptions.value.find(
    (item) => item.vehicleType === vehicleType && item.configId !== createData.configId
  )
const isVehicleTypeOccupied = (vehicleType: string) => !!getVehicleTypeBinding(vehicleType)
const getVehicleTypeOptionLabel = (vehicleType: string) => {
  const binding = getVehicleTypeBinding(vehicleType)
  return binding ? `${vehicleType}（已绑定 ${binding.configId}）` : vehicleType
}
const getVersionTriggerRefs = (
  row: TriggerConfigVersionVO
): Api.TriggerConfigVersionTriggerRef[] => {
  if (row.triggerRefs?.length) return row.triggerRefs.map((item) => ({ ...item }))
  const triggers = row.configJson?.triggers
  if (!Array.isArray(triggers)) return []
  return triggers
    .map((item: unknown) => {
      if (!item || typeof item !== 'object') return undefined
      const trigger = item as Record<string, unknown>
      const triggerId = String(trigger.triggerId || trigger.trigger_id || trigger.id || '')
      const rawVersion = trigger.version ?? trigger.triggerVersion ?? trigger.trigger_version ?? 1
      const version = Number(rawVersion)
      return triggerId && Number.isFinite(version) ? { triggerId, version } : undefined
    })
    .filter((item): item is Api.TriggerConfigVersionTriggerRef => !!item)
}
const getVersionTriggerIds = (row: TriggerConfigVersionVO) => {
  const refs = getVersionTriggerRefs(row)
  if (refs.length) return refs.map((item) => item.triggerId)
  const directIds = row.triggerIds
  if (directIds?.length) return [...directIds]
  const triggers = row.configJson?.triggers
  if (!Array.isArray(triggers)) return []
  return triggers
    .map((item: unknown) => {
      if (typeof item === 'string') return item
      if (!item || typeof item !== 'object') return ''
      const trigger = item as Record<string, unknown>
      return String(trigger.triggerId || trigger.trigger_id || trigger.id || '')
    })
    .filter(Boolean)
}
const handleConfigChange = async (configId: string) => {
  const selectedConfig =
    configOptions.value.find((item) => item.configId === configId) ||
    (props.config?.configId === configId ? props.config : undefined)
  createData.configName = selectedConfig?.configName || ''
  createData.vehicleType = selectedConfig?.vehicleType || ''
  createData.description = selectedConfig?.description || ''
  createData.softwareVersion = selectedConfig?.softwareVersion || 'RD_STABLE'
  createData.minSoftwareVersion = selectedConfig?.minSoftwareVersion || ''
  createData.softwareVersionCompareOperator =
    selectedConfig?.softwareVersionCompareOperator || '>'
  createData.triggerIds = []
  Object.keys(selectedRuleVersions).forEach((key) => delete selectedRuleVersions[key])
}
const loadFormOptions = async () => {
  await Promise.all([
    loadConfigs(),
    loadRuleOptions(),
    loadVehicleTypeOptions(),
    loadSoftwareVersionOptions()
  ])
}
const getVersionSnapshotRules = (row?: TriggerConfigVersionVO) => {
  const triggers = row?.configJson?.triggers
  if (!Array.isArray(triggers)) return []
  return triggers
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      triggerId: String(item.triggerId || item.trigger_id || item.id || ''),
      name: String(item.name || item.triggerName || item.trigger_name || '-'),
      description: String(item.description || '-'),
      triggerType: String(item.triggerType || item.trigger_type || item.type || ''),
      priority: String(item.priority || ''),
      ownerTeam: String(item.ownerTeam || item.owner_team || '')
    }))
    .filter((item) => !!item.triggerId)
}
const loadConfigRules = async (row = selectedVersion.value) => {
  if (!row) {
    configRules.value = []
    return
  }
  ruleLoading.value = true
  try {
    const triggerIds = getVersionTriggerIds(row)
    const triggerRefs = getVersionTriggerRefs(row)
    const snapshotRules = getVersionSnapshotRules(row)
    const snapshotMap = new Map(snapshotRules.map((item) => [item.triggerId, item]))
    const rules = await Api.getAllTriggerDefs()
    const ruleMap = new Map(rules.map((item) => [item.triggerId, item]))
    for (const ref of triggerRefs) selectedRuleVersions[ref.triggerId] = ref.version
    configRules.value = triggerIds.map((triggerId) => ({
      ...(ruleMap.get(triggerId) || { triggerId, name: '-' }),
      ...(snapshotMap.get(triggerId) || {}),
      selectedVersion: selectedRuleVersions[triggerId]
    }))
  } finally {
    ruleLoading.value = false
  }
}
const selectVersion = (row: TriggerConfigVersionVO) => {
  if (isInlineForm.value) closeVersionEditor()
  selectedVersion.value = row
  loadConfigRules(row)
}
const getVersionKey = (row?: TriggerConfigVersionVO) =>
  row?.id ?? `${row?.configId || ''}-${row?.version ?? ''}`
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  timeRange.value = []
  handleQuery()
}
const resetCreateForm = () => {
  editingVersionId.value = undefined
  Object.assign(createData, {
    configId: '',
    configName: '',
    vehicleType: '',
    description: '',
    softwareVersion: 'RD_STABLE',
    minSoftwareVersion: '',
    softwareVersionCompareOperator: '>',
    triggerIds: [],
    comment: '',
    globalSetting: {},
    signalSources: {},
    grayReleaseRules: {}
  })
  globalSettingText.value = '{}'
  signalSourcesText.value = '{}'
  grayRulesText.value = '{}'
  configOptions.value = []
  ruleOptions.value = []
  Object.keys(ruleVersionOptions).forEach((key) => delete ruleVersionOptions[key])
  editingRuleVersionId.value = ''
  editingRuleVersionSource.value = undefined
  Object.keys(selectedRuleVersions).forEach((key) => delete selectedRuleVersions[key])
  vehicleTypeOptions.value = []
  softwareVersionList.value = []
  createFormRef.value?.clearValidate()
}
const scrollToVersionEditor = async () => {
  await nextTick()
  versionEditorRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const scrollToVersionDetail = async () => {
  await nextTick()
  const element = versionDetailRef.value?.$el || versionDetailRef.value
  element?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
}
const closeVersionEditor = () => {
  createVisible.value = false
  resetCreateForm()
}
const openCreate = async () => {
  resetCreateForm()
  if (props.embedded) createData.configId = props.config?.configId || ''
  createVisible.value = true
  await loadFormOptions()
  if (createData.configId) await handleConfigChange(createData.configId)
  if (props.embedded) await scrollToVersionDetail()
  else await scrollToVersionEditor()
}
const openImportDialog = () => {
  importFile.value = undefined
  importedConfigJson.value = undefined
  importComment.value = ''
  importDialogVisible.value = true
}
const handleImportFileChange = async (uploadFile: { name: string; raw?: File }) => {
  const file = uploadFile.raw
  if (!file) return
  if (!file.name.toLowerCase().endsWith('.json')) {
    message.error('请选择 JSON 文件')
    importFile.value = undefined
    importedConfigJson.value = undefined
    return
  }
  try {
    const parsed = JSON.parse(await file.text())
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error()
    importFile.value = file
    importedConfigJson.value = parsed as Api.JsonObject
    importComment.value = `导入自 ${file.name}`
  } catch {
    importFile.value = undefined
    importedConfigJson.value = undefined
    message.error('配置文件必须是合法的 JSON 对象')
  }
}
const submitImport = async () => {
  const configId = props.config?.configId
  if (!configId) {
    message.error('未找到目标配置 ID，请刷新页面后重试')
    return
  }
  if (!importFile.value || !importedConfigJson.value) {
    message.warning('请先选择合法的 JSON 配置文件')
    return
  }
  importing.value = true
  try {
    const created = await Api.importConfigVersion({
      configId,
      configJson: importedConfigJson.value,
      comment: importComment.value || undefined
    })
    importDialogVisible.value = false
    selectedVersion.value = undefined
    await getList()
    selectedVersion.value =
      list.value.find(
        (item) =>
          (created.id != null && item.id === created.id) ||
          (created.version != null && item.version === created.version)
      ) || list.value[0]
    await loadConfigRules(selectedVersion.value)
    message.success(`导入成功，已创建草稿版本 V${created.version ?? selectedVersion.value?.version ?? '-'}`)
    emit('changed')
  } finally {
    importing.value = false
  }
}
const openEdit = async (row: TriggerConfigVersionVO) => {
  if (!row.id) return
  if (row.status !== 'draft') {
    message.warning('只有草稿版本可以编辑；如需调整，请复制生成新的草稿版本')
    return
  }
  resetCreateForm()
  editingVersionId.value = row.id
  Object.assign(createData, {
    configId: row.configId,
    comment: row.comment || '',
    globalSetting: row.globalSetting || {},
    signalSources: row.signalSources || {},
    grayReleaseRules: row.grayReleaseRules || {}
  })
  fullConfigText.value = formatJson(row.configJson)
  globalSettingText.value = formatJson(row.globalSetting)
  signalSourcesText.value = formatJson(row.signalSources)
  grayRulesText.value = formatJson(row.grayReleaseRules)
  createVisible.value = true
  await loadFormOptions()
  await handleConfigChange(row.configId)
  const versionTriggerIds = getVersionTriggerIds(row)
  if (versionTriggerIds.length) createData.triggerIds = versionTriggerIds
  for (const ref of getVersionTriggerRefs(row)) selectedRuleVersions[ref.triggerId] = ref.version
  if (props.embedded) await scrollToVersionDetail()
  else await scrollToVersionEditor()
}
const activateVersion = async (row: TriggerConfigVersionVO) => {
  if (!row.id || row.status !== 'draft') return
  try {
    await message.confirm(
      `是否确认将 V${row.version ?? '-'} 修改为“生效”状态？生效后不可改回草稿，如需调整请复制新版本。`
    )
    await Api.updateConfigVersionStatus(row.id, 'active')
    await getList()
    message.success('版本状态已修改为生效')
    emit('changed')
  } catch {}
}
const openCopy = async (row: TriggerConfigVersionVO) => {
  const versionTriggerIds = getVersionTriggerIds(row)
  if (!versionTriggerIds.length) {
    message.warning('当前版本没有关联 Trigger 规则，无法复制版本')
    return
  }
  saving.value = true
  try {
    const createdVersion = await Api.createConfigVersion({
      configId: row.configId,
      triggerRefs: getVersionTriggerRefs(row),
      comment: row.version == null ? '复制版本' : `从 V${row.version} 复制`,
      globalSetting: row.globalSetting || {},
      signalSources: row.signalSources || {},
      grayReleaseRules: row.grayReleaseRules || {}
    })
    closeVersionEditor()
    selectedVersion.value = undefined
    await getList()
    selectedVersion.value =
      list.value.find(
        (item) =>
          (createdVersion.id != null && item.id === createdVersion.id) ||
          (createdVersion.version != null &&
            item.configId === createdVersion.configId &&
            item.version === createdVersion.version)
      ) || list.value[0]
    await loadConfigRules(selectedVersion.value)
    message.success('版本复制成功，已切换到新版本')
    emit('changed')
  } finally {
    saving.value = false
  }
}
const buildTriggerRefs = (): Api.TriggerConfigVersionTriggerRef[] | undefined => {
  const refs = createData.triggerIds.map((triggerId) => {
    const rule = ruleOptions.value.find((item) => item.triggerId === triggerId)
    const version = selectedRuleVersions[triggerId] ?? rule?.currentActiveVersion
    return version == null ? undefined : { triggerId, version }
  })
  if (refs.some((item) => !item)) {
    message.error('所选规则缺少可用版本')
    return undefined
  }
  return refs as Api.TriggerConfigVersionTriggerRef[]
}
const submitVersionForm = async () => {
  await createFormRef.value?.validate()
  if (isSelectedImportedVersion.value && editingVersionId.value !== undefined) {
    const editingVersion = list.value.find((item) => item.id === editingVersionId.value)
    if (editingVersion?.status !== 'draft') {
      message.warning('只有草稿版本可以编辑')
      return
    }
    let configJson: Api.JsonObject
    try {
      const parsed = JSON.parse(fullConfigText.value || '{}')
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error()
      configJson = parsed
    } catch {
      message.error('完整配置必须是合法的 JSON 对象')
      return
    }
    saving.value = true
    try {
      const savedVersion = await Api.updateConfigVersion(editingVersionId.value, {
        configJson,
        comment: createData.comment || undefined
      })
      message.success('导入版本更新成功')
      closeVersionEditor()
      selectedVersion.value = undefined
      await getList()
      selectedVersion.value =
        list.value.find((item) => item.id === savedVersion.id) || list.value[0]
      await loadConfigRules(selectedVersion.value)
      emit('changed')
    } finally {
      saving.value = false
    }
    return
  }
  if (!createData.triggerIds.length) {
    message.warning('请至少选择一条 Trigger 规则')
    return
  }
  if (isEditingVersion.value) {
    const editingVersion = list.value.find((item) => item.id === editingVersionId.value)
    if (editingVersion?.status !== 'draft') {
      message.warning('只有草稿版本可以编辑；如需调整，请复制生成新的草稿版本')
      return
    }
    if (isVehicleTypeOccupied(createData.vehicleType)) {
      const occupiedConfig = getVehicleTypeBinding(createData.vehicleType)
      message.warning(
        `车型 ${createData.vehicleType} 已绑定配置 ${occupiedConfig?.configId || '-'}，不可重复绑定`
      )
      return
    }
  }
  try {
    const parsed = JSON.parse(globalSettingText.value || '{}')
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error()
    createData.globalSetting = parsed
  } catch {
    message.error('全局配置必须是合法的 JSON 对象')
    return
  }
  try {
    const parsed = JSON.parse(signalSourcesText.value || '{}')
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error()
    createData.signalSources = parsed
  } catch {
    message.error('信号源配置必须是合法的 JSON 对象')
    return
  }
  try {
    const parsed = JSON.parse(grayRulesText.value || '{}')
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error()
    createData.grayReleaseRules = parsed
  } catch {
    message.error('灰度规则必须是合法的 JSON 对象')
    return
  }
  const triggerRefs = buildTriggerRefs()
  if (!triggerRefs) return
  saving.value = true
  try {
    let createdVersion: TriggerConfigVersionVO | undefined
    const versionContent = {
      triggerRefs,
      comment: createData.comment,
      globalSetting: createData.globalSetting,
      signalSources: createData.signalSources,
      grayReleaseRules: createData.grayReleaseRules
    }
    if (editingVersionId.value !== undefined) {
      const selectedConfig = getSelectedConfig()
      if (!selectedConfig?.id) {
        message.error('未找到配置基础信息，请刷新页面后重试')
        return
      }
      const configData: Api.TriggerConfigUpdateReqVO = {
        configName: createData.configName,
        vehicleType: createData.vehicleType,
        softwareVersion: createData.softwareVersion,
        minSoftwareVersion: createData.minSoftwareVersion || undefined,
        softwareVersionCompareOperator: createData.softwareVersionCompareOperator || '>',
        description: createData.description,
        status: selectedConfig.status
      }
      const [, savedVersion] = await Promise.all([
        Api.updateTriggerConfig(selectedConfig.id, configData),
        Api.updateConfigVersion(editingVersionId.value, versionContent)
      ])
      if (detailRow.value?.id === editingVersionId.value) detailRow.value = savedVersion
      message.success('配置及草稿版本更新成功')
    } else {
      createdVersion = await Api.createConfigVersion({
        configId: createData.configId,
        ...versionContent
      })
      message.success('新建版本成功')
    }
    closeVersionEditor()
    if (createdVersion) selectedVersion.value = undefined
    await getList()
    if (createdVersion) {
      selectedVersion.value =
        list.value.find(
          (item) =>
            (createdVersion?.id != null && item.id === createdVersion.id) ||
            (createdVersion?.version != null &&
              item.configId === createdVersion.configId &&
              item.version === createdVersion.version)
        ) || list.value[0]
      await loadConfigRules(selectedVersion.value)
    }
    emit('changed')
  } finally {
    saving.value = false
  }
}
const openDetail = (row: TriggerConfigVersionVO) => {
  detailRow.value = row
  detailVisible.value = true
}
watch(
  () => props.config?.description,
  (description) => {
    if (descriptionEditing.value) return
    displayedDescription.value = description || ''
    descriptionText.value = displayedDescription.value
  },
  { immediate: true }
)
watch(
  () => props.config?.configId,
  () => {
    if (!props.embedded) return
    queryParams.pageNo = 1
    getList()
  }
)
onMounted(() => {
  if (!props.embedded) {
    if (!router.hasRoute('TriggerConfigManagement')) return
    router.replace({
      name: 'TriggerConfigManagement',
      query: { configId: String(route.query.configId || '') || undefined }
    })
    return
  }
  getList()
})
</script>
<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;

.el-table :deep(.cell:empty)::after {
  content: '-';
}

.version-status-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
}

.version-status-cell--detail {
  justify-content: flex-start;
}

.config-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
}

.config-option-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.form-tip {
  width: 100%;
  margin-top: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: 18px;
}

.rule-select-toolbar {
  display: flex;
  min-width: 360px;
  align-items: center;
  justify-content: space-between;
  padding: var(--app-space-2) var(--app-space-4);
}

.json-box {
  margin: 0;
  padding: var(--app-space-12);
  max-height: 320px;
  overflow: auto;
  background: var(--app-color-fill-tertiary);
  border-radius: var(--app-radius);
  white-space: pre-wrap;
  word-break: break-all;
}

.rule-option,
.rule-option__actions,
.selected-rule-version,
.rule-version-popover__header {
  display: flex;
  align-items: center;
}

.rule-option {
  min-width: 0;
  justify-content: space-between;
  gap: var(--app-space-12);
}

.rule-option__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rule-option__actions,
.selected-rule-version {
  flex: none;
  gap: var(--app-space-4);
}

.rule-version-popover__header {
  justify-content: space-between;
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-10);
  font-weight: 600;
}

.rule-version-popover__list {
  display: flex;
  max-height: 240px;
  flex-direction: column;
  align-items: stretch;
  overflow-y: auto;
}

.software-version-editor {
  display: grid;
  width: 100%;
  min-width: 0;
  grid-template-columns: 72px minmax(240px, 1fr) 240px;
  gap: var(--app-space-12);
}

.compare-operator-select {
  width: 72px;
}

.software-version-edit-row {
  display: flex;
  width: 100%;
  min-width: 0;
  align-items: center;
  gap: var(--app-space-12);
  flex-wrap: nowrap;
}

.software-version-edit-row .software-version-editor {
  flex: 1;
}

.software-version-actions {
  display: flex;
  flex: none;
  gap: var(--app-space-8);
  white-space: nowrap;
}

.software-version-value {
  white-space: nowrap;
}

.version-page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
  margin-bottom: var(--app-space-12);
  padding: var(--app-space-16) var(--app-space-20);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
}

.version-page-header.is-operation-sticky {
  position: sticky;
  z-index: 20;
  top: 0;
  border: 1px solid var(--app-color-border-secondary);
  box-shadow: none;
}

.version-editor-page {
  margin-top: var(--app-space-16);
  scroll-margin-top: 12px;
}

.description-editor {
  display: flex;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  align-items: center;
  gap: var(--app-space-12);
}

.config-base-info-table {
  width: 100%;
}

.config-base-info-table :deep(.el-descriptions__table) {
  width: 100%;
  table-layout: fixed;
}

.config-base-info-table :deep(.el-descriptions__label) {
  width: 190px;
  min-width: 190px;
  white-space: nowrap;
}

.config-base-info-table :deep(.el-descriptions__content) {
  min-width: 0;
}

.description-label {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  white-space: nowrap;
}

.description-label-edit {
  margin-left: var(--app-space-6);
  padding: 0;
}

.description-editor .el-textarea {
  width: 100%;
  min-width: 0;
  flex: 1;
}

.description-text {
  min-width: 0;
  flex: 1;
  white-space: pre-wrap;
  word-break: break-word;
}

.description-actions {
  display: flex;
  flex-shrink: 0;
  gap: var(--app-space-8);
}

.version-editor-header {
  padding: var(--app-space-16) var(--app-space-20);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
}

.inline-rule-select {
  width: 100%;
  margin-top: var(--app-space-16);
}

.inline-rule-select--above {
  margin-top: 0;
  margin-bottom: var(--app-space-16);
}

.required-mark {
  margin-right: var(--app-space-4);
  color: var(--app-color-error);
}

.version-page-title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-xl);
  font-weight: 600;
}

.version-page-tip,
.embedded-tip {
  margin-top: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.version-page-actions {
  display: flex;
  flex: none;
  gap: var(--app-space-8);
}

.version-list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
}

.version-list-header .section-title {
  margin-bottom: 0;
}

.config-json-upload {
  width: 100%;
}

.config-json-upload :deep(.el-upload),
.config-json-upload :deep(.el-upload-dragger) {
  width: 100%;
}

.selected-import-file {
  color: var(--app-color-text);
}

.selected-import-file strong {
  color: var(--app-color-primary);
}

.upload-icon {
  margin-bottom: var(--app-space-8);
  font-size: var(--app-font-size-heading-1);
  color: var(--app-color-primary);
}

.section-title,
.config-section-title {
  color: var(--app-color-text);
  font-size: var(--app-font-size-card);
  font-weight: 600;
}

.section-title {
  margin-bottom: var(--app-space-12);
}

.version-card-list {
  display: flex;
  min-height: 132px;
  gap: var(--app-space-12);
  padding: var(--app-space-8) 0 var(--app-space-16);
  overflow-x: auto;
}

.version-card {
  position: relative;
  display: flex;
  width: 180px;
  min-height: 112px;
  flex: none;
  flex-direction: column;
  align-items: flex-start;
  padding: var(--app-space-12);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  color: inherit;
  background: var(--app-color-bg-container);
  appearance: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: 0.2s ease;
}

.version-card:hover,
.version-card.is-selected {
  border-color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
  box-shadow: none;
}

.version-card--preview {
  cursor: default;
}

.version-badge {
  padding: var(--app-space-2) var(--app-space-8);
  border-radius: var(--app-radius);
  color: var(--app-color-white);
  background: var(--app-color-primary);
  font-size: var(--app-font-size-sm);
  font-weight: 600;
}

.version-card-status {
  position: absolute;
  top: 9px;
  right: 8px;
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
}

.version-card-creator,
.version-card-time {
  max-width: 100%;
  overflow: hidden;
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.version-card-creator {
  margin-top: var(--app-space-12);
}

.version-card-time {
  margin-top: var(--app-space-4);
}

.version-check {
  position: absolute;
  bottom: -10px;
  left: 50%;
  display: none;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-circle);
  color: var(--app-color-white);
  background: var(--app-color-success);
  transform: translateX(-50%);
}

.version-card.is-selected .version-check {
  display: flex;
}

.version-empty {
  width: 100%;
}

.detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
  margin-bottom: var(--app-space-12);
}

.detail-header .section-title {
  margin-bottom: 0;
}

.config-section {
  margin-top: var(--app-space-20);
}

.config-section-title {
  margin-bottom: var(--app-space-8);
}

.json-box {
  border: 1px solid var(--app-color-border);
  color: var(--app-code-text);
  background: var(--app-code-bg);
  font-family: var(--app-font-mono);
  line-height: var(--app-line-height);
}

.json-box--readonly {
  color: var(--app-code-text);
  background: var(--app-code-bg);
}

.json-editor :deep(.el-textarea__inner) {
  border-color: var(--app-color-border);
  color: var(--app-code-text);
  background: var(--app-code-bg);
  box-shadow: none;
  font-family: var(--app-font-mono);
  line-height: var(--app-line-height);
}
</style>
