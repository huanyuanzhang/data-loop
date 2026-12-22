import { DatePicker, Form, InputNumber, Modal, message } from 'antd';
import React from 'react';
import { toIsoDateTime } from '@/utils/formatTime';

export interface GrantTenantModalProps {
  open: boolean;
  /** 已授权的租户 ID */
  authorizedTenantIds: Set<number>;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: { tenantId: number; expireAt?: string }) => void;
}

export default function GrantTenantModal({
  open,
  authorizedTenantIds,
  loading,
  onCancel,
  onSubmit,
}: GrantTenantModalProps) {
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  return (
    <>
      {contextHolder}
      <Modal
        open={open}
        title="授予租户权限"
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
          onFinish={(values: { tenantId: number; expireAt?: any }) => {
            if (authorizedTenantIds.has(values.tenantId)) {
              messageApi.warning('该租户授权已存在');
              return;
            }
            onSubmit({
              tenantId: values.tenantId,
              expireAt: toIsoDateTime(
                values.expireAt?.format('YYYY-MM-DD HH:mm:ss'),
              ),
            });
          }}
        >
          <Form.Item
            name="tenantId"
            label="租户 ID"
            tooltip="如 1"
            rules={[{ required: true, message: '租户 ID 不能为空' }]}
          >
            <InputNumber
              className="w-full"
              placeholder="如 1"
              min={1}
              precision={0}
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
    </>
  );
}
