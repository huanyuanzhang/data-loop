import {
  CopyOutlined,
  DownloadOutlined,
  FileOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LinkOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { Alert, App, Button, Empty, Input, Modal, Space, Spin, Tooltip, Tree, Typography } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSimArtifactDownloadUrl,
  buildSimArtifactPreviewUrl,
  fetchSimArtifactSignedDownloadUrl,
  fetchSimCaseArtifactTree,
  isSimBosArtifactUri,
  openSimCaseViewer,
} from '../../api/sim';
import type { SimCaseArtifactSummary } from '../../types';
import type { ArtifactNode } from '../../types/onnxReplay';
import { copyTextToClipboard } from '../../utils/clipboard';
import { ONNX_ARTIFACT_TYPE_META } from '../../utils/onnxReplayDisplay';
import { buildPipelineInstanceUrl } from '../../utils/pipelineLinks';

const { Text, Paragraph } = Typography;

const TREE_WIDTH_KEY = 'sim-artifact-tree-width';
const TREE_WIDTH_DEFAULT = 320;
const TREE_WIDTH_MIN = 220;
const TREE_WIDTH_MAX = 720;

function readStoredTreeWidth(): number {
  try {
    const raw = localStorage.getItem(TREE_WIDTH_KEY);
    const value = raw ? Number(raw) : TREE_WIDTH_DEFAULT;
    if (!Number.isFinite(value)) return TREE_WIDTH_DEFAULT;
    return Math.min(TREE_WIDTH_MAX, Math.max(TREE_WIDTH_MIN, value));
  } catch {
    return TREE_WIDTH_DEFAULT;
  }
}

function displayType(node?: ArtifactNode): string {
  if (!node) return 'other';
  const lower = (node.name || '').toLowerCase();
  if (lower.endsWith('.ebag') || lower.endsWith('.bag') || lower.endsWith('.db3')) return 'other';
  return node.type || 'other';
}

function artifactIcon(type: string | undefined, expanded?: boolean) {
  switch (type) {
    case 'directory':
      return expanded ? <FolderOpenOutlined /> : <FolderOutlined />;
    case 'mcap':
    case 'video':
      return <VideoCameraOutlined />;
    case 'json':
    case 'text':
      return <FileTextOutlined />;
    default:
      return <FileOutlined />;
  }
}

function countFiles(nodes: ArtifactNode[]): number {
  let total = 0;
  for (const node of nodes) {
    if (node.type !== 'directory') total += 1;
    if (node.children?.length) total += countFiles(node.children);
  }
  return total;
}

function rootKeys(nodes: ArtifactNode[]): string[] {
  return nodes.map((node) => node.path || node.name);
}

function collectAllKeys(nodes: ArtifactNode[]): string[] {
  const keys: string[] = [];
  for (const node of nodes) {
    keys.push(node.path || node.name);
    if (node.children?.length) keys.push(...collectAllKeys(node.children));
  }
  return keys;
}

function findNode(nodes: ArtifactNode[], path: string): ArtifactNode | undefined {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children?.length) {
      const found = findNode(node.children, path);
      if (found) return found;
    }
  }
  return undefined;
}

function previewAuthHeaders(): HeadersInit {
  const runtime = globalThis as typeof globalThis & {
    $wujie?: { props?: { token?: string } };
  };
  const raw =
    runtime.$wujie?.props?.token ||
    globalThis.localStorage?.getItem('ACCESS_TOKEN') ||
    globalThis.sessionStorage?.getItem('ACCESS_TOKEN');
  if (!raw) return {};
  return { Authorization: raw.startsWith('Bearer ') ? raw : `Bearer ${raw}` };
}

function filterArtifactTree(nodes: ArtifactNode[], query: string): ArtifactNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const walk = (list: ArtifactNode[]): ArtifactNode[] => {
    const out: ArtifactNode[] = [];
    for (const node of list) {
      const nameMatch = node.name.toLowerCase().includes(q);
      if (node.type === 'directory') {
        const children = walk(node.children ?? []);
        if (nameMatch || children.length) out.push({ ...node, children });
      } else if (nameMatch) {
        out.push(node);
      }
    }
    return out;
  };
  return walk(nodes);
}

