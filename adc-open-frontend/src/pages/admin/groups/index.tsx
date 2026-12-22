import { PlusOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { PageContainer, ProTable } from '@ant-design/pro-components';
import '../components/admin-table.css';
import { useMutation } from '@tanstack/react-query';
import { Button, message, Popconfirm } from 'antd';
import React, { useRef, useState } from 'react';
import {
  createGroup,
  pageGroups,
  updateGroup,
  updateStatus,
} from '@/services/adc-open/guanlihoutaikaifangpingtaifuwuzu';
import { formatDateTime } from '@/utils/formatTime';
import { unwrapResult } from '@/utils/openResult';
import { EnabledStatusTag } from '../components/status-tags';
import GroupApisModal from './components/GroupApisModal';
import GroupFormModal from './components/GroupFormModal';

export default function GroupsPage() {
  const actionRef = useRef<ActionType | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<API.ServiceGroupRespVO>();
  const [apisGroup, setApisGroup] = useState<API.ServiceGroupRespVO>();

  const { mutate: mutateCreate, isPending: creating } = useMutation({
    mutationFn: (values: { name: string; description?: string }) =>
      createGroup(values).then((res) => unwrapResult(res)),
    onSuccess: () => {
      messageApi.success('✅ 服务组已创建（默认启用）');
      setFormOpen(false);
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '服务组创建失败');
    },
  });

  const { mutate: mutateUpdate, isPending: updating } = useMutation({
    mutationFn: (values: { id: number; name: string; description?: string }) =>
      updateGroup(values).then((res) => unwrapResult(res)),
    onSuccess: () => {
      messageApi.success('✅ 服务组已更新');
      setFormOpen(false);
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '服务组更新失败');
    },
  });

  const { mutate: mutateStatus } = useMutation({
    mutationFn: ({
      id,
      enabledStatus,
    }: {
      id: number;
      enabledStatus: number;
    }) => updateStatus({ id, enabledStatus }).then((res) => unwrapResult(res)),
    onSuccess: (_data, variables) => {
      messageApi.success(
        variables.enabledStatus === 1
          ? '✅ 已启用，组内 API 恢复对已授权应用可调用'
          : '✅ 已禁用，组内 API 对所有已授权应用立即不可调用（授权关系保留）',
      );
      actionRef.current?.reload();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '状态更新失败');
    },
  });

  const columns: ProColumns<API.ServiceGroupRespVO>[] = [
    {
      title: 'ID',
      dataIndex: 'id',
      width: 80,
      search: false,
    },
    {
      title: '服务组名称',
      dataIndex: 'name',
      width: 220,
      ellipsis: true,
    },
    {
      title: '描述',
      dataIndex: 'description',
      search: false,
      ellipsis: true,
    },
    {
      title: '状态',
      dataIndex: 'enabledStatus',
      width: 140,
      search: false,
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
          key="apis"
          type="link"
          size="small"
          onClick={() => setApisGroup(record)}
        >
          管理 API
        </Button>,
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
          key="status"
          title={
            record.enabledStatus === 1
              ? `确定禁用服务组「${record.name}」？`
              : `确定启用服务组「${record.name}」？`
          }
          description={
            record.enabledStatus === 1
              ? '禁用后组内 API 对所有已授权应用立即不可调用，授权关系保留。'
              : '启用后组内 API 恢复对已授权应用可调用。'
          }
          okText={record.enabledStatus === 1 ? '禁用' : '启用'}
          cancelText="取消"
          onConfirm={() => {
            const id = record.id;
            const next = record.enabledStatus === 1 ? 2 : 1;
            if (id != null) {
              mutateStatus({ id, enabledStatus: next });
            }
          }}
        >
          <Button type="link" size="small">
            {record.enabledStatus === 1 ? '禁用' : '启用'}
          </Button>
        </Popconfirm>,
      ],
    },
  ];

  return (
    <PageContainer
      title="服务组管理"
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
          创建服务组
        </Button>,
      ]}
    >
      {contextHolder}
      <div className="admin-table">
        <ProTable<API.ServiceGroupRespVO>
          actionRef={actionRef}
          rowKey="id"
          columns={columns}
          search={{ labelWidth: 'auto' }}
          options={false}
          tableAlertRender={false}
          pagination={{ defaultPageSize: 10 }}
          request={async (params) => {
          try {
            const res = await pageGroups(
              {
                pageNo: params.current ?? 1,
                pageSize: params.pageSize ?? 10,
                name: params.name || undefined,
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
            messageApi.error((err as Error).message || '服务组列表加载失败');
            return { data: [], total: 0, success: true };
          }
        }}
        />
      </div>
      <GroupFormModal
        open={formOpen}
        record={editing}
        loading={creating || updating}
        onCancel={() => setFormOpen(false)}
        onSubmit={(values) => {
          const id = editing?.id;
          if (id != null) {
            mutateUpdate({ id, ...values });
          } else {
            mutateCreate(values);
          }
        }}
      />
      <GroupApisModal
        open={!!apisGroup}
        group={apisGroup}
        onClose={() => setApisGroup(undefined)}
      />
    </PageContainer>
  );
}
