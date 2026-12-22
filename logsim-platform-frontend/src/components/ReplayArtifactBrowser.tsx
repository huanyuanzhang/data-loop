import {
  CopyOutlined,
  DownloadOutlined,
  ExpandOutlined,
  FileImageOutlined,
  FileOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LinkOutlined,
  ReloadOutlined,
  VideoCameraOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { Alert, App, Button, Empty, Input, Space, Spin, Tooltip, Tree, Typography } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildArtifactDownloadUrl,
  buildArtifactPreviewUrl,
  downloadArtifactArchive,
  fetchArtifactSignedDownloadUrl,
  fetchOnnxReplayCaseArtifacts,
  isBosArtifactUri,
} from '../api/onnxReplay';
import type { ArtifactNode, ReplayCase } from '../types/onnxReplay';
import { copyTextToClipboard } from '../utils/clipboard';
import { ONNX_ARTIFACT_TYPE_META } from '../utils/onnxReplayDisplay';

const { Text, Paragraph } = Typography;

const TREE_WIDTH_KEY = 'onnx-artifact-tree-width';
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

function artifactIcon(type: string | undefined, expanded?: boolean) {
  switch (type) {
    case 'directory':
      return expanded ? <FolderOpenOutlined /> : <FolderOutlined />;
    case 'video':
      return <VideoCameraOutlined />;
    case 'image':
      return <FileImageOutlined />;
    case 'json':
    case 'text':
    case 'mcap':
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

function collectFiles(nodes: ArtifactNode[]): ArtifactNode[] {
  return nodes.flatMap((node) => node.type === 'directory'
    ? collectFiles(node.children ?? [])
    : node.uri ? [node] : []);
}

/** Expand only root directories so nested file dumps stay collapsed by default. */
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

function findFirstByTypes(nodes: ArtifactNode[], types: string[]): ArtifactNode | undefined {
  for (const node of nodes) {
    if (types.includes(node.type || '')) {
      return node;
    }
    if (node.children?.length) {
      const found = findFirstByTypes(node.children, types);
      if (found) return found;
    }
  }
  return undefined;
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

function filterArtifactTree(nodes: ArtifactNode[], query: string): ArtifactNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const walk = (list: ArtifactNode[]): ArtifactNode[] => {
    const out: ArtifactNode[] = [];
    for (const node of list) {
      const nameMatch = node.name.toLowerCase().includes(q);
      if (node.type === 'directory') {
        const children = walk(node.children ?? []);
        if (nameMatch || children.length) {
          out.push({ ...node, children });
        }
      } else if (nameMatch) {
        out.push(node);
      }
    }
    return out;
  };

  return walk(nodes);
}

const IMAGE_ZOOM_MIN = 0.25;
const IMAGE_ZOOM_MAX = 5;
const IMAGE_ZOOM_STEP = 0.15;

function clampImageZoom(value: number): number {
  return Math.min(IMAGE_ZOOM_MAX, Math.max(IMAGE_ZOOM_MIN, Math.round(value * 100) / 100));
}

function ZoomableImagePreview({ src, alt }: { src: string; alt: string }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [src]);

  const zoomBy = useCallback((delta: number) => {
    setScale((prev) => {
      const next = clampImageZoom(prev + delta);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const direction = event.deltaY > 0 ? -1 : 1;
      setScale((prev) => {
        const next = clampImageZoom(prev + direction * IMAGE_ZOOM_STEP);
        if (next <= 1) setOffset({ x: 0, y: 0 });
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="onnx-replay-artifact-image-zoom">
      <div className="onnx-replay-artifact-image-zoom__toolbar">
        <Space size={4} wrap>
          <Button
            size="small"
            icon={<ZoomOutOutlined />}
            disabled={scale <= IMAGE_ZOOM_MIN}
            onClick={() => zoomBy(-IMAGE_ZOOM_STEP)}
          >
            缩小
          </Button>
          <Button
            size="small"
            icon={<ZoomInOutlined />}
            disabled={scale >= IMAGE_ZOOM_MAX}
            onClick={() => zoomBy(IMAGE_ZOOM_STEP)}
          >
            放大
          </Button>
          <Button size="small" icon={<ExpandOutlined />} onClick={resetZoom}>
            重置
          </Button>
          <Text type="secondary">{Math.round(scale * 100)}%</Text>
          <Text type="secondary">滚轮缩放 · 拖拽平移</Text>
        </Space>
      </div>
      <div
        ref={viewportRef}
        className={`onnx-replay-artifact-image-zoom__viewport${
          scale > 1 ? ' is-pannable' : ''
        }`}
        onDoubleClick={resetZoom}
        onMouseDown={(event) => {
          if (scale <= 1) return;
          event.preventDefault();
          dragRef.current = {
            active: true,
            startX: event.clientX,
            startY: event.clientY,
            originX: offset.x,
            originY: offset.y,
          };
        }}
        onMouseMove={(event) => {
          if (!dragRef.current.active) return;
          setOffset({
            x: dragRef.current.originX + (event.clientX - dragRef.current.startX),
            y: dragRef.current.originY + (event.clientY - dragRef.current.startY),
          });
        }}
        onMouseUp={() => {
          dragRef.current.active = false;
        }}
        onMouseLeave={() => {
          dragRef.current.active = false;
        }}
      >
        <img
          className="onnx-replay-artifact-media onnx-replay-artifact-media--zoomable"
          src={src}
          alt={alt}
          draggable={false}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          }}
        />
      </div>
    </div>
  );
}

interface Props {
  replayCase?: ReplayCase;
  loadTree?: (caseId: string, refresh: boolean) => Promise<ArtifactNode[]>;
  emptyDescription?: string;
  /** `none` keeps every folder closed; `root` opens only top-level directories. */
  expandMode?: 'root' | 'none';
  initialSelection?: 'media' | 'video' | 'metrics';
}

export default function ReplayArtifactBrowser({
  replayCase,
  loadTree,
  emptyDescription = '该 Case 暂无产物文件树，任务完成后可在此从 BOS 拉取',
  expandMode = 'root',
  initialSelection = 'media',
}: Props) {
  const { message, modal } = App.useApp();
  const [artifacts, setArtifacts] = useState<ArtifactNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string>();
  const [treeFilter, setTreeFilter] = useState('');
  const [copyingUri, setCopyingUri] = useState<string>();
  const [downloadingFolder, setDownloadingFolder] = useState(false);
  const signedUrlCacheRef = useRef<Map<string, string>>(new Map());
  const filteredArtifacts = useMemo(
    () => filterArtifactTree(artifacts, treeFilter),
    [artifacts, treeFilter],
  );
  const treeFilterActive = treeFilter.trim().length > 0;
  const fileCount = useMemo(() => countFiles(artifacts), [artifacts]);
  const [selectedPath, setSelectedPath] = useState<string>();
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [textContent, setTextContent] = useState<string>();
  const [mediaUrl, setMediaUrl] = useState<string>();
  const [videoFailed, setVideoFailed] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string>();
  const [externalInfo, setExternalInfo] = useState<{
    foxgloveUrl?: string;
    downloadUrl?: string;
    message?: string;
    uri: string;
  }>();

  const selected = selectedPath ? findNode(artifacts, selectedPath) : undefined;
  const canDownload = Boolean(selected?.uri && isBosArtifactUri(selected.uri));

  const caseId = replayCase?.id;
  const archived = Boolean(replayCase?.artifactsArchivedAt);
  const prevCaseIdRef = useRef<string | undefined>(undefined);

  const loadArtifacts = useCallback(
    async (id: string, refresh = false) => {
      setLoadingTree(true);
      setTreeError(undefined);
      try {
        const nodes = loadTree
          ? await loadTree(id, refresh)
          : ((await fetchOnnxReplayCaseArtifacts(id, refresh)).artifacts ?? []);
        setArtifacts(nodes);
        const allKeys = new Set(collectAllKeys(nodes));
        setExpandedKeys(expandMode === 'none' ? [] : rootKeys(nodes));
        const media = initialSelection === 'metrics'
          ? findFirstByTypes(nodes, ['json', 'text'])
          : findFirstByTypes(nodes, initialSelection === 'video' ? ['video'] : ['video', 'image']);
        setSelectedPath((prev) => {
          if (prev && allKeys.has(prev)) return prev;
          return media?.path || media?.name;
        });
      } catch (error) {
        setArtifacts([]);
        setTreeError(error instanceof Error ? error.message : '产物文件树加载失败');
      } finally {
        setLoadingTree(false);
      }
    },
    [expandMode, initialSelection, loadTree],
  );

  useEffect(() => {
    if (!caseId || archived) {
      setArtifacts([]);
      setTreeError(undefined);
      setLoadingTree(false);
      return;
    }
    const caseChanged = prevCaseIdRef.current !== caseId;
    prevCaseIdRef.current = caseId;
    if (caseChanged) {
      setSelectedPath(undefined);
      setExpandedKeys([]);
      setTreeFilter('');
      setTextContent(undefined);
      setMediaUrl(undefined);
      setVideoFailed(false);
      setExternalInfo(undefined);
      setPreviewError(undefined);
    }
    void loadArtifacts(caseId, false);
  }, [caseId, archived, loadArtifacts]);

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
      if (!uri || !isBosArtifactUri(uri)) {
        message.warning('该文件没有可下载地址');
        return;
      }
      setCopyingUri(uri);
      try {
        let downloadUrl = signedUrlCacheRef.current.get(uri);
        if (!downloadUrl) {
          const signed = await fetchArtifactSignedDownloadUrl(uri);
          downloadUrl = signed.downloadUrl;
          if (downloadUrl?.startsWith('http')) {
            signedUrlCacheRef.current.set(uri, downloadUrl);
          }
        }
        if (!downloadUrl?.startsWith('http')) {
          message.error('未能生成 HTTPS 下载链接');
          return;
        }
        // Clipboard often rejects writes after await (lost user activation on http / iframe).
        const ok = await copyTextToClipboard(downloadUrl);
        if (ok) {
          message.success('已复制 HTTPS 下载链接（约 14 天有效）');
        } else {
          offerManualCopy('下载链接（自动复制失败，请手动复制）', downloadUrl);
        }
      } catch (error) {
        message.error(error instanceof Error ? error.message : '获取下载链接失败');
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
      if (ok) {
        message.success('已复制 BOS URI');
      } else {
        offerManualCopy('BOS URI（自动复制失败，请手动复制）', uri);
      }
    },
    [message, offerManualCopy],
  );

  const treeData = useMemo(() => {
    const toNodes = (nodes: ArtifactNode[]): DataNode[] =>
      nodes.map((node) => {
        const key = node.path || node.name;
        const type = node.type || 'other';
        const isDir = type === 'directory';
        const downloadable = Boolean(node.uri && isBosArtifactUri(node.uri));
        return {
          key,
          isLeaf: !isDir,
          title: (
            <span className={`onnx-artifact-node onnx-artifact-node--${type}`}>
              <span className="onnx-artifact-node__icon" aria-hidden>
                {artifactIcon(type, expandedKeys.includes(key))}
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
    return toNodes(filteredArtifacts);
  }, [filteredArtifacts, expandedKeys, copyingUri, copySignedDownloadUrl]);

  useEffect(() => {
    if (!treeFilterActive) return;
    setExpandedKeys(collectAllKeys(filteredArtifacts));
  }, [treeFilterActive, filteredArtifacts]);

  const selectedUri = selected?.uri ?? undefined;
  const selectedType = selected?.type;

  useEffect(() => {
    if (!selectedPath || !selectedUri || selectedType === 'directory') {
      setTextContent(undefined);
      setMediaUrl(undefined);
      setVideoFailed(false);
      setExternalInfo(undefined);
      return;
    }

    const type = selectedType;
    if (type === 'image' && isBosArtifactUri(selectedUri)) {
      setTextContent(undefined);
      setExternalInfo(undefined);
      setPreviewError(undefined);
      setVideoFailed(false);
      setMediaUrl(buildArtifactPreviewUrl(selectedUri));
      setLoadingPreview(false);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError(undefined);
    setExternalInfo(undefined);
    setTextContent(undefined);
    setMediaUrl(undefined);
    setVideoFailed(false);

    void (async () => {
      try {
        const response = await fetch(buildArtifactPreviewUrl(selectedUri));
        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
          const json = await response.json();
          if (cancelled) return;
          if (json && typeof json === 'object' && 'kind' in json) {
            const playUrl = typeof json.playUrl === 'string' ? json.playUrl : undefined;
            const downloadUrl = typeof json.downloadUrl === 'string' ? json.downloadUrl : undefined;
            setExternalInfo({
              uri: selectedUri,
              foxgloveUrl: json.foxgloveUrl,
              downloadUrl,
              message: json.message,
            });
            if (type === 'video' && playUrl) {
              setMediaUrl(playUrl);
            }
            return;
          }
          setTextContent(JSON.stringify(json, null, 2));
          return;
        }
        if (type === 'image') {
          if (!cancelled) setMediaUrl(buildArtifactPreviewUrl(selectedUri));
          return;
        }
        const text = await response.text();
        if (!cancelled) setTextContent(text);
      } catch (error) {
        if (!cancelled) {
          setPreviewError(error instanceof Error ? error.message : '预览失败');
        }
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedPath, selectedUri, selectedType]);

  const [treeWidth, setTreeWidth] = useState(readStoredTreeWidth);
  const [dragging, setDragging] = useState(false);
  const [treeHeight, setTreeHeight] = useState(360);
  const browserRef = useRef<HTMLDivElement>(null);
  const treePaneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const pane = treePaneRef.current;
    if (!pane) return;

    const measure = () => {
      const header = pane.querySelector('.onnx-replay-artifact-tree__header');
      const headerHeight = header instanceof HTMLElement ? header.offsetHeight : 72;
      const next = Math.max(200, pane.clientHeight - headerHeight - 8);
      setTreeHeight(next);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [Boolean(artifacts.length)]);

  useEffect(() => {
    if (!dragging) return;

    const onMove = (event: MouseEvent) => {
      const root = browserRef.current;
      if (!root) return;
      const left = root.getBoundingClientRect().left;
      const next = Math.min(TREE_WIDTH_MAX, Math.max(TREE_WIDTH_MIN, event.clientX - left));
      setTreeWidth(next);
    };

    const onUp = () => {
      setDragging(false);
      setTreeWidth((current) => {
        try {
          localStorage.setItem(TREE_WIDTH_KEY, String(Math.round(current)));
        } catch {
          // ignore storage failures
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

  if (!replayCase) {
    return (
      <div className="onnx-replay-artifact-browser">
        <div className="onnx-replay-artifact-preview">
          <Empty description="请选择一个 Case 查看产物工作区" />
        </div>
      </div>
    );
  }

  if (replayCase.artifactsArchivedAt) {
    return (
      <div className="onnx-replay-artifact-browser">
        <div className="onnx-replay-artifact-preview">
          <Empty description="产物已按保留策略自动归档清理（默认 14 天），原始 BOS 文件已删除" />
        </div>
      </div>
    );
  }

  if (loadingTree && !artifacts.length) {
    return (
      <div className="onnx-replay-artifact-browser">
        <div className="onnx-replay-artifact-preview onnx-replay-center-state">
          <Spin tip="正在从 BOS 加载产物文件树…" />
        </div>
      </div>
    );
  }

  if (treeError && !artifacts.length) {
    return (
      <div className="onnx-replay-artifact-browser">
        <div className="onnx-replay-artifact-preview">
          <Empty
            description={treeError}
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          >
            <Button type="primary" onClick={() => caseId && void loadArtifacts(caseId, true)}>
              重试
            </Button>
          </Empty>
        </div>
      </div>
    );
  }

  if (!artifacts.length) {
    return (
      <div className="onnx-replay-artifact-browser">
        <div className="onnx-replay-artifact-preview">
          <Empty description={emptyDescription}>
            {caseId ? (
              <Button onClick={() => void loadArtifacts(caseId, true)}>从 BOS 刷新</Button>
            ) : null}
          </Empty>
        </div>
      </div>
    );
  }

  const selectedMeta =
    ONNX_ARTIFACT_TYPE_META[selected?.type || 'other'] ?? ONNX_ARTIFACT_TYPE_META.other;

  return (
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
                icon={<ReloadOutlined spin={loadingTree} />}
                disabled={loadingTree || !caseId}
                onClick={() => caseId && void loadArtifacts(caseId, true)}
              />
            </Tooltip>
          </div>
          <Input.Search
            allowClear
            size="small"
            placeholder="筛选文件名（如 .mp4）"
            value={treeFilter}
            onChange={(event) => setTreeFilter(event.target.value)}
            className="onnx-replay-artifact-tree__search"
          />
        </div>
        <Tree
          className="onnx-replay-artifact-tree__list"
          treeData={treeData}
          expandedKeys={expandedKeys}
          onExpand={(keys) => setExpandedKeys(keys.map(String))}
          selectedKeys={selectedPath ? [selectedPath] : []}
          onSelect={(_, info) => {
            const key = String(info.node.key);
            if (!info.node.isLeaf) {
              setSelectedPath(key);
              setExpandedKeys((current) => current.includes(key)
                ? current.filter((item) => item !== key)
                : [...current, key]);
              return;
            }
            setSelectedPath(key);
          }}
          height={treeHeight}
          blockNode
          showIcon={false}
        />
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
        {!selected ? (
          <Empty description="从左侧选择文件进行预览" />
        ) : selected.type === 'directory' ? (
          <div className="onnx-artifact-folder-summary">
            <FolderOpenOutlined className="onnx-artifact-folder-summary__icon" />
            <div className="onnx-artifact-folder-summary__name">{selected.name}</div>
            <Text type="secondary">包含 {collectFiles(selected.children ?? []).length} 个文件</Text>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              loading={downloadingFolder}
              disabled={!caseId || collectFiles(selected.children ?? []).length === 0}
              onClick={async () => {
                if (!caseId) return;
                const files = collectFiles(selected.children ?? []);
                setDownloadingFolder(true);
                try {
                  await downloadArtifactArchive(caseId, selected.name, files.map((file) => file.path));
                  message.success(`已开始下载 ${files.length} 个文件`);
                } catch (error) {
                  message.error(error instanceof Error ? error.message : '目录下载失败');
                } finally {
                  setDownloadingFolder(false);
                }
              }}
            >
              批量下载 ZIP
            </Button>
          </div>
        ) : (
          <>
            <div className="onnx-replay-artifact-preview__header">
              <Space wrap>
                <span className={`onnx-artifact-type onnx-artifact-type--${selected.type}`}>
                  {selectedMeta.label}
                </span>
                <Text strong>{selected.name}</Text>
              </Space>
              <Space wrap size={8}>
                {canDownload && (
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    loading={copyingUri === selected.uri}
                    onClick={() => void copySignedDownloadUrl(selected.uri)}
                  >
                    复制下载链接
                  </Button>
                )}
                {selected.uri ? (
                  <Button
                    size="small"
                    icon={<LinkOutlined />}
                    onClick={() => void copyBosUri(selected.uri)}
                  >
                    复制 BOS URI
                  </Button>
                ) : null}
                {canDownload && (
                  <Button
                    size="small"
                    type="primary"
                    icon={<DownloadOutlined />}
                    href={buildArtifactDownloadUrl(selected.uri!)}
                  >
                    下载
                  </Button>
                )}
              </Space>
            </div>

            <div className="onnx-replay-artifact-preview__body">
              {loadingPreview && <Spin />}
              {previewError && <Alert type="error" showIcon message={previewError} />}

              {selected.type === 'image' && mediaUrl && (
                <ZoomableImagePreview src={mediaUrl} alt={selected.name} />
              )}

              {selected.type === 'video' && mediaUrl && !videoFailed && (
                <div className="onnx-replay-artifact-video">
                  <video
                    key={mediaUrl}
                    className="onnx-replay-artifact-media"
                    controls
                    playsInline
                    preload="metadata"
                    src={mediaUrl}
                    onError={() => {
                      setVideoFailed(true);
                      setPreviewError(undefined);
                    }}
                    onLoadedMetadata={(event) => {
                      const el = event.currentTarget;
                      if (!el.videoWidth || !el.videoHeight) {
                        setVideoFailed(true);
                        setPreviewError(undefined);
                      }
                    }}
                  />
                </div>
              )}

              {selected.type === 'video' && videoFailed && (
                <Alert
                  type="warning"
                  showIcon
                  message="内嵌播放不支持该视频编码"
                  description="该 mp4 是 MPEG-4 Part 2（mp4v），Chrome/Edge 等浏览器无法解码；请下载后用 VLC 或系统播放器打开。"
                  action={
                    canDownload ? (
                      <Button size="small" type="primary" href={buildArtifactDownloadUrl(selected.uri!)}>
                        立即下载
                      </Button>
                    ) : undefined
                  }
                />
              )}

              {(selected.type === 'json' || selected.type === 'text') && textContent && (
                <Paragraph>
                  <pre className="onnx-replay-artifact-code">{textContent}</pre>
                </Paragraph>
              )}

              {selected.type === 'mcap' && (
                <div className="onnx-foxglove-cta">
                  <div className="onnx-foxglove-cta__title">在 Foxglove 中打开 MCAP</div>
                  <div className="onnx-foxglove-cta__desc">
                    MCAP 适合用时序可视化查看，点击下方主按钮跳转 Foxglove。
                  </div>
                  {externalInfo?.foxgloveUrl ? (
                    <Button type="primary" href={externalInfo.foxgloveUrl} target="_blank" rel="noreferrer">
                      打开 Foxglove
                    </Button>
                  ) : null}
                </div>
              )}

              {externalInfo?.message && (
                <Alert type="warning" showIcon message={externalInfo.message} />
              )}

              {selected.type === 'other' && !loadingPreview && (
                <Alert type="info" showIcon message="该文件类型暂不支持内嵌预览，请点击上方下载。" />
              )}

              {selected.type === 'video' && !loadingPreview && !mediaUrl && !previewError && (
                <Alert type="warning" showIcon message="未能获取可播放地址，请改用下载。" />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
