import { Tag } from 'antd';
import React from 'react';

// 与后端 EnabledStatusEnum / PublishedStatusEnum 对齐
export const ENABLED_STATUS = { ENABLED: 1, DISABLED: 2 } as const;
export const PUBLISHED_STATUS = {
  DRAFT: 1,
  PUBLISHED: 2,
  OFF_SHELF: 3,
} as const;
export const TENANT_CHECK = { REQUIRED: 1, NONE: 2 } as const;

export function EnabledStatusTag({ status }: { status?: number }) {
  if (status === ENABLED_STATUS.ENABLED) return <Tag color="success">启用</Tag>;
  if (status === ENABLED_STATUS.DISABLED) return <Tag color="error">禁用</Tag>;
  return <Tag>-</Tag>;
}

export function PublishedStatusTag({ status }: { status?: number }) {
  switch (status) {
    case PUBLISHED_STATUS.PUBLISHED:
      return <Tag color="success">已发布</Tag>;
    case PUBLISHED_STATUS.OFF_SHELF:
      return <Tag color="error">已下架</Tag>;
    default:
      return <Tag>草稿</Tag>;
  }
}

export function TenantCheckTag({ status }: { status?: number }) {
  if (status === TENANT_CHECK.REQUIRED)
    return <Tag color="orange">需要租户</Tag>;
  return <Tag color="default">无需租户</Tag>;
}
