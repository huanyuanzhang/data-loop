import { useQuery } from '@tanstack/react-query';
import { Form, Input, Modal, Spin } from 'antd';
import React, { useEffect } from 'react';
import { getApp } from '@/services/adc-open/guanlihoutaikaifangpingtaiyingyong';
import { unwrapResult } from '@/utils/openResult';

export interface AppFormModalProps {
  open: boolean;
  /** 编辑时传入，创建时为空 */
  record?: API.AppRespVO;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: {
    appCode: string;
    appName: string;
    description?: string;
  }) => void;
}

export default function AppFormModal({
  open,
  record,
  loading,
  onCancel,
  onSubmit,
}: AppFormModalProps) {
  const [form] = Form.useForm();
  const editingId = record?.id;

  // 编辑时重新拉取详情，避免直接沿用列表行数据
  const { data: detail, isFetching: detailLoading } = useQuery({
    queryKey: ['app-detail', editingId],
    queryFn: async () => {
      if (editingId == null) return undefined;
      const res = await getApp({ id: editingId }, { skipErrorHandler: true });
      return unwrapResult(res);
    },
    enabled: open && editingId != null,
  });

  useEffect(() => {
    if (!open) return;
    const source = detail ?? record;
    if (source) {
      form.setFieldsValue({
        appCode: source.appCode,
        appName: source.appName,
        description: source.description,
      });
    } else {
      form.resetFields();
    }
  }, [open, detail, record, form]);

  return (
    <Modal
      open={open}
      title={record ? '编辑应用' : '创建应用'}
      onCancel={onCancel}
      onOk={() => form.submit()}
      confirmLoading={loading}
      destroyOnHidden
      width={520}
    >
      <Spin spinning={detailLoading}>
        <Form
          form={form}
          layout="vertical"
          onFinish={onSubmit}
          className="pt-4"
        >
          <Form.Item
            name="appCode"
            label="业务标识"
            tooltip={record ? '创建后不可变更' : '如 tms-partner-a'}
            rules={[{ required: true, message: '业务标识不能为空' }]}
          >
            <Input
              disabled={!!record}
              placeholder="如 tms-partner-a"
              maxLength={64}
            />
          </Form.Item>
          <Form.Item
            name="appName"
            label="应用名称"
            rules={[{ required: true, message: '应用名称不能为空' }]}
          >
            <Input placeholder="请输入应用名称" maxLength={128} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="请输入描述" maxLength={512} rows={3} />
          </Form.Item>
        </Form>
      </Spin>
    </Modal>
  );
}
