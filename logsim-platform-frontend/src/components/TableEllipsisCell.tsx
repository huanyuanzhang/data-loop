import { Tooltip } from 'antd';
import type { ReactNode } from 'react';

interface TableEllipsisCellProps {
  text?: string | null;
  fallback?: ReactNode;
  maxWidth?: number;
}

export default function TableEllipsisCell({
  text,
  fallback = '-',
  maxWidth,
}: TableEllipsisCellProps) {
  const value = text?.trim();
  if (!value) return <>{fallback}</>;

  return (
    <Tooltip title={value} placement="topLeft">
      <span className="table-ellipsis-cell" style={maxWidth ? { maxWidth } : undefined}>
        {value}
      </span>
    </Tooltip>
  );
}

export function formatDatetime(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatRelativeTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 0) return formatDatetime(value);
  if (diffSec < 60) return `${diffSec}s 前`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m 前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h 前`;
  return formatDatetime(value);
}
