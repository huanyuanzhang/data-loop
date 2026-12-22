import React from 'react';

const HEADERS = [
  {
    name: 'X-App-Key',
    desc: '应用凭证标识，创建应用时生成',
    required: '必填',
  },
  {
    name: 'X-Timestamp',
    desc: '毫秒级时间戳',
    required: '必填，与服务器时间偏差 ≤ 300 秒',
  },
  {
    name: 'X-Nonce',
    desc: '随机字符串，防重放',
    required: '必填，600 秒内不可重复',
  },
  {
    name: 'X-Signature',
    desc: '签名值，算法见下',
    required: '必填',
  },
  {
    name: 'X-Tenant-Id',
    desc: '租户 ID',
    required: '条件必填，API 要求租户校验时必须携带且已被授权',
  },
  {
    name: 'X-Request-Id',
    desc: '链路追踪 ID',
    required: '可选，不传由平台生成；平台转发给后端时该头名为 request-id',
  },
];

const EXAMPLE = `# 输入
appKey        = demo-app-key
appSecret     = demo-app-secret
method        = POST
pathWithQuery = /open/order/detail
timestamp     = 1788253377652
nonce         = a1b2c3d4e5f6478890abcdef12345678
body          = {"orderId":"SO2026090100001"}

# 第 1 步：MD5(body)（十六进制小写）
bodyMd5 = 1322e74b6fe472e38a1b0e026d90cb07

# 第 2 步：待签名串（\\n 为换行符）
stringToSign = demo-app-key\\nPOST\\n/open/order/detail\\n1788253377652\\na1b2c3d4e5f6478890abcdef12345678\\n1322e74b6fe472e38a1b0e026d90cb07

# 第 3 步：HMAC-SHA256 后 Base64
X-Signature = dQEtFchhqddmAYDPoWUiEGeKacfgSnK14v9fFJu28I0=`;

const CURL = `curl -X POST 'https://open.example.com/open/order/detail' \\
  -H 'Content-Type: application/json' \\
  -H 'X-App-Key: demo-app-key' \\
  -H 'X-Timestamp: 1788253377652' \\
  -H 'X-Nonce: a1b2c3d4e5f6478890abcdef12345678' \\
  -H 'X-Signature: dQEtFchhqddmAYDPoWUiEGeKacfgSnK14v9fFJu28I0=' \\
  -H 'X-Tenant-Id: 1' \\
  -d '{"orderId":"SO2026090100001"}'`;

