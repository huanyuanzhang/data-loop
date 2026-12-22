import {
  CheckOutlined,
  CopyOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Descriptions,
  Modal,
  message,
  Space,
  Typography,
} from 'antd';
import React from 'react';

export interface SecretModalProps {
  open: boolean;
  secret?: API.AppSecretRespVO;
  onClose: () => void;
}

export default function SecretModal({
  open,
  secret,
  onClose,
}: SecretModalProps) {
  const [messageApi, contextHolder] = message.useMessage();

  const copy = async (text?: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      messageApi.success('已复制到剪贴板');
    } catch {
      messageApi.error('复制失败，请手动复制');
    }
  };

  return (
    <>
      {contextHolder}
      <Modal
        open={open}
        title="申请凭证"
        footer={null}
        onCancel={onClose}
        width={560}
      >
        {secret && (
          <div className="space-y-4">
            <Alert
              type="warning"
              showIcon
              icon={<ExclamationCircleOutlined />}
              title="完整密钥仅展示这一次，请立即妥善保存。此后列表与详情仅展示后 4 位，遗失只能重置密钥。"
            />
            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label="业务标识">
                {secret.appCode}
              </Descriptions.Item>
              <Descriptions.Item label="应用公钥">
                <Space>
                  <Typography.Text code>{secret.appKey}</Typography.Text>
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => copy(secret.appKey)}
                  />
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="应用密钥">
                <Space>
                  <Typography.Text code>{secret.appSecret}</Typography.Text>
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => copy(secret.appSecret)}
                  />
                </Space>
              </Descriptions.Item>
            </Descriptions>
            <Button
              type="primary"
              block
              icon={<CheckOutlined />}
              onClick={onClose}
            >
              我已保存
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
