<template>
  <div class="rule-engine-page">
    <template v-if="view === 'list'">
      <DataTablePage
        title="规则引擎"
        description="按车型、软件版本和 Trigger 规则管理上传策略"
      >
        <template #actions>
          <el-button type="primary" @click="openCreate"
          ><Icon icon="ep:plus" class="mr-5px" />新建引擎</el-button
          >
        </template>
        <template #filter>
          <el-form :model="query" inline @submit.prevent="search">
            <el-form-item label="引擎名称">
              <el-input
                v-model="query.name"
                name="engineName"
                autocomplete="off"
                clearable
                placeholder="请输入引擎名称"
                class="!w-240px"
                @keyup.enter="search"
              />
            </el-form-item>
            <el-form-item label="适用车型">
              <el-select
                v-model="query.vehicleType"
                clearable
                filterable
                placeholder="全部车型"
                class="!w-200px"
              >
                <el-option v-for="item in vehicleOptions" :key="item" :label="item" :value="item" />
              </el-select>
            </el-form-item>
            <el-form-item class="portal-filter-actions"
            ><el-button type="primary" native-type="submit">查询</el-button
            ><el-button @click="reset">重置</el-button></el-form-item
            >
          </el-form>
        </template>
        <template #toolbar><el-alert
          v-if="softwareVersionConflicts.length"
          type="warning"
          :closable="false"
          show-icon
          class="mb-12px"
        >
          <template #title
          >检测到
            {{ softwareVersionConflicts.length }}
            组规则引擎冲突，请进入详情调整车型、规则或版本范围。</template
          >
        </el-alert></template>
        <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border row-key="id">
          <el-table-column label="名称" min-width="180">
            <template #default="{ row }"
            ><a
              class="engine-link"
              :href="detailHref(row.id)"
              @click.prevent="openDetail(row.id)"
            >{{ row.name }}</a
            ></template
            >
          </el-table-column>
          <el-table-column label="适用车型" min-width="220"
          ><template #default="{ row }"
          ><el-space wrap
          ><el-tag class="portal-status-chip" v-for="item in row.vehicleTypes" :key="item" type="info" effect="light">{{
            item
          }}</el-tag></el-space
          ></template
          ></el-table-column
          >
          <el-table-column label="规则数" width="100"
          ><template #default="{ row }"
          ><el-tag class="portal-status-chip">{{ row.ruleCount ?? row.rules?.length ?? 0 }} 条</el-tag></template
          ></el-table-column
          >
          <el-table-column label="适用软件版本" min-width="240"
          ><template #default="{ row }"
          ><span class="version-range">{{ versionText(row.softwareVersion) }}</span></template
          ></el-table-column
          >
          <el-table-column label="状态" width="105"
          ><template #default="{ row }"
          ><el-tag class="portal-status-chip" :type="row.enabled ? 'success' : 'info'">{{
            row.enabled ? '已启用' : '已停用'
          }}</el-tag></template
          ></el-table-column
          >
          <el-table-column prop="updater" label="操作人" width="120"
          ><template #default="{ row }">{{ row.updater || '-' }}</template></el-table-column
          >
          <el-table-column label="更新时间" width="180"
          ><template #default="{ row }">{{
            formatTime(row.updateTime)
          }}</template></el-table-column
          >
          <el-table-column label="操作" fixed="right" width="150"
          ><template #default="{ row }"
          ><el-button link type="primary" @click="openDetail(row.id)">查看详情</el-button
          ><el-button link type="danger" @click="removeEngine(row)">删除</el-button></template
          ></el-table-column
          >
          <template #empty><el-empty description="暂无规则引擎，请新建引擎" /></template>
        </el-table></template>
        <template #pagination><Pagination
          :total="total"
          v-model:page="query.pageNo"
          v-model:limit="query.pageSize"
          @pagination="loadList"
        /></template>
      </DataTablePage>
    </template>

    <template v-else>
      <div class="editor-header">
        <div class="editor-title-row">
          <button
            type="button"
            class="back-button"
            aria-label="返回规则引擎列表"
            @click="backToList"
          ><Icon icon="ep:back"
          /></button>
          <div
          ><h2>{{ isCreate ? '新建规则引擎' : form.name || '规则引擎详情' }}</h2
          ><p>{{ form.rules.length }} 条规则 · {{ form.vehicleTypes.length }} 种车型</p></div
          >
          <div class="header-actions"
          ><el-tag class="portal-status-chip" :type="form.enabled ? 'success' : 'info'">{{
            form.enabled ? '已启用' : '已停用'
          }}</el-tag
          ><el-button v-if="!isCreate" @click="toggleEnabled">{{
            form.enabled ? '停用' : '启用'
          }}</el-button
          ><el-button type="primary" :loading="saving" @click="saveEngine">保存</el-button></div
          >
        </div>
      </div>

      <el-alert
        v-for="(conflict, index) in relatedConflicts"
        :key="index"
        type="warning"
        :closable="false"
        show-icon
        class="mb-10px"
      >
        <template #title>{{ conflict.names.join(' 与 ') }} 存在匹配冲突</template>
        车型重叠：{{ conflict.vehicleTypeOverlap.join('、') || '-' }}；规则重叠：{{
          conflict.ruleOverlap.join('、') || '-'
        }}；{{
          conflict.softwareVersionOverlap
            ? '软件版本范围重叠，匹配结果不唯一'
            : '软件版本范围可区分'
        }}。
      </el-alert>

      <el-form
        ref="formRef"
        :model="form"
        :rules="formRules"
        label-position="top"
        scroll-to-error
        v-loading="detailLoading"
      >
        <section class="editor-section">
          <div class="section-title"><Icon icon="ep:setting" />引擎基本信息</div>
          <el-row :gutter="18">
            <el-col :xs="24" :md="12"
            ><el-form-item label="引擎名称" prop="name"
            ><el-input
              v-model="form.name"
              name="ruleEngineName"
              autocomplete="off"
              placeholder="例如：量产车队常规回传" /></el-form-item
            ></el-col>
            <el-col :xs="24" :md="12"
            ><el-form-item label="适用车型" prop="vehicleTypes"
            ><el-select
              v-model="form.vehicleTypes"
              multiple
              filterable
              allow-create
              default-first-option
              placeholder="选择适用车型"
              style="width: 100%"
            ><el-option
              v-for="item in vehicleOptions"
              :key="item"
              :label="item"
              :value="item" /></el-select></el-form-item
            ></el-col>
          </el-row>
          <el-form-item label="软件版本范围">
            <div class="version-editor">
              <el-select v-model="form.softwareVersion.operator" aria-label="软件版本比较方式"
              ><el-option
                v-for="item in operatorOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              /></el-select>
              <el-select
                v-model="form.softwareVersion.version"
                filterable
                clearable
                allow-create
                default-first-option
                aria-label="软件起始版本"
                placeholder="请选择起始版本"
              ><el-option
                v-for="item in softwareVersionOptions"
                :key="item"
                :label="item"
                :value="item"
              /></el-select>
              <span>至（不含）</span>
              <el-select
                v-model="form.softwareVersion.maxVersion"
                filterable
                clearable
                allow-create
                default-first-option
                aria-label="软件结束版本"
                placeholder="请选择结束版本"
              ><el-option
                v-for="item in softwareVersionOptions"
                :key="item"
                :label="item"
                :value="item"
              /></el-select>
              <el-select v-model="form.softwareVersion.softwareVersionType"
              ><el-option label="RD + STABLE 通用" value="RD_STABLE" /><el-option
                label="仅 RD"
                value="RD" /><el-option label="仅 STABLE" value="STABLE"
                /></el-select>
            </div>
            <div class="field-hint">{{ versionText(form.softwareVersion) }}</div>
          </el-form-item>
        </section>

        <section class="editor-section">
          <div class="section-title collapsible-section-title"
          ><Icon icon="ep:circle-check" />全局默认配置<span>所有规则默认继承，可单条覆盖</span
          ><el-button
            link
            type="primary"
            :aria-expanded="globalDefaultsExpanded"
            aria-controls="global-default-config"
            @click="globalDefaultsExpanded = !globalDefaultsExpanded"
          >{{ globalDefaultsExpanded ? '收起' : '展开'
          }}<Icon
            :icon="globalDefaultsExpanded ? 'ep:arrow-up' : 'ep:arrow-down'"
            class="ml-4px" /></el-button
          ></div>
          <div id="global-default-config" v-show="globalDefaultsExpanded">
            <el-alert
              v-if="!form.defaults.uploadFile"
              type="info"
              :closable="false"
              show-icon
              class="mb-16px"
              title="未启用“上传文件”，上传相关的全局配置和规则自定义暂不可修改；重新勾选后可继续编辑。"
            />
            <el-form-item label="默认数据源" prop="defaults.sensors">
              <div class="sensor-source-editor">
                <div class="sensor-source-block"
                ><span class="sensor-source-label">基础数据</span
                ><el-checkbox-group
                  v-model="selectedDefaultBaseSensors"
                  :disabled="!form.defaults.uploadFile"
                  class="sensor-base-options"
                ><el-checkbox value="vehicle_body" border>车身数据（CAN）</el-checkbox
                ><el-checkbox value="lidar" border
                >激光雷达（点云）</el-checkbox
                ></el-checkbox-group
                ></div
                >
                <div class="sensor-source-block"
                ><span class="sensor-source-label">相机</span
                ><el-select
                  v-model="selectedDefaultCameras"
                  multiple
                  filterable
                  collapse-tags
                  collapse-tags-tooltip
                  :disabled="!form.defaults.uploadFile"
                  aria-label="默认相机（可多选）"
                  placeholder="请选择相机"
                  class="!w-280px"
                ><el-option
                  v-for="item in cameraOptions"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value" /></el-select
                ></div>
              </div>
            </el-form-item>
            <el-row :gutter="18">
              <el-col :xs="24" :md="12"
              ><el-form-item label="生效开始"
              ><el-date-picker
                v-model="form.defaults.schedule.start"
                type="date"
                value-format="YYYY-MM-DD"
                placeholder="不限"
                :disabled="!form.defaults.uploadFile"
                style="width: 100%" /></el-form-item
              ></el-col>
              <el-col :xs="24" :md="12"
              ><el-form-item label="生效结束"
              ><el-date-picker
                v-model="form.defaults.schedule.end"
                type="date"
                value-format="YYYY-MM-DD"
                placeholder="不限"
                :disabled="!form.defaults.uploadFile"
                style="width: 100%" /></el-form-item
              ></el-col>
            </el-row>
            <el-form-item label="Topic 组禁止上传列表"
            ><el-input
              v-model="form.defaults.topicBlacklist"
              name="topicBlacklist"
              autocomplete="off"
              :disabled="!form.defaults.uploadFile"
              placeholder="多个 Topic 使用逗号分隔"
            /></el-form-item>
            <el-form-item label="默认动作"
            ><el-checkbox
              :model-value="form.defaults.recordEvent"
              @change="handleRecordEventChange"
            >记录事件</el-checkbox
            ><el-checkbox
              :model-value="form.defaults.createPingcode"
              :disabled="!form.defaults.recordEvent"
              @change="handleCreatePingcodeChange"
            >创建 PingCode</el-checkbox
            ><el-checkbox
              :model-value="form.defaults.uploadFile"
              :disabled="!form.defaults.recordEvent || !form.defaults.createPingcode"
              @change="handleUploadFileChange"
            >上传文件</el-checkbox
            ></el-form-item
            >
            <el-form-item label="默认上传限制"
            ><LimitEditor v-model="form.defaults.limits" :disabled="!form.defaults.uploadFile"
            /></el-form-item>
          </div>
        </section>

        <section class="editor-section">
          <div class="section-title"
          ><Icon icon="ep:flag" />选择 Trigger 规则<span>至少选择 1 条</span></div
          >
          <el-form-item prop="rules">
            <el-select
              v-model="selectedTriggerIds"
              multiple
              filterable
              collapse-tags
              collapse-tags-tooltip
              aria-label="选择 Trigger 规则"
              placeholder="选择要启用的 Trigger 规则"
              style="width: 100%"
              @change="syncSelectedRules"
            >
              <template #header>
                <div class="rule-select-toolbar">
                  <el-checkbox
                    :model-value="isAllRulesSelected"
                    :indeterminate="isRuleSelectionIndeterminate"
                    @change="toggleAllRules"
                  >全选（{{ selectedAvailableRuleCount }}/{{ allRuleIds.length }}）</el-checkbox
                  >
                  <el-button
                    v-if="selectedTriggerIds.length"
                    link
                    type="primary"
                    @click="clearAllRules"
                  >清空</el-button
                  >
                </div>
              </template>
              <el-option
                v-for="item in triggerOptions"
                :key="item.triggerId"
                :label="`${item.triggerId} · ${item.name}`"
                :value="item.triggerId"
              />
            </el-select>
          </el-form-item>
        </section>

        <section class="rule-list-section">
          <div class="section-title"
          ><Icon icon="ep:operation" />各规则覆盖配置<span>仅设置与全局默认不同的项目</span></div
          >
          <div class="rule-list-toolbar">
            <div class="rule-list-filters">
              <el-input
                v-model="ruleSearch"
                clearable
                aria-label="查询已选择规则"
                placeholder="按规则 ID 或名称快速查询"
                class="rule-search-input"
              >
                <template #prefix><Icon icon="ep:search" /></template>
              </el-input>
              <el-select
                v-model="ruleStatusFilter"
                aria-label="筛选规则配置状态"
                class="rule-status-filter"
              >
                <el-option label="全部状态" value="all" />
                <el-option label="跟随全局" value="global" />
                <el-option label="已自定义" value="custom" />
              </el-select>
            </div>
          </div>
          <div class="rule-card-grid">
            <article
              v-for="rule in pagedRules"
              :key="rule.triggerId"
              class="rule-card"
              :class="{
                'is-editing': editingRuleId === rule.triggerId
              }"
            >
              <div class="rule-card-header">
                <div class="rule-card-identity">
                  <el-tooltip
                    :content="triggerName(rule.triggerId) || '-'"
                    placement="top"
                    :show-after="300"
                  >
                    <strong>{{ triggerName(rule.triggerId) || '-' }}</strong>
                  </el-tooltip>
                  <el-tooltip :content="rule.triggerId" placement="top" :show-after="300">
                    <small>{{ rule.triggerId }}</small>
                  </el-tooltip>
                </div>
                <div class="rule-card-actions">
                  <template v-if="editingRuleId === rule.triggerId">
                    <el-button @click="cancelRuleEditor(rule.triggerId)">取消</el-button>
                    <el-button type="primary" @click="confirmRuleEditor">保存</el-button>
                  </template>
                  <el-tooltip
                    v-else
                    :content="form.defaults.uploadFile ? '编辑配置' : '请先在全局默认配置中启用“上传文件”'"
                  >
                    <el-button
                      link
                      type="primary"
                      aria-label="编辑规则配置"
                      :disabled="Boolean(editingRuleId) || !form.defaults.uploadFile"
                      @click="startRuleEditor(rule)"
                    >
                      <Icon icon="ep:edit" />
                    </el-button>
                  </el-tooltip>
                  <el-tooltip v-if="editingRuleId !== rule.triggerId" content="删除规则">
                    <el-button
                      link
                      type="danger"
                      aria-label="删除规则"
                      :disabled="Boolean(editingRuleId)"
                      @click="removeRule(rule.triggerId)"
                    >
                      <Icon icon="ep:delete" />
                    </el-button>
                  </el-tooltip>
                </div>
              </div>
              <div class="rule-mode-summary">
                <template v-if="customOverrideCount(rule)">
                  <el-tag class="portal-status-chip" type="warning" effect="light" size="small">
                    自定义 {{ customOverrideCount(rule) }} 项
                  </el-tag>
                  <el-tag
                    class="portal-status-chip"
                    v-if="customOverrideCount(rule) < 4"
                    type="primary"
                    effect="light"
                    size="small"
                  >
                    跟随全局 {{ 4 - customOverrideCount(rule) }} 项
                  </el-tag>
                </template>
                <el-tag class="portal-status-chip" v-else type="primary" effect="light" size="small">全部跟随全局</el-tag>
              </div>
              <el-tabs v-if="editingRuleId === rule.triggerId" type="border-card">
                <el-tab-pane label="数据源">
                  <el-radio-group v-model="rule.ovr!.sen!.mode" @change="initOverride(rule, 'sen')"
                  ><el-radio-button value="global">跟随全局</el-radio-button
                  ><el-radio-button value="custom">自定义</el-radio-button></el-radio-group
                  >
                  <div v-if="rule.ovr?.sen?.mode === 'custom'" class="sensor-source-editor mt-12px">
                    <div class="sensor-source-block">
                      <span class="sensor-source-label">基础数据</span>
                      <el-checkbox-group
                        :model-value="getRuleBaseSensors(rule)"
                        class="sensor-base-options"
                        @update:model-value="setRuleBaseSensors(rule, $event)"
                      >
                        <el-checkbox value="vehicle_body" border>车身数据（CAN）</el-checkbox>
                        <el-checkbox value="lidar" border>激光雷达（点云）</el-checkbox>
                      </el-checkbox-group>
                    </div>
                    <div class="sensor-source-block">
                      <span class="sensor-source-label">相机</span>
                      <el-select
                        :model-value="getRuleCameras(rule)"
                        multiple
                        filterable
                        collapse-tags
                        collapse-tags-tooltip
                        aria-label="规则相机（可多选）"
                        placeholder="请选择相机"
                        class="!w-280px"
                        @update:model-value="setRuleCameras(rule, $event)"
                      >
                        <el-option
                          v-for="item in cameraOptions"
                          :key="item.value"
                          :label="item.label"
                          :value="item.value"
                        />
                      </el-select>
                    </div>
                  </div>
                  <div v-else class="inherit-hint"
                  >继承 {{ form.defaults.sensors.length }} 个默认数据源</div
                  >
                </el-tab-pane>
                <el-tab-pane label="上传限制">
                  <el-radio-group v-model="rule.ovr!.lim!.mode" @change="initOverride(rule, 'lim')"
                  ><el-radio-button value="global">跟随全局</el-radio-button
                  ><el-radio-button value="custom">自定义</el-radio-button></el-radio-group
                  >
                  <LimitEditor
                    v-if="rule.ovr?.lim?.mode === 'custom'"
                    v-model="rule.ovr.lim.limits!"
                    class="mt-12px"
                  />
                  <div v-else class="inherit-hint"
                  >继承 {{ form.defaults.limits.length }} 条默认限制</div
                  >
                </el-tab-pane>
                <el-tab-pane label="生效周期">
                  <el-radio-group v-model="rule.ovr!.sch!.mode" @change="initOverride(rule, 'sch')"
                  ><el-radio-button value="global">跟随全局</el-radio-button
                  ><el-radio-button value="custom">自定义</el-radio-button></el-radio-group
                  >
                  <el-row v-if="rule.ovr?.sch?.mode === 'custom'" :gutter="18" class="mt-12px"
                  ><el-col :span="12"
                  ><el-date-picker
                    v-model="rule.ovr.sch.schedule!.start"
                    type="date"
                    value-format="YYYY-MM-DD"
                    placeholder="生效开始"
                    style="width: 100%" /></el-col
                  ><el-col :span="12"
                  ><el-date-picker
                    v-model="rule.ovr.sch.schedule!.end"
                    type="date"
                    value-format="YYYY-MM-DD"
                    placeholder="生效结束"
                    style="width: 100%" /></el-col
                  ></el-row>
                  <div v-else class="inherit-hint">继承全局生效周期</div>
                </el-tab-pane>
                <el-tab-pane label="其他配置">
                  <el-radio-group v-model="rule.ovr!.ext!.mode" @change="initOverride(rule, 'ext')"
                  ><el-radio-button value="global">跟随全局</el-radio-button
                  ><el-radio-button value="custom">自定义</el-radio-button></el-radio-group
                  >
                  <div v-if="rule.ovr?.ext?.mode === 'custom'" class="override-fields"
                  ><el-input
                    v-model="rule.ovr.ext.topicBlacklist"
                    placeholder="Topic 组禁止上传列表"
                  /><el-checkbox v-model="rule.ovr.ext.recordEvent">记录事件</el-checkbox
                  ><el-checkbox v-model="rule.ovr.ext.createPingcode">创建 PingCode</el-checkbox
                  ><el-checkbox v-model="rule.ovr.ext.uploadFile">上传文件</el-checkbox></div
                  >
                  <div v-else class="inherit-hint">继承全局默认动作与 Topic 黑名单</div>
                </el-tab-pane>
              </el-tabs>
            </article>
            <el-empty
              v-if="!filteredRules.length"
              class="rule-list-empty"
              :image-size="64"
              description="没有匹配的规则"
            />
          </div>
          <Pagination
            v-model:page="rulePage"
            v-model:limit="rulePageSize"
            :total="filteredRules.length"
            :page-sizes="[10, 20, 50, 100]"
          />
        </section>
      </el-form>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import {
  getAllTriggerDefs,
  getVehicleSoftwareVersions,
  getVehicleTypes,
  type TriggerDefVO
} from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import {
  createUploadRuleEngine,
  deleteUploadRuleEngine,
  getUploadRuleEngine,
  getUploadRuleEngineConflicts,
  getUploadRuleEnginePage,
  updateUploadRuleEngine,
  type SoftwareVersionOperator,
  type UploadRuleEngineConflictVO,
  type UploadRuleEngineSaveReqVO,
  type UploadRuleEngineVO,
  type UploadRuleItemVO
} from '@/api/trigger/ruleEngine'
import LimitEditor from './components/LimitEditor.vue'
import './rule-engine.scss'

