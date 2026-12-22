import { useQuery } from '@tanstack/react-query';
import { Form, Input, Modal, Spin } from 'antd';
import React, { useEffect } from 'react';
import { getGroup } from '@/services/adc-open/guanlihoutaikaifangpingtaifuwuzu';
import { unwrapResult } from '@/utils/openResult';

export interface GroupFormModalProps {
  open: boolean;
  /** 编辑时传入，创建时为空 */
  record?: API.ServiceGroupRespVO;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: { name: string; description?: string }) => void;
}

export default function GroupFormModal({
  open,
  record,
  loading,
  onCancel,
  onSubmit,
}: GroupFormModalProps) {
  const [form] = Form.useForm();
  const editingId = record?.id;

  // 编辑时重新拉取详情，避免直接沿用列表行数据
  const { data: detail, isFetching: detailLoading } = useQuery({
    queryKey: ['group-detail', editingId],
    queryFn: async () => {
      if (editingId == null) return undefined;
      const res = await getGroup({ id: editingId }, { skipErrorHandler: true });
      return unwrapResult(res);
    },
    enabled: open && editingId != null,
  });

  useEffect(() => {
    if (!open) return;
    const source = detail ?? record;
    if (source) {
      form.setFieldsValue({
        name: source.name,
        description: source.description,
      });
    } else {
      form.resetFields();
    }
  }, [open, detail, record, form]);

  return (
    <Modal
      open={open}
      title={record ? '编辑服务组' : '创建服务组'}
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
            name="name"
            label="服务组名称"
            rules={[{ required: true, message: '服务组名称不能为空' }]}
          >
            <Input placeholder="如 订单服务组" maxLength={128} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="请输入描述" maxLength={512} rows={3} />
          </Form.Item>
        </Form>
      </Spin>
    </Modal>
  );
}