interface SimCaseArtifactsDrawerProps {
  open: boolean;
  onClose: () => void;
  casePk: string;
  caseId?: number;
  summary?: SimCaseArtifactSummary | null;
}

export default function SimCaseArtifactsDrawer({
  open,
  onClose,
  casePk,
  caseId,
  summary,
}: SimCaseArtifactsDrawerProps) {
  const { message, modal } = App.useApp();
  const [nodes, setNodes] = useState<ArtifactNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [treeFilter, setTreeFilter] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>();
  const [openingViewer, setOpeningViewer] = useState(false);
  const [copyingUri, setCopyingUri] = useState<string>();
  const signedUrlCacheRef = useRef<Map<string, string>>(new Map());
  const [textContent, setTextContent] = useState<string>();
  const [mediaUrl, setMediaUrl] = useState<string>();
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string>();
  const [externalInfo, setExternalInfo] = useState<{
    foxgloveUrl?: string;
    downloadUrl?: string;
    message?: string;
    uri: string;
  }>();

  const loadTree = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const tree = await fetchSimCaseArtifactTree(casePk);
      setNodes(tree);
      setExpandedKeys(rootKeys(tree));
      const allKeys = new Set(collectAllKeys(tree));
      setSelectedPath((prev) => (prev && allKeys.has(prev) ? prev : undefined));
    } catch (e) {
      setNodes([]);
      setError(e instanceof Error ? e.message : '产物文件树加载失败');
    } finally {
      setLoading(false);
    }
  }, [casePk]);

  useEffect(() => {
    if (!open) return;
    setTreeFilter('');
    setSelectedPath(undefined);
    setTextContent(undefined);
    setMediaUrl(undefined);
    setExternalInfo(undefined);
    setPreviewError(undefined);
    void loadTree();
  }, [open, loadTree]);

  const filteredNodes = useMemo(() => filterArtifactTree(nodes, treeFilter), [nodes, treeFilter]);
  const filterActive = treeFilter.trim().length > 0;

  useEffect(() => {
    if (!filterActive) return;
    setExpandedKeys(collectAllKeys(filteredNodes));
  }, [filterActive, filteredNodes]);

  const selected = selectedPath ? findNode(nodes, selectedPath) : undefined;
  const selectedType = displayType(selected);
  const canDownload = Boolean(selected?.uri && isSimBosArtifactUri(selected.uri));
  const fileCount = useMemo(() => countFiles(nodes), [nodes]);
  const pipelineUrl = buildPipelineInstanceUrl(summary?.pipelineInstanceId);
  const selectedMeta =
    ONNX_ARTIFACT_TYPE_META[selectedType] ?? ONNX_ARTIFACT_TYPE_META.other;

  const offerManualCopy = useCallback(
    (title: string, value: string) => {
      modal.info({
        title,
        width: 640,
        icon: null,
        content: (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <Input.TextArea
              defaultValue={value}
              autoSize={{ minRows: 3, maxRows: 8 }}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <Button
              type="primary"
              icon={<CopyOutlined />}
              onClick={() => {
                void copyTextToClipboard(value).then((ok) => {
                  if (ok) message.success('已复制到剪贴板');
                  else message.warning('请全选上方文本后按 Ctrl/Cmd+C 复制');
                });
              }}
            >
              复制到剪贴板
            </Button>
          </Space>
        ),
        okText: '关闭',
      });
    },
    [message, modal],
  );

  const copySignedDownloadUrl = useCallback(
    async (uri?: string | null) => {
      if (!uri || !isSimBosArtifactUri(uri)) {
        message.warning('该文件没有可下载地址');
        return;
      }
      setCopyingUri(uri);
      try {
        let downloadUrl = signedUrlCacheRef.current.get(uri);
        if (!downloadUrl) {
          const signed = await fetchSimArtifactSignedDownloadUrl(uri);
          downloadUrl = signed.downloadUrl;
          if (downloadUrl?.startsWith('http')) {
            signedUrlCacheRef.current.set(uri, downloadUrl);
          }
        }
        if (!downloadUrl?.startsWith('http')) {
          message.error('未能生成 HTTPS 下载链接');
          return;
        }
        const ok = await copyTextToClipboard(downloadUrl);
        if (ok) {
          message.success('已复制 HTTPS 下载链接（约 14 天有效）');
        } else {
          offerManualCopy('下载链接（自动复制失败，请手动复制）', downloadUrl);
        }
      } catch (err) {
        message.error(err instanceof Error ? err.message : '获取下载链接失败');
      } finally {
        setCopyingUri(undefined);
      }
    },
    [message, offerManualCopy],
  );

  const copyBosUri = useCallback(
    async (uri?: string | null) => {
      if (!uri) {
        message.warning('该文件没有 BOS URI');
        return;
      }
      const ok = await copyTextToClipboard(uri);
      if (ok) message.success('已复制 BOS URI');
      else offerManualCopy('BOS URI（自动复制失败，请手动复制）', uri);
    },
    [message, offerManualCopy],
  );

  const treeData = useMemo((): DataNode[] => {
    const toNodes = (list: ArtifactNode[]): DataNode[] =>
      list.map((node) => {
        const key = node.path || node.name;
        const type = displayType(node);
        const isDir = node.type === 'directory';
        const downloadable = Boolean(node.uri && isSimBosArtifactUri(node.uri));
        return {
          key,
          isLeaf: !isDir,
          title: (
            <span className={`onnx-artifact-node onnx-artifact-node--${type}`}>
              <span className="onnx-artifact-node__icon" aria-hidden>
                {artifactIcon(isDir ? 'directory' : type, expandedKeys.includes(key))}
              </span>
              <span className="onnx-artifact-node__name" title={node.name}>
                {node.name}
              </span>
              {!isDir && downloadable ? (
                <Tooltip title="复制 HTTPS 下载链接">
                  <button
                    type="button"
                    className="onnx-artifact-node__action"
                    aria-label={`复制 ${node.name} 下载链接`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void copySignedDownloadUrl(node.uri);
                    }}
                  >
                    <CopyOutlined spin={copyingUri === node.uri} />
                  </button>
                </Tooltip>
              ) : null}
            </span>
          ),
          children: node.children?.length ? toNodes(node.children) : undefined,
        };
      });
    return toNodes(filteredNodes);
  }, [filteredNodes, expandedKeys, copyingUri, copySignedDownloadUrl]);

  const selectedUri = selected?.uri ?? undefined;

  useEffect(() => {
    if (!selectedPath || !selectedUri || selected?.type === 'directory') {
      setTextContent(undefined);
      setMediaUrl(undefined);
      setExternalInfo(undefined);
      setPreviewError(undefined);
      setLoadingPreview(false);
      return;
    }

    const type = selectedType;
    if (type === 'image' && isSimBosArtifactUri(selectedUri)) {
      setTextContent(undefined);
      setExternalInfo(undefined);
      setPreviewError(undefined);
      setMediaUrl(buildSimArtifactPreviewUrl(selectedUri));
      setLoadingPreview(false);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError(undefined);
    setExternalInfo(undefined);
    setTextContent(undefined);
    setMediaUrl(undefined);

    void (async () => {
      try {
        const response = await fetch(buildSimArtifactPreviewUrl(selectedUri), {
          headers: previewAuthHeaders(),
        });
        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
          const json = await response.json();
          if (cancelled) return;
          if (json && typeof json === 'object' && 'kind' in json) {
            setExternalInfo({
              uri: selectedUri,
              foxgloveUrl: json.foxgloveUrl,
              downloadUrl: json.downloadUrl,
              message: json.message,
            });
            if (type === 'video' && typeof json.playUrl === 'string') {
              setMediaUrl(json.playUrl);
            }
            return;
          }
          setTextContent(JSON.stringify(json, null, 2));
          return;
        }
        if (type === 'image') {
          if (!cancelled) setMediaUrl(buildSimArtifactPreviewUrl(selectedUri));
          return;
        }
        const text = await response.text();
        if (!cancelled) setTextContent(text);
      } catch (err) {
        if (!cancelled) {
          setPreviewError(err instanceof Error ? err.message : '预览失败');
        }
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedPath, selectedUri, selected?.type, selectedType]);

  const [treeWidth, setTreeWidth] = useState(readStoredTreeWidth);
  const [dragging, setDragging] = useState(false);
  const [treeHeight, setTreeHeight] = useState(360);
  const browserRef = useRef<HTMLDivElement>(null);
  const treePaneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const pane = treePaneRef.current;
    if (!pane || !open) return;
    const measure = () => {
      const header = pane.querySelector('.onnx-replay-artifact-tree__header');
      const headerHeight = header instanceof HTMLElement ? header.offsetHeight : 72;
      setTreeHeight(Math.max(200, pane.clientHeight - headerHeight - 8));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [open, nodes.length]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: MouseEvent) => {
      const root = browserRef.current;
      if (!root) return;
      const left = root.getBoundingClientRect().left;
      setTreeWidth(Math.min(TREE_WIDTH_MAX, Math.max(TREE_WIDTH_MIN, event.clientX - left)));
    };
    const onUp = () => {
      setDragging(false);
      setTreeWidth((current) => {
        try {
          localStorage.setItem(TREE_WIDTH_KEY, String(Math.round(current)));
        } catch {
          // ignore
        }
        return current;
      });
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging]);

  const openViewer = async () => {
    if (summary?.viewerUrl) {
      window.open(summary.viewerUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setOpeningViewer(true);
    try {
      const result = await openSimCaseViewer(casePk);
      if (!result.ok) setError(result.message || '暂无可视化 MCAP');
    } finally {
      setOpeningViewer(false);
    }
  };

  return (
    <Modal
      className="sim-artifact-tree-modal onnx-artifact-tree-modal"
      title={
        <div className="sim-artifact-modal__title">
          <div className="sim-artifact-modal__title-main">
            <span>产物文件树</span>
            {caseId != null ? <Text type="secondary">Case #{caseId}</Text> : null}
          </div>
          <Text type="secondary" className="sim-artifact-modal__title-meta">
            {loading ? '加载中…' : `${fileCount} 个文件`}
          </Text>
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(1440px, 96vw)"
      destroyOnHidden
      centered
      styles={{
        body: {
          paddingTop: 0,
          maxHeight: 'calc(100vh - 96px)',
          overflow: 'hidden',
        },
      }}
    >
      <div className="sim-artifact-modal__toolbar">
        <Space wrap size={8}>
          <Button
            type="primary"
            size="small"
            icon={<PlayCircleOutlined />}
            loading={openingViewer}
            onClick={() => void openViewer()}
          >
            打开可视化
          </Button>
          {summary?.mcapUri ? (
            <Button
              size="small"
              icon={<DownloadOutlined />}
              href={buildSimArtifactDownloadUrl(summary.mcapUri)}
              target="_blank"
              rel="noreferrer"
            >
              下载 MCAP
            </Button>
          ) : null}
          {summary?.bagUri ? (
            <Button
              size="small"
              icon={<DownloadOutlined />}
              href={buildSimArtifactDownloadUrl(summary.bagUri)}
              target="_blank"
              rel="noreferrer"
            >
              下载 Bag
            </Button>
          ) : null}
          {pipelineUrl ? (
            <Button
              size="small"
              icon={<LinkOutlined />}
              href={pipelineUrl}
              target="_blank"
              rel="noreferrer"
            >
              流水线
            </Button>
          ) : null}
        </Space>
      </div>

      {error ? (
        <Alert
          className="sim-artifact-modal__alert"
          type="error"
          showIcon
          closable
          message={error}
          onClose={() => setError(undefined)}
        />
      ) : null}

      <div
        ref={browserRef}
        className={`onnx-replay-artifact-browser${dragging ? ' is-resizing' : ''}`}
      >
        <div
          ref={treePaneRef}
          className="onnx-replay-artifact-tree"
          style={{ width: treeWidth, flex: `0 0 ${treeWidth}px` }}
        >
          <div className="onnx-replay-artifact-tree__header">
            <div className="onnx-replay-artifact-tree__title">
              <span>文件</span>
              <span className="onnx-replay-artifact-tree__meta">{fileCount}</span>
              <Tooltip title="从 BOS 重新列举">
                <Button
                  type="text"
                  size="small"
                  icon={<ReloadOutlined spin={loading} />}
                  disabled={loading}
                  onClick={() => void loadTree()}
                />
              </Tooltip>
            </div>
            <Input.Search
              allowClear
              size="small"
              placeholder="筛选文件名（如 .mcap / .json）"
              value={treeFilter}
              onChange={(event) => setTreeFilter(event.target.value)}
              className="onnx-replay-artifact-tree__search"
            />
          </div>
          {nodes.length === 0 && !loading ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={summary?.archived ? '产物已归档' : '暂无产物'}
            />
          ) : filteredNodes.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无匹配文件" />
          ) : (
            <Tree
              className="onnx-replay-artifact-tree__list"
              treeData={treeData}
              expandedKeys={expandedKeys}
              onExpand={(keys) => setExpandedKeys(keys.map(String))}
              selectedKeys={selectedPath ? [selectedPath] : []}
              onSelect={(keys) => setSelectedPath(keys[0] ? String(keys[0]) : undefined)}
              height={treeHeight}
              blockNode
              showIcon={false}
            />
          )}
        </div>
        <div
          className="onnx-replay-artifact-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整文件列表宽度"
          onMouseDown={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
        />
        <div className="onnx-replay-artifact-preview">
          {loading && !nodes.length ? (
            <div className="onnx-replay-center-state">
              <Spin tip="正在从 BOS 加载产物文件树…" />
            </div>
          ) : !selected || selected.type === 'directory' ? (
            <Empty description="从左侧选择文件进行预览" />
          ) : (
            <>
              <div className="onnx-replay-artifact-preview__header">
                <Space wrap>
                  <span className={`onnx-artifact-type onnx-artifact-type--${selectedType}`}>
                    {selectedMeta.label}
                  </span>
                  <Text strong ellipsis={{ tooltip: selected.name }} style={{ maxWidth: 420 }}>
                    {selected.name}
                  </Text>
                </Space>
                <Space wrap size={8}>
                  {canDownload ? (
                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      loading={copyingUri === selected.uri}
                      onClick={() => void copySignedDownloadUrl(selected.uri)}
                    >
                      复制下载链接
                    </Button>
                  ) : null}
                  {selected.uri ? (
                    <Button
                      size="small"
                      icon={<LinkOutlined />}
                      onClick={() => void copyBosUri(selected.uri)}
                    >
                      复制 BOS URI
                    </Button>
                  ) : null}
                  {canDownload ? (
                    <Button
                      size="small"
                      type="primary"
                      icon={<DownloadOutlined />}
                      href={buildSimArtifactDownloadUrl(selected.uri!)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      下载
                    </Button>
                  ) : null}
                </Space>
              </div>
              <div className="onnx-replay-artifact-preview__body">
                {loadingPreview ? <Spin /> : null}
                {previewError ? <Alert type="error" showIcon message={previewError} /> : null}

                {selectedType === 'image' && mediaUrl ? (
                  <img className="onnx-replay-artifact-media" src={mediaUrl} alt={selected.name} />
                ) : null}

                {selectedType === 'video' && mediaUrl ? (
                  <video
                    className="onnx-replay-artifact-media"
                    controls
                    playsInline
                    preload="metadata"
                    src={mediaUrl}
                  />
                ) : null}

                {(selectedType === 'json' || selectedType === 'text') && textContent ? (
                  <Paragraph>
                    <pre className="onnx-replay-artifact-code">{textContent}</pre>
                  </Paragraph>
                ) : null}

                {selectedType === 'mcap' ? (
                  <div className="onnx-foxglove-cta">
                    <div className="onnx-foxglove-cta__title">在可视化中打开 MCAP</div>
                    <div className="onnx-foxglove-cta__desc">
                      与 ONNX 回灌相同：用 traffic-viewer / Foxglove 查看时序产物。
                    </div>
                    {externalInfo?.foxgloveUrl ? (
                      <Button
                        type="primary"
                        href={externalInfo.foxgloveUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        打开可视化
                      </Button>
                    ) : (
                      <Button
                        type="primary"
                        icon={<PlayCircleOutlined />}
                        loading={openingViewer}
                        onClick={() => void openViewer()}
                      >
                        打开可视化
                      </Button>
                    )}
                  </div>
                ) : null}

                {externalInfo?.message ? (
                  <Alert type="warning" showIcon message={externalInfo.message} />
                ) : null}

                {selectedType === 'other' && !loadingPreview ? (
                  <Alert type="info" showIcon message="该文件类型暂不支持内嵌预览，请点击上方下载。" />
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