defineOptions({ name: 'TriggerRuleEngine' })
const route = useRoute()
const router = useRouter()
const view = computed(() =>
  route.query.view === 'detail' || route.query.view === 'create' ? route.query.view : 'list'
)
const isCreate = computed(() => view.value === 'create')
const query = reactive({ name: '', vehicleType: '', pageNo: 1, pageSize: 20 })
const list = ref<UploadRuleEngineVO[]>([])
const total = ref(0)
const loading = ref(false)
const detailLoading = ref(false)
const saving = ref(false)
const vehicleOptions = ref<string[]>([])
const softwareVersionOptions = ref<string[]>([])
const triggerOptions = ref<TriggerDefVO[]>([])
const conflicts = ref<UploadRuleEngineConflictVO[]>([])
const operatorOptions: Array<{ label: string; value: SoftwareVersionOperator }> = [
  { label: '大于等于（≥）', value: '>=' },
  { label: '大于（>）', value: '>' },
  { label: '等于（=）', value: '=' },
  { label: '小于等于（≤）', value: '<=' },
  { label: '小于（<）', value: '<' }
]
const baseSensorOptions = [
  { value: 'vehicle_body', label: '车身数据（CAN）' },
  { value: 'lidar', label: '激光雷达（点云）' }
]
const cameraOptions = computed(() =>
  getStrDictOptions(DICT_TYPE.TRIGGER_ENGINE_CAMERA_TYPE).map((item) => ({
    value: String(item.value),
    label: item.label
  }))
)
const defaultForm = (): Required<
  Pick<
    UploadRuleEngineSaveReqVO,
    'name' | 'enabled' | 'vehicleTypes' | 'softwareVersion' | 'defaults' | 'rules'
  >
