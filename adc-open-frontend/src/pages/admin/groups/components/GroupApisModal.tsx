import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Modal,
  message,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import React, { useMemo, useState } from 'react';
import { pageApis } from '@/services/adc-open/guanlihoutaikaifangpingtaiApi';
import {
  addApiToGroup,
  listApisByGroup,
  removeApiFromGroup,
} from '@/services/adc-open/guanlihoutaikaifangpingtaifuwuzu';
import { unwrapResult } from '@/utils/openResult';
import { PublishedStatusTag } from '../../components/status-tags';

export interface GroupApisModalProps {
  open: boolean;
  group?: API.ServiceGroupRespVO;
  onClose: () => void;
}

export default function GroupApisModal({
  open,
  group,
  onClose,
}: GroupApisModalProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [selectedApiId, setSelectedApiId] = useState<number>();

  const { data: groupApis = [], refetch: refetchGroupApis } = useQuery({
    queryKey: ['group-apis', group?.id],
    queryFn: async () => {
      const groupId = group?.id;
      if (groupId == null) return [];
      const res = await listApisByGroup(
        { groupId },
        { skipErrorHandler: true },
      );
      return unwrapResult(res) ?? [];
    },
    enabled: open && !!group?.id,
  });

  const groupApiIds = useMemo(
    () => new Set(groupApis.map((api) => api.id)),
    [groupApis],
  );

  const { data: allApis = [], refetch: refetchAllApis } = useQuery({
    queryKey: ['apis', 'all'],
    queryFn: async () => {
      const res = await pageApis(
        { pageNo: 1, pageSize: 200 },
        { skipErrorHandler: true },
      );
      return unwrapResult(res)?.list ?? [];
    },
  });

  const candidates = useMemo(
    () => allApis.filter((api) => api.id && !groupApiIds.has(api.id)),
    [allApis, groupApiIds],
  );

  const { mutate: mutateAdd, isPending: adding } = useMutation({
    mutationFn: (apiId: number) => {
      const groupId = group?.id;
      if (groupId == null) throw new Error('服务组未加载');
      return addApiToGroup({ groupId, apiId }).then((res) => unwrapResult(res));
    },
    onSuccess: () => {
      messageApi.success('已添加到服务组，相关应用鉴权缓存已失效');
      setSelectedApiId(undefined);
      refetchGroupApis();
      refetchAllApis();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '添加失败');
    },
  });

  const { mutate: mutateRemove, isPending: removing } = useMutation({
    mutationFn: (apiId: number) => {
      const groupId = group?.id;
      if (groupId == null) throw new Error('服务组未加载');
      return removeApiFromGroup({ groupId, apiId }).then((res) =>
        unwrapResult(res),
      );
    },
    onSuccess: () => {
      messageApi.success('已从服务组移除，相关应用鉴权缓存已失效');
      refetchGroupApis();
      refetchAllApis();
    },
    onError: (error: Error) => {
      messageApi.error(error.message || '移除失败');
    },
  });

  return (
    <>
      {contextHolder}
      <Modal
        open={open}
        title={`管理组内 API · ${group?.name ?? ''}`}
        onCancel={onClose}
        footer={null}
        width={720}
      >
        {group?.enabledStatus === 2 && (
          <Alert
            className="mb-4"
            type="warning"
            showIcon
            title="该服务组当前为禁用状态，组内 API 对所有应用均不可调用，启用后自动恢复。"
          />
        )}
        <div className="mb-4 flex items-center gap-2">
          <Select
            className="flex-1"
            placeholder="选择 API"
            showSearch={{ optionFilterProp: 'label' }}
            value={selectedApiId}
            onChange={setSelectedApiId}
            options={candidates.map((api) => ({
              label: `${api.name}（${api.method} /open${api.path}）`,
              value: api.id,
            }))}
            notFoundContent="没有可添加的 API"
          />
          <Button
            type="primary"
            loading={adding}
            onClick={() => {
              if (!selectedApiId) {
                messageApi.warning('请先选择 API');
                return;
              }
              mutateAdd(selectedApiId);
            }}
          >
            添加
          </Button>
        </div>
        <Table<API.ApiRespVO>
          rowKey="id"
          dataSource={groupApis}
          size="small"
          loading={removing}
          locale={{ emptyText: '组内暂无 API' }}
          pagination={false}
          columns={[
            {
              title: '名称',
              dataIndex: 'name',
              render: (_, record) => (
                <Space>
                  {record.name}
                  <PublishedStatusTag status={record.publishedStatus} />
                </Space>
              ),
            },
            {
              title: '路径',
              dataIndex: 'path',
              render: (_, record) => (
                <code className="rounded bg-gray-100 px-1">
                  /open{record.path}
                </code>
              ),
            },
            {
              title: '方法',
              dataIndex: 'method',
              width: 100,
              render: (method: string) => <Tag color="blue">{method}</Tag>,
            },
            {
              title: '操作',
              width: 100,
              render: (_, record) => (
                <Popconfirm
                  title="确定从服务组移除该 API？"
                  description="移除后该组已授权应用将无法调用该 API。"
                  onConfirm={() => record.id && mutateRemove(record.id)}
                >
                  <Button type="link" size="small" danger>
                    移除
                  </Button>
                </Popconfirm>
              ),
            },
          ]}
        />
        <div className="mt-4 text-right">
          <Button onClick={onClose}>完成</Button>
        </div>
      </Modal>
    </>
  );
}
