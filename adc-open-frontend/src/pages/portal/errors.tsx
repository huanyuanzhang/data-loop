import React from 'react';

interface ErrorItem {
  httpStatus: number;
  code: string;
  msg: string;
  suggestion: string;
}

const ERRORS: ErrorItem[] = [
  {
    httpStatus: 200,
    code: '1001008001',
    msg: 'API不存在或未发布',
    suggestion: '门户详情接口返回；确认 apiCode 拼写无误，且该 API 已发布',
  },
  {
    httpStatus: 400,
    code: '1001001002',
    msg: '缺少租户ID',
    suggestion: '该 API 需要租户校验，补上 X-Tenant-Id 头',
  },
  {
    httpStatus: 400,
    code: '1001001003',
    msg: '租户ID格式非法',
    suggestion: 'X-Tenant-Id 必须是数字',
  },
  {
    httpStatus: 400,
    code: '1001007001',
    msg: '请求体读取失败',
    suggestion: '检查请求体完整性与 Content-Length 后重试',
  },
  {
    httpStatus: 401,
    code: '1001000001',
    msg: '缺少必要的签名请求头',
    suggestion: '检查四个签名头是否齐全',
  },
  {
    httpStatus: 401,
    code: '1001000002',
    msg: '请求已过期',
    suggestion: '校准本机时钟，时间戳偏差需 ≤ 300 秒',
  },
  {
    httpStatus: 401,
    code: '1001000003',
    msg: '检测到重放请求',
    suggestion: '每次请求使用全新 nonce',
  },
  {
    httpStatus: 401,
    code: '1001000004',
    msg: '无效的应用',
    suggestion: '确认 appKey 正确且应用存在',
  },
  {
    httpStatus: 401,
    code: '1001000005',
    msg: '应用已禁用',
    suggestion: '联系管理员启用应用',
  },
  {
    httpStatus: 401,
    code: '1001000006',
    msg: '签名验证失败',
    suggestion: '对照示例逐步核对签名串与密钥',
  },
  {
    httpStatus: 403,
    code: '1001001001',
    msg: 'API未授权',
    suggestion:
      '确认应用已被授予包含该 API 的服务组，且 API 已发布、服务组未禁用',
  },
  {
    httpStatus: 403,
    code: '1001001004',
    msg: '租户未授权',
    suggestion: '联系管理员为应用授予该租户权限',
  },
  {
    httpStatus: 413,
    code: '1001007002',
    msg: '请求体超过大小限制',
    suggestion: '单个请求体上限 2MB，请拆分或改用文件上传通道',
  },
  {
    httpStatus: 502,
    code: '1001006002',
    msg: '后端服务调用失败',
    suggestion: '后端服务不可达，稍后重试或联系平台',
  },
  {
    httpStatus: 503,
    code: '1001006003',
    msg: '后端服务无可用实例',
    suggestion: '后端服务未注册或实例全部下线，联系平台确认服务状态',
  },
  {
    httpStatus: 504,
    code: '1001006001',
    msg: '后端服务调用超时',
    suggestion: '后端处理超时，可重试；持续出现请联系平台',
  },
];

// 计算 rowspan：按 httpStatus 分组
function computeRowSpan(errors: ErrorItem[]): Map<number, number> {
  const counts = new Map<number, number>();
  errors.forEach((e) => {
    counts.set(e.httpStatus, (counts.get(e.httpStatus) ?? 0) + 1);
  });
  return counts;
}

export default function PortalErrors() {
  const rowSpanMap = computeRowSpan(ERRORS);
  const renderedStatuses = new Set<number>();

  return (
    <div
      className="mx-auto"
      style={{ maxWidth: 1080, padding: '48px 24px 80px' }}
    >
      <section>
        <h2
          className="mb-2 flex items-center gap-2.5 text-2xl font-bold"
          style={{ color: '#1f2329' }}
        >
          <span
            className="inline-block rounded-sm"
            style={{ width: 4, height: 20, background: '#2f54eb' }}
          />
          错误码参考
        </h2>
        <p className="mb-5 text-sm" style={{ color: '#646a73' }}>
          开放接口错误响应体为{' '}
          <code
            className="rounded px-1"
            style={{
              background: '#f2f3f5',
              fontFamily: 'monospace',
              fontSize: 13,
              color: '#d4380d',
            }}
          >
            {'{"code": ..., "msg": "..."}'}
          </code>
          ，HTTP 状态码语义化；门户自身的目录接口（
          <code
            className="rounded px-1"
            style={{
              background: '#f2f3f5',
              fontFamily: 'monospace',
              fontSize: 13,
              color: '#d4380d',
            }}
          >
            /web/**
          </code>
          ）统一返回 HTTP 200，错误只体现在{' '}
          <code
            className="rounded px-1"
            style={{
              background: '#f2f3f5',
              fontFamily: 'monospace',
              fontSize: 13,
              color: '#d4380d',
            }}
          >
            code
          </code>{' '}
          上。
        </p>

        <div
          className="overflow-hidden rounded-xl bg-white"
          style={{ border: '1px solid #e5e6eb' }}
        >
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr style={{ background: '#fafbfc' }}>
                <th
                  className="whitespace-nowrap text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  HTTP 状态
                </th>
                <th
                  className="whitespace-nowrap text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  code
                </th>
                <th
                  className="whitespace-nowrap text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  msg
                </th>
                <th
                  className="whitespace-nowrap text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  处理建议
                </th>
              </tr>
            </thead>
            <tbody>
              {ERRORS.map((e) => {
                const isFirst = !renderedStatuses.has(e.httpStatus);
                if (isFirst) {
                  renderedStatuses.add(e.httpStatus);
                }
                const span = rowSpanMap.get(e.httpStatus) ?? 1;

                return (
                  <tr key={e.code}>
                    {isFirst && (
                      <td
                        className="text-center text-sm font-medium"
                        rowSpan={span}
                        style={{
                          padding: '11px 14px',
                          borderBottom: '1px solid #e5e6eb',
                          color: '#1f2329',
                          verticalAlign: 'middle',
                        }}
                      >
                        {e.httpStatus}
                      </td>
                    )}
                    <td
                      className="text-sm"
                      style={{
                        padding: '11px 14px',
                        borderBottom: '1px solid #e5e6eb',
                      }}
                    >
                      <code
                        className="rounded px-1.5 py-0.5 font-bold"
                        style={{
                          background: '#f2f3f5',
                          fontFamily: '"SF Mono", Menlo, Consolas, monospace',
                          fontSize: 13,
                          color: '#d4380d',
                        }}
                      >
                        {e.code}
                      </code>
                    </td>
                    <td
                      className="text-sm"
                      style={{
                        padding: '11px 14px',
                        borderBottom: '1px solid #e5e6eb',
                        color: '#1f2329',
                      }}
                    >
                      {e.msg}
                    </td>
                    <td
                      className="text-sm"
                      style={{
                        padding: '11px 14px',
                        borderBottom: '1px solid #e5e6eb',
                        color: '#1f2329',
                      }}
                    >
                      {e.suggestion}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