> => ({
  name: '',
  enabled: true,
  vehicleTypes: [],
  softwareVersion: {
    operator: '>=',
    version: '',
    maxVersion: '',
    softwareVersionType: 'RD_STABLE'
  },
  defaults: {
    sensors: ['vehicle_body', 'front_wide_camera'],
    limits: [],
    schedule: { start: '', end: '' },
    topicBlacklist: '',
    uploadFile: true,
    recordEvent: true,
    createPingcode: true
  },
  rules: []
})
const form = reactive(defaultForm())
const selectedTriggerIds = ref<string[]>([])
const globalDefaultsExpanded = ref(true)
const ruleSearch = ref('')
const ruleStatusFilter = ref<'all' | 'global' | 'custom'>('all')
const editingRuleId = ref('')
const editingRuleSnapshot = ref<UploadRuleItemVO>()
const rulePage = ref(1)
const rulePageSize = ref(20)
const formRef = ref<FormInstance>()
const cameraValues = computed(() => new Set(cameraOptions.value.map((item) => item.value)))
const selectedDefaultBaseSensors = computed<string[]>({
  get: () =>
    form.defaults.sensors.filter((item) => baseSensorOptions.some((x) => x.value === item)),
  set: (values) => {
    form.defaults.sensors = [...values, ...selectedDefaultCameras.value]
  }
})
const selectedDefaultCameras = computed<string[]>({
  get: () => form.defaults.sensors.filter((item) => cameraValues.value.has(item)),
  set: (values) => {
    form.defaults.sensors = [
      ...form.defaults.sensors.filter((item) => !cameraValues.value.has(item)),
      ...values
    ]
  }
})
const formRules: FormRules = {
  name: [{ required: true, message: '请输入引擎名称', trigger: 'blur' }],
  vehicleTypes: [
    { type: 'array', required: true, min: 1, message: '至少选择 1 种车型', trigger: 'change' }
  ],
  rules: [
    {
      type: 'array',
      required: true,
      min: 1,
      message: '至少选择 1 条 Trigger 规则',
      trigger: 'change'
    }
  ],
  'defaults.sensors': [
    {
      validator: (_rule, value) =>
        !form.defaults.uploadFile || (Array.isArray(value) && value.length > 0)
          ? Promise.resolve()
          : Promise.reject(new Error('至少选择 1 个默认数据源')),
      trigger: 'change'
    }
  ]
}
const formatTime = (v?: string) =>
  v
    ? new Intl.DateTimeFormat('zh-CN', {
        dateStyle: 'medium',
        timeStyle: 'medium',
        hour12: false
      }).format(new Date(v))
    : '-'
