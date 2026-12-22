import { Tag } from 'antd';
import type { SimTaskType } from '../types';
import { getTaskTypeColor, getTaskTypeLabel } from '../constants/simulation';

export default function TaskTypeTag({ taskType }: { taskType: SimTaskType }) {
  return (
    <Tag color={getTaskTypeColor(taskType)} bordered={false}>
      {getTaskTypeLabel(taskType)}
    </Tag>
  );
}
