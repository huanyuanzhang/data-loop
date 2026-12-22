import type { ProColumns } from '@ant-design/pro-components';
import { ProTable } from '@ant-design/pro-components';
import { useQuery } from '@umijs/max';
import { Input, message } from 'antd';
import React, { useState } from 'react';
import ApiDetail from '@/pages/portal/components/ApiDetail';
import {
  listPublishedGroups,
  pagePublishedApis,
} from '@/services/adc-open/kaifangpingtaimenhuduandi';
import { unwrapResult } from '@/utils/openResult';

const METHOD_STYLE: Record<string, React.CSSProperties> = {
  GET: { background: '#e6f7ff', color: '#0958d9' },
  POST: { background: '#f6ffed', color: '#389e0d' },
  PUT: { background: '#fff7e6', color: '#d46b08' },
  DELETE: { background: '#fff1f0', color: '#cf1322' },
  PATCH: { background: '#f2f3f5', color: '#646a73' },
};

export default function PortalApis() {
  const [messageApi, contextHolder] = message.useMessage();
  const [selected, setSelected] = useState<API.PublicApiRespVO>();
  const [groupId, setGroupId] = useState<number | null>(null);
  const [keyword, setKeyword] = useState('');

  const { data: groupsData } = useQuery({
    queryKey: ['open', 'public', 'groups'],
    queryFn: async () => {
      const res = await listPublishedGroups({ skipErrorHandler: true });
      return unwrapResult(res) ?? [];
    },
  });
  const groups: API.PublicGroupRespVO[] = groupsData ?? [];

  const groupMap = new Map<number, string>(
    groups
      .filter((group) => group.id != null)
      .map((group) => [group.id as number, group.name ?? '']),
  );

  // `/web/groups` 已返回每个服务组下已发布 API 的数量。
  const totalApiCount = groups.reduce(
    (total, group) => total + (group.apiCount ?? 0),
    0,
  );
  const groupApiCount = (id: number) =>
    groups.find((group) => group.id === id)?.apiCount ?? 0;

  const columns: ProColumns<API.PublicApiRespVO>[] = [
    {
      title: 'API 名称',
      dataIndex: 'name',
      width: 180,
      ellipsis: true,
      search: false,
      render: (_, record) => (
        <a
          className="font-medium"
          style={{ color: '#2f54eb', cursor: 'pointer' }}
          onClick={() => {
            setSelected(record);
            window.scrollTo(0, 0);
          }}
        >
          {record.name}
        </a>
      ),
    },
    {
      title: '路径',
      dataIndex: 'path',
      width: 240,
      search: false,
      render: (_, record) => (
        <code
          className="rounded px-1"
          style={{
            background: '#f2f3f5',
            fontFamily: 'monospace',
            fontSize: 13,
            color: '#d4380d',
          }}
        >
          /open{record.path}
        </code>
      ),
    },
    {
      title: '方法',
      dataIndex: 'method',
      width: 90,
      search: false,
      render: (_, record) => {
        const style = METHOD_STYLE[record.method ?? ''] ?? {
          background: '#f2f3f5',
          color: '#646a73',
        };
        return (
          <span
            className="rounded px-2 py-0.5 text-xs font-bold"
            style={{
              fontFamily: 'Menlo, Consolas, monospace',
              ...style,
            }}
          >
            {record.method}
          </span>
        );
      },
    },
    {
      title: '租户校验',
      dataIndex: 'tenantCheck',
      width: 110,
      search: false,
      render: (_, record) =>
        record.tenantCheck === 1 ? (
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
      title: '所属服务组',
      dataIndex: 'groupIds',
      width: 200,
      search: false,
      render: (_, record) =>
        (record.groupIds ?? [])
          .map((id) => groupMap.get(id))
          .filter(Boolean)
          .join('、') || '-',
    },
    {
      title: '描述',
      dataIndex: 'description',
      ellipsis: true,
      search: false,
    },
  ];

  if (selected) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-12">
        {contextHolder}
        <ApiDetail
          apiCode={selected.apiCode ?? ''}
          record={selected}
          groupNameById={groupMap}
          onBack={() => setSelected(undefined)}
        />
      </div>
    );
  }

  return (
    <div
      className="mx-auto flex gap-5"
      style={{ maxWidth: 1280, padding: '48px 24px 80px', alignItems: 'flex-start' }}
    >
      {/* 左侧服务组导航 */}
      <aside
        className="flex-shrink-0"
        style={{ width: 224, position: 'sticky', top: 72 }}
      >
        <div
          className="text-sm font-semibold"
          style={{ color: '#646a73', marginBottom: 8 }}
        >
          服务组
        </div>
        <nav
          className="overflow-y-auto rounded-xl bg-white"
          style={{
            border: '1px solid #e5e6eb',
            maxHeight: 520,
            padding: 6,
          }}
        >
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border-none bg-transparent text-left text-sm transition-colors"
            style={{
              padding: '8px 12px',
              color: groupId === null ? '#2f54eb' : '#1f2329',
              fontWeight: groupId === null ? 600 : 400,
              background: groupId === null ? '#f0f5ff' : 'transparent',
            }}
            onClick={() => setGroupId(null)}
          >
            <span>全部</span>
            <span style={{ color: '#646a73', fontSize: 12 }}>
              {totalApiCount}
            </span>
          </button>
          {groups.map((g) => (
            <button
              type="button"
              key={g.id}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border-none bg-transparent text-left text-sm transition-colors"
              style={{
                padding: '8px 12px',
                color: groupId === g.id ? '#2f54eb' : '#1f2329',
                fontWeight: groupId === g.id ? 600 : 400,
                background: groupId === g.id ? '#f0f5ff' : 'transparent',
              }}
              onClick={() => setGroupId(g.id ?? null)}
            >
              <span>{g.name}</span>
              <span
                style={{
                  color: groupId === g.id ? '#2f54eb' : '#646a73',
                  fontSize: 12,
                }}
              >
                {groupApiCount(g.id as number)}
              </span>
            </button>
          ))}
        </nav>
      </aside>

      {/* 右侧 API 列表 */}
      <div className="min-w-0 flex-1">
        {contextHolder}
        <h2
          className="mb-2 flex items-center gap-2.5 text-2xl font-bold"
          style={{ color: '#1f2329' }}
        >
          <span
            className="inline-block rounded-sm"
            style={{ width: 4, height: 20, background: '#2f54eb' }}
          />
          API 目录
        </h2>
        <p className="mb-6 text-sm" style={{ color: '#646a73' }}>
          已发布的 API 列表，支持关键词搜索（名称 / 路径 / 说明）、按服务组筛选与分页。
          <strong>点击 API 名称</strong>
          查看入参与出参定义、请求与响应示例。
        </p>
        <div
          className="mb-6 flex gap-2.5 rounded-lg px-5 py-4 text-sm"
          style={{
            background: '#e6f7ff',
            border: '1px solid #91d5ff',
            color: '#003a8c',
          }}
        >
          <span>ℹ️</span>
          <div>
            「需要租户校验」的 API：请求必须携带已授权的{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              X-Tenant-Id
            </code>{' '}
            头，缺失返回 400，未授权返回 403。平台校验通过后以{' '}
            <code
              className="rounded px-1"
              style={{
                background: '#f2f3f5',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#d4380d',
              }}
            >
              tenant-id
            </code>{' '}
            头注入给后端服务。
          </div>
        </div>

        {/* 搜索框 */}
        <div className="mb-4 flex items-center gap-3">
          <div className="relative" style={{ flex: 1, minWidth: 240, maxWidth: 380 }}>
            <Input
              placeholder="搜索 API 名称、路径或说明…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              style={{ paddingLeft: 34 }}
              prefix={<span style={{ opacity: 0.55 }}>🔍</span>}
            />
          </div>
          <span className="text-sm" style={{ color: '#646a73' }}>
            {/* 统计信息由 ProTable 提供 */}
          </span>
        </div>

        <ProTable<API.PublicApiRespVO>
          rowKey="apiCode"
          search={false}
          options={false}
          tableAlertRender={false}
          pagination={{ defaultPageSize: 10 }}
          request={async (params) => {
            try {
              const res = await pagePublishedApis(
                {
                  pageNo: params.current ?? 1,
                  pageSize: params.pageSize ?? 10,
                  keyword: keyword || undefined,
                  groupId: groupId ?? undefined,
                },
                { skipErrorHandler: true },
              );
              const data = unwrapResult(res);
              return {
                data: data?.list ?? [],
                total: data?.total ?? 0,
                success: true,
              };
            } catch (err) {
              messageApi.error((err as Error).message || 'API 目录加载失败');
              return { data: [], total: 0, success: true };
            }
          }}
          columns={columns}
          columnsState={{
            persistenceKey: 'portal-published-apis',
            persistenceType: 'localStorage',
          }}
        />
      </div>
    </div>
  );
}
