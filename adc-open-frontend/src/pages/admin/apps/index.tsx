import { PlusOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { PageContainer, ProTable } from '@ant-design/pro-components';
import '../components/admin-table.css';
import { useMutation } from '@tanstack/react-query';
import { Button, message, Popconfirm } from 'antd';
import React, { useRef, useState } from 'react';
import {
  createApp,
  pageApps,
  resetSecret,
  updateApp,
  updateStatus1 as updateAppStatus,
} from '@/services/adc-open/guanlihoutaikaifangpingtaiyingyong';
import { formatDateTime } from '@/utils/formatTime';
import { unwrapResult } from '@/utils/openResult';
import { EnabledStatusTag } from '../components/status-tags';
import AppFormModal from './components/AppFormModal';
import SecretModal from './components/SecretModal';

export default function AppsPage() {
  const actionRef = useRef<ActionType | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<API.AppRespVO>();
  const [secret, setSecret] = useState<API.AppSecretRespVO>();
  const [secretOpen, setSecretOpen] = useState(false);

  const showSecret = (data: API.AppSecretRespVO) => {
    setSecret(data);
    setSecretOpen(true);
  };

  const { mutate: mutateCreate, isPending: creating } = useMutation({
    mutationFn: (values: {
      appCode: string;
      appName: string;
      description?: string;
    }) => createApp(values).then((res) => unwrapResult(res)),
    onSuccess: (data) => {
      messageApi.success('✅ 应用创建成功');
      setFormOpen(false);
      actionRef.current?.reload();
      showSecret(data);
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '应用创建失败');
    },
  });

  const { mutate: mutateUpdate, isPending: updating } = useMutation({
    mutationFn: (values: {
      id: number;
      appCode: string;
      appName: string;
      description?: string;
    }) => updateApp(values).then((res) => unwrapResult(res)),
    onSuccess: (_data, variables) => {
      messageApi.success(`✅ 应用「${variables.appName}」已更新`);
      setFormOpen(false);
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '应用更新失败');
    },
  });

  const { mutate: mutateResetSecret } = useMutation({
    mutationFn: (id: number) =>
      resetSecret({ id }).then((res) => unwrapResult(res)),
    onSuccess: (data) => {
      messageApi.success('✅ 密钥已重置（原密钥立即失效，授权关系保留）');
      actionRef.current?.reload();
      showSecret(data);
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '密钥重置失败');
    },
  });

  const { mutate: mutateStatus } = useMutation({
    mutationFn: ({
      id,
      enabledStatus,
    }: {
      id: number;
      enabledStatus: number;
    }) =>
      updateAppStatus({ id, enabledStatus }).then((res) => unwrapResult(res)),
    onSuccess: (_data, variables) => {
      messageApi.success(
        variables.enabledStatus === 1
          ? '✅ 应用已启用（签名验证实时生效，授权关系保留）'
          : '✅ 应用已禁用（签名验证实时生效，授权关系保留）',
      );
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '状态更新失败');
    },
  });

  const columns: ProColumns<API.AppRespVO>[] = [
    {
      title: '业务标识',
      dataIndex: 'appCode',
      width: 180,
      ellipsis: true,
    },
    {
      title: '应用名称',
      dataIndex: 'appName',
      width: 200,
      ellipsis: true,
    },
    {
      title: 'appKey',
      dataIndex: 'appKey',
      width: 220,
      search: false,
      ellipsis: true,
      render: (_, record) => (
        <code className="rounded bg-gray-100 px-1">{record.appKey}</code>
      ),
    },
    {
      title: '密钥（脱敏）',
      dataIndex: 'appSecret',
      width: 160,
      search: false,
      render: (_, record) => (
        <code className="rounded bg-gray-100 px-1">{`****${(record.appSecret ?? '').slice(-4)}`}</code>
      ),
    },
    {
      title: '状态',
      dataIndex: 'enabledStatus',
      width: 140,
      valueEnum: {
        1: { text: '启用', status: 'Success' },
        2: { text: '禁用', status: 'Error' },
      },
      render: (_, record) => <EnabledStatusTag status={record.enabledStatus} />,
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 180,
      search: false,
      render: (_, record) => formatDateTime(record.createTime),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 200,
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
        <Popconfirm
          key="reset"
          title={`确定重置应用「${record.appName}」的密钥？`}
          description="原密钥立即失效，授权关系保留。"
          okText="重置"
          onConfirm={() => {
            const id = record.id;
            if (id != null) mutateResetSecret(id);
          }}
        >
          <Button type="link" size="small" danger>
            重置密钥
          </Button>
        </Popconfirm>,
        <Button
          key="status"
          type="link"
          size="small"
          onClick={() => {
            const id = record.id;
            const next = record.enabledStatus === 1 ? 2 : 1;
            if (id != null) mutateStatus({ id, enabledStatus: next });
          }}
        >
          {record.enabledStatus === 1 ? '禁用' : '启用'}
        </Button>,
      ],
    },
  ];

  return (
    <PageContainer
      title="应用管理"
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
          创建应用
        </Button>,
      ]}
    >

      {contextHolder}
      <div className="admin-table">
        <ProTable<API.AppRespVO>
          actionRef={actionRef}
          rowKey="id"
          columns={columns}
          search={{ labelWidth: 'auto' }}
          options={false}
          tableAlertRender={false}
          pagination={{ defaultPageSize: 10 }}
          request={async (params) => {
          try {
            const res = await pageApps(
              {
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                appName: params.appName || undefined,
                appCode: params.appCode || undefined,
                enabledStatus: params.enabledStatus,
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
            messageApi.error((err as Error).message || '应用列表加载失败');
            return { data: [], total: 0, success: true };
          }
        }}
        />
      </div>
      <AppFormModal
        open={formOpen}
        record={editing}
        loading={creating || updating}
        onCancel={() => setFormOpen(false)}
        onSubmit={(values) => {
          const id = editing?.id;
          const appCode = editing?.appCode;
          if (id != null && appCode != null) {
            mutateUpdate({
              id,
              appCode,
              appName: values.appName,
              description: values.description,
            });
          } else {
            mutateCreate(values);
          }
        }}
      />
      <SecretModal
        open={secretOpen}
        secret={secret}
        onClose={() => setSecretOpen(false)}
      />
    </PageContainer>
  );
}
