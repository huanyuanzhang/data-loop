import { ArrowLeftOutlined } from '@ant-design/icons';
import { useQuery } from '@umijs/max';
import React from 'react';
import { getPublishedApiDetail } from '@/services/adc-open/kaifangpingtaimenhuduandi';
import { unwrapResult } from '@/utils/openResult';
import {
  buildCurl,
  buildResponseExample,
  exampleText,
  type FlatParam,
  flattenSchema,
  parseSchemaJson,
  type SchemaNode,
} from '../schema-doc';

const METHOD_STYLE: Record<string, React.CSSProperties> = {
  GET: { background: '#e6f7ff', color: '#0958d9' },
  POST: { background: '#f6ffed', color: '#389e0d' },
  PUT: { background: '#fff7e6', color: '#d46b08' },
  DELETE: { background: '#fff1f0', color: '#cf1322' },
};

function CodeBlock({ text }: { text: string }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };
  return (
    <div className="relative">
      <button
        type="button"
        onClick={copy}
        className="absolute cursor-pointer text-xs"
        style={{
          top: 10,
          right: 10,
          padding: '4px 12px',
          border: '1px solid rgba(255,255,255,.25)',
          borderRadius: 5,
          background: 'rgba(255,255,255,.1)',
          color: '#abb2bf',
        }}
        onMouseEnter={(e) => {
          (e.target as HTMLElement).style.background = 'rgba(255,255,255,.2)';
          (e.target as HTMLElement).style.color = '#fff';
        }}
        onMouseLeave={(e) => {
          (e.target as HTMLElement).style.background = 'rgba(255,255,255,.1)';
          (e.target as HTMLElement).style.color = '#abb2bf';
        }}
      >
        {copied ? '已复制' : '复制'}
      </button>
      <pre
        className="overflow-x-auto rounded-lg p-5 text-sm leading-7"
        style={{
          background: '#282c34',
          color: '#abb2bf',
          fontFamily: '"SF Mono", Menlo, Consolas, monospace',
        }}
      >
        {text}
      </pre>
    </div>
  );
}

