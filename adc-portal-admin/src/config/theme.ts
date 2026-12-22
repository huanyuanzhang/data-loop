import type { ThemeTypes } from '@/types/theme'

// 项目 GI 设计值；中性 info 与链接色分开维护，完整规范见 gi-theme.md。
export const GI_COLORS = {
  primary: '#165dff',
  success: '#00b42a',
  warning: '#ff7d00',
  danger: '#f53f3f',
  info: '#86909c'
} as const

export const DEFAULT_THEME: ThemeTypes = {
  elColorPrimary: GI_COLORS.primary,
  leftMenuBorderColor: 'var(--app-color-border)',
  leftMenuBgColor: 'var(--app-color-bg-elevated)',
  leftMenuBgLightColor: 'var(--app-color-bg-elevated)',
  leftMenuBgActiveColor: 'var(--app-menu-selected-bg)',
  leftMenuCollapseBgActiveColor: 'var(--app-menu-selected-bg)',
  leftMenuTextColor: 'var(--app-color-text-secondary)',
  leftMenuTextActiveColor: 'var(--app-color-primary)',
  logoTitleTextColor: 'var(--app-color-text)',
  logoBorderColor: 'var(--app-color-border)',
  topHeaderBgColor: 'var(--app-color-bg-elevated)',
  topHeaderTextColor: 'var(--app-color-text-secondary)',
  topHeaderHoverColor: 'var(--app-color-fill-tertiary)',
  topToolBorderColor: 'var(--app-color-border)'
}

export const THEME_PRESET_VERSION = 'gi-v1'

// 已核对的默认 GI 派生色；顺序为基色、浅底、边框、悬停、按下。
// 自定义主色继续使用运行时派生，默认主题必须使用这组确定值。
export const GI_STATE_PALETTES = {
  light: {
    primary: ['#165dff', '#e6f1ff', '#91bdff', '#4080ff', '#0940d9'],
    success: ['#00b42a', '#dcf5de', '#69db78', '#42cf5a', '#008f26'],
    warning: ['#ff7d00', '#fff6e6', '#ffc87a', '#ffb152', '#d96200'],
    danger: ['#f53f3f', '#fff2f0', '#ffc3bd', '#ff706b', '#cf2b31']
  },
  dark: {
    primary: ['#366edc', '#20345b', '#20345b', '#5e90e8', '#2e59ad'],
    success: ['#49aa19', '#162312', '#274916', '#306317', '#3c8618'],
    warning: ['#d89614', '#2b2111', '#594214', '#7c5914', '#aa7714'],
    danger: ['#dc4446', '#2c1618', '#5b2526', '#e86e6b', '#ad393a']
  }
} as const
