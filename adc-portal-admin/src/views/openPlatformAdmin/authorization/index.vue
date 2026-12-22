<template>
  <ContentWrap title="授权管理">
    <div class="mb-15px flex items-center gap-10px"
    ><span class="text-[var(--app-font-size)] text-[var(--app-color-text-secondary)]">选择应用：</span
    ><el-select v-model="appId" class="!w-320px" filterable clearable placeholder="请选择应用"
    ><el-option
      v-for="app in apps"
      :key="app.id"
      :label="`${app.appName}（${app.appCode}）`"
      :value="app.id!" /></el-select
    ></div>
    <el-empty v-if="!appId" description="请先选择应用" class="py-60px" />
    <el-tabs v-else v-model="activeTab">
      <el-tab-pane label="服务组授权" name="groups">
        <el-alert
          class="mb-15px"
          type="warning"
          :closable="false"
          title="服务组被禁用时，即使已授权也不可调用；撤销为逻辑删除，重新授权时复活原记录并更新有效期。"
        />
        <div class="mb-10px flex items-center justify-between"
        ><span class="text-[var(--app-font-size)] text-[var(--app-color-text-secondary)]">{{ serviceGroupAuths.length }} 个服务组已授权</span
        ><el-button type="primary" @click="groupDialogVisible = true"
        ><Icon icon="ep:plus" class="mr-5px" />授予服务组</el-button
        ></div
        >
        <el-table v-loading="authLoading" :data="serviceGroupAuths" size="small" border>
          <el-table-column label="服务组 ID" prop="groupId" width="120" /><el-table-column
            label="服务组名称"
            prop="groupName"
            min-width="220"
          /><el-table-column label="过期时间" prop="expireAt" width="190"
          ><template #default="{ row }">{{
            row.expireAt ? formatOpenDateTime(row.expireAt) : '永不过期'
          }}</template></el-table-column
          ><el-table-column label="授权时间" prop="createTime" width="190"
          ><template #default="{ row }">{{
            formatOpenDateTime(row.createTime)
          }}</template></el-table-column
          ><el-table-column fixed="right" label="操作" width="90"
          ><template #default="{ row }"
          ><el-button link type="danger" @click="handleRevokeGroup(row)"
          >撤销</el-button
          ></template
          ></el-table-column
          >
        </el-table>
      </el-tab-pane>
      <el-tab-pane label="租户授权" name="tenants">
        <el-alert
          class="mb-15px"
          type="info"
          :closable="false"
          title="租户授权在鉴权时实时校验，撤销立即生效。"
        />
        <div class="mb-10px flex items-center justify-between"
        ><span class="text-[var(--app-font-size)] text-[var(--app-color-text-secondary)]">{{ tenantAuths.length }} 个租户已授权</span
        ><el-button type="primary" @click="tenantDialogVisible = true"
        ><Icon icon="ep:plus" class="mr-5px" />授予租户</el-button
        ></div
        >
        <el-table v-loading="authLoading" :data="tenantAuths" size="small" border>
          <el-table-column label="租户 ID" prop="tenantId" width="160" /><el-table-column
            label="过期时间"
            prop="expireAt"
            width="220"
          ><template #default="{ row }">{{
            row.expireAt ? formatOpenDateTime(row.expireAt) : '永不过期'
          }}</template></el-table-column
          ><el-table-column label="授权时间" prop="createTime" width="220"
          ><template #default="{ row }">{{
            formatOpenDateTime(row.createTime)
          }}</template></el-table-column
          ><el-table-column fixed="right" label="操作" width="90"
          ><template #default="{ row }"
          ><el-button link type="danger" @click="handleRevokeTenant(row)"
          >撤销</el-button
          ></template
          ></el-table-column
          >
        </el-table>
      </el-tab-pane>
    </el-tabs>
  </ContentWrap>
  <GrantServiceGroupDialog
    v-model="groupDialogVisible"
    :groups="groups"
    :authorized-ids="authorizedGroupIds"
    :loading="grantLoading"
    @submit="handleGrantGroup"
  />
  <GrantTenantDialog
    v-model="tenantDialogVisible"
    :authorized-ids="authorizedTenantIds"
    :tenants="tenants"
    :loading="grantLoading"
    :tenant-loading="tenantLoading"
    @submit="handleGrantTenant"
  />
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { computed, ref, watch } from 'vue'
import * as AppApi from '@/api/open/application'
import * as GroupApi from '@/api/open/serviceGroup'
import * as AuthApi from '@/api/open/authorization'
import * as TenantApi from '@/api/system/tenant'
import GrantServiceGroupDialog from './GrantServiceGroupDialog.vue'
import GrantTenantDialog from './GrantTenantDialog.vue'
import { formatOpenDateTime } from '../shared'

