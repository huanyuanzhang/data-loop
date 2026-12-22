<template>
  <!-- 搜索工作栏 -->
  <DataTablePage>
    <template #filter>
      <el-form
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="100px"
      >
        <el-form-item
          :label="t('dataLabelProvider.tableColumn.code')"
          prop="code"
        >
          <el-input
            v-model="queryParams.code"
            :placeholder="t('dataLabelProvider.searchPlaceholder.code')"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelProvider.tableColumn.name')"
          prop="name"
        >
          <el-input
            v-model="queryParams.name"
            :placeholder="t('dataLabelProvider.searchPlaceholder.name')"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelProvider.tableColumn.status')"
          prop="status"
        >
          <el-select
            v-model="queryParams.status"
            :placeholder="t('dataLabelProvider.statusAll')"
            clearable
            class="!w-160px"
          >
            <el-option :label="t('dataLabelProvider.statusEnabled')" value="ENABLED" />
            <el-option :label="t('dataLabelProvider.statusDisabled')" value="DISABLED" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />
            {{ t('dataLabelProvider.btnSearch') }}
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />
            {{ t('dataLabelProvider.btnReset') }}
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon icon="ep:plus" class="mr-5px" />
          {{ t('dataLabelProvider.btnCreate') }}
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.code')"
          align="center"
          prop="code"
          min-width="140"
        />
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.name')"
          align="center"
          prop="name"
          min-width="180"
        />
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.status')"
          align="center"
          prop="status"
          width="100"
        >
          <template #default="{ row }">
            <el-switch
              :model-value="row.status === 'ENABLED'"
              @change="handleStatusChange(row)"
              :active-text="t('dataLabelProvider.statusEnabled')"
              :inactive-text="t('dataLabelProvider.statusDisabled')"
              inline-prompt
            />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.configInfo')"
          align="center"
          prop="configInfo"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span>{{ row.configInfo || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.providerSecret')"
          align="center"
          prop="providerSecret"
          min-width="200"
        >
          <template #default="{ row }">
            <div
              v-if="row.providerSecret"
              style="display: flex; align-items: center; gap: var(--app-space-6); justify-content: center"
            >
              <el-tooltip :content="row.providerSecret" placement="top" :show-after="300">
                <span class="text-ellipsis" style="max-width: 160px; cursor: pointer">{{
                  row.providerSecret
                }}</span>
              </el-tooltip>
              <el-button
                link
                type="primary"
                size="small"
                @click="copyProviderSecret(row.providerSecret)"
              >
                <Icon icon="ep:copy-document" />
              </el-button>
            </div>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.createBy')"
          align="center"
          prop="createBy"
          width="100"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.createBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.createTime')"
          align="center"
          prop="createTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.updateBy')"
          align="center"
          prop="updateBy"
          width="100"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.updateBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.updateTime')"
          align="center"
          prop="updateTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.description')"
          align="center"
          prop="description"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span>{{ row.description || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelProvider.tableColumn.action')"
          align="center"
          width="120"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button link type="primary" @click="openEditDialog(row)">
              {{ t('dataLabelProvider.btnEdit') }}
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
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 新建/编辑供应商弹窗 -->
  <AppDialog
    v-model="dialogVisible"
    :title="
      isEdit ? t('dataLabelProvider.dialog.editTitle') : t('dataLabelProvider.dialog.createTitle')
    "
    width="560px"
    destroy-on-close
    :loading="(deleteLoading) || (submitLoading)">
    <el-form ref="formRef" :model="form" :rules="formRules" label-width="100px">
      <el-form-item :label="t('dataLabelProvider.dialog.code')" prop="code">
        <el-input
          v-model="form.code"
          :placeholder="t('dataLabelProvider.dialog.code')"
          :disabled="isEdit"
          show-word-limit
          maxlength="64"
        />
        <div style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm); margin-top: var(--app-space-4)">
          {{ t('dataLabelProvider.dialog.codeRuleTip') }}
        </div>
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.name')" prop="name">
        <el-input
          v-model="form.name"
          :placeholder="t('dataLabelProvider.dialog.name')"
          show-word-limit
          maxlength="128"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.contactName')" prop="contactName">
        <el-input
          v-model="form.contactName"
          :placeholder="t('dataLabelProvider.dialog.contactName')"
          show-word-limit
          maxlength="64"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.contactPhone')" prop="contactPhone">
        <el-input
          v-model="form.contactPhone"
          :placeholder="t('dataLabelProvider.dialog.contactPhone')"
          show-word-limit
          maxlength="32"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.email')" prop="email">
        <el-input
          v-model="form.email"
          :placeholder="t('dataLabelProvider.dialog.email')"
          show-word-limit
          maxlength="128"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.description')" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          :placeholder="t('dataLabelProvider.dialog.description')"
          maxlength="512"
          show-word-limit
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.configInfo')" prop="configInfo">
        <el-input
          v-model="form.configInfo"
          type="textarea"
          :rows="4"
          :placeholder="t('dataLabelProvider.dialog.configInfoPlaceholder')"
          show-word-limit
        />
      </el-form-item>
      <!-- 钉钉通知配置：批次送标解析完成后按 Webhook 推送通知；存储上合入 configInfo JSON（dingtalkWebhook / dingtalkSecret 键） -->
      <el-form-item :label="t('dataLabelProvider.dialog.dingtalkWebhook')" prop="dingtalkWebhook">
        <el-input
          v-model="form.dingtalkWebhook"
          :placeholder="t('dataLabelProvider.dialog.dingtalkWebhookPlaceholder')"
          maxlength="512"
          clearable
        />
        <div class="form-item-tip">{{ t('dataLabelProvider.dialog.dingtalkWebhookTip') }}</div>
      </el-form-item>
      <el-form-item :label="t('dataLabelProvider.dialog.dingtalkSecret')" prop="dingtalkSecret">
        <el-input
          v-model="form.dingtalkSecret"
          :placeholder="t('dataLabelProvider.dialog.dingtalkSecretPlaceholder')"
          maxlength="256"
          clearable
        />
      </el-form-item>
      <!-- 供应商密钥：前端生成（新建时可刷新，编辑时可复制/重置） -->
      <el-form-item :label="t('dataLabelProvider.dialog.providerSecret')">
        <el-input :model-value="form.providerSecret" readonly>
          <template #append>
            <!-- 新建：刷新密钥 -->
            <el-button v-if="!isEdit" @click="form.providerSecret = generateSecret()">
              <Icon icon="ep:refresh" />
              {{ t('dataLabelProvider.btnGenerateSecret') }}
            </el-button>
            <!-- 编辑：复制 + 一键重置 -->
            <template v-else>
              <el-button @click="copyProviderSecret(form.providerSecret)">
                <Icon icon="ep:copy-document" />
              </el-button>
              <el-popconfirm
                :title="t('dataLabelProvider.dialog.resetSecretConfirm')"
                @confirm="handleResetSecret"
              >
                <template #reference>
                  <el-button :loading="resetSecretLoading">
                    <Icon icon="ep:refresh" />
                    {{ t('dataLabelProvider.btnResetSecret') }}
                  </el-button>
                </template>
              </el-popconfirm>
            </template>
          </template>
        </el-input>
        <div class="form-item-tip">
          {{
            isEdit
              ? t('dataLabelProvider.dialog.resetSecretTip')
              : t('dataLabelProvider.dialog.generateSecretTip')
          }}
        </div>
      </el-form-item>
    </el-form>
    <template #footer>
      <!-- 编辑模式下：左侧放删除按钮（与右侧保存/取消保持视觉对称） -->
      <div style="display: flex; justify-content: space-between; align-items: center; width: 100%">
        <el-popconfirm
          v-if="isEdit"
          :title="t('dataLabelProvider.dialog.deleteConfirmTitle')"
          :confirm-button-text="t('dataLabelProvider.btnDelete')"
          :cancel-button-text="t('dataLabelProvider.dialog.btnCancel')"
          @confirm="handleDelete"
        >
          <template #reference>
            <el-button :disabled="(deleteLoading) || (submitLoading)" type="danger" plain :loading="deleteLoading">
              <Icon icon="ep:delete" class="mr-5px" />
              {{ t('dataLabelProvider.btnDelete') }}
            </el-button>
          </template>
        </el-popconfirm>
        <span v-else></span>
        <div>
          <el-button :disabled="(deleteLoading) || (submitLoading)" @click="dialogVisible = false">
            {{ t('dataLabelProvider.dialog.btnCancel') }}
          </el-button>
          <el-button :disabled="(deleteLoading) || (submitLoading)" type="primary" :loading="submitLoading" @click="handleSubmit">
            {{
              isEdit
                ? t('dataLabelProvider.dialog.btnSave')
                : t('dataLabelProvider.dialog.btnSubmit')
            }}
          </el-button>
        </div>
      </div>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, computed } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import * as ProviderApi from '@/api/data-label/provider'
import type { ProviderRespVO } from '@/api/data-label/provider'
import { dateFormatter } from '@/utils/formatTime'
import { useUserNickname } from '@/hooks/web/useUserNickname'

defineOptions({ name: 'DataLabelProviderList' })

const { t } = useI18n()
const message = useMessage()
const { getUserNickname, loadUserNicknameMap } = useUserNickname()

const loading = ref(true)
const total = ref(0)
const list = ref<ProviderRespVO[]>([])
const queryParams = reactive<ProviderApi.ProviderPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  code: '',
  name: '',
  status: ''
})
const queryFormRef = ref<FormInstance>()

