import type { ProLayoutProps } from '@ant-design/pro-components';

const Settings: ProLayoutProps & {
  logo?: string | false;
} = {
  navTheme: 'light',
  colorPrimary: '#2f54eb',
  layout: 'side',
  contentWidth: 'Fluid',
  fixedHeader: false,
  fixSiderbar: true,
  colorWeak: false,
  title: 'ADC 开放平台',
  logo: false,
  iconfontUrl: '',
  token: {
    sider: {
      colorMenuBackground: '#001529',
      colorTextMenu: 'rgba(255,255,255,.65)',
      colorTextMenuActive: '#fff',
      colorTextMenuSelected: '#fff',
      colorBgMenuItemSelected: '#2f54eb',
      colorBgMenuItemHover: 'rgba(255,255,255,.08)',
      colorBgCollapsedButton: '#001529',
      colorTextCollapsedButton: 'rgba(255,255,255,.65)',
      colorTextCollapsedButtonHover: '#fff',
      colorTextMenuTitle: '#fff',
      colorTextSubMenuSelected: '#fff',
      colorBgMenuItemCollapsedElevated: '#001529',
      colorMenuItemDivider: 'rgba(255,255,255,.08)',
      paddingInlineLayoutMenu: 0,
      paddingBlockLayoutMenu: 12,
    } as any,
    pageContainer: {
      colorBgPageContainer: '#f7f8fa',
      paddingBlockPageContainerContent: 20,
      paddingInlinePageContainerContent: 24,
    } as any,
    table: {
      colorBgTableContainer: '#ffffff',
      colorBorderTable: '#e5e6eb',
      colorBgTableHeader: '#fafbfc',
      colorTextTableHeader: '#646a73',
    } as any,
    header: {
      colorBgHeader: '#fff',
      colorHeaderTitle: '#1f2329',
    } as any,
  } as any,
};

export default Settings;
