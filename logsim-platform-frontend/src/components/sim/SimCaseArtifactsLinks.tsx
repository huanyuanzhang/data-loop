import { FolderOpenOutlined } from '@ant-design/icons';
import { Typography } from 'antd';
import { useState } from 'react';
import type { SimCaseArtifactSummary } from '../../types';
import SimCaseArtifactsDrawer from './SimCaseArtifactsDrawer';

const { Text, Link } = Typography;

interface SimCaseArtifactsLinksProps {
  casePk: string;
  caseId?: number;
  summary?: SimCaseArtifactSummary | null;
  /** When summary not loaded yet but case may still be uploading */
  uploadingHint?: boolean;
}

export default function SimCaseArtifactsLinks({
  casePk,
  caseId,
  summary,
  uploadingHint = false,
}: SimCaseArtifactsLinksProps) {
  const [open, setOpen] = useState(false);

  if (!summary) {
    return <Text type="secondary">{uploadingHint ? '上传中' : '暂无'}</Text>;
  }

  if (summary.archived) {
    return <Text type="secondary">已归档</Text>;
  }

  if (!summary.resultBosUri) {
    return <Text type="secondary">{uploadingHint ? '上传中' : '暂无'}</Text>;
  }

  return (
    <>
      <Link onClick={() => setOpen(true)}>
        <FolderOpenOutlined style={{ marginRight: 4 }} />
        浏览产物
      </Link>
      <SimCaseArtifactsDrawer
        open={open}
        onClose={() => setOpen(false)}
        casePk={casePk}
        caseId={caseId}
        summary={summary}
      />
    </>
  );
}