/** 查询列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, {
  onRestore: () => {
    void getList()
  }
})

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const res = await ProviderApi.getProviderPage(queryParams)
    list.value = res.data?.list || []
    total.value = res.data?.total || 0
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  handleQuery()
}

/** 一键复制供应商密钥 */
const copyProviderSecret = async (providerSecret: string) => {
  try {
    await navigator.clipboard.writeText(providerSecret)
    message.success(t('dataLabelProvider.copySuccess'))
  } catch {
    message.error(t('dataLabelProvider.copyFailed'))
  }
}

/** 前端生成供应商密钥：32 位大写字母 + 数字（crypto 安全随机） */
const SECRET_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const generateSecret = (): string => {
  const random = new Uint32Array(32)
  crypto.getRandomValues(random)
  return Array.from(random, (v) => SECRET_CHARSET[v % SECRET_CHARSET.length]).join('')
}

/** 一键重置供应商密钥（前端生成新密钥提交，旧密钥立即失效） */
const resetSecretLoading = ref(false)
const handleResetSecret = async () => {
  if (!editId.value) return
  const newSecret = generateSecret()
  resetSecretLoading.value = true
  try {
    await ProviderApi.resetProviderSecret({ providerId: editId.value, providerSecret: newSecret })
    form.providerSecret = newSecret
    message.success(t('dataLabelProvider.dialog.resetSecretSuccess'))
    getList()
  } finally {
    resetSecretLoading.value = false
  }
}

