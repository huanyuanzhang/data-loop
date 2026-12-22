import { Button, Result } from 'antd';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('importing a module script failed')
  );
}

export default function RouteErrorFallback() {
  const error = useRouteError();
  const chunkError = isChunkLoadError(error);

  let title = '页面加载失败';
  let subTitle = '请稍后重试，或刷新页面。';

  if (isRouteErrorResponse(error)) {
    title = `${error.status} ${error.statusText}`;
    subTitle = error.data?.toString?.() ?? subTitle;
  } else if (error instanceof Error) {
    subTitle = error.message;
  }

  return (
    <div style={{ padding: 48 }}>
      <Result
        status="error"
        title={title}
        subTitle={chunkError ? '开发服务可能已重启，页面模块缓存失效。点击刷新即可恢复。' : subTitle}
        extra={[
          <Button type="primary" key="reload" onClick={() => window.location.reload()}>
            刷新页面
          </Button>,
          <Button key="home" onClick={() => { window.location.href = '/dashboard'; }}>
            返回概览
          </Button>,
        ]}
      />
    </div>
  );
}