const versionText = (v?: any) =>
  !v?.version
    ? '全部版本'
    : `${v.operator || '>='} ${v.version}${v.maxVersion ? ` 至 < ${v.maxVersion}` : ''} · ${v.softwareVersionType || 'RD_STABLE'}`
const detailHref = (id: number) =>
  router.resolve({ path: route.path, query: { view: 'detail', id } }).href
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(query, { onRestore: () => { void loadList() } })

const loadList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const d = await getUploadRuleEnginePage({ ...query })
    list.value = d.list || []
    total.value = d.total || 0
  } finally {
    loading.value = false
  }
}
const loadOptions = async () => {
  const [vehicles, versions, triggers, items] = await Promise.all([
    getVehicleTypes(),
    getVehicleSoftwareVersions(),
    getAllTriggerDefs({ enabled: true }),
    getUploadRuleEngineConflicts()
  ])
  vehicleOptions.value = vehicles || []
  softwareVersionOptions.value = versions || []
  triggerOptions.value = triggers || []
  conflicts.value = items || []
}
const refreshConflicts = async () => {
  conflicts.value = (await getUploadRuleEngineConflicts()) || []
}
const search = () => {
  query.pageNo = 1
  loadList()
}
const reset = () => {
  resetTableState()
  Object.assign(query, { name: '', vehicleType: '', pageNo: 1 })
  loadList()
}
const openCreate = () => router.push({ path: route.path, query: { view: 'create' } })
const openDetail = (id: number) => router.push({ path: route.path, query: { view: 'detail', id } })
const backToList = () => router.push({ path: route.path })
const loadDetail = async () => {
  editingRuleId.value = ''
  editingRuleSnapshot.value = undefined
  if (isCreate.value) {
    Object.assign(form, defaultForm())
    selectedTriggerIds.value = []
    return
  }
  const id = Number(route.query.id)
  if (!id) return
  detailLoading.value = true
  try {
    const d = await getUploadRuleEngine(id)
    Object.assign(form, defaultForm(), structuredClone(d))
    softwareVersionOptions.value = Array.from(
      new Set(
        [
          ...softwareVersionOptions.value,
          form.softwareVersion.version,
          form.softwareVersion.maxVersion
        ].filter((item): item is string => Boolean(item))
      )
    )
    form.defaults.schedule ||= { start: '', end: '' }
    form.rules = normalizeRules(form.rules)
    selectedTriggerIds.value = form.rules.map((r) => r.triggerId)
  } finally {
    detailLoading.value = false
  }
}
const normalizeRules = (rules: UploadRuleItemVO[]) =>
  (rules || []).map((r) => ({
    ...r,
    ovr: {
      sen: { mode: r.ovr?.sen?.mode || 'global', sensors: r.ovr?.sen?.sensors || [] },
      lim: { mode: r.ovr?.lim?.mode || 'global', limits: r.ovr?.lim?.limits || [] },
      sch: {
        mode: r.ovr?.sch?.mode || 'global',
        schedule: r.ovr?.sch?.schedule || { start: '', end: '' }
      },
      ext: {
        mode: r.ovr?.ext?.mode || 'global',
        topicBlacklist: r.ovr?.ext?.topicBlacklist || '',
        recordEvent: r.ovr?.ext?.recordEvent ?? true,
        createPingcode: r.ovr?.ext?.createPingcode ?? true,
        uploadFile: r.ovr?.ext?.uploadFile ?? true
      }
    }
  }))