/** 状态切换（幂等） */
const handleStatusChange = async (row: ProviderRespVO) => {
  const newStatus = row.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
  await ProviderApi.updateProviderStatus({ providerId: row.id, status: newStatus })
  message.success(
    newStatus === 'ENABLED'
      ? t('dataLabelProvider.statusChangedEnabled')
      : t('dataLabelProvider.statusChangedDisabled')
  )
  getList()
}

/** 新建/编辑弹窗 */
const dialogVisible = ref(false)
const submitLoading = ref(false)
const deleteLoading = ref(false)
const isEdit = ref(false)
const editId = ref<number | null>(null)
const formRef = ref<FormInstance>()
const form = reactive({
  code: '',
  name: '',
  contactName: '',
  contactPhone: '',
  email: '',
  description: '',
  // 配置信息（JSON）；钉钉通知配置不单独落库，提交时以 dingtalkWebhook / dingtalkSecret 键合入 configInfo
  configInfo: '',
  dingtalkWebhook: '',
  dingtalkSecret: '',
  // 供应商密钥（编辑时只读展示，创建时由服务端生成）
  providerSecret: ''
})

const formRules = computed<FormRules>(() => ({
  code: [
    { required: true, message: t('dataLabelProvider.dialog.codeRequired'), trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
      message: t('dataLabelProvider.dialog.codePattern'),
      trigger: 'blur'
    }
  ],
  name: [{ required: true, message: t('dataLabelProvider.dialog.nameRequired'), trigger: 'blur' }],
  email: [
    {
      type: 'email',
      message: t('dataLabelProvider.dialog.emailInvalid'),
      trigger: ['blur', 'change']
    }
  ]
}))

/**
 * 解析 configInfo JSON
 * @returns 空串返回空对象；非 JSON 对象（非法 / 数组）返回 undefined
 */
