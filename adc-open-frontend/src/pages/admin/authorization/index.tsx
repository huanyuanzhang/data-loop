import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import '../components/admin-table.css';
import {
  Button,
  Card,
  Empty,
  message,
  Popconfirm,
  Select,
  Table,
  Tabs,
} from 'antd';
import React, { useMemo, useState } from 'react';
import { pageGroups } from '@/services/adc-open/guanlihoutaikaifangpingtaifuwuzu';
import {
  grantServiceGroup,
  grantTenant,
  listServiceGroups,
  listTenants,
  revokeServiceGroup,
  revokeTenant,
} from '@/services/adc-open/guanlihoutaikaifangpingtaishouquan';
import { pageApps } from '@/services/adc-open/guanlihoutaikaifangpingtaiyingyong';
import { formatDateTime } from '@/utils/formatTime';
import { unwrapResult } from '@/utils/openResult';
import GrantServiceGroupModal from './components/GrantServiceGroupModal';
import GrantTenantModal from './components/GrantTenantModal';

export default function AuthorizationPage() {
  const [messageApi, contextHolder] = message.useMessage();
  const [appId, setAppId] = useState<number>();
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [tenantModalOpen, setTenantModalOpen] = useState(false);

  // 授权操作仅在选中应用后可用，取应用主键
  const requireAppId = () => {
    if (appId == null) throw new Error('请先选择应用');
    return appId;
  };

  // 应用下拉（右上角提示：暂无应用，请先创建 -> 由应用管理创建）
  const { data: apps = [] } = useQuery({
    queryKey: ['apps', 'all'],
    queryFn: async () => {
      const res = await pageApps(
        { pageNo: 1, pageSize: 200 },
        { skipErrorHandler: true },
      );
      return unwrapResult(res)?.list ?? [];
    },
  });

  // 全部服务组（授予候选，排除已授权）
  const { data: groups = [] } = useQuery({
    queryKey: ['groups', 'all'],
    queryFn: async () => {
      const res = await pageGroups(
        { pageNo: 1, pageSize: 200 },
        { skipErrorHandler: true },
      );
      return unwrapResult(res)?.list ?? [];
    },
  });

  const { data: serviceGroupAuths = [], refetch: refetchServiceGroups } =
    useQuery({
      queryKey: ['authz', 'groups', appId],
      queryFn: async () => {
        const res = await listServiceGroups(
          { appId: requireAppId() },
          { skipErrorHandler: true },
        );
        return unwrapResult(res) ?? [];
      },
      enabled: !!appId,
    });

  const { data: tenantAuths = [], refetch: refetchTenants } = useQuery({
    queryKey: ['authz', 'tenants', appId],
    queryFn: async () => {
      const res = await listTenants(
        { appId: requireAppId() },
        { skipErrorHandler: true },
      );
      return unwrapResult(res) ?? [];
    },
    enabled: !!appId,
  });

  const authorizedGroupIds = useMemo(
    () =>
      new Set(
        serviceGroupAuths
          .map((item) => item.groupId)
          .filter((value): value is number => value != null),
      ),
    [serviceGroupAuths],
  );
  const authorizedTenantIds = useMemo(
    () =>
      new Set(
        tenantAuths
          .map((item) => item.tenantId)
          .filter((value): value is number => value != null),
      ),
    [tenantAuths],
  );

  const { mutate: mutateGrantGroup, isPending: grantingGroup } = useMutation({
    mutationFn: ({
      groupId,
      expireAt,
    }: {
      groupId: number;
      expireAt?: string;
    }) =>
      grantServiceGroup({ appId: requireAppId(), groupId, expireAt }).then(
        (res) => unwrapResult(res),
      ),
    onSuccess: () => {
      messageApi.success(
        '服务组授权成功（已复活原授权记录并更新有效期，该应用鉴权缓存已失效）',
      );
      setGroupModalOpen(false);
      refetchServiceGroups();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '服务组授权失败');
    },
  });

  const { mutate: mutateRevokeGroup, isPending: revokingGroup } = useMutation({
    mutationFn: (groupId: number) =>
      revokeServiceGroup({ appId: requireAppId(), groupId }).then((res) =>
        unwrapResult(res),
      ),
    onSuccess: () => {
      messageApi.success('服务组授权已撤销，鉴权缓存已失效');
      refetchServiceGroups();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '撤销失败');
    },
  });

  const { mutate: mutateGrantTenant, isPending: grantingTenant } = useMutation({
    mutationFn: ({
      tenantId,
      expireAt,
    }: {
      tenantId: number;
      expireAt?: string;
    }) =>
      grantTenant({ appId: requireAppId(), tenantId, expireAt }).then((res) =>
        unwrapResult(res),
      ),
    onSuccess: () => {
      messageApi.success('租户授权成功（实时校验，立即生效）');
      setTenantModalOpen(false);
      refetchTenants();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '租户授权失败');
    },
  });

  const { mutate: mutateRevokeTenant, isPending: revokingTenant } = useMutation(
    {
      mutationFn: (tenantId: number) =>
        revokeTenant({ appId: requireAppId(), tenantId }).then((res) =>
          unwrapResult(res),
        ),
      onSuccess: () => {
        messageApi.success('租户授权已撤销（实时校验，立即生效）');
        refetchTenants();
      },
      onError: (error: Error) => {
        messageApi.error(error.message || '撤销失败');
      },
    },
  );

  return (
    <Card>
      {contextHolder}
      <div className="mb-4 flex items-center gap-2">
        <span className="text-sm text-gray-600">选择应用：</span>
        <Select
          className="min-w-72"
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="请选择应用"
          value={appId}
          onChange={setAppId}
          options={apps.map((app) => ({
            label: `${app.appName}（${app.appCode}）`,
            value: app.id,
          }))}
          notFoundContent={
            apps.length === 0 ? '暂无应用，请先创建' : '没有更多应用'
          }
        />
      </div>

      {!appId ? (
        <Empty description="请先选择应用" className="py-16" />
      ) : (
        <div className="admin-table">
          <Tabs
          items={[
            {
              key: 'groups',
              label: '服务组授权',
              children: (
                <>
                  <div className="mb-2 text-sm text-amber-600">
                    服务组被禁用时，即使已授权也不可调用
                  </div>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-sm text-gray-500">
                      {serviceGroupAuths.length} 个服务组已授权 ·
                      授权关系以撤销为逻辑删除，重新授权时复活原行
                    </span>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => setGroupModalOpen(true)}
                    >
                      授予服务组
                    </Button>
                  </div>
                  <Table<API.AppServiceGroupRespVO>
                    rowKey="groupId"
                    size="small"
                    dataSource={serviceGroupAuths}
                    loading={revokingGroup}
                    locale={{ emptyText: '尚未授权任何服务组' }}
                    pagination={false}
                    columns={[
                      { title: '服务组 ID', dataIndex: 'groupId', width: 110 },
                      { title: '服务组名称', dataIndex: 'groupName' },
                      {
                        title: '过期时间',
                        dataIndex: 'expireAt',
                        width: 190,
                        render: (v: string) =>
                          v ? (
                            formatDateTime(v)
                          ) : (
                            <span className="text-amber-600">永不过期</span>
                          ),
                      },
                      {
                        title: '授权时间',
                        dataIndex: 'createTime',
                        width: 190,
                        render: (v: string) => formatDateTime(v),
                      },
                      {
                        title: '操作',
                        width: 100,
                        render: (_, record) => (
                          <Popconfirm
                            title="确定撤销该服务组授权？"
                            description="撤销后应用将无法调用组内 API（立即生效），记录保留，重新授权时复活原行。"
                            onConfirm={() =>
                              record.groupId &&
                              mutateRevokeGroup(record.groupId)
                            }
                          >
                            <Button type="link" size="small" danger>
                              撤销
                            </Button>
                          </Popconfirm>
                        ),
                      },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'tenants',
              label: '租户授权',
              children: (
                <>
                  <div className="mb-2 text-sm text-amber-600">
                    租户授权鉴权时实时校验，撤销立即生效
                  </div>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-sm text-gray-500">
                      {tenantAuths.length} 个租户已授权
                    </span>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => setTenantModalOpen(true)}
                    >
                      授予租户
                    </Button>
                  </div>
                  <Table<API.AppTenantRespVO>
                    rowKey="tenantId"
                    size="small"
                    dataSource={tenantAuths}
                    loading={revokingTenant}
                    locale={{ emptyText: '尚未授权任何租户' }}
                    pagination={false}
                    columns={[
                      { title: '租户 ID', dataIndex: 'tenantId', width: 110 },
                      {
                        title: '过期时间',
                        dataIndex: 'expireAt',
                        width: 190,
                        render: (v: string) =>
                          v ? (
                            formatDateTime(v)
                          ) : (
                            <span className="text-amber-600">永不过期</span>
                          ),
                      },
                      {
                        title: '授权时间',
                        dataIndex: 'createTime',
                        width: 190,
                        render: (v: string) => formatDateTime(v),
                      },
                      {
                        title: '操作',
                        width: 100,
                        render: (_, record) => (
                          <Popconfirm
                            title={`确定撤销租户 ${record.tenantId} 的授权？`}
                            description="撤销立即生效，记录保留，重新授权时复活原行。"
                            onConfirm={() => {
                              const tenantId = record.tenantId;
                              if (tenantId != null)
                                mutateRevokeTenant(tenantId);
                            }}
                          >
                            <Button type="link" size="small" danger>
                              撤销
                            </Button>
                          </Popconfirm>
                        ),
                      },
                    ]}
                  />
                </>
              ),
            },
          ]}
        />
        </div>
      )}

      <GrantServiceGroupModal
        open={groupModalOpen}
        groups={groups}
        authorizedIds={authorizedGroupIds}
        loading={grantingGroup}
        onCancel={() => setGroupModalOpen(false)}
        onSubmit={(values) => mutateGrantGroup(values)}
      />
      <GrantTenantModal
        open={tenantModalOpen}
        authorizedTenantIds={authorizedTenantIds}
        loading={grantingTenant}
        onCancel={() => setTenantModalOpen(false)}
        onSubmit={(values) => mutateGrantTenant(values)}
      />
    </Card>
  );
}
