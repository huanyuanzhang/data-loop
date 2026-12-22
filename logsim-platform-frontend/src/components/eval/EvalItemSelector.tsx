import { Empty, Select, Spin, Tree } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useEffect, useMemo, useState } from 'react';
import { fetchEvaluations } from '../../api/evaluation';
import { getTaskTypeWorkspace } from '../../constants/simulation';
import type { EvaluationConfig, SelectedEvalItem, SimTaskType } from '../../types';
import { formatEvalItemLabel, selectedEvalItemKey } from '../../utils/evalConfig';

interface EvalItemSelectorProps {
  taskType: SimTaskType;
  value?: SelectedEvalItem[];
  onChange?: (items: SelectedEvalItem[]) => void;
}

function toSelectedItem(config: EvaluationConfig, itemIndex: number): SelectedEvalItem | null {
  const item = config.items[itemIndex];
  if (!item) return null;
  return {
    key: selectedEvalItemKey(config.id, itemIndex),
    evalId: config.id,
    evalName: config.name,
    evalCmd: item.evalCmd,
    evalDesc: item.evalDesc ?? '',
    imageUrl: config.imageUrl,
    dockerRunTemplate: config.dockerRunTemplate,
  };
}

export default function EvalItemSelector({ taskType, value = [], onChange }: EvalItemSelectorProps) {
  const workspace = getTaskTypeWorkspace(taskType);
  const [configs, setConfigs] = useState<EvaluationConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);

  useEffect(() => {
    setLoading(true);
    fetchEvaluations({ page: 1, pageSize: 100, workspace })
      .then((res) => {
        setConfigs(res.records);
        setExpandedKeys(res.records.map((config) => `g:${config.id}`));
      })
      .catch(() => setConfigs([]))
      .finally(() => setLoading(false));
  }, [workspace]);

  const selectedKeys = useMemo(() => value.map((item) => item.key), [value]);

  const itemByKey = useMemo(() => {
    const map = new Map<string, SelectedEvalItem>();
    for (const config of configs) {
      config.items.forEach((_, index) => {
        const selected = toSelectedItem(config, index);
        if (selected) map.set(selected.key, selected);
      });
    }
    return map;
  }, [configs]);

  const treeData: DataNode[] = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const nodes: DataNode[] = [];
    for (const config of configs) {
      const groupHit = !q || config.name.toLowerCase().includes(q);
      const childNodes: DataNode[] = config.items.flatMap((item, index) => {
        const label = formatEvalItemLabel(item.evalDesc ?? '', item.evalCmd);
        if (!groupHit && q && !label.toLowerCase().includes(q)) {
          return [];
        }
        return [
          {
            key: selectedEvalItemKey(config.id, index),
            title: label,
            isLeaf: true,
          },
        ];
      });

      if (!groupHit && childNodes.length === 0) {
        continue;
      }
      nodes.push({
        key: `g:${config.id}`,
        title: config.name,
        children: groupHit
          ? config.items.map((item, index) => ({
              key: selectedEvalItemKey(config.id, index),
              title: formatEvalItemLabel(item.evalDesc ?? '', item.evalCmd),
              isLeaf: true,
            }))
          : childNodes,
      });
    }
    return nodes;
  }, [configs, keyword]);

  const updateByKeys = (keys: string[]) => {
    const next = keys
      .filter((key) => !key.startsWith('g:'))
      .map((key) => itemByKey.get(key))
      .filter((item): item is SelectedEvalItem => Boolean(item));
    onChange?.(next);
  };

  if (loading) {
    return (
      <div className="eval-item-selector eval-item-selector-loading">
        <Spin size="small" /> 加载评测项...
      </div>
    );
  }

  if (configs.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={`暂无「${workspace}」评测配置，请先在平台配置 → 评测项管理 中创建`}
      />
    );
  }

  return (
    <div className="eval-item-selector">
      <Select
        mode="multiple"
        allowClear
        showSearch
        value={selectedKeys}
        placeholder="搜索或选择评测项"
        className="eval-item-selector-search"
        maxTagCount="responsive"
        filterOption={false}
        onSearch={setKeyword}
        onDropdownVisibleChange={(open) => {
          if (!open) setKeyword('');
        }}
        onChange={(keys) => updateByKeys(keys)}
        options={Array.from(itemByKey.values()).map((item) => ({
          value: item.key,
          label: formatEvalItemLabel(item.evalDesc, item.evalCmd),
        }))}
        optionFilterProp="label"
        dropdownStyle={{ display: 'none' }}
      />

      <div className="eval-item-tree-wrap">
        <Tree
          checkable
          selectable={false}
          treeData={treeData}
          checkedKeys={selectedKeys}
          expandedKeys={expandedKeys}
          onExpand={(keys) => setExpandedKeys(keys.map(String))}
          onCheck={(checked) => {
            const keys = (Array.isArray(checked) ? checked : checked.checked).map(String);
            updateByKeys(keys);
          }}
          height={280}
        />
      </div>
    </div>
  );
}