const tryParseConfigInfo = (text?: string): Record<string, unknown> | undefined => {
  if (!text || !text.trim()) return {}
  try {
    const obj = JSON.parse(text)
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/**
 * 合并钉钉配置到 configInfo JSON 提交：钉钉键以专用输入框为准（清空即移除该键）；
 * textarea 内容非 JSON 时原样提交（无法合并钉钉键）
 */
const buildConfigInfo = (): string => {
  const parsed = tryParseConfigInfo(form.configInfo)
  if (parsed === undefined) return form.configInfo
  if (form.dingtalkWebhook) parsed.dingtalkWebhook = form.dingtalkWebhook
  else delete parsed.dingtalkWebhook
  if (form.dingtalkSecret) parsed.dingtalkSecret = form.dingtalkSecret
  else delete parsed.dingtalkSecret
  return Object.keys(parsed).length ? JSON.stringify(parsed, null, 2) : ''
}

const resetForm = () => {
  form.code = ''
  form.name = ''
  form.contactName = ''
  form.contactPhone = ''
  form.email = ''
  form.description = ''
  form.configInfo = ''
  form.dingtalkWebhook = ''
  form.dingtalkSecret = ''
  form.providerSecret = ''
}

const openCreateDialog = () => {
  resetForm()
  // 打开新建弹窗时自动生成密钥（可点击按钮刷新）
  form.providerSecret = generateSecret()
  isEdit.value = false
  editId.value = null
  dialogVisible.value = true
}

const openEditDialog = (row: ProviderRespVO) => {
  form.code = row.code
  form.name = row.name
  form.contactName = row.contactName || ''
  form.contactPhone = row.contactPhone || ''
  form.email = row.email || ''
  form.description = row.description || ''
  // 钉钉配置从 configInfo JSON 提取回显；textarea 展示剥离钉钉键后的其余配置
  const config = tryParseConfigInfo(row.configInfo)
  if (config) {
    form.dingtalkWebhook = (config.dingtalkWebhook as string) || ''
    form.dingtalkSecret = (config.dingtalkSecret as string) || ''
    const rest = { ...config }
    delete rest.dingtalkWebhook
    delete rest.dingtalkSecret
    form.configInfo = Object.keys(rest).length ? JSON.stringify(rest, null, 2) : ''
  } else {
    form.dingtalkWebhook = ''
    form.dingtalkSecret = ''
    form.configInfo = row.configInfo || ''
  }
  form.providerSecret = row.providerSecret || ''
  isEdit.value = true
  editId.value = row.id
  dialogVisible.value = true
}

const handleSubmit = async () => {
  if (!formRef.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  submitLoading.value = true
  try {
    if (isEdit.value && editId.value !== null) {
      await ProviderApi.updateProvider({
        providerId: editId.value,
        name: form.name,
        contactName: form.contactName,
        contactPhone: form.contactPhone,
        email: form.email,
        description: form.description,
        configInfo: buildConfigInfo()
      })
      message.success(t('dataLabelProvider.dialog.updateSuccess'))
    } else {
      await ProviderApi.createProvider({
        code: form.code,
        name: form.name,
        contactName: form.contactName,
        contactPhone: form.contactPhone,
        email: form.email,
        description: form.description,
        configInfo: buildConfigInfo(),
        providerSecret: form.providerSecret
      })
      message.success(t('dataLabelProvider.dialog.createSuccess'))
    }
    dialogVisible.value = false
    getList()
  } finally {
    submitLoading.value = false
  }
}

const handleDelete = async () => {
  if (editId.value === null) return
  deleteLoading.value = true
  try {
    await ProviderApi.deleteProvider({ providerId: editId.value })
    message.success(t('dataLabelProvider.dialog.deleteSuccess'))
    dialogVisible.value = false
    getList()
  } finally {
    deleteLoading.value = false
  }
}

onMounted(() => {
  getList()
  loadUserNicknameMap()
})
</script>

<style scoped>
.text-ellipsis {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  display: inline-block;
}

.form-item-tip {
  width: 100%;
  margin-top: var(--app-space-2);
  font-size: var(--app-font-size-sm);
  line-height: var(--app-line-height);
  color: var(--app-color-text-tertiary);
}
</style>
