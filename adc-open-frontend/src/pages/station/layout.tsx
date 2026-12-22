/**
 * 打标台共享布局
 * 提供全屏浅色背景，渲染子路由
 * 设置浏览器 tab 标题为「采集车打标平台」
 */
import { Outlet } from '@umijs/max';
import { useEffect } from 'react';

export default function StationLayout() {
  useEffect(() => {
    document.title = '采集车打标平台';
  }, []);

  return (
    <div style={{ height: '100vh', overflow: 'hidden', background: '#f4f6fa' }}>
      <Outlet />
    </div>
  );
}