function ParamTable({ rows }: { rows: FlatParam[] }) {
  return (
    <div
      className="overflow-hidden rounded-xl bg-white"
      style={{ border: '1px solid #e5e6eb' }}
    >
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr style={{ background: '#fafbfc' }}>
            {['参数名', '类型', '必填', '说明', '示例'].map((h) => (
              <th
                key={h}
                className="text-left text-sm font-semibold"
                style={{
                  padding: '11px 14px',
                  color: '#646a73',
                  borderBottom: '1px solid #e5e6eb',
                  whiteSpace: 'nowrap',
                }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td
                className="text-sm"
                style={{
                  padding: '11px 14px',
                  borderBottom: '1px solid #e5e6eb',
                  paddingLeft: 14 + Math.min(r.depth, 4) * 20,
                }}
              >
                <span
                  className="whitespace-nowrap"
                  style={{
                    fontFamily: '"SF Mono", Menlo, Consolas, monospace',
                    fontSize: 13,
                    color: '#d4380d',
                  }}
                >
                  {r.name}
                </span>
              </td>
              <td
                className="text-sm"
                style={{
                  padding: '11px 14px',
                  borderBottom: '1px solid #e5e6eb',
                }}
              >
                <span
                  className="rounded px-2 py-0.5 text-xs"
                  style={{
                    fontFamily: '"SF Mono", Menlo, Consolas, monospace',
                    background: r.type.startsWith('array')
                      ? '#fff7e6'
                      : r.type === 'object'
                        ? '#f0f5ff'
                        : '#f2f3f5',
                    color: r.type.startsWith('array')
                      ? '#d46b08'
                      : r.type === 'object'
                        ? '#2f54eb'
                        : '#646a73',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {r.type}
                </span>
              </td>
              <td
                className="text-sm"
                style={{
                  padding: '11px 14px',
                  borderBottom: '1px solid #e5e6eb',
                }}
              >
                {r.required ? (
                  <span
                    className="rounded px-2.5 py-0.5 text-xs font-medium"
                    style={{ background: '#fff1f0', color: '#f5222d' }}
                  >
                    是
                  </span>
                ) : (
                  <span
                    className="rounded px-2.5 py-0.5 text-xs font-medium"
                    style={{ background: '#f6ffed', color: '#52c41a' }}
                  >
                    否
                  </span>
                )}
              </td>
              <td
                className="text-sm"
                style={{
                  padding: '11px 14px',
                  borderBottom: '1px solid #e5e6eb',
                  color: '#1f2329',
                }}
              >
                {r.description || '—'}
                {r.enumValues?.length ? (
                  <div
                    className="mt-1 text-xs"
                    style={{ color: '#646a73', fontFamily: 'monospace' }}
                  >
                    可选值：{r.enumValues.join(' / ')}
                  </div>
                ) : null}
                {r.format ? (
                  <div
                    className="mt-1 text-xs"
                    style={{ color: '#646a73', fontFamily: 'monospace' }}
                  >
                    format: {r.format}
                  </div>
                ) : null}
              </td>
              <td
                className="text-sm"
                style={{
                  padding: '11px 14px',
                  borderBottom: '1px solid #e5e6eb',
                }}
              >
                <span
                  className="text-xs"
                  style={{
                    color: '#646a73',
                    fontFamily: '"SF Mono", Menlo, Consolas, monospace',
                    wordBreak: 'break-all',
                  }}
                >
                  {exampleText(r.example)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginTop: 30 }}>
      <h3
        className="mb-1 flex items-center gap-2.5 text-base font-semibold"
        style={{ color: '#1f2329' }}
      >
        <span
          className="inline-block rounded-sm"
          style={{ width: 4, height: 16, background: '#2f54eb' }}
        />
        {title}
      </h3>
      {hint ? (
        <p className="mb-2.5 text-sm" style={{ color: '#646a73' }}>
          {hint}
        </p>
      ) : null}
      {children}
    </div>
  );
}

const EmptyState = ({ text }: { text: string }) => (
  <div
    className="overflow-hidden rounded-xl bg-white text-center text-sm"
    style={{ border: '1px solid #e5e6eb', padding: '28px 20px', color: '#646a73' }}
  >
    {text}
  </div>
);

export interface ApiDetailProps {
  apiCode: string;
  /** 列表行数据：详情接口失败时降级展示基本信息 */
  record?: API.PublicApiRespVO;
  groupNameById: Map<number, string>;
  onBack: () => void;
}

export default function ApiDetail({
  apiCode,
  record,
  groupNameById,
  onBack,
}: ApiDetailProps) {
  // 列表接口不带 schema 大字段，详情单独取；接口不可用时静默降级，仍能展示基本信息
  const { data: detail } = useQuery({
    queryKey: ['portal', 'api-detail', apiCode],
    queryFn: async () => {
      try {
        const res = await getPublishedApiDetail(
          { apiCode },
          { skipErrorHandler: true },
        );
        return unwrapResult(res);
      } catch {
        return undefined;
      }
    },
  });

  const api: API.PublicApiDetailRespVO = { ...record, ...detail };
  const reqSchema: SchemaNode | null = parseSchemaJson(api.requestSchema);
  const respSchema: SchemaNode | null = parseSchemaJson(api.responseSchema);
  const reqRows = flattenSchema(reqSchema);
  const respRows = flattenSchema(respSchema);
  const isGet = api.method === 'GET';
  const groupNames = (api.groupIds ?? [])
    .map((id) => groupNameById.get(id))
    .filter(Boolean);

  const methodStyle = METHOD_STYLE[api.method ?? ''] ?? {
    background: '#f2f3f5',
    color: '#646a73',
  };

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-4 flex cursor-pointer items-center gap-1.5 text-sm transition-colors"
        style={{
          padding: '6px 14px',
          border: '1px solid #e5e6eb',
          borderRadius: 6,
          background: '#fff',
          color: '#646a73',
        }}
        onMouseEnter={(e) => {
          const el = e.currentTarget;
          el.style.color = '#2f54eb';
          el.style.borderColor = '#2f54eb';
        }}
        onMouseLeave={(e) => {
          const el = e.currentTarget;
          el.style.color = '#646a73';
          el.style.borderColor = '#e5e6eb';
        }}
      >
        <ArrowLeftOutlined />
        返回目录
      </button>

      <div className="mb-1.5 flex items-center gap-3">
        <span
          className="rounded px-2 py-0.5 text-xs font-bold"
          style={{
            fontFamily: 'Menlo, Consolas, monospace',
            ...methodStyle,
          }}
        >
          {api.method}
        </span>
        <span className="text-xl font-bold" style={{ color: '#1f2329' }}>
          {api.name}
        </span>
      </div>
      <div className="mb-5 text-sm" style={{ color: '#646a73' }}>
        调用地址{' '}
        <code
          className="rounded px-1"
          style={{
            background: '#f2f3f5',
            fontFamily: 'monospace',
            fontSize: 13,
            color: '#d4380d',
          }}
        >
          /open{api.path}
        </code>
      </div>

      <div
        className="overflow-hidden rounded-xl bg-white"
        style={{ border: '1px solid #e5e6eb' }}
      >
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          {[
            { k: 'API 标识', v: <code className="rounded px-1" style={{ background: '#f2f3f5', fontFamily: 'monospace', fontSize: 13, color: '#d4380d' }}>{api.apiCode}</code> },
            {
              k: '参数位置',
              v: isGet ? 'query 查询串' : 'JSON 请求体',
            },
            {
              k: '租户校验',
              v:
                api.tenantCheck === 1 ? (
                  <span
                    className="rounded px-2.5 py-0.5 text-xs font-medium"
                    style={{ background: '#fff7e6', color: '#d46b08' }}
                  >
                    需要
                  </span>
                ) : (
                  <span
                    className="rounded px-2.5 py-0.5 text-xs font-medium"
                    style={{ background: '#f2f3f5', color: '#646a73' }}
                  >
                    无需
                  </span>
                ),
            },
            {
              k: '所属服务组',
              v: groupNames.length ? groupNames.join('、') : '—',
            },
            {
              k: '接口说明',
              v: api.description || '—',
            },
          ].map((item) => (
            <div
              key={item.k}
              className="text-sm"
              style={{
                padding: '12px 18px',
                borderRight: '1px solid #e5e6eb',
                borderBottom: '1px solid #e5e6eb',
              }}
            >
              <div style={{ fontSize: 12, color: '#646a73' }}>{item.k}</div>
              <div className="mt-1 break-all" style={{ fontSize: 14, color: '#1f2329' }}>
                {item.v}
              </div>
            </div>
          ))}
        </div>
      </div>

      {!reqSchema && !respSchema ? (
        <div
          className="mt-4 flex gap-2.5 rounded-lg px-5 py-4 text-sm"
          style={{
            background: '#fffbe6',
            border: '1px solid #ffe58f',
            color: '#874d00',
          }}
        >
          <span>⚠️</span>
          <div>
            该 API 尚未登记入参与出参定义。平台规定发布前必须填写，出现此状态请联系平台管理员补齐。
          </div>
        </div>
      ) : null}

      <Section
        title="请求参数"
        hint={
          isGet ? (
            <>
              下表每个参数名即一个 query 键，值需 percent-encode
              后拼成查询串；未编码的中文、空格、
              <code
                className="rounded px-1"
                style={{
                  background: '#f2f3f5',
                  fontFamily: 'monospace',
                  fontSize: 13,
                  color: '#d4380d',
                }}
              >
                &amp;
              </code>{' '}
              会改变参数边界。
            </>
          ) : (
            '请求体为 JSON，字段如下；参与签名的字节必须与实际发送的字节完全一致，签名后不要再让 HTTP 客户端重新序列化或调整字段顺序。'
          )
        }
      >
        {reqSchema ? (
          reqRows.length === 0 ? (
            <EmptyState text="该接口无请求参数" />
          ) : (
            <ParamTable rows={reqRows} />
          )
        ) : (
          <EmptyState text="未登记入参定义" />
        )}
      </Section>

      <Section
        title="请求示例"
        hint={
          reqSchema
            ? '示例值按入参定义中的 example 生成，尖括号占位需替换为真实值。'
            : undefined
        }
      >
        {reqSchema ? (
          <CodeBlock text={buildCurl(api, reqSchema)} />
        ) : (
          <EmptyState text="未登记入参定义，暂无示例" />
        )}
      </Section>

      <Section
        title="响应参数"
        hint={
          <>
            下表描述响应体中{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              data
            </code>{' '}
            字段的结构；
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
            与{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              msg
            </code>{' '}
            为平台统一外壳，所有开放接口一致，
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
            非 0 时{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              data
            </code>{' '}
            为{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              null
            </code>
            。
          </>
        }
      >
        {respSchema ? (
          respRows.length === 0 ? (
            <EmptyState text="该接口 data 无字段" />
          ) : (
            <ParamTable rows={respRows} />
          )
        ) : (
          <EmptyState text="未登记出参定义" />
        )}
      </Section>

      <Section title="响应示例">
        {respSchema ? (
          <CodeBlock text={buildResponseExample(respSchema)} />
        ) : (
          <EmptyState text="未登记出参定义，暂无示例" />
        )}
      </Section>
    </div>
  );
}
