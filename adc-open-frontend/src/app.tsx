import { LinkOutlined } from '@ant-design/icons';
import type { Settings as LayoutSettings } from '@ant-design/pro-components';
import type { RequestConfig, RunTimeLayoutConfig } from '@umijs/max';
import { Link } from '@umijs/max';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import React, { useEffect } from 'react';

// Initialize dayjs plugins globally
dayjs.extend(relativeTime);

import {
  ErrorBoundary,
  Footer,
  LangDropdown,
  OfflineBanner,
} from '@/components';
import defaultSettings from '../config/defaultSettings';
import { errorConfig } from './requestErrorConfig';
import { shouldUseEmbeddedOpenPlatformAdminLayout } from './utils/microApp';

const isDev = process.env.NODE_ENV === 'development';

/**
 * @see https://umijs.org/docs/api/runtime-config#getinitialstate
 * */
export async function getInitialState(): Promise<{
  settings?: Partial<LayoutSettings>;
}> {
  return {
    settings: defaultSettings as Partial<LayoutSettings>,
  };
}

// ProLayout 支持的api https://procomponents.ant.design/components/layout
export const layout: RunTimeLayoutConfig = ({ initialState }) => {
  const embeddedOpenPlatformAdmin =
    shouldUseEmbeddedOpenPlatformAdminLayout();

  const layoutConfig: ReturnType<RunTimeLayoutConfig> = {
    menuItemRender: (item, dom) => {
      if (item.path) {
        return (
          <Link to={item.path} prefetch>
            {dom}
          </Link>
        );
      }
      return dom;
    },
    actionsRender: () => {
      // `locale: false` opts out of the language switcher. ProLayout's own
      // `locale` prop is a locale string, so narrow to the boolean toggle here.
      const localeEnabled =
        (initialState?.settings as { locale?: boolean })?.locale !== false;
      return [localeEnabled && <LangDropdown key="lang" />].filter(Boolean);
    },
    // waterMarkProps: {
    //   content: initialState?.currentUser?.name,
    // },
    footerRender: () => <Footer />,
    links: isDev
      ? [
          <Link key="openapi" to="/umi/plugin/openapi" target="_blank">
            <LinkOutlined />
            <span>OpenAPI 文档</span>
          </Link>,
        ]
      : [],
    // Replace ProLayout's default ErrorBoundary with our offline-aware version,
    // so chunk load errors show friendly messages instead of "Something went wrong."
    ErrorBoundary,
    menuHeaderRender: undefined,
    // 自定义 403 页面
    // unAccessible: <div>unAccessible</div>,
    // 增加一个 loading 的状态
    childrenRender: (children) => {
      return children;
    },
    ...initialState?.settings,
  };

  if (!embeddedOpenPlatformAdmin) return layoutConfig;

  return {
    ...layoutConfig,
    pure: true,
    menuRender: false,
    menuHeaderRender: false,
    headerRender: false,
    footerRender: false,
    actionsRender: false,
    collapsedButtonRender: false,
    contentStyle: {
      padding: 0,
      margin: 0,
      minHeight: '100vh',
    },
  };
};

/**
 * @name request 配置，可以配置错误处理
 * 它基于 axios 提供了一套统一的网络请求和错误处理方案。
 * @doc https://umijs.org/docs/max/request#配置
 */
export const request: RequestConfig = {
  baseURL: '',
  ...errorConfig,
};

export function rootContainer(container: React.ReactNode) {
  return (
    <>
      <EmbeddedAdminBodyState />
      <OfflineBanner />
      <ErrorBoundary>{container}</ErrorBoundary>
    </>
  );
}

const EmbeddedAdminBodyState: React.FC = () => {
  const embeddedOpenPlatformAdmin =
    shouldUseEmbeddedOpenPlatformAdminLayout();

  useEffect(() => {
    document.body.classList.toggle(
      'embedded-open-platform-admin',
      embeddedOpenPlatformAdmin,
    );

    return () => {
      document.body.classList.remove('embedded-open-platform-admin');
    };
  }, [embeddedOpenPlatformAdmin]);

  return null;
};
