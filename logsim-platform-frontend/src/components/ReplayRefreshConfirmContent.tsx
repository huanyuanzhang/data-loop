import { Alert, Space, Typography } from 'antd';

interface ReplayRefreshConfirmContentProps {
  description: string;
  showOverwriteWarning?: boolean;
}

export default function ReplayRefreshConfirmContent({
  description,
  showOverwriteWarning = false,
}: ReplayRefreshConfirmContentProps) {
  return (
    <Space direction="vertical" size={8} style={{ width: '100%' }}>
      <Typography.Text>{description}</Typography.Text>
      {showOverwriteWarning && (
        <Alert
          showIcon
          type="warning"
          message="该结果可能已被其他任务复用；重刷会覆盖共享缓存及原 BOS 产物，旧结果无法恢复。"
        />
      )}
    </Space>
  );
}
