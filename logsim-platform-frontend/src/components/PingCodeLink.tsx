import { ExportOutlined } from '@ant-design/icons';
import { buildPingCodeItemUrl } from '../utils/pingcodeLinks';

interface PingCodeLinkProps {
  issueId?: string | null;
}

export default function PingCodeLink({ issueId }: PingCodeLinkProps) {
  const id = issueId?.trim();
  if (!id) return <span>-</span>;
  const href = buildPingCodeItemUrl(id);
  if (!href) return <span>{id}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" title="打开 PingCode 工单">
      {id}
      <ExportOutlined style={{ marginLeft: 4, fontSize: 11 }} />
    </a>
  );
}
