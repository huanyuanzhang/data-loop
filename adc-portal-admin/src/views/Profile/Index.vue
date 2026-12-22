<template>
  <!-- TODO @dev：可优化，对标 vben 版本 -->
  <div class="profile-page">
    <el-card class="user profile-page__summary" shadow="never">
      <template #header>
        <div class="card-header">
          <span>{{ t('profile.user.title') }}</span>
        </div>
      </template>
      <ProfileUser ref="profileUserRef" />
    </el-card>
    <el-card class="user profile-page__settings" shadow="never">
      <div>
        <el-tabs v-model="activeName" class="profile-tabs" tab-position="top">
          <el-tab-pane :label="t('profile.info.basicInfo')" name="basicInfo">
            <BasicInfo @success="handleBasicInfoSuccess" />
          </el-tab-pane>
          <el-tab-pane :label="t('profile.info.resetPwd')" name="resetPwd">
            <ResetPwd />
          </el-tab-pane>
          <el-tab-pane :label="t('profile.info.userSocial')" name="userSocial">
            <UserSocial v-model:activeName="activeName" />
          </el-tab-pane>
        </el-tabs>
      </div>
    </el-card>
  </div>
</template>
<script lang="ts" setup>
import { BasicInfo, ProfileUser, ResetPwd, UserSocial } from './components'

const { t } = useI18n()
defineOptions({ name: 'Profile' })
const activeName = ref('basicInfo')
const profileUserRef = ref()

// 处理基本信息更新成功
const handleBasicInfoSuccess = async () => {
  await profileUserRef.value?.refresh()
}
</script>
<style scoped>
.profile-page { display: grid; grid-template-columns: minmax(240px, 1fr) minmax(0, 2fr); gap: var(--app-space-16); }
.user { min-width: 0; border-radius: var(--app-surface-radius); box-shadow: none; }
.card-header { color: var(--app-color-text); font-size: var(--app-font-size-lg); font-weight: 600; }
.profile-tabs > .el-tabs__content { padding: var(--app-space-16) 0; color: var(--app-color-text-secondary); }
@media (max-width: 768px) { .profile-page { grid-template-columns: minmax(0, 1fr); } }
</style>
