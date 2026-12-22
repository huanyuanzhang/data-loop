/**
 * 标签面板 — 用 categoryPath 从根到叶子还原多级目录树
 */
import { CaretDownOutlined, FolderOutlined } from '@ant-design/icons';
import { Skeleton } from 'antd';
import React, { useMemo, useState } from 'react';
import TagButton from './TagButton';
import { useStyles } from '../style';
import type { PanelButton, PanelGroup, PanelResp } from '../types';

/** 树节点 */
interface TreeNode {
  categoryCode: string;
  categoryName: string;
  children: Map<string, TreeNode>;
  /** 直接挂在当前节点的按钮（叶子节点才有） */
  buttons: { group: PanelGroup; button: PanelButton }[];
}

interface TagPanelProps {
  data: PanelResp | null;
  loading: boolean;
  blocked: boolean;
  isRunning: (planItemId: number) => boolean;
  isPending: (planItemId: number) => boolean;
  getElapsed: (planItemId: number) => number;
  onTagClick: (button: PanelButton) => void;
}

export default function TagPanel({
  data,
  loading,
  blocked,
  isRunning,
  isPending,
  getElapsed,
  onTagClick,
}: TagPanelProps) {
  const { styles } = useStyles();
  const [closedNodes, setClosedNodes] = useState<Set<string>>(new Set());

  /** 从 groups 的 categoryPath 构建多级树，并扁平化：所有上层路径合并为前缀，只保留最后一层可折叠 */
  const tree = useMemo<TreeNode[]>(() => {
    if (!data || data.groups.length === 0) return [];

    const root: TreeNode = {
      categoryCode: '__root__',
      categoryName: '__root__',
      children: new Map(),
      buttons: [],
    };

    for (const group of data.groups) {
      const path = group.categoryPath;
      if (!path || path.length === 0) {
        for (const button of group.buttons) {
          root.buttons.push({ group, button });
        }
        continue;
      }

      let current = root;
      for (const node of path) {
        if (!current.children.has(node.categoryCode)) {
          current.children.set(node.categoryCode, {
            categoryCode: node.categoryCode,
            categoryName: node.categoryName,
            children: new Map(),
            buttons: [],
          });
        }
        const child = current.children.get(node.categoryCode);
        if (child) current = child;
      }

      for (const button of group.buttons) {
        current.buttons.push({ group, button });
      }
    }

    // 扁平化：把所有上层路径合并为前缀文本，只保留最后一层（直接含按钮的节点）作为可折叠节点
    const flatten = (nodes: TreeNode[], prefix: string): TreeNode[] => {
      return nodes.flatMap((node) => {
        const name = prefix ? `${prefix} / ${node.categoryName}` : node.categoryName;

        // 如果当前节点直接包含按钮，它就是最后一层，保留为可折叠节点
        if (node.buttons.length > 0) {
          return [{
            categoryCode: node.categoryCode,
            categoryName: name,
            children: new Map(),
            buttons: node.buttons,
          }];
        }

        // 如果有子节点，继续递归，把当前节点名加入前缀
        if (node.children.size > 0) {
          return flatten(Array.from(node.children.values()), name);
        }

        // 叶子节点但没有按钮（理论上不会出现），保留
        return [{
          categoryCode: node.categoryCode,
          categoryName: name,
          children: new Map(),
          buttons: [],
        }];
      });
    };

    return flatten(Array.from(root.children.values()), '');
  }, [data]);

  if (loading) {
    return (
      <div className={styles.panelCard}>
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  }

  if (!data) return null;

  if (data.groups.length === 0) {
    return (
      <div className={styles.panelCard} style={{ textAlign: 'center', padding: '40px 20px' }}>
        <div style={{ color: '#8b93a1', marginBottom: 8 }}>该作业的标签集合没有可用标签值</div>
        <div className={styles.note}>请联系运营确认标签集合是否已发布</div>
      </div>
    );
  }

  const toggleNode = (code: string) =>
    setClosedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  /** 合并节点路径和 tagName，每个 (node, tagName) 对作为一个可折叠项 */
  const renderFlatNode = (node: TreeNode): React.ReactNode => {
    // 按 tagName 聚合
    const tagMap = new Map<string, { group: PanelGroup; button: PanelButton }[]>();
    for (const item of node.buttons) {
      const key = item.button.tagName;
      if (!tagMap.has(key)) tagMap.set(key, []);
      const arr = tagMap.get(key);
      if (arr) arr.push(item);
    }

    // 如果没有 tagName 分组（buttons 为空），不渲染
    if (tagMap.size === 0) return null;

    return Array.from(tagMap.entries()).map(([tagName, items]) => {
      const pathParts = node.categoryName.split(' / ');
      const pathPrefix = pathParts.length > 1 ? pathParts.slice(0, -1).join(' / ') : '';
      const leafName = pathParts[pathParts.length - 1];
      const foldKey = `${node.categoryCode}@${tagName}`;
      const isOpen = !closedNodes.has(foldKey);

      return (
        <div key={foldKey} className={styles.treeNode}>
          <div className={styles.treeNodeHeader} onClick={() => toggleNode(foldKey)}>
            <CaretDownOutlined
              style={{
                transition: 'transform 0.15s',
                transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                color: '#8b93a1',
                fontSize: 10,
                flexShrink: 0,
              }}
            />
            <FolderOutlined style={{ color: '#2f54eb', flexShrink: 0 }} />
            <span style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
              {pathPrefix && (
                <span style={{ color: '#8b93a1', fontSize: 13, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pathPrefix} /</span>
              )}
              <span style={{ fontWeight: 600, color: '#1d2129', flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{leafName}</span>
              <span style={{ color: '#c9cdd4', fontWeight: 400, flexShrink: 0 }}>·</span>
              <span
                style={{
                  display: 'inline-block',
                  padding: '1px 8px',
                  borderRadius: 4,
                  background: 'rgba(22, 119, 255, 0.08)',
                  color: '#1668ff',
                  fontSize: 12,
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                {tagName}
              </span>
            </span>
            <span className={styles.treeCount} style={{ flexShrink: 0 }}>{items.length} 个</span>
          </div>
          {isOpen && (
            <div className={styles.treeNodeBody}>
              <div className={styles.tagButtonGrid}>
                {items.map(({ button }) => (
                  <TagButton
                    key={button.planItemId}
                    button={button}
                    running={isRunning(button.planItemId)}
                    loading={isPending(button.planItemId)}
                    disabled={blocked}
                    elapsed={getElapsed(button.planItemId)}
                    onClick={() => onTagClick(button)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div className={styles.panelCard}>
      {tree.map((node) => renderFlatNode(node))}
      <div className={styles.note} style={{ marginTop: 16 }}>
        点一次开始计时，再点一次结束并落一条时段记录；同一标签值可以有多条记录，不同标签值也可以并行计时。全部计时结束后才能提交作业。
      </div>
    </div>
  );
}
