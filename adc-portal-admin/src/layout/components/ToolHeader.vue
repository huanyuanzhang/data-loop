<script lang="tsx">
import { defineComponent, computed } from 'vue'
import { ThemeSwitch } from '@/layout/components/ThemeSwitch'
import { Setting } from '@/layout/components/Setting'
import { Message } from '@/layout/components/Message'
import { Collapse } from '@/layout/components/Collapse'
import { UserInfo } from '@/layout/components/UserInfo'
import { Screenfull } from '@/layout/components/Screenfull'
import { Breadcrumb } from '@/layout/components/Breadcrumb'
import { SizeDropdown } from '@/layout/components/SizeDropdown'
import { LocaleDropdown } from '@/layout/components/LocaleDropdown'
import RouterSearch from '@/components/RouterSearch/index.vue'
import TenantVisit from '@/layout/components/TenantVisit/index.vue'
import { useAppStore } from '@/store/modules/app'
import { useDesign } from '@/hooks/web/useDesign'
import { checkPermi } from '@/utils/permission'
import { isMicroAppPath } from '@/utils/embeddedApp'
import router from '@/router'

const { getPrefixCls, variables } = useDesign()

const prefixCls = getPrefixCls('tool-header')

const appStore = useAppStore()

// 面包屑
// 内嵌子应用（micro / iframe）不显示面包屑：宿主路由只停在入口菜单上，
// 子应用的深层位置由它自己维护（wujie sync 写进地址栏 query），
// 面包屑按宿主 path 匹配出来的层级既不反映当前页面，点了也回不到入口。
// 注意：本文件这些 const 都在模块顶层，不能调用 useRoute()/useRouter()——
// 它们走 inject，没有组件实例时返回 undefined（曾导致 route.meta 崩溃）。
// 直接用 router 实例的 currentRoute，模块顶层安全且仍是响应式。
// 只按 path 前缀判断，不看 route.meta.query.appKey：菜单里那个字段可能缺失，
// 也可能指向非 micro 的 app，只看 meta 会漏判（曾导致该页面包屑没被隐藏）。
const isEmbeddedApp = computed(() => isMicroAppPath(router.currentRoute.value.path))
const breadcrumb = computed(() => appStore.getBreadcrumb && !isEmbeddedApp.value)

// 折叠图标
const hamburger = computed(() => appStore.getHamburger || appStore.getMobile)

// 全屏图标
const screenfull = computed(() => appStore.getScreenfull)

// 搜索图片
const search = computed(() => appStore.search)

// 尺寸图标
const size = computed(() => appStore.getSize)

// 布局
const layout = computed(() => appStore.getLayout)

// 多语言图标
const locale = computed(() => appStore.getLocale)

// 消息图标
const message = computed(() => appStore.getMessage)

// 租户切换权限
const hasTenantVisitPermission = computed(
  () => import.meta.env.VITE_APP_TENANT_ENABLE === 'true' && checkPermi(['system:tenant:visit'])
)

export default defineComponent({
  name: 'ToolHeader',
  setup() {
    return () => (
      <div
        id={`${variables.namespace}-tool-header`}
        class={[
          prefixCls,
          'h-[var(--top-tool-height)] relative px-[var(--top-tool-p-x)] flex items-center justify-between'
        ]}
      >
        {layout.value !== 'top' ? (
          <div class="h-full flex items-center">
            {hamburger.value && layout.value !== 'cutMenu' ? (
              <Collapse class="custom-hover" color="var(--top-header-text-color)"></Collapse>
            ) : undefined}
            {breadcrumb.value ? <Breadcrumb class="lt-md:hidden"></Breadcrumb> : undefined}
          </div>
        ) : undefined}
        <div class="h-full flex items-center">
          {hasTenantVisitPermission.value ? <TenantVisit class="portal-header-tenant" /> : undefined}
          {screenfull.value ? (
            <Screenfull class="custom-hover portal-header-secondary" color="var(--top-header-text-color)"></Screenfull>
          ) : undefined}
          {search.value ? (
            <RouterSearch isModal={false} color="var(--top-header-text-color)" />
          ) : undefined}
          {size.value ? (
            <SizeDropdown class="custom-hover portal-header-secondary" color="var(--top-header-text-color)"></SizeDropdown>
          ) : undefined}
          {locale.value ? (
            <LocaleDropdown
              class="custom-hover portal-header-secondary"
              color="var(--top-header-text-color)"
            ></LocaleDropdown>
          ) : undefined}
          {message.value ? (
            <Message class="custom-hover portal-header-secondary" color="var(--top-header-text-color)"></Message>
          ) : undefined}
          <ThemeSwitch />
          <Setting />
          <UserInfo></UserInfo>
        </div>
      </div>
    )
  }
})
</script>

<style lang="scss" scoped>
$prefix-cls: #{$namespace}-tool-header;

.#{$prefix-cls} {
  min-width: 0;
  line-height: normal;
  transition: left var(--transition-time-02);
}
@media (max-width: 768px) {
  .portal-header-secondary { display: none; }
  .portal-header-tenant {
    min-width: 0;
    :deep(.el-select) { width: 96px !important; }
  }
}
</style>