export default function PortalSign() {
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
          签名规范
        </h2>
        <p className="mb-5 text-sm" style={{ color: '#646a73' }}>
          所有 /open 请求必须携带以下请求头，验签失败返回 401。
        </p>

        {/* 请求头表格 */}
        <div
          className="mb-8 overflow-hidden rounded-xl bg-white"
          style={{ border: '1px solid #e5e6eb' }}
        >
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr style={{ background: '#fafbfc' }}>
                <th
                  className="text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  请求头
                </th>
                <th
                  className="text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  说明
                </th>
                <th
                  className="text-left text-sm font-semibold"
                  style={{
                    padding: '11px 14px',
                    color: '#646a73',
                    borderBottom: '1px solid #e5e6eb',
                  }}
                >
                  约束
                </th>
              </tr>
            </thead>
            <tbody>
              {HEADERS.map((h) => (
                <tr key={h.name}>
                  <td
                    className="text-sm"
                    style={{
                      padding: '11px 14px',
                      borderBottom: '1px solid #e5e6eb',
                    }}
                  >
                    <code
                      className="rounded px-1.5 py-0.5"
                      style={{
                        background: '#f2f3f5',
                        fontFamily: '"SF Mono", Menlo, Consolas, monospace',
                        fontSize: 13,
                        color: '#d4380d',
                      }}
                    >
                      {h.name}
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
                    {h.desc}
                  </td>
                  <td
                    className="text-sm"
                    style={{
                      padding: '11px 14px',
                      borderBottom: '1px solid #e5e6eb',
                    }}
                  >
                    {h.required.startsWith('必填') ? (
                      <span
                        className="rounded px-2.5 py-0.5 text-xs font-medium"
                        style={{
                          background: '#fff1f0',
                          color: '#f5222d',
                        }}
                      >
                        必填
                      </span>
                    ) : h.required.startsWith('条件') ? (
                      <span
                        className="rounded px-2.5 py-0.5 text-xs font-medium"
                        style={{
                          background: '#f6ffed',
                          color: '#52c41a',
                        }}
                      >
                        条件必填
                      </span>
                    ) : (
                      <span
                        className="rounded px-2.5 py-0.5 text-xs font-medium"
                        style={{
                          background: '#f6ffed',
                          color: '#52c41a',
                        }}
                      >
                        可选
                      </span>
                    )}
                    {h.required.includes('，') ? `，${h.required.split('，')[1]}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 第 1 步：拼接待签名串 */}
        <h3
          className="mb-3 text-base font-semibold"
          style={{ color: '#1f2329', marginTop: 28 }}
        >
          第 1 步：拼接待签名串
        </h3>
        <div
          className="mb-4 overflow-x-auto rounded-lg px-5 py-4 text-sm"
          style={{
            background: '#f0f5ff',
            border: '1px solid #adc6ff',
            fontFamily: '"SF Mono", Menlo, Consolas, monospace',
            whiteSpace: 'nowrap',
          }}
        >
          stringToSign = appKey + &quot;\n&quot; + method + &quot;\n&quot; + pathWithQuery + &quot;\n&quot; +
          timestamp + &quot;\n&quot; + nonce + &quot;\n&quot; + MD5(body)
        </div>
        <ul className="mb-8 space-y-1.5 pl-5 text-sm" style={{ color: '#1f2329' }}>
          <li>
            各段以换行符 <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              \n
            </code>{' '}
            分隔，避免边界歧义导致的签名碰撞。
          </li>
          <li>
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              method
            </code>{' '}
            为 HTTP 方法，<strong>统一大写</strong>，如 POST、GET。
          </li>
          <li>
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              pathWithQuery
            </code>{' '}
            为请求路径与原始查询串，形如{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              /open/order/list?pageNo=1&amp;pageSize=20
            </code>
            ：不含协议、域名与端口；<strong>原样入签</strong>
            ，不做 URL 解码、不按字典序重排、不去掉空值参数；无查询串时只写路径。请求行入签名后，签名与这一次具体请求绑定，换个路径或方法即失效。
          </li>
          <li>
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              MD5(body)
            </code>{' '}
            为请求体的 MD5 十六进制小写；GET 等无 body 请求按<strong>空字节数组</strong>计算，即固定值{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              d41d8cd98f00b204e9800998ecf8427e
            </code>
            。
          </li>
        </ul>

        {/* 第 2 步：计算签名 */}
        <h3
          className="mb-3 text-base font-semibold"
          style={{ color: '#1f2329', marginTop: 22 }}
        >
          第 2 步：计算签名
        </h3>
        <div
          className="mb-8 overflow-x-auto rounded-lg px-5 py-4 text-sm"
          style={{
            background: '#f0f5ff',
            border: '1px solid #adc6ff',
            fontFamily: '"SF Mono", Menlo, Consolas, monospace',
            whiteSpace: 'nowrap',
          }}
        >
          X-Signature = Base64( HMAC-SHA256( appSecret, stringToSign ) )
        </div>

        {/* 完整示例 */}
        <h3
          className="mb-3 text-base font-semibold"
          style={{ color: '#1f2329', marginTop: 22 }}
        >
          完整示例
        </h3>
        <p className="mb-4 text-sm" style={{ color: '#646a73' }}>
          以下示例可直接用于验证你的签名实现是否正确。
        </p>
        <pre
          className="mb-8 overflow-x-auto rounded-lg p-5 text-sm leading-7"
          style={{
            background: '#282c34',
            color: '#abb2bf',
            fontFamily: '"SF Mono", Menlo, Consolas, monospace',
          }}
        >
          {EXAMPLE}
        </pre>

        {/* curl 调用示例 */}
        <h3
          className="mb-3 text-base font-semibold"
          style={{ color: '#1f2329', marginTop: 22 }}
        >
          curl 调用示例
        </h3>
        <pre
          className="mb-8 overflow-x-auto rounded-lg p-5 text-sm leading-7"
          style={{
            background: '#282c34',
            color: '#abb2bf',
            fontFamily: '"SF Mono", Menlo, Consolas, monospace',
          }}
        >
          {CURL}
        </pre>

        {/* 警告提示 */}
        <div
          className="flex gap-2.5 rounded-lg px-5 py-4 text-sm"
          style={{
            background: '#fffbe6',
            border: '1px solid #ffe58f',
            color: '#874d00',
          }}
        >
          <span>⚠️</span>
          <div>
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              appSecret
            </code>{' '}
            只参与服务端验签，切勿写入前端代码、日志或对外传输；泄露后立即在管理后台重置密钥。
          </div>
        </div>
      </section>
    </div>
  );
}