const syncSelectedRules = () => {
  form.rules = normalizeRules(
    selectedTriggerIds.value.map(
      (id) => form.rules.find((r) => r.triggerId === id) || { triggerId: id }
    )
  )
}
const allRuleIds = computed(() =>
  triggerOptions.value.map((item) => item.triggerId).filter(Boolean)
)
const selectedAvailableRuleCount = computed(() => {
  const selected = new Set(selectedTriggerIds.value)
  return allRuleIds.value.filter((id) => selected.has(id)).length
})
const isAllRulesSelected = computed(
  () => allRuleIds.value.length > 0 && selectedAvailableRuleCount.value === allRuleIds.value.length
)
const isRuleSelectionIndeterminate = computed(
  () => selectedAvailableRuleCount.value > 0 && !isAllRulesSelected.value
)
const toggleAllRules = (checked: boolean | string | number) => {
  selectedTriggerIds.value = checked ? [...allRuleIds.value] : []
  syncSelectedRules()
}
const clearAllRules = () => {
  selectedTriggerIds.value = []
  syncSelectedRules()
}
const removeRule = (id: string) => {
  selectedTriggerIds.value = selectedTriggerIds.value.filter((x) => x !== id)
  syncSelectedRules()
}
const startRuleEditor = (rule: UploadRuleItemVO) => {
  if (!form.defaults.uploadFile) {
    ElMessage.warning('请先在全局默认配置中启用“上传文件”')
    return
  }
  if (editingRuleId.value) return
  editingRuleId.value = rule.triggerId
  editingRuleSnapshot.value = JSON.parse(JSON.stringify(rule)) as UploadRuleItemVO
}
const cancelRuleEditor = (id: string) => {
  if (editingRuleId.value !== id || !editingRuleSnapshot.value) return
  const index = form.rules.findIndex((rule) => rule.triggerId === id)
  if (index >= 0) form.rules[index] = normalizeRules([editingRuleSnapshot.value])[0]
  editingRuleId.value = ''
  editingRuleSnapshot.value = undefined
}
const confirmRuleEditor = () => {
  editingRuleId.value = ''
  editingRuleSnapshot.value = undefined
  ElMessage.success('规则配置已保存，请点击顶部保存提交全部修改')
}
const triggerName = (id: string) => triggerOptions.value.find((x) => x.triggerId === id)?.name || ''
const getRuleBaseSensors = (rule: UploadRuleItemVO) =>
  (rule.ovr?.sen?.sensors || []).filter((item) => baseSensorOptions.some((x) => x.value === item))
