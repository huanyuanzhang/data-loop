import {
  ApiOutlined,
  KeyOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { Link, Outlet, useLocation } from '@umijs/max';
import React from 'react';

const NAV_ITEMS = [
  { path: '/', label: '接入指南', icon: <SendOutlined /> },
  { path: '/sign', label: '签名规范', icon: <KeyOutlined /> },
  { path: '/apis', label: 'API 目录', icon: <ApiOutlined /> },
  { path: '/errors', label: '错误码', icon: <SafetyCertificateOutlined /> },
];

export default function PortalLayout() {
  const location = useLocation();
  const active =
    NAV_ITEMS.find((item) =>
      item.path === '/'
        ? location.pathname === '/'
        : location.pathname.startsWith(item.path),
    )?.path ?? '/';

  return (
    <div className="flex min-h-screen flex-col" style={{ background: '#f7f8fa' }}>
      <header
        className="sticky top-0 z-10 flex items-center gap-8 border-b px-10"
        style={{
          height: 56,
          borderColor: '#e5e6eb',
          background: 'rgba(255,255,255,.92)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <Link
          to="/"
          className="whitespace-nowrap text-lg font-bold"
          style={{ color: '#1f2329' }}
        >
          ADC <span style={{ color: '#2f54eb' }}>开放平台</span> · 开发者门户
        </Link>
        <nav className="flex items-center gap-6">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className="text-sm transition-colors"
              style={{
                padding: '4px 0',
                color: active === item.path ? '#2f54eb' : '#646a73',
              }}
              onMouseEnter={(e) => {
                (e.target as HTMLElement).style.color = '#2f54eb';
              }}
              onMouseLeave={(e) => {
                if (active !== item.path) {
                  (e.target as HTMLElement).style.color = '#646a73';
                }
              }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex-1" />
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