defineOptions({ name: 'OpenPlatformAdminAuthorization' })

const message = useMessage()
const apps = ref<AppApi.AppRespVO[]>([])
const groups = ref<GroupApi.ServiceGroupRespVO[]>([])
const tenants = ref<TenantApi.TenantVO[]>([])
const navigationState = reactive<{ appId: number | undefined; activeTab: string }>({ appId: undefined, activeTab: 'groups' })
const { appId, activeTab } = toRefs(navigationState)
const { syncToUrl } = useUrlTableState(navigationState, { numberKeys: ['appId'] })
watch([appId, activeTab], syncToUrl)
const authLoading = ref(false)
const grantLoading = ref(false)
const tenantLoading = ref(false)
const groupDialogVisible = ref(false)
const tenantDialogVisible = ref(false)
const serviceGroupAuths = ref<AuthApi.AppServiceGroupRespVO[]>([])
const tenantAuths = ref<AuthApi.AppTenantRespVO[]>([])
const authorizedGroupIds = computed(
  () =>
    new Set(
      serviceGroupAuths.value.map((item) => item.groupId).filter((id): id is number => id != null)
    )
)
const authorizedTenantIds = computed(
  () =>
    new Set(tenantAuths.value.map((item) => item.tenantId).filter((id): id is number => id != null))
)

const loadOptions = async () => {
  tenantLoading.value = true
  try {
    const [appPage, groupPage, tenantList] = await Promise.all([
    AppApi.getAppPage({ pageNo: 1, pageSize: 200 }),
      GroupApi.getServiceGroupPage({ pageNo: 1, pageSize: 200 }),
      TenantApi.getTenantList()
    ])
    apps.value = appPage.list || []
    groups.value = groupPage.list || []
    tenants.value = tenantList || []
  } finally {
    tenantLoading.value = false
  }
}

const loadAuths = async () => {
  if (!appId.value) {
    serviceGroupAuths.value = []
    tenantAuths.value = []
    return
  }
  authLoading.value = true
  try {
    const [groupList, tenantList] = await Promise.all([
      AuthApi.listServiceGroups(appId.value),
      AuthApi.listTenants(appId.value)
    ])
    serviceGroupAuths.value = groupList || []
    tenantAuths.value = tenantList || []
  } finally {
    authLoading.value = false
  }
}

const handleGrantGroup = async (data: { groupId: number; expireAt?: string }) => {
  if (!appId.value) return
  grantLoading.value = true
  try {
    await AuthApi.grantServiceGroup({ appId: appId.value, ...data })
    message.success('服务组授权成功，原授权记录已复活（如存在）')
    groupDialogVisible.value = false
    await loadAuths()
  } finally {
    grantLoading.value = false
  }
}

const handleGrantTenant = async (data: { tenantId: number; expireAt?: string }) => {
  if (!appId.value) return
  grantLoading.value = true
  try {
    await AuthApi.grantTenant({ appId: appId.value, ...data })
    message.success('租户授权成功，实时生效')
    tenantDialogVisible.value = false
    await loadAuths()
  } finally {
    grantLoading.value = false
  }
}

const handleRevokeGroup = async (row: AuthApi.AppServiceGroupRespVO) => {
  if (!appId.value || !row.groupId) return
  try {
    await message.confirm('撤销后该应用将无法调用组内 API，记录保留，确定继续吗？')
    await AuthApi.revokeServiceGroup(appId.value, row.groupId)
    message.success('服务组授权已撤销，立即生效')
    await loadAuths()
  } catch {}
}

const handleRevokeTenant = async (row: AuthApi.AppTenantRespVO) => {
  if (!appId.value || !row.tenantId) return
  try {
    await message.confirm('撤销后该应用将无法访问该租户，确定继续吗？')
    await AuthApi.revokeTenant(appId.value, row.tenantId)
    message.success('租户授权已撤销，立即生效')
    await loadAuths()
  } catch {}
}

watch(appId, loadAuths)
onMounted(async () => { await loadOptions(); if (appId.value) await loadAuths() })
</script>