const getRuleCameras = (rule: UploadRuleItemVO) =>
  (rule.ovr?.sen?.sensors || []).filter((item) => cameraValues.value.has(item))
const setRuleBaseSensors = (rule: UploadRuleItemVO, values: Array<string | number | boolean>) => {
  if (!rule.ovr?.sen) return
  rule.ovr.sen.sensors = [...values.map(String), ...getRuleCameras(rule)]
}
const setRuleCameras = (rule: UploadRuleItemVO, values: Array<string | number | boolean>) => {
  if (!rule.ovr?.sen) return
  rule.ovr.sen.sensors = [
    ...(rule.ovr.sen.sensors || []).filter((item) => !cameraValues.value.has(item)),
    ...values.map(String)
  ]
}
const customOverrideCount = (rule: UploadRuleItemVO) =>
  (['sen', 'lim', 'sch', 'ext'] as const).filter(
    (section) => rule.ovr?.[section]?.mode === 'custom'
  ).length
/** 编辑期间沿用进入编辑时的状态筛选，卡片保存后再应用新状态。 */
const customOverrideCountForFilter = (rule: UploadRuleItemVO) =>
  editingRuleId.value === rule.triggerId && editingRuleSnapshot.value
    ? customOverrideCount(editingRuleSnapshot.value)
    : customOverrideCount(rule)
