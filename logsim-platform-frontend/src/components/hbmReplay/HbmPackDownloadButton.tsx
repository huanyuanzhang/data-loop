import { DownloadOutlined } from '@ant-design/icons';
import { App, Button } from 'antd';
import { useState } from 'react';
import {
  packHbmCaseArtifacts,
  packHbmTaskArtifacts,
  triggerHbmPackDownload,
} from '../../api/hbmReplay';
import { packCompareHbmCaseArtifacts } from '../../api/onnxReplay';

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function canPackHbmCase(status?: string | null, archived?: boolean) {
  if (archived) return false;
  return status === 'READY' || status === 'SUCCEEDED';
}

export function HbmCasePackButton({
  caseId,
  hbmStatus,
  archived,
  source = 'hbm',
  size = 'small',
  type = 'default',
}: {
  caseId?: string;
  hbmStatus?: string | null;
  archived?: boolean;
  source?: 'hbm' | 'compare';
  size?: 'small' | 'middle';
  type?: 'default' | 'link';
}) {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const enabled = Boolean(caseId) && canPackHbmCase(hbmStatus, archived);

  return (
    <Button
      type={type}
      size={size}
      icon={<DownloadOutlined />}
      loading={loading}
      disabled={!enabled}
      onClick={async (event) => {
        event.stopPropagation();
        if (!caseId) return;
        setLoading(true);
        try {
          const pack =
            source === 'compare'
              ? await packCompareHbmCaseArtifacts(caseId)
              : await packHbmCaseArtifacts(caseId);
          triggerHbmPackDownload(pack);
          message.success(
            `已开始下载 ${pack.fileName}（${pack.fileCount} 个文件 · ${formatBytes(pack.bytes)}）`,
          );
        } catch {
          // http interceptor already toasts
        } finally {
          setLoading(false);
        }
      }}
    >
      打包下载
    </Button>
  );
}

export function HbmTaskPackButton({
  taskId,
  disabled,
}: {
  taskId?: string;
  disabled?: boolean;
}) {
  const { message, modal } = App.useApp();
  const [loading, setLoading] = useState(false);

  return (
    <Button
      icon={<DownloadOutlined />}
      loading={loading}
      disabled={!taskId || disabled}
      onClick={() => {
        if (!taskId) return;
        modal.confirm({
          title: '打包下载全部 HBM 产物？',
          content: '将按 Case 打包已回传的 lod / lod_vis / lod.mp4，文件较多时可能需要几分钟。',
          onOk: async () => {
            setLoading(true);
            try {
              const pack = await packHbmTaskArtifacts(taskId);
              triggerHbmPackDownload(pack);
              message.success(
                `已开始下载 ${pack.fileName}（${pack.caseCount} 个 Case · ${pack.fileCount} 个文件）`,
              );
            } finally {
              setLoading(false);
            }
          },
        });
      }}
    >
      打包下载全部
    </Button>
  );
}
