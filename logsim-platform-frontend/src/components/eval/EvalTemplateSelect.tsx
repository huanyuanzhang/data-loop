import { Empty, Select } from 'antd';
import { useEffect, useState } from 'react';
import { fetchEvaluations } from '../../api/evaluation';
import { getTaskTypeWorkspace } from '../../constants/simulation';
import type { EvaluationConfig, SimTaskType } from '../../types';

interface EvalTemplateSelectProps {
  taskType: SimTaskType;
  value?: string[];
  onChange?: (templateIds: string[]) => void;
}

export default function EvalTemplateSelect({ taskType, value = [], onChange }: EvalTemplateSelectProps) {
  const workspace = getTaskTypeWorkspace(taskType);
  const [configs, setConfigs] = useState<EvaluationConfig[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetchEvaluations({ page: 1, pageSize: 100, workspace })
      .then((res) => setConfigs(res.records))
      .catch(() => setConfigs([]))
      .finally(() => setLoading(false));
  }, [workspace]);

  if (!loading && configs.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={`暂无「${workspace}」评测模版，请先在平台配置 → 评测项管理 中创建`}
      />
    );
  }

  return (
    <Select
      mode="multiple"
      loading={loading}
      placeholder="请选择评测项模版（可多选）"
      value={value}
      onChange={onChange}
      optionFilterProp="label"
      options={configs.map((config) => ({
        value: config.id,
        label: `${config.name}（${config.items.length} 项）`,
      }))}
    />
  );
}

/** 根据模版 ID 解析完整评测配置 */
export function resolveEvalConfigsByIds(
  configs: EvaluationConfig[],
  templateIds: string[],
): EvaluationConfig[] {
  const idSet = new Set(templateIds);
  return configs.filter((config) => idSet.has(config.id));
}