const filteredRules = computed(() => {
  const keyword = ruleSearch.value.trim().toLowerCase()
  return form.rules.filter((rule) => {
    const matchesKeyword =
      !keyword || `${rule.triggerId} ${triggerName(rule.triggerId)}`.toLowerCase().includes(keyword)
    const custom = customOverrideCountForFilter(rule) > 0
    const matchesStatus =
      ruleStatusFilter.value === 'all' ||
      (ruleStatusFilter.value === 'custom' && custom) ||
      (ruleStatusFilter.value === 'global' && !custom)
    return matchesKeyword && matchesStatus
  })
})
const pagedRules = computed(() => {
  const start = (rulePage.value - 1) * rulePageSize.value
  return filteredRules.value.slice(start, start + rulePageSize.value)
})
const initOverride = (rule: UploadRuleItemVO, section: 'sen' | 'lim' | 'sch' | 'ext') => {
  const o = rule.ovr!
  if (section === 'sen' && o.sen?.mode === 'custom' && !o.sen.sensors?.length)
    o.sen.sensors = [...form.defaults.sensors]
  if (section === 'lim' && o.lim?.mode === 'custom' && !o.lim.limits?.length)
    o.lim.limits = structuredClone(form.defaults.limits)
  if (section === 'sch' && o.sch?.mode === 'custom')
    o.sch.schedule ||= structuredClone(form.defaults.schedule)
  if (section === 'ext' && o.ext?.mode === 'custom')
    Object.assign(o.ext, {
      topicBlacklist: o.ext.topicBlacklist ?? form.defaults.topicBlacklist,
      recordEvent: o.ext.recordEvent ?? form.defaults.recordEvent,
      createPingcode: o.ext.createPingcode ?? form.defaults.createPingcode,
      uploadFile: o.ext.uploadFile ?? form.defaults.uploadFile
    })
}
const setUploadFileEnabled = (enabled: boolean) => {
  if (!enabled && editingRuleId.value) {
    const editingId = editingRuleId.value
    cancelRuleEditor(editingId)
    ElMessage.info('已退出规则编辑；重新启用“上传文件”后可继续修改')
  }
  form.defaults.uploadFile = enabled
  if (!enabled) nextTick(() => formRef.value?.clearValidate('defaults.sensors'))
}
const confirmDisableUpload = async () => {
  if (!form.defaults.uploadFile) return true
  try {
    await ElMessageBox.confirm(
      '关闭“上传文件”后，全局上传配置和各规则自定义将暂时锁定；现有配置会保留，重新启用后可继续编辑。确认关闭吗？',
      '关闭上传文件',
      {
        type: 'warning',
        confirmButtonText: '确认关闭',
        cancelButtonText: '取消'
      }
    )
    return true
  } catch {
    return false
  }
}
const handleUploadFileChange = async (checked: boolean | string | number) => {
  const enabled = Boolean(checked)
  if (!enabled && !(await confirmDisableUpload())) return
  setUploadFileEnabled(enabled)
}
const handleRecordEventChange = async (checked: boolean | string | number) => {
  const enabled = Boolean(checked)
  if (!enabled && !(await confirmDisableUpload())) return
  form.defaults.recordEvent = enabled
  if (!enabled) {
    form.defaults.createPingcode = false
    setUploadFileEnabled(false)
  }
}
const handleCreatePingcodeChange = async (checked: boolean | string | number) => {
  const enabled = Boolean(checked)
  if (!enabled && !(await confirmDisableUpload())) return
  form.defaults.createPingcode = enabled
  if (!enabled) setUploadFileEnabled(false)
}
/** Vue reactive Proxy 不能直接 structuredClone，先序列化为接口可接收的普通对象。 */
const cleanPayload = () => JSON.parse(JSON.stringify(form)) as UploadRuleEngineSaveReqVO
const saveEngine = async () => {
  if (!(await formRef.value?.validate().catch(() => false))) return
  saving.value = true
  try {
    if (isCreate.value) await createUploadRuleEngine(cleanPayload())
    else await updateUploadRuleEngine(Number(route.query.id), cleanPayload())
    ElMessage.success('规则引擎已保存')
    backToList()
  } catch (error) {
    console.error('保存规则引擎失败:', error)
    ElMessage.error('规则引擎保存失败，请检查配置后重试')
  } finally {
    saving.value = false
  }
}
const toggleEnabled = async () => {
  await updateUploadRuleEngine(Number(route.query.id), { enabled: !form.enabled })
  form.enabled = !form.enabled
  ElMessage.success(form.enabled ? '规则引擎已启用' : '规则引擎已停用')
}
const removeEngine = async (row: UploadRuleEngineVO) => {
  await ElMessageBox.confirm(`删除“${row.name}”后无法恢复。`, '删除规则引擎', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消'
  })
  await deleteUploadRuleEngine(row.id)
  ElMessage.success('规则引擎已删除')
  loadList()
  loadOptions()
}
const softwareVersionConflicts = computed(() =>
  conflicts.value.filter((conflict) => conflict.softwareVersionOverlap === true)
)
const relatedConflicts = computed(() =>
  softwareVersionConflicts.value.filter(
    (conflict) => isCreate.value || conflict.engineIds.includes(Number(route.query.id))
  )
)
/** query 子页切换不会重新挂载组件，返回列表时必须主动刷新列表与冲突状态。 */
const syncRouteView = async () => {
  if (view.value === 'list') {
    await Promise.all([loadList(), refreshConflicts()])
  } else {
    await loadDetail()
  }
}
watch(() => [route.query.view, route.query.id], syncRouteView, { immediate: true })
watch([ruleSearch, ruleStatusFilter, rulePageSize], () => (rulePage.value = 1))
watch(
  () => filteredRules.value.length,
  (total) => {
    const maxPage = Math.max(1, Math.ceil(total / rulePageSize.value))
    if (rulePage.value > maxPage) rulePage.value = maxPage
  }
)
onMounted(loadOptions)
</script>
