import { DatePicker, Form, Modal, Select } from 'antd';
import React, { useMemo } from 'react';
import { toIsoDateTime } from '@/utils/formatTime';

export interface GrantServiceGroupModalProps {
  open: boolean;
  /** 全部服务组（父级分页加载） */
  groups: API.ServiceGroupRespVO[];
  /** 已授权的服务组 ID */
  authorizedIds: Set<number>;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: { groupId: number; expireAt?: string }) => void;
}

export default function GrantServiceGroupModal({
  open,
  groups,
  authorizedIds,
  loading,
  onCancel,
  onSubmit,
}: GrantServiceGroupModalProps) {
  const [form] = Form.useForm();

  const candidates = useMemo(() => {
    const options: { label: string; value: number; disabled: boolean }[] = [];
    for (const group of groups) {
      if (group.id == null || authorizedIds.has(group.id)) continue;
      options.push({
        label: `${group.name}${group.enabledStatus === 2 ? '（已禁用）' : ''}`,
        value: group.id,
        disabled: group.enabledStatus === 2,
      });
    }
    return options;
  }, [groups, authorizedIds]);

  return (
    <Modal
      open={open}
      title="授予服务组权限"
      onCancel={onCancel}
      confirmLoading={loading}
      destroyOnHidden
      onOk={() => form.submit()}
      width={520}
    >
      <Form
        form={form}
        layout="vertical"
        className="pt-4"
        onFinish={(values: { groupId: number; expireAt?: any }) => {
          onSubmit({
            groupId: values.groupId,
            expireAt: toIsoDateTime(
              values.expireAt?.format('YYYY-MM-DD HH:mm:ss'),
            ),
          });
        }}
      >
        <Form.Item name="groupId" label="服务组" rules={[{ required: true }]}>
          <Select
            showSearch={{ optionFilterProp: 'label' }}
            placeholder="选择要授予的服务组"
            options={candidates}
            notFoundContent="没有可授权的服务组"
          />
        </Form.Item>
        <Form.Item
          name="expireAt"
          label="过期时间"
          tooltip="留空表示永不过期，提交格式需为 ISO（yyyy-MM-dd'T'HH:mm:ss）"
        >
          <DatePicker
            showTime
            format="YYYY-MM-DD HH:mm:ss"
            placeholder="永不过期"
            className="w-full"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
