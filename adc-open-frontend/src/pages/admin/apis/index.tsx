import { PlusOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { PageContainer, ProTable } from '@ant-design/pro-components';
import '../components/admin-table.css';
import { useMutation } from '@tanstack/react-query';
import { Button, message, Tag } from 'antd';
import React, { useRef, useState } from 'react';
import {
  createApi,
  pageApis,
  publishApi,
  unpublishApi,
  updateApi,
} from '@/services/adc-open/guanlihoutaikaifangpingtaiApi';
import { unwrapResult } from '@/utils/openResult';
import { PublishedStatusTag, TenantCheckTag } from '../components/status-tags';
import ApiFormModal from './components/ApiFormModal';
import { isSchemaRegistered } from './schema';

const hasSchemas = (record: API.ApiRespVO) =>
  isSchemaRegistered(record.requestSchema) &&
  isSchemaRegistered(record.responseSchema);

export default function ApisPage() {
  const actionRef = useRef<ActionType | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<API.ApiRespVO>();

  const { mutate: mutateCreate, isPending: creating } = useMutation({
    mutationFn: (values: Partial<API.ApiSaveReqVO>) =>
      createApi(values as API.ApiSaveReqVO).then((res) => unwrapResult(res)),
    onSuccess: () => {
      messageApi.success('✅ 已创建（草稿状态）');
      setFormOpen(false);
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || 'API 创建失败');
    },
  });

  const { mutate: mutateUpdate, isPending: updating } = useMutation({
    mutationFn: (values: Partial<API.ApiSaveReqVO>) =>
      updateApi(values as API.ApiSaveReqVO).then((res) => unwrapResult(res)),
    onSuccess: () => {
      messageApi.success('✅ 已更新，已发布状态将同步失效相关鉴权缓存');
      setFormOpen(false);
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || 'API 更新失败');
    },
  });

  const { mutate: mutatePublish } = useMutation({
    mutationFn: ({ id, unpub }: { id: number; unpub?: boolean }) =>
      (unpub ? unpublishApi({ id }) : publishApi({ id })).then((res) =>
        unwrapResult(res),
      ),
    onSuccess: (_data, variables) => {
      messageApi.success(
        variables.unpub
          ? '✅ API 已下架，相关应用鉴权缓存已失效'
          : '✅ API 已发布，相关应用鉴权缓存已失效',
      );
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '发布状态变更失败');
    },
  });

  const columns: ProColumns<API.ApiRespVO>[] = [
    {
      title: '业务标识',
      dataIndex: 'apiCode',
      width: 140,
      search: false,
      ellipsis: true,
      render: (_, record) => (
        <code className="rounded bg-gray-100 px-1">{record.apiCode}</code>
      ),
    },
    {
      title: '名称',
      dataIndex: 'name',
      width: 180,
      ellipsis: true,
    },
    {
      title: '路径',
      dataIndex: 'path',
      width: 200,
      ellipsis: true,
      render: (_, record) => (
        <code className="rounded bg-gray-100 px-1">{record.path}</code>
      ),
    },
    {
      title: '方法',
      dataIndex: 'method',
      width: 100,
      valueType: 'select',
      fieldProps: {
        options: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((m) => ({
          label: m,
          value: m,
        })),
      },
      render: (_, record) => (
        <span
          className="inline-block min-w-14 rounded border px-1.5 py-0.5 text-center text-xs font-medium"
          style={{
            color: '#1677ff',
            borderColor: '#91caff',
            background: '#e6f4ff',
          }}
        >
          {record.method}
        </span>
      ),
    },
    {
      title: '调用类型',
      dataIndex: 'invokeType',
      width: 110,
      valueEnum: {
        HTTP: { text: 'HTTP 直连' },
        FEIGN: { text: 'FEIGN 服务发现' },
      },
      render: (_, record) =>
        record.invokeType === 'FEIGN' ? 'FEIGN 服务发现' : 'HTTP 直连',
    },
    {
      title: '状态',
      dataIndex: 'publishedStatus',
      width: 110,
      valueEnum: {
        1: { text: '草稿' },
        2: { text: '已发布' },
        3: { text: '已下架' },
      },
      render: (_, record) => (
        <PublishedStatusTag status={record.publishedStatus} />
      ),
    },
    {
      title: '租户校验',
      dataIndex: 'tenantCheck',
      width: 120,
      search: false,
      render: (_, record) => <TenantCheckTag status={record.tenantCheck} />,
    },
    {
      title: '参数定义',
      dataIndex: 'requestSchema',
      width: 90,
      search: false,
      render: (_, record) =>
        hasSchemas(record) ? (
          <Tag color="success">已登记</Tag>
        ) : (
          <Tag color="error">未登记</Tag>
        ),
    },
    {
      title: '超时(ms)',
      dataIndex: 'timeoutMs',
      width: 100,
      search: false,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 160,
      fixed: 'right',
      render: (_, record) => [
        <Button
          key="edit"
          type="link"
          size="small"
          onClick={() => {
            setEditing(record);
            setFormOpen(true);
          }}
        >
          编辑
        </Button>,
        record.publishedStatus === 2 ? (
          <Button
            key="unpublish"
            type="link"
            size="small"
            danger
            onClick={() => {
              const id = record.id;
              if (id != null) mutatePublish({ id, unpub: true });
            }}
          >
            下架
          </Button>
        ) : (
          <Button
            key="publish"
            type="link"
            size="small"
            onClick={() => {
              const id = record.id;
              if (id == null) return;
              // 发布拦截：入参、出参定义必填，门户按这两段展示参数文档
              if (!hasSchemas(record)) {
                messageApi.error(
                  '发布前必须填写入参与出参定义，门户按这两段展示参数文档',
                );
                return;
              }
              mutatePublish({ id });
            }}
          >
            发布
          </Button>
        ),
      ],
    },
  ];

  return (
    <PageContainer
      title="API 管理"
      extra={[
        <Button
          key="create"
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(undefined);
            setFormOpen(true);
          }}
        >
          创建 API
        </Button>,
      ]}
    >
      {contextHolder}
      <div className="admin-table">
        <ProTable<API.ApiRespVO>
          actionRef={actionRef}
          rowKey="id"
          columns={columns}
          search={{ labelWidth: 'auto' }}
          options={false}
          tableAlertRender={false}
          pagination={{ defaultPageSize: 10 }}
          request={async (params) => {
          try {
            const res = await pageApis(
              {
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                name: params.name || undefined,
                path: params.path || undefined,
                method: params.method || undefined,
                invokeType: params.invokeType || undefined,
                publishedStatus: params.publishedStatus,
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
            messageApi.error((err as Error).message || 'API 列表加载失败');
            return { data: [], total: 0, success: true };
          }
        }}
        />
      </div>
      <ApiFormModal
        open={formOpen}
        record={editing}
        loading={creating || updating}
        onCancel={() => setFormOpen(false)}
        onSubmit={(values) => {
          const id = editing?.id;
          if (id != null) {
            mutateUpdate({ ...values, id });
          } else {
            mutateCreate(values);
          }
        }}
      />
    </PageContainer>
  );
}
