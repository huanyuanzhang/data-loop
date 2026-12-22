const DEFAULT_SETTINGS = {
  moveStep: 0.5,
  moveStepFast: 2,
  rotateStep: 0.1,
  rotateStepFast: 1,
  // 绘制完成时，按 step 米在相邻点之间均匀加点；最后一段 < minTail 米不再加点
  densifyStepMeters: 10,
  densifyMinTailMeters: 6,
  shortcuts: {
    moveUp: 'KeyW',
    moveDown: 'KeyS',
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    rotateLeft: 'KeyQ',
    rotateRight: 'KeyE',
    createLane: 'KeyN',
    hideSelected: 'KeyH',
    lockUnselected: 'KeyL',
    showAll: 'KeyV',
    layerRgb: 'Digit1',
    layerMapillary: 'Digit2',
  },
};

const SHORTCUT_LABELS = {
  moveUp: '上移',
  moveDown: '下移',
  moveLeft: '左移',
  moveRight: '右移',
  rotateLeft: '逆时针旋转',
  rotateRight: '顺时针旋转',
  createLane: '新建 lane',
  hideSelected: '隐藏选中',
  lockUnselected: '锁定未选中',
  showAll: '恢复显示',
  layerRgb: '切换 RGB',
  layerMapillary: '切换 Mapillary',
};

function createDefaultSettings() {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
}

const SESSION_STORAGE_KEY = 'lane_studio_session_id';
const PRESENCE_POLL_MS = 30000;
const MAX_CLIP_CACHE_ENTRIES = 10;
const MAX_PRELOAD_CLIPS = 10;

const state = {
  datasetRoot: '',
  browseRoot: '',
  availableDatasets: [],
  selectedDatasetRoot: '',
  sessionId: '',
  presence: null,
  presencePollTimer: null,
  clipRevision: 0,
  manifest: null,
  // 'clip'：切割 clips_200x100 数据集；'fullmap'：*_bev 整幅全景大图（伪 clip_id=0）
  datasetType: 'clip',
  // 图层记忆按数据集根路径隔离，防止跨数据集同名图层静默串读（缺陷2 修复）
  // 结构：{ [datasetRoot]: layerName }
  layerByDataset: {},
  clipId: null,
  clipPayload: null,
  clipCache: {},
  savedSnapshot: null,
  currentLayer: 'ins_data_bev',
  currentImage: null,
  imageCache: {},
  layerOpacity: 1,
  visibilityMode: 'all',
  hiddenLaneIds: [],
  lockedLaneIds: [],
  selectedLaneIds: [],
  selectedGroupId: null,
  activeLaneId: null,
  selectedPointIndex: null,
  dirty: false,
  lastSavedAt: null,
  autosaveEnabled: true,
  autosaveDelayMs: 1500,
  autosaveTimer: null,
  isSaving: false,
  auditLog: [],
  maxAuditEntries: 14,
  mode: 'view',
  draggingPoint: false,
  laneDragging: false,
  laneDragLastImage: null,
  laneDragMoved: false,
  panning: false,
  panButton: null,
  panResumeMode: null,
  view: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  pointerImage: null,
  panStart: null,
  boxSelecting: false,
  junctionConnectMode: false,
  canvasPointerSession: false,
  boxSelectStart: null,
  boxSelectCurrent: null,
  boxSelectAdditive: false,
  boxSelectBaseIds: [],
  junctionPoint: null,
  history: [],
  future: [],
  maxHistory: 40,
  clipboard: { items: [], pasteCount: 0 },
  cacheStatus: {},
  preloadTrackedKeys: [],
  datasetPreloadToken: 0,
  datasetPreloadInFlight: false,
  settings: createDefaultSettings(),
  shortcutCaptureAction: null,
  projectionPreviewUrl: null,
  projectionRefreshTimer: null,
  projectionRequestId: 0,
  projectionRefreshInFlight: false,
  projectionRefreshPending: false,
  datasetOpenRequestId: 0,
  clipLoadRequestId: 0,
  isClipLoading: false,
  loadingMessage: '',
  annotationKind: 'lane',
  projectionModal: {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
  },
  pageMode: 'annotate',
};

const dom = {
  canvas: document.getElementById('editorCanvas'),
  miniMapCanvas: document.getElementById('miniMapCanvas'),
  clipSelect: document.getElementById('clipSelect'),
  prevClipBtn: document.getElementById('prevClipBtn'),
  nextClipBtn: document.getElementById('nextClipBtn'),
  projectionPanel: document.getElementById('projectionPanel'),
  datasetSelect: document.getElementById('datasetSelect'),
  datasetSelectList: document.getElementById('datasetSelectList'),
  datasetSubRow: document.getElementById('datasetSubRow'),
  prevDatasetBtn: document.getElementById('prevDatasetBtn'),
  nextDatasetBtn: document.getElementById('nextDatasetBtn'),
  layerSelect: document.getElementById('layerSelect'),
  laneList: document.getElementById('laneList'),
  datasetSummary: document.getElementById('datasetSummary'),
  statusText: document.getElementById('statusText'),
  modeLabel: document.getElementById('modeLabel'),
  pointerLabel: document.getElementById('pointerLabel'),
  dirtyLabel: document.getElementById('dirtyLabel'),
  datasetRootInput: document.getElementById('datasetRootInput'),
  openDatasetBtn: document.getElementById('openDatasetBtn'),
  presenceBadge: document.getElementById('presenceBadge'),
  selectionBadge: document.getElementById('selectionBadge'),
  selectionSummary: document.getElementById('selectionSummary'),
  activeLaneSummary: document.getElementById('activeLaneSummary'),
  instanceIdInput: document.getElementById('instanceIdInput'),
  annotationKindInput: document.getElementById('annotationKindInput'),
  laneTypeInput: document.getElementById('laneTypeInput'),
  setLaneType1Btn: document.getElementById('setLaneType1Btn'),
  setLaneType2Btn: document.getElementById('setLaneType2Btn'),
  setLaneType10Btn: document.getElementById('setLaneType10Btn'),
  setLaneTypeCustomBtn: document.getElementById('setLaneTypeCustomBtn'),
  laneClassInput: document.getElementById('laneClassInput'),
  laneSubclassInput: document.getElementById('laneSubclassInput'),
  laneColorInput: document.getElementById('laneColorInput'),
  laneOrientationInput: document.getElementById('laneOrientationInput'),
  roadBoundaryInput: document.getElementById('roadBoundaryInput'),
  groupTypeInput: document.getElementById('groupTypeInput'),
  createGroupBtn: document.getElementById('createGroupBtn'),
  deleteGroupBtn: document.getElementById('deleteGroupBtn'),
  groupList: document.getElementById('groupList'),
  overlayOpacityInput: document.getElementById('overlayOpacityInput'),
  overlayOpacityValue: document.getElementById('overlayOpacityValue'),
  filterBadge: document.getElementById('filterBadge'),
  visibilitySummary: document.getElementById('visibilitySummary'),
  undoBtn: document.getElementById('undoBtn'),
  redoBtn: document.getElementById('redoBtn'),
  historyMeta: document.getElementById('historyMeta'),
  selectionModeHint: document.getElementById('selectionModeHint'),
  showAllBtn: document.getElementById('showAllBtn'),
  showSelectedOnlyBtn: document.getElementById('showSelectedOnlyBtn'),
  hideSelectedBtn: document.getElementById('hideSelectedBtn'),
  lockUnselectedBtn: document.getElementById('lockUnselectedBtn'),
  unlockAllBtn: document.getElementById('unlockAllBtn'),
  autosaveToggle: document.getElementById('autosaveToggle'),
  auditLog: document.getElementById('auditLog'),
  saveMeta: document.getElementById('saveMeta'),
  preloadSummary: document.getElementById('preloadSummary'),
  preloadProgressBar: document.getElementById('preloadProgressBar'),
  preloadMeta: document.getElementById('preloadMeta'),
  preloadList: document.getElementById('preloadList'),
  projectionPreview: document.getElementById('projectionPreview'),
  projectionStatus: document.getElementById('projectionStatus'),
  refreshProjectionBtn: document.getElementById('refreshProjectionBtn'),
  openProjectionBtn: document.getElementById('openProjectionBtn'),
  projectionModal: document.getElementById('projectionModal'),
  projectionModalViewport: document.getElementById('projectionModalViewport'),
  projectionModalImage: document.getElementById('projectionModalImage'),
  closeProjectionModalBtn: document.getElementById('closeProjectionModalBtn'),
  resetProjectionViewBtn: document.getElementById('resetProjectionViewBtn'),
  transformSummary: document.getElementById('transformSummary'),
  moveStepInput: document.getElementById('moveStepInput'),
  moveStepFastInput: document.getElementById('moveStepFastInput'),
  rotateStepInput: document.getElementById('rotateStepInput'),
  rotateStepFastInput: document.getElementById('rotateStepFastInput'),
  densifyStepMetersInput: document.getElementById('densifyStepMetersInput'),
  densifyMinTailMetersInput: document.getElementById('densifyMinTailMetersInput'),
  densifySummary: document.getElementById('densifySummary'),
  shortcutCaptureHint: document.getElementById('shortcutCaptureHint'),
  resetSettingsBtn: document.getElementById('resetSettingsBtn'),
  connectJunctionBtn: document.getElementById('connectJunctionBtn'),
  annotateModeBtn: document.getElementById('annotateModeBtn'),
  viewerModeBtn: document.getElementById('viewerModeBtn'),
  viewerPanel: document.getElementById('viewerPanel'),
};

const ctx = dom.canvas.getContext('2d');
const miniCtx = dom.miniMapCanvas.getContext('2d');

const ANNOTATION_KIND_CONFIG = {
  lane: {
    label: 'lane',
    instancesKey: 'lane_instances',
    groupsKey: 'lane_group',
  },
  curb: {
    label: 'curb',
    instancesKey: 'curb_instances',
    groupsKey: 'curb_group',
  },
};

const ATTRIBUTE_SCHEMA = {
  lane: {
    class: {
      default: 'solid',
      options: [
        ['solid', 'solid（实线）'],
        ['dash', 'dash（虚线）'],
      ],
    },
    subclass: {
      default: 'other',
      options: [
        ['other', 'other（其他）'],
        ['deceleration', 'deceleration（减速线）'],
        ['diversion', 'diversion（导流线）'],
      ],
    },
  },
  curb: {
    class: {
      default: 'general',
      options: [
        ['general', 'general（一般）'],
        ['temporary', 'temporary（临时）'],
      ],
    },
    subclass: {
      default: 'hard',
      options: [
        ['soft', 'soft（软边界）'],
        ['hard', 'hard（硬边界）'],
      ],
    },
  },
};

function getAttrSchema(kind, key) {
  return ATTRIBUTE_SCHEMA[kind]?.[key] || ATTRIBUTE_SCHEMA.lane[key];
}

function getAttrLabel(kind, key, value) {
  const schema = getAttrSchema(kind, key);
  for (const [optionValue, optionLabel] of schema.options) {
    if (optionValue === value) {
      return optionLabel;
    }
  }
  return value || schema.default;
}

function populateClassSubclassOptions(kind = getCurrentKind()) {
  const classSchema = getAttrSchema(kind, 'class');
  const subclassSchema = getAttrSchema(kind, 'subclass');
  populateSelect(dom.laneClassInput, classSchema.options);
  populateSelect(dom.laneSubclassInput, subclassSchema.options);
}

function populateSelect(select, options) {
  if (!select) {
    return;
  }
  const previousValue = select.value;
  select.innerHTML = '';
  for (const [value, label] of options) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }
  select.value = previousValue;
}

function getCurrentKind() {
  return state.annotationKind === 'curb' ? 'curb' : 'lane';
}

function getKindConfig(kind = getCurrentKind()) {
  return ANNOTATION_KIND_CONFIG[kind] || ANNOTATION_KIND_CONFIG.lane;
}

function ensureCollections(payload) {
  if (!payload) {
    return;
  }
  if (!Array.isArray(payload.lane_instances)) {
    payload.lane_instances = [];
  }
  if (!Array.isArray(payload.curb_instances)) {
    payload.curb_instances = [];
  }
  if (!Array.isArray(payload.lane_group)) {
    payload.lane_group = Array.isArray(payload.group)
      ? payload.group
      : (Array.isArray(payload.groups) ? payload.groups : []);
  }
  if (!Array.isArray(payload.curb_group)) {
    payload.curb_group = [];
  }
  delete payload.group;
  delete payload.groups;
}

function getInstances(kind = getCurrentKind()) {
  if (!state.clipPayload) {
    return [];
  }
  ensureCollections(state.clipPayload);
  const key = getKindConfig(kind).instancesKey;
  return state.clipPayload[key];
}

function setInstances(items, kind = getCurrentKind()) {
  if (!state.clipPayload) {
    return;
  }
  ensureCollections(state.clipPayload);
  state.clipPayload[getKindConfig(kind).instancesKey] = items;
}

function getNextInstanceIdForKind(kind = getCurrentKind()) {
  // 跨 kind 取全局 max+1，避免 lane/curb 共享 id 空间时冲突
  let maxId = 0;
  for (const k of ['lane', 'curb']) {
    for (const lane of getInstances(k)) {
      maxId = Math.max(maxId, Number(lane.instance_id) || 0);
    }
  }
  return maxId + 1;
}

function clonePayload(payload) {
  return JSON.parse(JSON.stringify(payload));
}

function serializePayload(payload) {
  if (!payload) {
    return JSON.stringify(null);
  }
  const copy = clonePayload(payload);
  delete copy.revision;
  delete copy.updated_by;
  delete copy.updated_at;
  return JSON.stringify(copy);
}

function ensureSessionId() {
  let sessionId = sessionStorage.getItem(SESSION_STORAGE_KEY);
  if (!sessionId) {
    sessionId = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
  }
  state.sessionId = sessionId;
}

function getClipIdsForPreload(centerClipId, maxCount = MAX_PRELOAD_CLIPS) {
  if (!state.manifest?.clips?.length) {
    return [];
  }
  const clipIds = state.manifest.clips.map((clip) => Number(clip.clip_id));
  const centerIndex = clipIds.indexOf(Number(centerClipId));
  if (centerIndex < 0) {
    return clipIds.slice(0, maxCount);
  }
  const half = Math.floor(maxCount / 2);
  const start = Math.max(0, centerIndex - half);
  const end = Math.min(clipIds.length, start + maxCount);
  const adjustedStart = Math.max(0, end - maxCount);
  return clipIds.slice(adjustedStart, end);
}

function trimClipCache(keepClipIds = []) {
  const keep = new Set(keepClipIds.map((clipId) => `${clipId}:${state.currentLayer}`));
  const keys = Object.keys(state.clipCache);
  if (keys.length <= MAX_CLIP_CACHE_ENTRIES) {
    return;
  }
  for (const key of keys) {
    if (keep.has(key)) {
      continue;
    }
    delete state.clipCache[key];
    if (Object.keys(state.clipCache).length <= MAX_CLIP_CACHE_ENTRIES) {
      break;
    }
  }
}

function trimImageCache(keepClipIds = [], layers = manifestLayers()) {
  const keep = new Set();
  for (const clipId of keepClipIds) {
    for (const layer of layers) {
      keep.add(getImageCacheKey(clipId, layer));
    }
  }
  for (const key of Object.keys(state.imageCache)) {
    if (!keep.has(key)) {
      delete state.imageCache[key];
    }
  }
}

function applyRevisionFromPayload(payload) {
  state.clipRevision = Number(payload?.revision || 0);
}

function updatePresenceUI(presence = state.presence) {
  if (!dom.presenceBadge) {
    return;
  }
  const info = presence || state.manifest?.presence;
  const count = Number(info?.editor_count || 0);
  if (!getCurrentDatasetRoot()) {
    dom.presenceBadge.textContent = '当前包：未加载';
    return;
  }
  if (count <= 0) {
    dom.presenceBadge.textContent = '当前包：统计中…';
    return;
  }
  const names = (info.editors || [])
    .map((editor) => editor.display_name)
    .filter(Boolean)
    .join('、');
  dom.presenceBadge.textContent = names
    ? `当前包 ${count} 人在编辑：${names}`
    : `当前包 ${count} 人在编辑`;
}

function stopPresencePolling() {
  if (state.presencePollTimer) {
    clearInterval(state.presencePollTimer);
    state.presencePollTimer = null;
  }
}

async function sendPresenceHeartbeat() {
  const datasetRoot = getCurrentDatasetRoot();
  if (!datasetRoot || !state.sessionId) {
    return;
  }
  try {
    const presence = await fetchJson('/api/presence/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        dataset_root: datasetRoot,
        session_id: state.sessionId,
      }),
    });
    state.presence = presence;
    updatePresenceUI(presence);
  } catch {
    // presence is best-effort
  }
}

function startPresencePolling() {
  stopPresencePolling();
  void sendPresenceHeartbeat();
  state.presencePollTimer = setInterval(() => {
    void sendPresenceHeartbeat();
  }, PRESENCE_POLL_MS);
}

async function leavePresence() {
  if (!state.sessionId) {
    return;
  }
  try {
    await fetchJson('/api/presence/leave', {
      method: 'POST',
      body: JSON.stringify({ session_id: state.sessionId }),
    });
  } catch {
    // ignore
  }
}

function setStatus(message) {
  dom.statusText.textContent = message;
}

function formatClock(timestamp) {
  if (!timestamp) {
    return '-';
  }
  return new Date(timestamp).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function recordAudit(message, level = 'info') {
  state.auditLog.unshift({
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    message,
    level,
    timestamp: Date.now(),
  });
  state.auditLog = state.auditLog.slice(0, state.maxAuditEntries);
  renderAuditLog();
}

function renderAuditLog() {
  dom.auditLog.innerHTML = '';
  for (const item of state.auditLog) {
    const entry = document.createElement('li');
    entry.className = `audit-item audit-${item.level}`;
    const time = document.createElement('span');
    time.className = 'audit-time';
    time.textContent = formatClock(item.timestamp);
    const text = document.createElement('span');
    text.className = 'audit-text';
    text.textContent = item.message;
    entry.appendChild(time);
    entry.appendChild(text);
    dom.auditLog.appendChild(entry);
  }
}

function cancelAutosave() {
  if (state.autosaveTimer) {
    clearTimeout(state.autosaveTimer);
    state.autosaveTimer = null;
  }
}

function scheduleAutosave(reason = '修改') {
  cancelAutosave();
  if (!state.autosaveEnabled || !state.dirty || state.isSaving || !state.clipPayload) {
    return;
  }
  state.autosaveTimer = window.setTimeout(async () => {
    await saveCurrentClip({ source: 'autosave', reason });
  }, state.autosaveDelayMs);
}

// 跨 kind 引用编码：`${kind}:${id}`，用于 selectedLaneIds / activeLaneId / hiddenLaneIds / lockedLaneIds / boxSelectBaseIds
function encodeRef(kind, id) {
  return `${kind}:${Number(id)}`;
}
function refKind(ref) {
  if (typeof ref !== 'string' || !ref.includes(':')) {
    return null;
  }
  const kind = ref.slice(0, ref.indexOf(':'));
  return kind === 'curb' ? 'curb' : 'lane';
}
function refId(ref) {
  if (typeof ref !== 'string' || !ref.includes(':')) {
    return null;
  }
  return Number(ref.slice(ref.indexOf(':') + 1));
}
function decodeRef(ref) {
  const kind = refKind(ref);
  const id = refId(ref);
  return kind && id != null ? { kind, id } : null;
}

function isLaneHidden(kind, laneId) {
  return state.hiddenLaneIds.includes(encodeRef(kind, laneId));
}

function isLaneLocked(kind, laneId) {
  return state.lockedLaneIds.includes(encodeRef(kind, laneId));
}

function isLaneVisible(lane, kind = getCurrentKind()) {
  if (!lane) {
    return false;
  }
  if (isLaneHidden(kind, lane.instance_id)) {
    return false;
  }
  if (state.visibilityMode === 'selected-only') {
    return state.selectedLaneIds.includes(encodeRef(kind, lane.instance_id));
  }
  return true;
}

function getRenderableLanes() {
  return getSortedLanes().filter((lane) => isLaneVisible(lane));
}

function getRenderableLanesByKind(kind) {
  if (kind === getCurrentKind()) {
    return getRenderableLanes();
  }
  return getSortedLanes(kind);
}

function sanitizeLaneUiState() {
  // 跨 kind 收集合法 ref
  const validRefs = new Set();
  for (const kind of ['lane', 'curb']) {
    for (const lane of getSortedLanes(kind)) {
      validRefs.add(encodeRef(kind, lane.instance_id));
    }
  }
  state.hiddenLaneIds = state.hiddenLaneIds.filter((ref) => validRefs.has(ref));
  state.lockedLaneIds = state.lockedLaneIds.filter((ref) => validRefs.has(ref));
}

function updateVisibilityUI() {
  const hiddenCount = state.hiddenLaneIds.length;
  const lockedCount = state.lockedLaneIds.length;
  dom.filterBadge.textContent = state.visibilityMode === 'selected-only' ? '仅显示选中' : '显示全部';
  dom.visibilitySummary.textContent = `隐藏 ${hiddenCount} 条 / 锁定 ${lockedCount} 条 lane`;
}

function updateSaveMeta() {
  dom.saveMeta.textContent = `最近保存: ${formatClock(state.lastSavedAt)}`;
}

function getClipLabel(clipId) {
  return `clip_${String(clipId).padStart(4, '0')}`;
}

function getClipCacheKey(clipId) {
  return `clip:${clipId}:${state.currentLayer}`;
}

function getClipStoreKey(clipId) {
  return `${clipId}:${state.currentLayer}`;
}

function poseSourceForLayer(layer = state.currentLayer) {
  // 图层 -> 切分位姿来源由后端按数据布局（新/历史数据）下发。
  // 全景模式下 currentLayer 带 _full 后缀（下拉选项值），先剥掉再查 mapping，
  // 否则 ins_data_bev_full 会落到 fallback 错算成 localization
  const baseLayer = String(layer).replace(/_full$/, '');
  const mapping = (state.manifest && state.manifest.pose_source_for_layer) || {};
  if (mapping[baseLayer]) {
    return mapping[baseLayer];
  }
  if (baseLayer === 'ins_data_bev') return 'ins_data';
  if (baseLayer === 'localization_v2_bev') return 'localization_v2';
  return 'localization';
}

function getCacheStatus(key) {
  return state.cacheStatus[key] || 'idle';
}

function setCacheStatus(key, status) {
  state.cacheStatus[key] = status;
  updatePreloadUI();
}

function setPreloadTrackedKeys(keys) {
  state.preloadTrackedKeys = [...new Set(keys)];
  updatePreloadUI();
}

function getPreloadGroups() {
  const groups = new Map();
  for (const key of state.preloadTrackedKeys) {
    const parts = key.split(':');
    const clipId = Number(parts[1]);
    const groupKey = String(clipId);
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        clipId,
        total: 0,
        ready: 0,
        error: 0,
        pending: 0,
      });
    }
    const group = groups.get(groupKey);
    group.total += 1;
    const status = getCacheStatus(key);
    if (status === 'ready') {
      group.ready += 1;
    } else if (status === 'error') {
      group.error += 1;
    } else {
      group.pending += 1;
    }
  }
  return [...groups.values()].sort((a, b) => a.clipId - b.clipId);
}

function updatePreloadUI() {
  if (!dom.preloadSummary) {
    return;
  }
  const trackedKeys = state.preloadTrackedKeys;
  if (!trackedKeys.length) {
    dom.preloadSummary.textContent = '后台预加载已关闭';
    dom.preloadMeta.textContent = '为降低数据盘压力，当前只读取正在查看的 clip、当前底图和投影视图。';
    dom.preloadProgressBar.style.width = '0%';
    dom.preloadList.innerHTML = '';
    return;
  }

  const total = trackedKeys.length;
  let ready = 0;
  let error = 0;
  for (const key of trackedKeys) {
    const status = getCacheStatus(key);
    if (status === 'ready') {
      ready += 1;
    } else if (status === 'error') {
      error += 1;
    }
  }
  const completed = ready + error;
  const percent = total ? Math.round((completed / total) * 100) : 0;
  dom.preloadSummary.textContent = `预加载进度 ${completed}/${total}`;
  dom.preloadMeta.textContent = error
    ? `${ready} 项已就绪，${error} 项失败。`
    : completed === total
      ? '当前数据集 clip 已预热完成，切换 clip 更快。'
      : '后台正在预热当前数据集各 clip 的 JSON 与底图。';
  dom.preloadProgressBar.style.width = `${percent}%`;
  dom.preloadList.innerHTML = '';
  for (const group of getPreloadGroups()) {
    const item = document.createElement('li');
    item.className = 'preload-item';
    const title = document.createElement('span');
    title.className = 'preload-item-title';
    title.textContent = getClipLabel(group.clipId);
    const meta = document.createElement('span');
    meta.className = 'preload-item-meta';
    meta.textContent = group.error
      ? `${group.ready}/${group.total} ready, ${group.error} failed`
      : group.pending
        ? `${group.ready}/${group.total} ready, ${group.pending} pending`
        : `${group.ready}/${group.total} ready`;
    item.appendChild(title);
    item.appendChild(meta);
    dom.preloadList.appendChild(item);
  }
}

function resizeMiniMapCanvas() {
  const rect = dom.miniMapCanvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  dom.miniMapCanvas.width = Math.max(1, Math.round(rect.width * ratio));
  dom.miniMapCanvas.height = Math.max(1, Math.round(rect.height * ratio));
  miniCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function centerViewOnImagePoint(point) {
  if (!state.currentImage) {
    return;
  }
  state.view.offsetX = dom.canvas.clientWidth / 2 - point[0] * state.view.scale;
  state.view.offsetY = dom.canvas.clientHeight / 2 - point[1] * state.view.scale;
  render();
}

function renderMiniMap() {
  const width = dom.miniMapCanvas.clientWidth;
  const height = dom.miniMapCanvas.clientHeight;
  miniCtx.clearRect(0, 0, width, height);

  if (!state.currentImage) {
    miniCtx.save();
    miniCtx.fillStyle = 'rgba(201, 244, 255, 0.4)';
    miniCtx.font = '12px IBM Plex Mono, monospace';
    miniCtx.textAlign = 'center';
    miniCtx.fillText('No Clip Loaded', width / 2, height / 2);
    miniCtx.restore();
    return;
  }

  const scale = Math.min(width / state.currentImage.width, height / state.currentImage.height);
  const drawWidth = state.currentImage.width * scale;
  const drawHeight = state.currentImage.height * scale;
  const offsetX = (width - drawWidth) / 2;
  const offsetY = (height - drawHeight) / 2;
  const toMini = (point) => [offsetX + point[0] * scale, offsetY + point[1] * scale];

  miniCtx.save();
  miniCtx.globalAlpha = 0.86;
  miniCtx.drawImage(state.currentImage, offsetX, offsetY, drawWidth, drawHeight);
  miniCtx.restore();

  for (const kind of ['lane', 'curb']) {
    for (const lane of getRenderableLanesByKind(kind)) {
      const points = lane.points_image || [];
      if (!points.length) {
        continue;
      }
      const isCurrentKind = kind === getCurrentKind();
      miniCtx.save();
      miniCtx.beginPath();
      points.forEach((point, index) => {
        const [x, y] = toMini(point);
        if (index === 0) {
          miniCtx.moveTo(x, y);
        } else {
          miniCtx.lineTo(x, y);
        }
      });
      const ref = encodeRef(kind, lane.instance_id);
      const isSelected = state.selectedLaneIds.includes(ref);
      miniCtx.strokeStyle = isLaneHidden(kind, lane.instance_id)
        ? 'rgba(140, 156, 169, 0.28)'
        : isSelected
          ? '#ffb86d'
          : isLaneLocked(kind, lane.instance_id)
            ? 'rgba(120, 181, 255, 0.8)'
            : (isCurrentKind ? 'rgba(127, 251, 255, 0.42)' : 'rgba(189, 216, 232, 0.28)');
      miniCtx.lineWidth = isSelected ? 2 : 1;
      miniCtx.stroke();
      miniCtx.restore();
    }
  }

  const viewport = {
    left: (-state.view.offsetX) / state.view.scale,
    top: (-state.view.offsetY) / state.view.scale,
    right: (dom.canvas.clientWidth - state.view.offsetX) / state.view.scale,
    bottom: (dom.canvas.clientHeight - state.view.offsetY) / state.view.scale,
  };
  const miniLeft = offsetX + viewport.left * scale;
  const miniTop = offsetY + viewport.top * scale;
  const miniWidth = (viewport.right - viewport.left) * scale;
  const miniHeight = (viewport.bottom - viewport.top) * scale;

  miniCtx.save();
  miniCtx.fillStyle = 'rgba(72, 208, 208, 0.12)';
  miniCtx.strokeStyle = 'rgba(185, 255, 249, 0.94)';
  miniCtx.lineWidth = 1.5;
  miniCtx.fillRect(miniLeft, miniTop, miniWidth, miniHeight);
  miniCtx.strokeRect(miniLeft, miniTop, miniWidth, miniHeight);
  miniCtx.restore();
}

function ensureLanesEditable(lanes, actionLabel) {
  // 通过引用相等查找 lane 所属 kind，避免依赖 id 全局唯一
  const locked = lanes.some((lane) => {
    for (const kind of ['lane', 'curb']) {
      if (getInstances(kind).includes(lane) && isLaneLocked(kind, lane.instance_id)) {
        return true;
      }
    }
    return false;
  });
  if (locked) {
    setStatus(`选中包含锁定 lane，无法${actionLabel}`);
    recordAudit(`阻止操作: ${actionLabel}，原因是选区含锁定 lane`, 'warn');
    return false;
  }
  return true;
}

function setMode(mode) {
  const prevMode = state.mode;
  state.mode = mode;
  if (mode === 'append-tail' || mode === 'append-head' || mode === 'pan') {
    setJunctionConnectMode(false, { silent: true });
  }
  // 退出打点模式（Esc / 完成打点按钮）→ 触发当前活动 lane 的自动加点
  if ((prevMode === 'append-tail' || prevMode === 'append-head') && mode === 'view') {
    densifyActiveLaneOnFinish();
  }
  const labels = {
    view: '浏览',
    'append-tail': '尾端打点',
    'append-head': '前端打点',
    pan: '平移',
  };
  dom.modeLabel.textContent = `模式: ${labels[mode] || mode}`;
}

function setJunctionConnectMode(enabled, { silent = false } = {}) {
  state.junctionConnectMode = Boolean(enabled);
  if (dom.connectJunctionBtn) {
    dom.connectJunctionBtn.classList.toggle('is-active', state.junctionConnectMode);
    dom.connectJunctionBtn.setAttribute('aria-pressed', state.junctionConnectMode ? 'true' : 'false');
  }
  updateSelectionModeHint();
  if (!silent) {
    setStatus(
      state.junctionConnectMode
        ? '路口连接：在画布空白处拖拽框选参与连接的端点区域'
        : '已退出路口连接模式',
    );
    recordAudit(state.junctionConnectMode ? '进入路口连接模式' : '退出路口连接模式', 'info');
  }
}

function toggleJunctionConnectMode() {
  setJunctionConnectMode(!state.junctionConnectMode);
}

function beginCanvasPointerSession() {
  if (state.canvasPointerSession) {
    return;
  }
  state.canvasPointerSession = true;
  window.addEventListener('mousemove', handleCanvasMouseMove);
  window.addEventListener('mouseup', handleCanvasMouseUp);
}

function endCanvasPointerSession() {
  if (!state.canvasPointerSession) {
    return;
  }
  window.removeEventListener('mousemove', handleCanvasMouseMove);
  window.removeEventListener('mouseup', handleCanvasMouseUp);
  state.canvasPointerSession = false;
}

function imageHitRadiusFromScreenPx(screenPx) {
  return screenPx / Math.max(state.view.scale, 0.001);
}

function markDirty(flag = true) {
  state.dirty = flag;
  dom.dirtyLabel.textContent = flag ? '有未保存修改' : '未修改';
}

function refreshDirtyState() {
  if (!state.clipPayload) {
    markDirty(false);
    return;
  }
  markDirty(serializePayload(state.clipPayload) !== state.savedSnapshot);
}

function updateHistoryUI() {
  dom.undoBtn.disabled = state.history.length === 0;
  dom.redoBtn.disabled = state.future.length === 0;
  dom.historyMeta.textContent = `${state.history.length} / ${state.future.length}`;
}

function setLayerOpacity(value) {
  state.layerOpacity = Number(value);
  dom.overlayOpacityInput.value = String(state.layerOpacity);
  dom.overlayOpacityValue.textContent = `${Math.round(state.layerOpacity * 100)}%`;
  render();
}

function resizeCanvas() {
  const rect = dom.canvas.getBoundingClientRect();
  // 画布隐藏（如可视化回放模式）时 rect 为 0×0，此时赋值 width 会清空位图，
  // 导致切回标注模式后画布空白，必须跳过，待重新可见时再恢复尺寸
  if (rect.width <= 0 || rect.height <= 0) {
    return;
  }
  const ratio = window.devicePixelRatio || 1;
  dom.canvas.width = Math.max(1, Math.round(rect.width * ratio));
  dom.canvas.height = Math.max(1, Math.round(rect.height * ratio));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  resizeMiniMapCanvas();
  render();
}

function getSortedLanes(kind = getCurrentKind()) {
  return [...getInstances(kind)].sort((a, b) => a.instance_id - b.instance_id);
}

function getLaneById(laneId, kind = getCurrentKind()) {
  return getInstances(kind).find((lane) => lane.instance_id === laneId) || null;
}

const VALID_GROUP_TYPES = new Set(['double-line', 'split', 'merge']);

function getGroups(kind = getCurrentKind()) {
  if (!state.clipPayload) {
    return [];
  }
  ensureCollections(state.clipPayload);
  return state.clipPayload[getKindConfig(kind).groupsKey];
}

function normalizeGroupState(kind = getCurrentKind()) {
  if (!state.clipPayload) {
    return;
  }
  const classSchema = getAttrSchema(kind, 'class');
  const subclassSchema = getAttrSchema(kind, 'subclass');
  const classValues = new Set(classSchema.options.map(([value]) => value));
  const subclassValues = new Set(subclassSchema.options.map(([value]) => value));
  for (const lane of getInstances(kind) || []) {
    if (!Number.isFinite(Number(lane.legacy_color)) && Number.isFinite(Number(lane.color))) {
      lane.legacy_color = Number(lane.color);
    }
    if (!classValues.has(lane.class)) {
      lane.class = classSchema.default;
    }
    if (!subclassValues.has(lane.subclass)) {
      lane.subclass = subclassSchema.default;
    }
    if (!['white', 'yellow', 'other'].includes(lane.color)) {
      lane.color = 'other';
    }
    if (!['forward', 'reverse'].includes(lane.orientation)) {
      lane.orientation = 'forward';
    }
    if (!Number.isFinite(Number(lane.legacy_color))) {
      lane.legacy_color = 0;
    }
    lane.type = Number.isFinite(Number(lane.type)) ? Number(lane.type) : 0;
    lane.is_road_boundary = Boolean(lane.is_road_boundary);
  }
  const validIds = new Set(getSortedLanes(kind).map((lane) => lane.instance_id));
  const seenGroupIds = new Set();
  const normalized = [];
  for (const rawGroup of getGroups(kind)) {
    const groupId = Number(rawGroup?.group_id);
    const type = String(rawGroup?.type || '').trim().toLowerCase();
    const lineIds = [...new Set((rawGroup?.line_ids || []).map(Number).filter((lineId) => validIds.has(lineId)))];
    if (!Number.isInteger(groupId) || groupId <= 0 || seenGroupIds.has(groupId) || !VALID_GROUP_TYPES.has(type) || !lineIds.length) {
      continue;
    }
    seenGroupIds.add(groupId);
    normalized.push({ group_id: groupId, type, line_ids: lineIds });
  }
  state.clipPayload[getKindConfig(kind).groupsKey] = normalized;
  if (kind === getCurrentKind() && !normalized.some((group) => group.group_id === state.selectedGroupId)) {
    state.selectedGroupId = null;
  }
}

function normalizeAllAnnotationCollections() {
  if (!state.clipPayload) {
    return;
  }
  ensureCollections(state.clipPayload);
  normalizeGroupState('lane');
  normalizeGroupState('curb');
}

function setAnnotationKind(kind) {
  const normalizedKind = kind === 'curb' ? 'curb' : 'lane';
  if (state.annotationKind === normalizedKind) {
    return;
  }
  state.annotationKind = normalizedKind;
  // 保留跨 kind 选中（selectedLaneIds/activeLaneId 用 ref 编码，不受 kind 切换影响）
  // 仅清空与 kind 绑定的状态：点索引和 group
  state.selectedPointIndex = null;
  state.selectedGroupId = null;
  if (dom.annotationKindInput) {
    dom.annotationKindInput.value = normalizedKind;
  }
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  updateGroupList();
  updateGroupControls();
  render();
  setStatus(`已切换到 ${normalizedKind} 标注`);
}

function removeLaneIdsFromGroupsByKind(laneIds, kind) {
  const removed = new Set(laneIds);
  for (const group of getGroups(kind)) {
    group.line_ids = group.line_ids.filter((lineId) => !removed.has(lineId));
  }
  normalizeGroupState(kind);
}

function convertSelectionKind(targetKind) {
  const normalizedTargetKind = targetKind === 'curb' ? 'curb' : 'lane';
  const sourceKind = getCurrentKind();
  if (normalizedTargetKind === sourceKind) {
    return;
  }

  if (!state.clipPayload) {
    setAnnotationKind(normalizedTargetKind);
    return;
  }

  const selected = getSelectedLanes();
  if (!selected.length) {
    setAnnotationKind(normalizedTargetKind);
    return;
  }
  if (!ensureLanesEditable(selected, '切换标注对象类型')) {
    updateAttrInputs();
    return;
  }

  pushHistory();
  // selectedLaneIds 是 ref 字符串，只取 sourceKind 的并剥离成裸 id
  const selectedIds = new Set(
    state.selectedLaneIds
      .filter((ref) => refKind(ref) === sourceKind)
      .map((ref) => refId(ref)),
  );
  const sourceItems = getInstances(sourceKind);
  const targetItems = getInstances(normalizedTargetKind);
  const targetIdSet = new Set(targetItems.map((lane) => Number(lane.instance_id) || 0));

  const movedItems = sourceItems.filter((lane) => selectedIds.has(lane.instance_id));
  const keptSourceItems = sourceItems.filter((lane) => !selectedIds.has(lane.instance_id));
  const converted = [];
  const newSelectedRefs = [];

  let nextId = getNextInstanceIdForKind(normalizedTargetKind);
  for (const lane of movedItems) {
    let instanceId = Number(lane.instance_id) || 0;
    if (instanceId <= 0 || targetIdSet.has(instanceId)) {
      while (targetIdSet.has(nextId)) {
        nextId += 1;
      }
      instanceId = nextId;
      nextId += 1;
    }
    targetIdSet.add(instanceId);
    converted.push({ ...lane, instance_id: instanceId });
    newSelectedRefs.push(encodeRef(normalizedTargetKind, instanceId));
  }

  setInstances(keptSourceItems, sourceKind);
  setInstances(targetItems.concat(converted), normalizedTargetKind);
  removeLaneIdsFromGroupsByKind(selectedIds, sourceKind);

  state.annotationKind = normalizedTargetKind;
  state.selectedGroupId = null;
  setSelection(newSelectedRefs, newSelectedRefs[newSelectedRefs.length - 1] ?? null, null);
  finalizeMutation(`已将 ${movedItems.length} 条 ${sourceKind} 转为 ${normalizedTargetKind}`);
}

function getNextGroupId() {
  return getGroups().reduce((maximum, group) => Math.max(maximum, Number(group.group_id) || 0), 0) + 1;
}

function updateGroupList() {
  if (!dom.groupList) {
    return;
  }
  const kind = getCurrentKind();
  const groups = getGroups();
  dom.groupList.innerHTML = '';
  if (!groups.length) {
    dom.groupList.textContent = `当前 ${kind} 暂无 Group`;
    return;
  }
  for (const group of groups) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `group-list-item${group.group_id === state.selectedGroupId ? ' is-selected' : ''}`;
    item.textContent = `#${group.group_id} ${group.type}: ${group.line_ids.map((id) => `#${id}`).join(', ')}`;
    item.addEventListener('click', () => {
      state.selectedGroupId = group.group_id;
      // 把选中 group 的 type 回填到下拉框，避免显示与实际不符
      if (dom.groupTypeInput) {
        dom.groupTypeInput.value = group.type;
      }
      // group.line_ids 是当前 kind 的裸 id，转成 ref 后才能跨 kind 选中
      const kind = getCurrentKind();
      const refs = group.line_ids.map((id) => encodeRef(kind, id));
      setSelection(refs, refs[refs.length - 1] ?? null, null);
      updateGroupList();
    });
    dom.groupList.appendChild(item);
  }
}

function updateGroupControls() {
  if (!dom.createGroupBtn || !dom.deleteGroupBtn) {
    return;
  }
  // 跨 kind 选中时不允许创建 group：group 物理上只能属于一个 kind
  const selectedKinds = new Set(state.selectedLaneIds.map(refKind).filter(Boolean));
  const crossKind = selectedKinds.size > 1;
  dom.createGroupBtn.disabled = state.selectedLaneIds.length === 0 || crossKind;
  dom.deleteGroupBtn.disabled = state.selectedGroupId == null;
}

function applyGroupTypeChange() {
  const newType = dom.groupTypeInput.value;
  // 选中已有 group 时，把新 type 写回数据；否则只是设置新建 group 的默认 type
  if (state.selectedGroupId != null) {
    const group = getGroups().find((item) => item.group_id === state.selectedGroupId);
    if (group && group.type !== newType) {
      pushHistory();
      group.type = newType;
      finalizeMutation(`已将 Group #${group.group_id} 类型改为 ${newType}`);
      updateGroupList();
    }
  }
  updateGroupControls();
}

function createGroupFromSelection() {
  const type = dom.groupTypeInput.value;
  if (!state.selectedLaneIds.length) {
    setStatus('请先选择至少一个对象');
    return;
  }
  // group 物理上只能属于一个 kind，跨 kind 选中禁止创建
  const selectedKinds = new Set(state.selectedLaneIds.map(refKind).filter(Boolean));
  if (selectedKinds.size > 1) {
    setStatus('Group 不能跨 kind，请只选同一种 kind 的对象');
    return;
  }
  const kind = getCurrentKind();
  pushHistory();
  // selectedLaneIds 是 ref 字符串，写回 group 时剥离 kind 前缀
  const lineIds = state.selectedLaneIds
    .map((ref) => refId(ref))
    .filter((id) => id != null)
    .sort((a, b) => a - b);
  const group = {
    group_id: getNextGroupId(),
    type,
    line_ids: lineIds,
  };
  getGroups(kind).push(group);
  state.selectedGroupId = group.group_id;
  finalizeMutation(`已创建 ${type} Group #${group.group_id}`);
}

function deleteSelectedGroup() {
  if (state.selectedGroupId == null) {
    return;
  }
  const group = getGroups().find((item) => item.group_id === state.selectedGroupId);
  if (!group) {
    state.selectedGroupId = null;
    return;
  }
  pushHistory();
  state.clipPayload[getKindConfig().groupsKey] = getGroups().filter((item) => item.group_id !== group.group_id);
  state.selectedGroupId = null;
  finalizeMutation(`已删除 ${group.type} Group #${group.group_id}`);
}

function replaceLaneIdInGroups(previousId, nextId) {
  for (const group of getGroups()) {
    group.line_ids = group.line_ids.map((lineId) => lineId === previousId ? nextId : lineId);
  }
  normalizeGroupState();
}

function removeLaneIdsFromGroups(laneIds) {
  removeLaneIdsFromGroupsByKind(laneIds, getCurrentKind());
}

function getRotateAnchor() {
  const activeLane = getActiveLane();
  if (activeLane && state.selectedPointIndex != null && activeLane.points_image?.[state.selectedPointIndex]) {
    return activeLane.points_image[state.selectedPointIndex];
  }
  return getSelectionCentroid();
}

function getRotateAnchorMeta() {
  const activeLane = getActiveLane();
  if (activeLane && state.selectedPointIndex != null && activeLane.points_image?.[state.selectedPointIndex]) {
    return {
      point: activeLane.points_image[state.selectedPointIndex],
      source: 'selected-point',
    };
  }
  const centroid = getSelectionCentroid();
  if (!centroid) {
    return null;
  }
  return {
    point: centroid,
    source: 'centroid',
  };
}

function getSelectedLanes() {
  return state.selectedLaneIds
    .map((ref) => {
      const r = decodeRef(ref);
      return r ? getLaneById(r.id, r.kind) : null;
    })
    .filter(Boolean);
}

function getActiveLane() {
  const r = decodeRef(state.activeLaneId);
  return r ? getLaneById(r.id, r.kind) : null;
}

function normalizeSelection(refs) {
  const validRefs = new Set();
  for (const kind of ['lane', 'curb']) {
    for (const lane of getSortedLanes(kind)) {
      validRefs.add(encodeRef(kind, lane.instance_id));
    }
  }
  return [...new Set(refs.filter((ref) => validRefs.has(ref)))];
}

function setSelection(refs, activeRef = null, pointIndex = null) {
  const normalized = normalizeSelection(refs);
  state.selectedLaneIds = normalized;
  state.activeLaneId = normalized.includes(activeRef) ? activeRef : (normalized[normalized.length - 1] ?? null);
  state.selectedPointIndex = state.activeLaneId == null ? null : pointIndex;
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  updateGroupList();
  updateGroupControls();
  render();
  scheduleProjectionRefresh();
}

function updateSelectionModeHint() {
  if (state.boxSelecting) {
    dom.selectionModeHint.textContent = state.junctionConnectMode
      ? '路口连接框选中...'
      : (state.boxSelectAdditive ? '追加框选中...' : '框选中...');
    return;
  }
  if (state.junctionConnectMode) {
    dom.selectionModeHint.textContent = '路口连接模式：空白处拖拽框选端点';
    return;
  }
  dom.selectionModeHint.textContent = '空白区拖拽框选，中键拖拽平移';
}

function selectSingleLane(kind, laneId, pointIndex = null) {
  const ref = laneId == null ? null : encodeRef(kind, laneId);
  setSelection(ref == null ? [] : [ref], ref, pointIndex);
}

function toggleLaneSelection(kind, laneId) {
  const ref = encodeRef(kind, laneId);
  const selected = new Set(state.selectedLaneIds);
  if (selected.has(ref)) {
    selected.delete(ref);
  } else {
    selected.add(ref);
  }
  const next = [...selected];
  setSelection(next, next.includes(ref) ? ref : (next[next.length - 1] ?? null), null);
}

function syncSelectionAfterPayloadChange() {
  const existingRefs = new Set();
  for (const kind of ['lane', 'curb']) {
    for (const lane of getSortedLanes(kind)) {
      existingRefs.add(encodeRef(kind, lane.instance_id));
    }
  }
  state.selectedLaneIds = state.selectedLaneIds.filter((ref) => existingRefs.has(ref));
  if (!existingRefs.has(state.activeLaneId)) {
    state.activeLaneId = state.selectedLaneIds[state.selectedLaneIds.length - 1] ?? null;
  }
  if (!state.activeLaneId) {
    state.selectedPointIndex = null;
  }
}

function valuesAreSame(lanes, key) {
  if (!lanes.length) {
    return true;
  }
  return lanes.every((lane) => lane[key] === lanes[0][key]);
}

function updateLaneList() {
  const kind = getCurrentKind();
  const lanes = getSortedLanes();
  dom.laneList.innerHTML = '';
  for (const lane of lanes) {
    const option = document.createElement('option');
    // option value 用 ref 编码，避免跨 kind 选中时 id 冲突
    const ref = encodeRef(kind, lane.instance_id);
    option.value = ref;
    const count = Array.isArray(lane.points_image) ? lane.points_image.length : 0;
    const marker = ref === state.activeLaneId ? '●' : '○';
    const flags = [
      isLaneHidden(kind, lane.instance_id) ? '[H]' : '',
      isLaneLocked(kind, lane.instance_id) ? '[L]' : '',
    ].filter(Boolean).join(' ');
    option.textContent = `${marker} ${flags} #${lane.instance_id}  ${getAttrLabel(kind, 'class', lane.class)}/${getAttrLabel(kind, 'subclass', lane.subclass)}/${lane.color || 'other'}/${lane.orientation || 'forward'}  pts=${count}`.trim();
    option.selected = state.selectedLaneIds.includes(ref);
    dom.laneList.appendChild(option);
  }
  // 统计当前 kind 的选中数（与列表展示一致）
  const currentKindSelected = state.selectedLaneIds.filter((r) => refKind(r) === kind).length;
  dom.selectionBadge.textContent = `${kind} 已选 ${currentKindSelected} 条`;
}

function updateSelectionPanel() {
  const kind = getCurrentKind();
  const lanes = getSelectedLanes();
  if (!lanes.length) {
    dom.selectionSummary.textContent = `未选中 ${kind}`;
    dom.activeLaneSummary.textContent = '活动对象: -';
    return;
  }
  const pointCount = lanes.reduce((total, lane) => total + (lane.points_image?.length || 0), 0);
  // 多 kind 选中时显示混合提示
  const selectedKinds = new Set(state.selectedLaneIds.map(refKind).filter(Boolean));
  const kindLabel = selectedKinds.size > 1 ? `混合(${[...selectedKinds].join('/')})` : kind;
  dom.selectionSummary.textContent = `已选 ${lanes.length} 条 ${kindLabel} / ${pointCount} 个点`;
  const activeRef = decodeRef(state.activeLaneId);
  dom.activeLaneSummary.textContent = !activeRef
    ? '活动对象: -'
    : `活动对象: ${activeRef.kind} #${activeRef.id}${state.selectedPointIndex == null ? '' : ` / 点 ${state.selectedPointIndex}`}`;
}

function updateAttrInputs() {
  const kind = getCurrentKind();
  const lanes = getSelectedLanes();
  const activeLane = getActiveLane();
  // 跨 kind 选中时属性 schema 不一致，禁用编辑避免写入错误字段
  const selectedKinds = new Set(state.selectedLaneIds.map(refKind).filter(Boolean));
  const crossKind = selectedKinds.size > 1;
  const disabled = lanes.length === 0 || crossKind;
  dom.instanceIdInput.disabled = !activeLane || lanes.length !== 1 || crossKind;
  dom.laneClassInput.disabled = disabled;
  dom.laneSubclassInput.disabled = disabled;
  dom.laneColorInput.disabled = disabled;
  dom.laneOrientationInput.disabled = disabled;
  if (dom.annotationKindInput) {
    dom.annotationKindInput.value = kind;
  }
  populateClassSubclassOptions(kind);
  const classSchema = getAttrSchema(kind, 'class');
  const subclassSchema = getAttrSchema(kind, 'subclass');

  if (!lanes.length) {
    dom.instanceIdInput.value = '';
    dom.instanceIdInput.placeholder = '';
    dom.laneClassInput.value = classSchema.default;
    dom.laneSubclassInput.value = subclassSchema.default;
    dom.laneColorInput.value = 'other';
    dom.laneOrientationInput.value = 'forward';
    return;
  }

  if (crossKind) {
    dom.instanceIdInput.value = '';
    dom.instanceIdInput.placeholder = '跨 kind 禁用';
    dom.laneClassInput.value = '';
    dom.laneSubclassInput.value = '';
    dom.laneColorInput.value = '';
    dom.laneOrientationInput.value = '';
    return;
  }

  dom.instanceIdInput.value = lanes.length === 1 ? String(activeLane.instance_id) : '';
  dom.instanceIdInput.placeholder = lanes.length === 1 ? '' : '多选禁用';
  dom.laneClassInput.value = valuesAreSame(lanes, 'class') ? (lanes[0].class || classSchema.default) : '';
  dom.laneSubclassInput.value = valuesAreSame(lanes, 'subclass') ? (lanes[0].subclass || subclassSchema.default) : '';
  dom.laneColorInput.value = valuesAreSame(lanes, 'color') ? String(lanes[0].color || 'other') : '';
  dom.laneOrientationInput.value = valuesAreSame(lanes, 'orientation') ? String(lanes[0].orientation || 'forward') : '';
}

function applyLaneTypeToSelection(typeValue) {
  const lanes = getSelectedLanes();
  if (!lanes.length) {
    setStatus('请先选中要修改 type 的 lane');
    return false;
  }
  if (!ensureLanesEditable(lanes, '修改 type')) {
    return false;
  }
  const value = Number(typeValue);
  if (!Number.isFinite(value)) {
    setStatus('type 必须是数字');
    return false;
  }
  pushHistory();
  for (const lane of lanes) {
    lane.type = value;
  }
  updateAttrInputs();
  updateLaneList();
  finalizeMutation(`已设置 ${lanes.length} 条 lane 的 type=${value}`);
  return true;
}

function focusLaneTypeInputForEdit() {
  const lanes = getSelectedLanes();
  if (!lanes.length) {
    setStatus('请先选中 lane 后再修改 type');
    return;
  }
  if (!dom.laneTypeInput) {
    return;
  }
  dom.laneTypeInput.focus();
  dom.laneTypeInput.select();
  setStatus('在 Type 输入框中输入数字后按 Enter 确认');
}

function updatePointerLabel() {
  if (!state.pointerImage) {
    dom.pointerLabel.textContent = '像素: -, -';
    return;
  }
  dom.pointerLabel.textContent = `像素: ${state.pointerImage[0].toFixed(1)}, ${state.pointerImage[1].toFixed(1)}`;
}

function getNextInstanceId() {
  return getNextInstanceIdForKind(getCurrentKind());
}

function hashColor(seed) {
  const value = Math.abs(Number(seed) || 0);
  const hue = value * 47 % 360;
  return `hsl(${hue}deg 72% 50%)`;
}

function fitView() {
  if (!state.currentImage) {
    return;
  }
  const viewportWidth = dom.canvas.clientWidth;
  const viewportHeight = dom.canvas.clientHeight;
  if (!viewportWidth || !viewportHeight) {
    // 画布隐藏（可视化模式）期间加载了新数据，fit 被跳过，
    // 记录待适配标记，切回标注模式时补偿执行
    state.pendingFitView = true;
    return;
  }
  const scale = Math.min(viewportWidth / state.currentImage.width, viewportHeight / state.currentImage.height);
  state.view.scale = Math.max(scale, 0.05);
  state.view.offsetX = (viewportWidth - state.currentImage.width * state.view.scale) / 2;
  state.view.offsetY = (viewportHeight - state.currentImage.height * state.view.scale) / 2;
  render();
}

function imageToScreen(point) {
  return [
    point[0] * state.view.scale + state.view.offsetX,
    point[1] * state.view.scale + state.view.offsetY,
  ];
}

function screenToImage(clientX, clientY) {
  const rect = dom.canvas.getBoundingClientRect();
  return [
    (clientX - rect.left - state.view.offsetX) / state.view.scale,
    (clientY - rect.top - state.view.offsetY) / state.view.scale,
  ];
}

// ============================================================
// 坐标系工具：image 像素 ↔ aligned_map 米
// 公式见 AGENTS.md §6.3
// 像素 y 向下；aligned_map v 向上；meters_per_pixel 是统一缩放
// ============================================================
function imageToAlignedMap(imagePoint, ctaMap) {
  const localU = ctaMap.u_min + imagePoint[0] * ctaMap.meters_per_pixel;
  const localV = ctaMap.v_max - imagePoint[1] * ctaMap.meters_per_pixel;
  const [a, b] = ctaMap.rotation[0];
  const [c, d] = ctaMap.rotation[1];
  return [
    a * localU + b * localV + ctaMap.origin_xy[0],
    c * localU + d * localV + ctaMap.origin_xy[1],
  ];
}

function alignedMapToImage(amPoint, ctaMap) {
  const [a, b] = ctaMap.rotation[0];
  const [c, d] = ctaMap.rotation[1];
  const det = a * d - b * c;
  if (det === 0) {
    // 防御：旋转矩阵奇异时退回到轴对齐换算
    const localU = (amPoint[0] - ctaMap.origin_xy[0]) / (a || 1);
    const localV = (amPoint[1] - ctaMap.origin_xy[1]) / (d || 1);
    return [
      (localU - ctaMap.u_min) / ctaMap.meters_per_pixel,
      (ctaMap.v_max - localV) / ctaMap.meters_per_pixel,
    ];
  }
  const invDet = 1 / det;
  const invA = d * invDet;
  const invB = -b * invDet;
  const invC = -c * invDet;
  const invD = a * invDet;
  const dx = amPoint[0] - ctaMap.origin_xy[0];
  const dy = amPoint[1] - ctaMap.origin_xy[1];
  const localU = invA * dx + invB * dy;
  const localV = invC * dx + invD * dy;
  return [
    (localU - ctaMap.u_min) / ctaMap.meters_per_pixel,
    (ctaMap.v_max - localV) / ctaMap.meters_per_pixel,
  ];
}

// ============================================================
// 绘制完成后的自动加点（densify）
//
// 规则（参见产品需求）：
// 1. 取 settings.densifyStepMeters（默认 10m）和 densifyMinTailMeters（默认 6m）
// 2. 阈值 threshold = step + minTail（默认 16m）
// 3. 对每段 [A, B]：
//    - 把 A, B 换算到 aligned_map，算出欧氏距离 D（米）
//    - 预检：如果 D < threshold，**整段不加点**，保留 [A, B]
//    - 否则沿 AB 方向每 step 米插一个点；
//      当 D - (k-1)*step < threshold 时停止（k 从 1 开始）
//      含义：插入第 k 个点之前，前一段已用 k-1 个 step，
//      剩余距离如果不够形成"step + minTail"段，就不再继续插
// ============================================================
function densifySegment(A, B, step, minTail, ctaMap) {
  const threshold = step + minTail;
  const A_am = imageToAlignedMap(A, ctaMap);
  const B_am = imageToAlignedMap(B, ctaMap);
  const dx = B_am[0] - A_am[0];
  const dy = B_am[1] - A_am[1];
  const D = Math.hypot(dx, dy);
  if (D < threshold) {
    return [A, B];
  }
  const ux = dx / D;
  const uy = dy / D;
  const result = [A];
  // 循环条件：插入第 k 个点之前，剩余距离 D - (k-1)*step >= threshold
  // 等价写法：先做第一次插入（必成功，因为已经预检过），然后检查下一次
  for (let k = 1; D - (k - 1) * step >= threshold; k += 1) {
    const newAm = [A_am[0] + k * step * ux, A_am[1] + k * step * uy];
    result.push(alignedMapToImage(newAm, ctaMap));
  }
  result.push(B);
  return result;
}

function densifyPoints(points, step, minTail, ctaMap) {
  if (!Array.isArray(points) || points.length < 2) {
    return points;
  }
  const result = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const seg = densifySegment(points[i], points[i + 1], step, minTail, ctaMap);
    if (i === 0) {
      result.push(...seg);
    } else {
      // 跳过 A，因为它是上一段的终点 B
      result.push(...seg.slice(1));
    }
  }
  return result;
}

// 业务入口：把 active lane 按 step/minTail 加点，并提交一个 mutation
// 仅作用于新绘制的 lane（当前 active 是最近 createLane 出来的那个）
function densifyActiveLaneOnFinish() {
  const lane = getActiveLane();
  if (!lane || !Array.isArray(lane.points_image) || lane.points_image.length < 2) {
    return false;
  }
  const ctaMap = state.clipPayload && state.clipPayload.clip_to_aligned_map;
  if (!ctaMap || !Number.isFinite(ctaMap.meters_per_pixel)) {
    return false;
  }
  const step = Number(state.settings.densifyStepMeters) || 10;
  const minTail = Number(state.settings.densifyMinTailMeters) || 6;
  const before = lane.points_image;
  const after = densifyPoints(before, step, minTail, ctaMap);
  if (after.length === before.length) {
    // 没有新增点：不污染 history，状态栏静默
    return false;
  }
  pushHistory();
  lane.points_image = after;
  state.selectedPointIndex = null;
  finalizeMutation(
    `已为 ${getCurrentKind()} #${lane.instance_id} 按 ${step}m 间距加点（${before.length} → ${after.length} 点）`,
  );
  return true;
}

function getSelectionCentroid() {
  const points = getSelectedLanes().flatMap((lane) => lane.points_image || []);
  if (!points.length) {
    return null;
  }
  const total = points.reduce((accumulator, point) => {
    accumulator[0] += point[0];
    accumulator[1] += point[1];
    return accumulator;
  }, [0, 0]);
  return [total[0] / points.length, total[1] / points.length];
}

function drawSelectionCentroid() {
  const centroid = getSelectionCentroid();
  if (!centroid || state.selectedLaneIds.length < 2) {
    return;
  }
  const [sx, sy] = imageToScreen(centroid);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx - 8, sy);
  ctx.lineTo(sx + 8, sy);
  ctx.moveTo(sx, sy - 8);
  ctx.lineTo(sx, sy + 8);
  ctx.stroke();
  ctx.restore();
}

function drawRotateAnchor() {
  const anchor = getRotateAnchorMeta();
  if (!anchor || !anchor.point || !state.selectedLaneIds.length) {
    return;
  }
  const [sx, sy] = imageToScreen(anchor.point);
  ctx.save();
  ctx.setLineDash(anchor.source === 'centroid' ? [6, 6] : []);
  ctx.strokeStyle = anchor.source === 'selected-point' ? 'rgba(255, 184, 109, 0.98)' : 'rgba(121, 235, 255, 0.94)';
  ctx.fillStyle = anchor.source === 'selected-point' ? 'rgba(255, 184, 109, 0.16)' : 'rgba(121, 235, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, anchor.source === 'selected-point' ? 12 : 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#fff7ef';
  ctx.fill();
  ctx.fillStyle = 'rgba(7, 17, 26, 0.82)';
  ctx.font = '11px IBM Plex Mono, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(anchor.source === 'selected-point' ? 'ROTATE ANCHOR' : 'SELECTION CENTER', sx + 16, sy - 12);
  ctx.restore();
}

function getBoxSelectionRect() {
  if (!state.boxSelectStart || !state.boxSelectCurrent) {
    return null;
  }
  const start = state.boxSelectStart.image;
  const current = state.boxSelectCurrent.image;
  return {
    left: Math.min(start[0], current[0]),
    right: Math.max(start[0], current[0]),
    top: Math.min(start[1], current[1]),
    bottom: Math.max(start[1], current[1]),
  };
}

function drawBoxSelection() {
  if (!state.boxSelecting || !state.boxSelectStart || !state.boxSelectCurrent) {
    return;
  }
  const start = state.boxSelectStart.screen;
  const current = state.boxSelectCurrent.screen;
  const x = Math.min(start[0], current[0]);
  const y = Math.min(start[1], current[1]);
  const width = Math.abs(start[0] - current[0]);
  const height = Math.abs(start[1] - current[1]);
  ctx.save();
  ctx.fillStyle = state.junctionConnectMode ? 'rgba(170, 120, 255, 0.16)' : 'rgba(53, 212, 190, 0.14)';
  ctx.strokeStyle = state.junctionConnectMode ? 'rgba(208, 148, 255, 0.94)' : 'rgba(122, 255, 231, 0.94)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 6]);
  ctx.fillRect(x, y, width, height);
  ctx.strokeRect(x, y, width, height);
  ctx.restore();
}

function laneIntersectsRect(lane, rect) {
  const points = lane.points_image || [];
  for (let i = 0; i < points.length - 1; i += 1) {
    if (segmentIntersectsRect(points[i], points[i + 1], rect)) {
      return true;
    }
  }
  return false;
}

// 判断线段 [p1, p2] 是否与矩形 rect 相交
// 包含端点在矩形内、线段穿过矩形边两种情况
function segmentIntersectsRect(p1, p2, rect) {
  if (pointInRect(p1, rect) || pointInRect(p2, rect)) {
    return true;
  }
  const tl = [rect.left,  rect.top];
  const tr = [rect.right, rect.top];
  const br = [rect.right, rect.bottom];
  const bl = [rect.left,  rect.bottom];
  return (
    segmentsIntersect(p1, p2, tl, tr) ||
    segmentsIntersect(p1, p2, tr, br) ||
    segmentsIntersect(p1, p2, br, bl) ||
    segmentsIntersect(p1, p2, bl, tl)
  );
}

// 线段 [a1,a2] 与 [b1,b2] 是否相交（叉积法，不处理共线相切）
function segmentsIntersect(a1, a2, b1, b2) {
  const d1 = cross(b2, b1, a1);
  const d2 = cross(b2, b1, a2);
  const d3 = cross(a2, a1, b1);
  const d4 = cross(a2, a1, b2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
         ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

// 叉积：(b2-b1) × (p-b1)
function cross(b2, b1, p) {
  return (b2[0] - b1[0]) * (p[1] - b1[1]) - (b2[1] - b1[1]) * (p[0] - b1[0]);
}

function pointInRect(point, rect) {
  return point[0] >= rect.left && point[0] <= rect.right && point[1] >= rect.top && point[1] <= rect.bottom;
}

function drawJunctionPoint() {
  if (!state.junctionPoint) {
    return;
  }
  const [sx, sy] = imageToScreen(state.junctionPoint);
  ctx.save();
  ctx.fillStyle = 'rgba(208, 148, 255, 0.92)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(208, 148, 255, 0.55)';
  ctx.beginPath();
  ctx.arc(sx, sy, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function connectJunctionByRect(rect) {
  const kind = getCurrentKind();
  const lanes = getRenderableLanes();
  if (!lanes.length) {
    setStatus('没有可用 lane');
    return;
  }

  const centerX = (rect.left + rect.right) * 0.5;
  const centerY = (rect.top + rect.bottom) * 0.5;
  // 连接阈值随缩放调整，尽量保持“屏幕距离感”一致
  const threshold = 10 / state.view.scale;
  const expanded = {
    left: rect.left - threshold,
    right: rect.right + threshold,
    top: rect.top - threshold,
    bottom: rect.bottom + threshold,
  };

  const candidates = [];
  for (const lane of lanes) {
    const points = lane.points_image || [];
    if (points.length < 2) {
      continue;
    }
    const head = points[0];
    const tail = points[points.length - 1];
    const headIn = pointInRect(head, expanded);
    const tailIn = pointInRect(tail, expanded);
    const dHead = Math.hypot(head[0] - centerX, head[1] - centerY);
    const dTail = Math.hypot(tail[0] - centerX, tail[1] - centerY);
    const nearEndpoint = Math.min(dHead, dTail) <= threshold * 1.5;
    if (!headIn && !tailIn && !nearEndpoint) {
      continue;
    }

    let endpointIndex = null;
    if (headIn && !tailIn) {
      endpointIndex = 0;
    } else if (!headIn && tailIn) {
      endpointIndex = points.length - 1;
    } else {
      // 两端都落入或都不落入（但线经过了框），选择离中心更近的端点
      endpointIndex = dHead <= dTail ? 0 : (points.length - 1);
    }

    candidates.push({
      kind,
      laneId: lane.instance_id,
      ref: encodeRef(kind, lane.instance_id),
      index: endpointIndex,
      point: points[endpointIndex],
    });
  }

  // 去重：同一条 lane 只保留一次端点（按 ref 去重，跨 kind 也安全）
  const unique = [];
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c.ref)) {
      continue;
    }
    seen.add(c.ref);
    unique.push(c);
  }

  if (unique.length < 2) {
    setStatus('路口连接需要至少两条 lane 参与，请扩大框选范围');
    return;
  }

  const editableLanes = unique.map((c) => getLaneById(c.laneId, c.kind)).filter(Boolean);
  if (!ensureLanesEditable(editableLanes, '连接路口点')) {
    return;
  }

  const commonX = unique.reduce((acc, c) => acc + c.point[0], 0) / unique.length;
  const commonY = unique.reduce((acc, c) => acc + c.point[1], 0) / unique.length;
  const commonPoint = [Number(commonX.toFixed(2)), Number(commonY.toFixed(2))];

  pushHistory();
  for (const c of unique) {
    const lane = getLaneById(c.laneId, c.kind);
    if (!lane || !lane.points_image?.length) {
      continue;
    }
    lane.points_image[c.index] = [commonPoint[0], commonPoint[1]];
  }
  state.junctionPoint = commonPoint;
  finalizeMutation(`已连接路口点（${unique.length} 条 lane）`);
}

function applyBoxSelection() {
  const rect = getBoxSelectionRect();
  if (!rect) {
    return;
  }
  const screenStart = state.boxSelectStart.screen;
  const screenCurrent = state.boxSelectCurrent.screen;
  const width = Math.abs(screenStart[0] - screenCurrent[0]);
  const height = Math.abs(screenStart[1] - screenCurrent[1]);
  if (width < 6 && height < 6) {
    if (!state.boxSelectAdditive && !state.junctionConnectMode) {
      setSelection([], null, null);
    }
    if (state.junctionConnectMode) {
      setJunctionConnectMode(false, { silent: true });
      updateSelectionModeHint();
    }
    return;
  }
  if (state.junctionConnectMode) {
    connectJunctionByRect(rect);
    setJunctionConnectMode(false, { silent: true });
    updateSelectionModeHint();
    return;
  }
  // 跨 kind 收集命中 ref，使框选可同时选中 lane + curb
  const hitRefs = [];
  for (const kind of ['lane', 'curb']) {
    for (const lane of getSortedLanes(kind)) {
      if (laneIntersectsRect(lane, rect)) {
        hitRefs.push(encodeRef(kind, lane.instance_id));
      }
    }
  }
  const mergedRefs = state.boxSelectAdditive
    ? [...new Set([...state.boxSelectBaseIds, ...hitRefs])]
    : hitRefs;
  setSelection(mergedRefs, mergedRefs[mergedRefs.length - 1] ?? null, null);
}

function drawLane(lane, kind = getCurrentKind()) {
  const points = lane.points_image || [];
  if (!points.length) {
    return;
  }

  // 跨 kind 高亮：去掉 isCurrentKind 限制，按 ref 判断
  const ref = encodeRef(kind, lane.instance_id);
  const isSelected = state.selectedLaneIds.includes(ref);
  const isActive = ref === state.activeLaneId;
  const isLocked = isLaneLocked(kind, lane.instance_id);
  const defaultColor = kind === 'curb' ? '#7db0ff' : hashColor(lane.instance_id);
  const strokeColor = isLocked ? '#79a7ff' : (isActive ? '#ff8a3c' : (isSelected ? '#0d6c72' : defaultColor));

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  points.forEach((point, index) => {
    const [sx, sy] = imageToScreen(point);
    if (index === 0) {
      ctx.moveTo(sx, sy);
    } else {
      ctx.lineTo(sx, sy);
    }
  });

  if (isSelected) {
    ctx.strokeStyle = 'rgba(255,255,255,0.84)';
    ctx.lineWidth = isActive ? 8 : 6;
    ctx.stroke();
  }

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = isActive ? 4 : (isSelected ? 3 : 2);
  ctx.stroke();

  if (isSelected) {
    points.forEach((point, index) => {
      const [sx, sy] = imageToScreen(point);
      const isSelectedPoint = isActive && index === state.selectedPointIndex;
      ctx.beginPath();
      ctx.arc(sx, sy, isSelectedPoint ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = isSelectedPoint ? '#fff7ef' : strokeColor;
      ctx.fill();
      if (isSelectedPoint) {
        ctx.strokeStyle = '#ff8a3c';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
  }

  const textAlpha = isActive ? 1 : (isSelected ? 0.98 : 0.84);
  {
    const midIndex = Math.floor(points.length / 2);
    const mid = points[midIndex];
    const [tx, ty] = imageToScreen(mid);
    const label = `${kind} | ${getAttrLabel(kind, 'class', lane.class) || '?'} / ${getAttrLabel(kind, 'subclass', lane.subclass) || '?'} / ${lane.color || '?'} / ${lane.orientation || '?'}`;

    ctx.save();
    const fontSize = 13;
    ctx.font = `600 ${fontSize}px IBM Plex Mono, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const metrics = ctx.measureText(label);
    const padX = 8;
    const padY = 5;

    const x = tx - metrics.width / 2 - padX;
    const y = ty - fontSize / 2 - padY;
    const w = metrics.width + padX * 2;
    const h = fontSize + padY * 2;

    const baseFill = kind === 'curb' ? 'rgba(9, 25, 50, 0.84)' : 'rgba(20, 18, 8, 0.82)';
    const baseStroke = kind === 'curb' ? 'rgba(124, 196, 255, 0.88)' : 'rgba(255, 214, 138, 0.88)';
    ctx.fillStyle = baseFill;
    ctx.strokeStyle = isActive ? 'rgba(255,255,255,0.95)' : baseStroke;
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = `rgba(236, 246, 251, ${textAlpha})`;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 2;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
    ctx.lineWidth = 2;
    ctx.strokeText(label, tx, ty);
    ctx.fillText(label, tx, ty);
    ctx.restore();
  }
  ctx.restore();
}

function renderEmptyState(message) {
  const width = dom.canvas.clientWidth;
  const height = dom.canvas.clientHeight;
  ctx.save();
  ctx.fillStyle = 'rgba(28, 35, 30, 0.45)';
  ctx.font = '16px Avenir Next, Noto Sans SC, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(message, width / 2, height / 2);
  ctx.restore();
}

function renderLoadingOverlay(message) {
  const width = dom.canvas.clientWidth;
  const height = dom.canvas.clientHeight;
  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 18, 0.58)';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(236, 246, 251, 0.96)';
  ctx.font = '16px Avenir Next, Noto Sans SC, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(message, width / 2, height / 2);
  ctx.restore();
}

function render() {
  const width = dom.canvas.clientWidth;
  const height = dom.canvas.clientHeight;
  ctx.clearRect(0, 0, width, height);

  if (state.currentImage) {
    ctx.save();
    ctx.globalAlpha = state.layerOpacity;
    ctx.drawImage(
      state.currentImage,
      state.view.offsetX,
      state.view.offsetY,
      state.currentImage.width * state.view.scale,
      state.currentImage.height * state.view.scale,
    );
    ctx.restore();
  } else {
    renderEmptyState('输入数据路径并加载后，中央画布会显示当前 clip 的底图与车道线。');
  }

  for (const kind of ['lane', 'curb']) {
    for (const lane of getRenderableLanesByKind(kind)) {
      drawLane(lane, kind);
    }
  }
  drawSelectionCentroid();
  drawRotateAnchor();
  drawBoxSelection();
  drawJunctionPoint();
  if (state.isClipLoading) {
    renderLoadingOverlay(state.loadingMessage || '正在加载当前数据...');
  }
  renderMiniMap();
}

async function fetchJson(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(url, { ...options, headers });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = { error: `request failed: ${response.status}` };
  }
  if (!response.ok) {
    const error = new Error(payload.error || `request failed: ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

// 送标：按当前底图图层生成 upload_config.json（方案A：仅 _full 全景图层映射单文件，其余一律 clip）
function uploadDataTypeForLayer(layer = state.currentLayer) {
  if (layer === 'ins_data_bev_full') return 'ins_data';
  if (layer === 'localization_bev_full') return 'localization';
  return 'clip';
}

async function submitUploadConfig() {
  const dataType = uploadDataTypeForLayer();
  const parentRoot = (state.manifest && state.manifest.parent_dataset_root) || state.selectedDatasetRoot || '';
  const parentName = parentRoot.split('/').filter(Boolean).pop() || '';
  const typeLabel = dataType === 'clip' ? '整个 clips_200x100' : `仅 ${dataType}_bev/${parentName}.json`;
  try {
    const payload = await fetchJson('/api/upload-config', {
      method: 'POST',
      body: JSON.stringify({ data_type: dataType }),
    });
    setStatus(`已生成送标配置（${dataType} · ${typeLabel}）→ ${payload.path}`);
  } catch (error) {
    setStatus(`送标失败: ${error.message}`);
  }
}

function clearClipState() {
  state.clipId = null;
  state.clipPayload = null;
  state.currentImage = null;
  if (state.projectionRefreshTimer) {
    clearTimeout(state.projectionRefreshTimer);
    state.projectionRefreshTimer = null;
  }
  if (state.projectionPreviewUrl) {
    URL.revokeObjectURL(state.projectionPreviewUrl);
    state.projectionPreviewUrl = null;
  }
  if (dom.projectionPreview) {
    dom.projectionPreview.removeAttribute('src');
  }
  if (dom.projectionModalImage) {
    dom.projectionModalImage.removeAttribute('src');
  }
  if (dom.projectionStatus) {
    dom.projectionStatus.textContent = '将当前 clip 的 lane 像素点反算后，以 z=0 投影到首帧 front_wide_camera。';
  }
  state.hiddenLaneIds = [];
  state.lockedLaneIds = [];
  state.selectedLaneIds = [];
  state.selectedGroupId = null;
  state.activeLaneId = null;
  state.selectedPointIndex = null;
  state.savedSnapshot = null;
  state.boxSelecting = false;
  state.junctionConnectMode = false;
  state.boxSelectStart = null;
  state.boxSelectCurrent = null;
  state.boxSelectAdditive = false;
  state.boxSelectBaseIds = [];
  state.junctionPoint = null;
  state.history = [];
  state.future = [];
  state.preloadTrackedKeys = [];
  if (dom.connectJunctionBtn) {
    dom.connectJunctionBtn.classList.remove('is-active');
    dom.connectJunctionBtn.setAttribute('aria-pressed', 'false');
  }
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  markDirty(false);
  updateHistoryUI();
  updateSelectionModeHint();
  updateVisibilityUI();
  updateSaveMeta();
  updatePreloadUI();
  render();
}

function beginDatasetVisualTransition(message) {
  state.isClipLoading = true;
  state.loadingMessage = message;
  setStatus(message);
  resetProjectionPreview('正在切换到新的子路径 / clip，相机投影稍后更新...');
  state.clipPayload = null;
  state.currentImage = null;
  state.savedSnapshot = null;
  state.hiddenLaneIds = [];
  state.lockedLaneIds = [];
  state.selectedLaneIds = [];
  state.activeLaneId = null;
  state.selectedPointIndex = null;
  state.history = [];
  state.future = [];
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  updateVisibilityUI();
  updateHistoryUI();
  markDirty(false);
  render();
}

function endDatasetVisualTransition() {
  state.isClipLoading = false;
  state.loadingMessage = '';
  render();
}

function handleDatasetLoadError(message) {
  endDatasetVisualTransition();
  setStatus(message);
  recordAudit(message, 'warn');
}

async function applyManifestAndLoadClip(manifest, preferredClipId = null) {
  stopPresencePolling();
  state.manifest = manifest;
  state.datasetRoot = manifest.dataset_root || manifest.root || '';
  state.clipCache = {};
  state.imageCache = {};
  setPreloadTrackedKeys([]);
  updateManifestUI();
  if (!manifest.clips.length) {
    clearClipState();
    setStatus('当前数据集没有 clips');
    ViewerApp.onDatasetChanged();
    return;
  }
  const clipId = manifest.clips.some((clip) => clip.clip_id === preferredClipId)
    ? preferredClipId
    : manifest.clips[0].clip_id;
  await loadClip(clipId);
  startPresencePolling();
  // 数据集变化时同步刷新可视化回放（模块内部自行判断是否处于 viewer 模式）
  ViewerApp.onDatasetChanged();
}

function manifestLayers() {
  const layers = state.manifest && Array.isArray(state.manifest.layers) && state.manifest.layers.length
    ? state.manifest.layers
    : ['ins_data_bev', 'localization_bev', 'rgb_bev', 'mapillary_bev'];
  return layers;
}

function layerDisplayName(layer) {
  // 图层展示名去掉 _bev 后缀（ins_data_bev -> ins_data）
  return String(layer).replace(/_bev$/, '');
}

function isFullmapDataset() {
  return state.datasetType === 'fullmap';
}

function manifestFullmapLayers() {
  const layers = (state.manifest && state.manifest.fullmap_layers) || [];
  return Array.isArray(layers) ? layers : [];
}

function rememberLayerForDataset(layer) {
  const datasetRoot = getCurrentDatasetRoot();
  if (datasetRoot) {
    state.layerByDataset[datasetRoot] = layer;
  }
}

function recalledLayerForDataset() {
  const datasetRoot = getCurrentDatasetRoot();
  return datasetRoot ? state.layerByDataset[datasetRoot] : null;
}

function applyDatasetTypeUI() {
  const isFullmap = isFullmapDataset();
  // 全景大图仅含一个伪 clip（clip_id=0），禁用 clip 切换控件
  dom.clipSelect.disabled = isFullmap;
  dom.prevClipBtn.disabled = isFullmap;
  dom.nextClipBtn.disabled = isFullmap;
  // 全景首帧相机投影已支持（source_frames 由后端从 full_meta 注入），面板保持可见
}

function populateLayerSelect() {
  const layers = manifestLayers();
  const fullmapLayers = manifestFullmapLayers();
  dom.layerSelect.innerHTML = '';
  const values = new Set();

  // 切割数据集自身的底图图层（如 ins_data_bev / localization_bev）。
  // 全景模式下 manifest.layers 仅含当前全景图层（后端硬编码 [self.layer]），
  // 必须改用后端下发的 clip_layers（扫父 collect 根得到的真实 clip 图层列表），
  // 否则下拉只剩 1 个裸选项（4 变 3 的根因）
  const manifestClipLayers = (state.manifest && state.manifest.clip_layers) || [];
  const clipLayers = isFullmapDataset()
    ? (Array.isArray(manifestClipLayers) && manifestClipLayers.length ? manifestClipLayers : fullmapLayers)
    : layers;
  for (const layer of clipLayers) {
    if (values.has(layer)) {
      continue;
    }
    const option = document.createElement('option');
    option.value = layer;
    option.textContent = layerDisplayName(layer);
    dom.layerSelect.appendChild(option);
    values.add(layer);
  }
  // 全景图层选项（值带 _full 后缀，选中即切换到对应全景数据集）
  for (const layer of fullmapLayers) {
    const optionValue = `${layer}_full`;
    if (values.has(optionValue)) {
      continue;
    }
    const option = document.createElement('option');
    option.value = optionValue;
    option.textContent = optionValue;
    dom.layerSelect.appendChild(option);
    values.add(optionValue);
  }
  // 图层记忆按数据集隔离（缺陷2 修复）：优先用本数据集上次选的图层，
  // 没有才回退到 manifest.default_layer；彻底不再跨数据集传播 previous。
  // 全景模式下 default_layer 是裸图层名（如 localization_bev），下拉值必须带 _full 后缀，
  // 否则 switchDataset 成功后下拉显示裸图层，覆盖用户刚选的 _full（本轮根因）
  const rawDefaultLayer = (state.manifest && state.manifest.default_layer) || clipLayers[0];
  const defaultLayer = isFullmapDataset() ? `${rawDefaultLayer}_full` : rawDefaultLayer;
  const recalled = recalledLayerForDataset();
  state.currentLayer = values.has(recalled) ? recalled : defaultLayer;
  if (values.has(state.currentLayer)) {
    dom.layerSelect.value = state.currentLayer;
    rememberLayerForDataset(state.currentLayer);
  }
}

async function switchLayerByIndex(index) {
  // 全景数据集只有 1 个图层，快捷键切层无意义；且全景下 manifest.layers 是裸图层名，
  // 直接沿用会把 currentLayer 设为裸值、图片 URL 报 unknown layer，这里直接忽略
  if (isFullmapDataset()) {
    return;
  }
  const layers = manifestLayers();
  if (!layers.length || index >= layers.length) {
    return;
  }
  if (state.currentLayer === layers[index]) {
    return;
  }
  // 缺陷1 修复：先在旧图层作用域下保存脏编辑，再切到新图层加载
  if (state.clipPayload && state.dirty && state.autosaveEnabled && !state.isSaving) {
    const previousLayer = state.currentLayer;
    await saveCurrentClip({ source: 'autosave', reason: `切换到图层 ${layers[index]}`, poseSource: poseSourceForLayer(previousLayer) });
  }
  state.currentLayer = layers[index];
  rememberLayerForDataset(state.currentLayer);
  dom.layerSelect.value = state.currentLayer;
  // 图层即切分来源：切换后需重新加载对应的 *_lanes.json 与 BEV 图
  if (state.clipId != null) {
    await loadClip(state.clipId, { keepView: true });
  } else {
    await loadImage();
    render();
  }
}

// =====================================================================
// 子数据集 combobox 控制器
// 单一职责：负责输入框过滤 / 浮层渲染 / 键盘导航 / commit / blur 回填
// 状态：纯 UI 层，不持有业务数据；通过 getDatasets() 实时读 state.availableDatasets
// =====================================================================
const datasetCombobox = (() => {
  const KEY = 'datasetSelect';
  const LIST_KEY = 'datasetSelectList';

  // 模块状态（仅 UI 状态，不持久化）
  let activeIndex = -1;        // 当前高亮的 li 索引（相对于 filteredItems）
  let filteredItems = [];      // 当前过滤后的数据集项（[{dataset_root, label}]）
  let isOpen = false;          // 浮层是否展开

  function input() { return dom[KEY]; }
  function listEl() { return dom[LIST_KEY]; }

  function getDatasets() {
    return Array.isArray(state.availableDatasets) ? state.availableDatasets : [];
  }

  function getCurrentLabel(currentRoot) {
    const root = currentRoot || state.selectedDatasetRoot;
    if (!root) return '';
    const match = getDatasets().find((d) => d.dataset_root === root);
    return match ? match.label : '';
  }

  // 子串匹配：大小写不敏感；label/dataset_root 任一命中即算匹配
  function matchesQuery(item, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    return (item.label && item.label.toLowerCase().includes(q)) ||
           (item.dataset_root && item.dataset_root.toLowerCase().includes(q));
  }

  function open() {
    isOpen = true;
    listEl().hidden = false;
    input().setAttribute('aria-expanded', 'true');
  }

  function close() {
    isOpen = false;
    activeIndex = -1;
    listEl().hidden = true;
    input().setAttribute('aria-expanded', 'false');
  }

  // 渲染浮层：根据 query 过滤；保持高亮在 activeIndex
  function render(query) {
    filteredItems = getDatasets().filter((d) => matchesQuery(d, query));
    const ul = listEl();
    ul.innerHTML = '';

    if (filteredItems.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'is-empty';
      empty.textContent = '无匹配的子数据集';
      ul.appendChild(empty);
      activeIndex = -1;
      return;
    }

    filteredItems.forEach((d, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.dataset.datasetRoot = d.dataset_root;
      li.textContent = d.label;
      li.title = d.dataset_root;
      if (i === activeIndex) li.classList.add('is-active');
      ul.appendChild(li);
    });
  }

  function setActive(index) {
    if (filteredItems.length === 0) return;
    // 循环
    const n = filteredItems.length;
    const next = ((index % n) + n) % n;
    activeIndex = next;
    const items = listEl().querySelectorAll('li:not(.is-empty)');
    items.forEach((el, i) => el.classList.toggle('is-active', i === next));
    // 滚到可视区
    const activeEl = items[next];
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  }

  // 提交：用户确认选择某条
  function commit(index) {
    if (index < 0 || index >= filteredItems.length) return;
    const target = filteredItems[index];
    if (!target) return;
    if (target.dataset_root === state.selectedDatasetRoot) {
      // 选中的就是当前项，仅关闭浮层
      close();
      input().blur();
      return;
    }
    void switchDataset(target.dataset_root, null);
    // switchDataset 完成后会触发 updateManifestUI 重建 + input 回填，这里只关闭浮层
    close();
    input().blur();
  }

  // blur 时回填：输入框恢复显示当前选中项的 label，并恢复 readonly 态
  function restoreFromState() {
    input().value = getCurrentLabel();
    input().setAttribute('readonly', '');
    close();
  }

  // 把 readonly 摘掉，让用户能打字搜索
  function makeEditable() {
    input().removeAttribute('readonly');
  }

  // 外部入口：清空并隐藏（manifest 未加载时调用）
  function reset() {
    input().value = '';
    input().setAttribute('readonly', '');
    listEl().innerHTML = '';
    close();
  }

  // 外部入口：manifest 变化后调用，刷新浮层内容并把输入框对齐到当前选中
  // currentRoot：可选，用于 fullmap 模式下用 parent_dataset_root 找匹配项；缺省用 state.selectedDatasetRoot
  function refresh(currentRoot = null) {
    // 同步选中 label，并恢复 readonly（用户从外部触发，不在交互流程中）
    input().setAttribute('readonly', '');
    render('');
    const root = currentRoot || state.selectedDatasetRoot;
    input().value = getCurrentLabel(root);
    close();
  }

  // ===== 事件绑定 =====
  function attach() {
    const el = input();
    const ul = listEl();

    el.addEventListener('focus', () => {
      // 默认 readonly：聚焦瞬间解除 readonly，user-select 解除后才能打字和选中文本
      makeEditable();
      // 聚焦时显示全量；如果输入框已被改写过（用户打了过滤词），保留 query
      const current = el.value;
      const matchLabel = getCurrentLabel();
      const query = current && current !== matchLabel ? current : '';
      if (query) render(query);
      else render('');
      open();
    });

    el.addEventListener('input', () => {
      activeIndex = -1;
      render(el.value);
      open();
    });

    el.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (filteredItems.length === 0) return;
        if (!isOpen) open();
        setActive(activeIndex < 0 ? 0 : activeIndex + 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (filteredItems.length === 0) return;
        if (!isOpen) open();
        setActive(activeIndex < 0 ? filteredItems.length - 1 : activeIndex - 1);
      } else if (event.key === 'Enter') {
        if (!isOpen || filteredItems.length === 0) return;
        event.preventDefault();
        const idx = activeIndex < 0 ? 0 : activeIndex;
        commit(idx);
      } else if (event.key === 'Escape') {
        if (isOpen) {
          event.preventDefault();
          restoreFromState();
        }
      } else if (event.key === 'Tab') {
        // Tab 走原生行为（失焦），由 blur 处理回填
        close();
      }
    });

    el.addEventListener('blur', () => {
      // 延迟到下一拍，避免点击 li 时 blur 先于 click 触发
      setTimeout(() => {
        if (document.activeElement && listEl().contains(document.activeElement)) return;
        restoreFromState();
      }, 120);
    });

    // 浮层点击：commit
    ul.addEventListener('mousedown', (event) => {
      // mousedown 早于 blur，避免失焦抢走事件
      const li = event.target.closest('li[data-dataset-root]');
      if (!li) return;
      event.preventDefault();
      const root = li.dataset.datasetRoot;
      const idx = filteredItems.findIndex((d) => d.dataset_root === root);
      if (idx >= 0) commit(idx);
    });
  }

  return { attach, refresh, reset };
})();

function updateManifestUI() {
  if (!state.manifest || !state.manifest.dataset_loaded) {
    dom.datasetSummary.textContent = '尚未加载数据集';
    datasetCombobox.reset();
    dom.datasetSubRow.hidden = true;
    dom.clipSelect.innerHTML = '';
    state.datasetType = 'clip';
    applyDatasetTypeUI();
    return;
  }

  state.datasetType = state.manifest.dataset_type === 'fullmap' ? 'fullmap' : 'clip';
  // 先确定数据集作用域，populateLayerSelect 才能按数据集取图层记忆（缺陷2 修复）
  state.browseRoot = state.manifest.browse_root || state.manifest.root || '';
  state.availableDatasets = state.manifest.available_datasets || [];
  state.selectedDatasetRoot = state.manifest.selected_dataset_root || state.manifest.dataset_root || state.manifest.root || '';
  state.datasetRoot = state.manifest.dataset_root || state.manifest.root || '';
  populateLayerSelect();
  applyDatasetTypeUI();

  const clipsRoot = state.manifest.clips_root || state.manifest.root || '';

  if (state.manifest.dataset_type === 'ego_frame') {
    dom.datasetSummary.textContent = `根路径: ${state.browseRoot || '-'}\n当前子路径: ${state.selectedDatasetRoot || '-'}\n单帧标注数据（GT_HDMAP_V4）`;
  } else if (isFullmapDataset()) {
    const fullMap = state.manifest.full_map || {};
    const canvasText = fullMap.width ? `，画布 ${fullMap.width} x ${fullMap.height}px` : '';
    dom.datasetSummary.textContent = `根路径: ${state.browseRoot || '-'}\n当前子路径: ${state.selectedDatasetRoot || '-'}\n全景图层: ${state.manifest.layer || '-'}${canvasText}，${state.manifest.meters_per_pixel}m/px`;
  } else {
    dom.datasetSummary.textContent = `根路径: ${state.browseRoot || '-'}\n当前子路径: ${state.selectedDatasetRoot || '-'}\n当前 clips 目录: ${clipsRoot || '-'}\n${state.manifest.clip_count} clips, ${state.manifest.clip_length_meters}m x ${state.manifest.clip_height_meters}m, ${state.manifest.meters_per_pixel}m/px`;
  }
  dom.datasetRootInput.value = state.browseRoot;
  state.presence = state.manifest.presence || state.presence;
  // 全景模式下 combobox 选中项对齐 parent_dataset_root（collect 根），
  // 避免 selected_dataset_root 是全景目录时无匹配项；state 不变，缓存隔离不受影响
  const selectMatchRoot = isFullmapDataset()
    ? (state.manifest && state.manifest.parent_dataset_root) || state.selectedDatasetRoot
    : state.selectedDatasetRoot;
  datasetCombobox.refresh(selectMatchRoot);
  // 子数据集行仅在扫描出多个子数据集时展示（标注与可视化两种模式共用）
  dom.datasetSubRow.hidden = state.availableDatasets.length === 0;
  updatePresenceUI();
  dom.clipSelect.innerHTML = '';
  for (const clip of state.manifest.clips) {
    const option = document.createElement('option');
    option.value = String(clip.clip_id);
    if (isFullmapDataset()) {
      // 全景数据集仅一个伪 clip
      option.textContent = '全景图（整幅）';
    } else {
      const label = clip.directory || `clip_${String(clip.clip_id).padStart(4, '0')}`;
      option.textContent = `${label}  ${clip.start_distance_meters ?? '-'}m ~ ${clip.end_distance_meters ?? '-'}m`;
    }
    dom.clipSelect.appendChild(option);
  }
}

async function loadManifest() {
  state.manifest = await fetchJson('/api/manifest');
  state.datasetRoot = state.manifest.dataset_root || state.manifest.root || '';
  updateManifestUI();
}

async function openDataset(root, preferredDatasetRoot = null, preferredClipId = null) {
  const normalizedRoot = String(root || '').trim();
  if (!normalizedRoot) {
    throw new Error('请填写数据路径');
  }
  if (!(await saveBeforeDatasetSwitch('重新扫描数据路径'))) {
    return;
  }
  const requestId = state.datasetOpenRequestId + 1;
  state.datasetOpenRequestId = requestId;
  beginDatasetVisualTransition('正在扫描数据路径 ...');
  try {
    const manifest = await fetchJson('/api/dataset/open', {
      method: 'POST',
      body: JSON.stringify({
        root: normalizedRoot,
        selected_dataset_root: preferredDatasetRoot,
      }),
    });
    if (requestId !== state.datasetOpenRequestId) {
      return;
    }
    await applyManifestAndLoadClip(manifest, preferredClipId);
  } catch (error) {
    if (requestId !== state.datasetOpenRequestId) {
      return;
    }
    handleDatasetLoadError(error.message || String(error));
  }
}

async function saveBeforeDatasetSwitch(reason) {
  // 切换数据集前必须先在“旧数据集作用域”下落盘：
  // 否则切换后 loadClip 内的自动保存会把旧 clipId 的内容写到新数据集
  if (state.isSaving) {
    // 等待在途保存完成（最多 ~5s），确保旧作用域保存落定后再切换
    for (let i = 0; i < 50 && state.isSaving; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  if (!state.clipPayload || !state.dirty || !state.autosaveEnabled || state.isSaving) {
    return true;
  }
  const saved = await saveCurrentClip({ source: 'autosave', reason });
  if (!saved && state.dirty) {
    setStatus(`已中止切换：${reason}前自动保存失败，请先重载本段或手动保存`);
    recordAudit(`切换前自动保存失败，已中止切换（${reason}）`, 'warn');
    return false;
  }
  return true;
}

async function switchDataset(datasetRoot, preferredClipId = null) {
  const normalizedDatasetRoot = String(datasetRoot || '').trim();
  if (!normalizedDatasetRoot) {
    return;
  }
  if (!(await saveBeforeDatasetSwitch('切换子路径'))) {
    return;
  }
  const requestId = state.datasetOpenRequestId + 1;
  state.datasetOpenRequestId = requestId;
  beginDatasetVisualTransition('正在切换子路径 ...');
  try {
    const manifest = await fetchJson('/api/dataset/select', {
      method: 'POST',
      body: JSON.stringify({ dataset_root: normalizedDatasetRoot }),
    });
    if (requestId !== state.datasetOpenRequestId) {
      return;
    }
    await applyManifestAndLoadClip(manifest, preferredClipId);
  } catch (error) {
    if (requestId !== state.datasetOpenRequestId) {
      return;
    }
    handleDatasetLoadError(error.message || String(error));
  }
}

function getImageCacheKey(clipId, layer) {
  return `${getDatasetScopeToken()}:${clipId}:${layer}`;
}

function getCurrentDatasetRoot() {
  return state.selectedDatasetRoot || state.datasetRoot || '';
}

function getDatasetScopeToken() {
  return encodeURIComponent(getCurrentDatasetRoot() || state.browseRoot || 'dataset-unset');
}

function buildScopedApiPath(path) {
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}dataset=${getDatasetScopeToken()}`;
}

function setResolvedClipCache(cacheStore, clipId, payload) {
  const snapshot = clonePayload(payload);
  cacheStore[getClipStoreKey(clipId)] = Promise.resolve(snapshot);
  setCacheStatus(getClipCacheKey(clipId), 'ready');
  return snapshot;
}

function primeImageCache(clipId, layer) {
  const key = getImageCacheKey(clipId, layer);
  if (state.imageCache[key]) {
    return state.imageCache[key];
  }
  setCacheStatus(`image:${clipId}:${layer}`, 'pending');
  state.imageCache[key] = new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`图层加载失败: ${layer}`));
    image.src = buildScopedApiPath(`/api/image/${clipId}/${layer}`);
  }).then((image) => {
    setCacheStatus(`image:${clipId}:${layer}`, 'ready');
    return image;
  }).catch((error) => {
    setCacheStatus(`image:${clipId}:${layer}`, 'error');
    throw error;
  });
  return state.imageCache[key];
}

async function loadImage() {
  state.currentImage = await primeImageCache(state.clipId, state.currentLayer);
}

function resetProjectionPreview(message = '将当前 clip 的 lane 像素点反算后，以 z=0 投影到首帧 front_wide_camera。') {
  if (state.projectionRefreshTimer) {
    clearTimeout(state.projectionRefreshTimer);
    state.projectionRefreshTimer = null;
  }
  state.projectionRefreshPending = false;
  state.projectionRequestId += 1;
  if (state.projectionPreviewUrl) {
    URL.revokeObjectURL(state.projectionPreviewUrl);
    state.projectionPreviewUrl = null;
  }
  dom.projectionPreview?.removeAttribute('src');
  dom.projectionModalImage?.removeAttribute('src');
  if (dom.projectionStatus) {
    dom.projectionStatus.textContent = message;
  }
}

async function refreshProjectionPreview({ cacheBust = true } = {}) {
  if (state.clipId == null || !state.clipPayload || !dom.projectionPreview || !dom.projectionStatus) {
    return;
  }
  // 全景 source_frames 已由后端从 full_meta 注入 payload，首帧相机投影链路可用
  if (state.projectionRefreshInFlight) {
    state.projectionRefreshPending = true;
    return;
  }
  state.projectionRefreshInFlight = true;
  const requestId = state.projectionRequestId + 1;
  state.projectionRequestId = requestId;
  dom.projectionStatus.textContent = '正在生成首帧 front_wide_camera 投影视图...';
  try {
    const suffix = cacheBust ? `?t=${Date.now()}` : '';
    const response = await fetch(buildScopedApiPath(`/api/projection/${state.clipId}${suffix}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        payload: state.clipPayload,
        // selectedLaneIds 是 "kind:id" 字符串，后端按 ref 判断高亮
        highlighted_refs: state.selectedLaneIds,
      }),
    });
    if (!response.ok) {
      let message = `request failed: ${response.status}`;
      try {
        const payload = await response.json();
        message = payload.error || message;
      } catch {
        // ignore response parse failure and keep the fallback message
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    if (requestId !== state.projectionRequestId) {
      return;
    }
    if (state.projectionPreviewUrl) {
      URL.revokeObjectURL(state.projectionPreviewUrl);
    }
    state.projectionPreviewUrl = URL.createObjectURL(blob);
    dom.projectionPreview.src = state.projectionPreviewUrl;
    if (dom.projectionModalImage) {
      dom.projectionModalImage.src = state.projectionPreviewUrl;
    }
    dom.projectionStatus.textContent = '首帧 front_wide_camera 投影预览，lane 点从 clip 像素反算，z 固定为 0。';
  } catch (error) {
    if (requestId !== state.projectionRequestId) {
      return;
    }
    if (state.projectionPreviewUrl) {
      URL.revokeObjectURL(state.projectionPreviewUrl);
      state.projectionPreviewUrl = null;
    }
    dom.projectionPreview.removeAttribute('src');
    if (dom.projectionModalImage) {
      dom.projectionModalImage.removeAttribute('src');
    }
    dom.projectionStatus.textContent = `投影预览失败: ${error.message}`;
  } finally {
    state.projectionRefreshInFlight = false;
    if (state.projectionRefreshPending) {
      state.projectionRefreshPending = false;
      scheduleProjectionRefresh(0);
    }
  }
}

function scheduleProjectionRefresh(delayMs = 60) {
  if (state.clipId == null || !state.clipPayload || !dom.projectionPreview || !dom.projectionStatus) {
    return;
  }
  if (state.projectionRefreshTimer) {
    clearTimeout(state.projectionRefreshTimer);
  }
  state.projectionRefreshTimer = window.setTimeout(() => {
    state.projectionRefreshTimer = null;
    refreshProjectionPreview({ cacheBust: true });
  }, delayMs);
}

function updateProjectionModalTransform() {
  if (!dom.projectionModalImage) {
    return;
  }
  const { scale, offsetX, offsetY } = state.projectionModal;
  dom.projectionModalImage.style.transform = `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px)) scale(${scale})`;
}

function resetProjectionModalView() {
  state.projectionModal.scale = 1;
  state.projectionModal.offsetX = 0;
  state.projectionModal.offsetY = 0;
  updateProjectionModalTransform();
}

async function openProjectionModal() {
  if (!dom.projectionModal) {
    return;
  }
  if (!state.projectionPreviewUrl) {
    await refreshProjectionPreview({ cacheBust: true });
  }
  if (!state.projectionPreviewUrl) {
    setStatus('当前还没有可用的投影视图，请先加载 clip 或刷新投影');
    return;
  }
  dom.projectionModal.hidden = false;
  resetProjectionModalView();
}

function closeProjectionModal() {
  if (!dom.projectionModal) {
    return;
  }
  dom.projectionModal.hidden = true;
  state.projectionModal.dragging = false;
  dom.projectionModalViewport?.classList.remove('dragging');
}

async function primeClipCache(clipId) {
  if (clipId == null) {
    return null;
  }
  const cacheStore = state.clipCache;
  const storeKey = getClipStoreKey(clipId);
  if (!cacheStore[storeKey]) {
    setCacheStatus(getClipCacheKey(clipId), 'pending');
    cacheStore[storeKey] = fetchJson(
      buildScopedApiPath(`/api/clip/${clipId}?pose_source=${poseSourceForLayer()}`),
    )
      .then((payload) => {
        return setResolvedClipCache(cacheStore, clipId, payload);
      })
      .catch((error) => {
        setCacheStatus(getClipCacheKey(clipId), 'error');
        throw error;
      });
  }
  return cacheStore[storeKey].then((payload) => clonePayload(payload));
}

async function preloadNeighborClipsAndImages({
  centerClipId = state.clipId,
  maxClips = MAX_PRELOAD_CLIPS,
  layers = manifestLayers(),
  concurrency = 3,
} = {}) {
  const manifest = state.manifest;
  if (!manifest || !Array.isArray(manifest.clips) || !manifest.clips.length) {
    return;
  }

  const clipIds = getClipIdsForPreload(centerClipId, maxClips);
  trimClipCache(clipIds);
  trimImageCache(clipIds, layers);

  const token = state.datasetPreloadToken + 1;
  state.datasetPreloadToken = token;
  state.datasetPreloadInFlight = true;

  const clipKeys = clipIds.map((clipId) => getClipCacheKey(clipId));
  const imageKeys = clipIds.flatMap((clipId) => layers.map((layer) => `image:${clipId}:${layer}`));
  setPreloadTrackedKeys([...clipKeys, ...imageKeys]);

  const tasks = [];
  for (const clipId of clipIds) {
    tasks.push(async () => {
      if (state.datasetPreloadToken !== token) return;
      await primeClipCache(clipId);
    });
  }
  for (const clipId of clipIds) {
    for (const layer of layers) {
      tasks.push(async () => {
        if (state.datasetPreloadToken !== token) return;
        await primeImageCache(clipId, layer);
      });
    }
  }

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(12, Math.floor(concurrency)));
  const worker = async () => {
    while (true) {
      const i = cursor;
      cursor += 1;
      if (i >= tasks.length) {
        return;
      }
      if (state.datasetPreloadToken !== token) {
        return;
      }
      try {
        await tasks[i]();
      } catch {
        // primeClipCache/primeImageCache 内部会更新 cacheStatus
      }
    }
  };

  const workers = Array.from({ length: workerCount }, () => worker());
  await Promise.all(workers);
  if (state.datasetPreloadToken === token) {
    state.datasetPreloadInFlight = false;
  }
}

async function loadClip(clipId, { keepView = false } = {}) {
  const nextClipId = Number(clipId);
  if (state.clipPayload && state.dirty && state.autosaveEnabled && !state.isSaving) {
    // 缺陷1 修复：切换前必须先用"旧图层"的 pose_source 落盘，
    // 否则旧图层的编辑会被写进新图层的变体文件
    const previousLayer = state.currentLayer;
    await saveCurrentClip({ source: 'autosave', reason: `切换到 clip ${nextClipId}`, poseSource: poseSourceForLayer(previousLayer) });
  }
  const requestId = state.clipLoadRequestId + 1;
  state.clipLoadRequestId = requestId;
  state.clipId = nextClipId;
  dom.clipSelect.value = String(nextClipId);
  state.isClipLoading = true;
  state.loadingMessage = `正在加载 clip ${nextClipId} ...`;
  setStatus(state.loadingMessage);
  resetProjectionPreview('正在生成新子路径 / clip 的首帧相机投影...');
  state.clipPayload = null;
  state.currentImage = null;
  state.savedSnapshot = null;
  state.history = [];
  state.future = [];
  state.hiddenLaneIds = [];
  state.lockedLaneIds = [];
  state.selectedLaneIds = [];
  state.activeLaneId = null;
  state.selectedPointIndex = null;
  state.boxSelecting = false;
  state.junctionConnectMode = false;
  state.boxSelectStart = null;
  state.boxSelectCurrent = null;
  state.boxSelectAdditive = false;
  state.boxSelectBaseIds = [];
  state.junctionPoint = null;
  if (dom.connectJunctionBtn) {
    dom.connectJunctionBtn.classList.remove('is-active');
    dom.connectJunctionBtn.setAttribute('aria-pressed', 'false');
  }
  setPreloadTrackedKeys([]);
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  updateVisibilityUI();
  updateHistoryUI();
  markDirty(false);
  render();
  try {
    const payloadPromise = primeClipCache(nextClipId);
    const imagePromise = primeImageCache(nextClipId, state.currentLayer);
    const [payload, image] = await Promise.all([payloadPromise, imagePromise]);
    if (requestId !== state.clipLoadRequestId) {
      return;
    }
    state.clipPayload = payload;
    normalizeAllAnnotationCollections();
    applyRevisionFromPayload(payload);
    state.currentImage = image;
    state.savedSnapshot = serializePayload(payload);
    syncSelectionAfterPayloadChange();
    sanitizeLaneUiState();
    const currentItems = getSortedLanes();
    if (!state.selectedLaneIds.length && currentItems.length) {
      selectSingleLane(getCurrentKind(), currentItems[0].instance_id, null);
    } else {
      updateLaneList();
      updateSelectionPanel();
      updateAttrInputs();
    }
    updateGroupList();
    updateGroupControls();
    state.isClipLoading = false;
    state.loadingMessage = '';
    if (!keepView) {
      fitView();
    } else {
      render();
    }
    markDirty(false);
    updateHistoryUI();
    setMode('view');
    updateSelectionModeHint();
    updateVisibilityUI();
    recordAudit(`加载 clip ${state.clipId}`, 'info');
    setStatus(`已加载 clip ${state.clipId}`);
    void refreshProjectionPreview({ cacheBust: true });
  } catch (error) {
    if (requestId !== state.clipLoadRequestId) {
      return;
    }
    handleDatasetLoadError(`加载 clip ${nextClipId} 失败: ${error.message || String(error)}`);
  }
}

function pushHistory() {
  if (!state.clipPayload) {
    return;
  }
  state.history.push(clonePayload(state.clipPayload));
  if (state.history.length > state.maxHistory) {
    state.history.shift();
  }
  state.future = [];
  updateHistoryUI();
}

function applyPayload(payload) {
  state.clipPayload = clonePayload(payload);
  normalizeAllAnnotationCollections();
  syncSelectionAfterPayloadChange();
  sanitizeLaneUiState();
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  updateGroupList();
  updateGroupControls();
  updateVisibilityUI();
  refreshDirtyState();
  updateHistoryUI();
  render();
  scheduleProjectionRefresh();
}

function undo() {
  if (!state.history.length || !state.clipPayload) {
    return;
  }
  state.future.push(clonePayload(state.clipPayload));
  applyPayload(state.history.pop());
  setStatus('已撤销');
  recordAudit('撤销上一步操作', 'info');
}

function redo() {
  if (!state.future.length || !state.clipPayload) {
    return;
  }
  state.history.push(clonePayload(state.clipPayload));
  applyPayload(state.future.pop());
  setStatus('已重做');
  recordAudit('重做上一步操作', 'info');
}

function finalizeMutation(message) {
  normalizeGroupState();
  updateLaneList();
  updateSelectionPanel();
  updateAttrInputs();
  updateGroupList();
  updateGroupControls();
  refreshDirtyState();
  updateHistoryUI();
  render();
  scheduleProjectionRefresh();
  scheduleAutosave(message);
  if (message) {
    setStatus(message);
    recordAudit(message, 'edit');
  }
}

function setVisibilityMode(mode) {
  state.visibilityMode = mode;
  updateVisibilityUI();
  render();
}

function hideSelectedLanes() {
  if (!state.selectedLaneIds.length) {
    setStatus('请先选中 lane');
    return;
  }
  state.hiddenLaneIds = [...new Set([...state.hiddenLaneIds, ...state.selectedLaneIds])];
  setSelection([], null, null);
  updateVisibilityUI();
  render();
  setStatus('已隐藏选中 lane');
  recordAudit('隐藏当前选中的 lane', 'info');
}

function lockUnselectedLanes() {
  const selected = new Set(state.selectedLaneIds);
  // 跨 kind 收集未选中的 ref，避免跨 kind 选中时另一 kind 全部被锁
  const lockedRefs = [];
  for (const kind of ['lane', 'curb']) {
    for (const lane of getSortedLanes(kind)) {
      const ref = encodeRef(kind, lane.instance_id);
      if (!selected.has(ref)) {
        lockedRefs.push(ref);
      }
    }
  }
  state.lockedLaneIds = lockedRefs;
  updateLaneList();
  updateVisibilityUI();
  render();
  setStatus('已锁定未选中的 lane');
  recordAudit('锁定未选中的 lane', 'info');
}

function unlockAllLanes() {
  state.lockedLaneIds = [];
  state.hiddenLaneIds = [];
  state.visibilityMode = 'all';
  updateLaneList();
  updateVisibilityUI();
  render();
  setStatus('已恢复显示并解除所有锁定');
  recordAudit('解除全部锁定并恢复显示', 'info');
}

function validateInstanceId(nextId) {
  const value = Number(nextId);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('Instance ID 必须是正整数');
  }
  // 跨 kind 校验：lane 与 curb 共享同一 id 空间，避免投影预览串色
  // activeLaneId 现在是 ref 字符串（kind:id），解析后比较
  const activeRef = decodeRef(state.activeLaneId);
  for (const kind of ['lane', 'curb']) {
    for (const lane of getInstances(kind)) {
      if (lane.instance_id === value && !(activeRef && kind === activeRef.kind && lane.instance_id === activeRef.id)) {
        throw new Error(`Instance ID ${value} 已存在（${kind}）`);
      }
    }
  }
  return value;
}

function createLane(imagePoint = null) {
  if (!state.clipPayload) {
    setStatus('请先加载数据集');
    return;
  }
  pushHistory();
  const hasSeedPoint = Array.isArray(imagePoint) && imagePoint.length >= 2;
  const kind = getCurrentKind();
  const classSchema = getAttrSchema(kind, 'class');
  const subclassSchema = getAttrSchema(kind, 'subclass');
  const newLane = {
    instance_id: getNextInstanceId(),
    type: 0,
    class: classSchema.default,
    subclass: subclassSchema.default,
    color: 'other',
    orientation: 'forward',
    legacy_color: 0,
    is_road_boundary: false,
    points_image: hasSeedPoint ? [[imagePoint[0], imagePoint[1]]] : [],
  };
  getInstances().push(newLane);
  selectSingleLane(kind, newLane.instance_id, hasSeedPoint ? 0 : null);
  setMode('append-tail');
  finalizeMutation(
    hasSeedPoint
      ? `已创建 lane #${newLane.instance_id} 并添加首点，可继续点击追加点`
      : `已创建 lane #${newLane.instance_id}，请在画布上连续点击开始打点`,
  );
}

function deleteSelectedLanes() {
  const lanes = getSelectedLanes();
  if (!lanes.length) {
    setStatus('请先选中至少一条 lane');
    return;
  }
  if (!ensureLanesEditable(lanes, '删除选中 lane')) {
    return;
  }
  pushHistory();
  // 按 kind 分组删除，跨 kind 选中时两种实例都要过滤
  const selectedRefs = new Set(state.selectedLaneIds);
  for (const kind of ['lane', 'curb']) {
    const refsForKind = new Set(
      [...selectedRefs].filter((ref) => refKind(ref) === kind).map((ref) => refId(ref)),
    );
    if (!refsForKind.size) {
      continue;
    }
    setInstances(getInstances(kind).filter((lane) => !refsForKind.has(lane.instance_id)), kind);
    removeLaneIdsFromGroupsByKind(refsForKind, kind);
  }
  setSelection([], null, null);
  finalizeMutation(`已删除 ${lanes.length} 条 lane`);
}

function appendPoint(imagePoint) {
  const lane = getActiveLane();
  if (!lane) {
    setStatus('请先选中一个活动 lane');
    return;
  }
  if (!ensureLanesEditable([lane], '添加点')) {
    return;
  }
  pushHistory();
  if (state.mode === 'append-tail') {
    lane.points_image.push([imagePoint[0], imagePoint[1]]);
    state.selectedPointIndex = lane.points_image.length - 1;
  } else {
    lane.points_image.unshift([imagePoint[0], imagePoint[1]]);
    state.selectedPointIndex = 0;
  }
  finalizeMutation(`已为 lane #${lane.instance_id} 添加点`);
}

function deleteSelectedPoint() {
  const lane = getActiveLane();
  if (!lane || state.selectedPointIndex == null) {
    setStatus('请先选中一个点');
    return;
  }
  if (!ensureLanesEditable([lane], '删除点')) {
    return;
  }
  pushHistory();
  lane.points_image.splice(state.selectedPointIndex, 1);
  state.selectedPointIndex = null;
  finalizeMutation(`已删除 lane #${lane.instance_id} 的点`);
}

function trimLane(side) {
  const lane = getActiveLane();
  if (!lane || !lane.points_image.length) {
    setStatus('请先选中一个 lane');
    return;
  }
  if (!ensureLanesEditable([lane], '缩短 lane')) {
    return;
  }
  pushHistory();
  if (side === 'head') {
    lane.points_image.shift();
  } else {
    lane.points_image.pop();
  }
  state.selectedPointIndex = null;
  finalizeMutation(`已缩短 lane #${lane.instance_id}`);
}

function splitSelectedLane() {
  const lane = getActiveLane();
  if (!lane || state.selectedPointIndex == null) {
    setStatus('请先选中切分点');
    return;
  }
  if (state.selectedPointIndex <= 0 || state.selectedPointIndex >= lane.points_image.length - 1) {
    setStatus('切分点必须位于 lane 内部');
    return;
  }
  if (!ensureLanesEditable([lane], '切分 lane')) {
    return;
  }
  pushHistory();
  const splitIndex = state.selectedPointIndex;
  const kind = getCurrentKind();
  const classSchema = getAttrSchema(kind, 'class');
  const subclassSchema = getAttrSchema(kind, 'subclass');
  const newLane = {
    instance_id: getNextInstanceId(),
    type: lane.type,
    class: lane.class || classSchema.default,
    subclass: lane.subclass || subclassSchema.default,
    color: lane.color,
    orientation: lane.orientation || 'forward',
    legacy_color: lane.legacy_color || 0,
    is_road_boundary: lane.is_road_boundary,
    points_image: lane.points_image.slice(splitIndex),
  };
  lane.points_image = lane.points_image.slice(0, splitIndex + 1);
  getInstances().push(newLane);
  selectSingleLane(kind, newLane.instance_id, 0);
  finalizeMutation(`已从 lane #${lane.instance_id} 切分出 lane #${newLane.instance_id}`);
}

// Ctrl+C：把选中的 lane（跨 kind）深拷贝存入剪贴板
function copySelectedLanes() {
  if (!state.selectedLaneIds.length) {
    setStatus('请先选中要复制的对象');
    return;
  }
  const items = [];
  for (const ref of state.selectedLaneIds) {
    const decoded = decodeRef(ref);
    if (!decoded) continue;
    const lane = getLaneById(decoded.id, decoded.kind);
    if (!lane) continue;
    // 深拷贝 lane（含 points_image），避免剪贴板与原对象共享引用
    items.push({
      kind: decoded.kind,
      lane: {
        ...lane,
        points_image: (lane.points_image || []).map(([x, y]) => [x, y]),
      },
    });
  }
  if (!items.length) {
    setStatus('没有可复制的对象');
    return;
  }
  state.clipboard = { items, pasteCount: 0 };
  const counts = { lane: 0, curb: 0 };
  for (const item of items) counts[item.kind] = (counts[item.kind] || 0) + 1;
  const summary = Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n} 条`).join(' / ');
  setStatus(`已复制 ${items.length} 条（${summary}），按 Ctrl+V 粘贴`);
}

// Ctrl+V：从剪贴板粘贴副本，分配跨 kind 全局唯一的新 id，points_image 按累计偏移平移
function pasteClipboard() {
  if (!state.clipboard || !state.clipboard.items.length) {
    setStatus('剪贴板为空，请先 Ctrl+C 复制对象');
    return;
  }
  if (!state.clipPayload) {
    setStatus('请先加载数据集');
    return;
  }
  pushHistory();
  // 收集所有现有 id（跨 kind），用于分配不冲突的新 id
  const existingIds = new Set();
  for (const kind of ['lane', 'curb']) {
    for (const lane of getInstances(kind)) {
      existingIds.add(Number(lane.instance_id) || 0);
    }
  }
  let nextId = 1;
  for (const id of existingIds) {
    if (id >= nextId) nextId = id + 1;
  }
  const newRefs = [];
  const newIds = [];
  const offsetX = 20 * (state.clipboard.pasteCount + 1);
  const offsetY = 20 * (state.clipboard.pasteCount + 1);
  for (const item of state.clipboard.items) {
    while (existingIds.has(nextId)) {
      nextId += 1;
    }
    existingIds.add(nextId);
    const source = item.lane;
    const newLane = {
      ...source,
      instance_id: nextId,
      // 深拷贝 + X/Y 双向偏移，避免与原线共享数组引用
      points_image: (source.points_image || []).map(([x, y]) => [Number(x) + offsetX, Number(y) + offsetY]),
    };
    getInstances(item.kind).push(newLane);
    newRefs.push(encodeRef(item.kind, nextId));
    newIds.push(`#${nextId}`);
    nextId += 1;
  }
  state.clipboard.pasteCount += 1;
  setSelection(newRefs, newRefs[newRefs.length - 1] ?? null, null);
  finalizeMutation(`已粘贴 ${newRefs.length} 条对象（新 id: ${newIds.join(', ')}）`);
}


function translateSelection(dx, dy) {
  const lanes = getSelectedLanes();
  if (!lanes.length) {
    setStatus('请先选中 lane');
    return;
  }
  if (!ensureLanesEditable(lanes, '平移选中 lane')) {
    return;
  }
  pushHistory();
  for (const lane of lanes) {
    lane.points_image = (lane.points_image || []).map((point) => [point[0] + dx, point[1] + dy]);
  }
  finalizeMutation(`已平移 ${lanes.length} 条 lane (${dx.toFixed(2)}, ${dy.toFixed(2)})`);
}

function getMoveStep(isFast = false) {
  return isFast ? state.settings.moveStepFast : state.settings.moveStep;
}

function getRotateStep(isFast = false) {
  return isFast ? state.settings.rotateStepFast : state.settings.rotateStep;
}

function rotateSelection(degrees) {
  const lanes = getSelectedLanes();
  const anchor = getRotateAnchor();
  if (!lanes.length || !anchor) {
    setStatus('请先选中 lane');
    return;
  }
  if (!ensureLanesEditable(lanes, '旋转选中 lane')) {
    return;
  }
  pushHistory();
  const radians = degrees * Math.PI / 180;
  const cosValue = Math.cos(radians);
  const sinValue = Math.sin(radians);
  const [cx, cy] = anchor;
  for (const lane of lanes) {
    lane.points_image = (lane.points_image || []).map((point) => {
      const dx = point[0] - cx;
      const dy = point[1] - cy;
      return [
        cx + dx * cosValue - dy * sinValue,
        cy + dx * sinValue + dy * cosValue,
      ];
    });
  }
  finalizeMutation(`已旋转 ${lanes.length} 条 lane (${degrees.toFixed(2)}°)`);
}

function getShortcutBase(event) {
  const ignored = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);
  if (event.code && !ignored.has(event.code)) {
    return event.code;
  }
  if (event.key && event.key.length === 1) {
    const upper = event.key.toUpperCase();
    if (upper >= 'A' && upper <= 'Z') {
      return `Key${upper}`;
    }
    if (upper >= '0' && upper <= '9') {
      return `Digit${upper}`;
    }
  }
  return null;
}

function formatShortcutCode(code) {
  if (!code) {
    return '-';
  }
  if (code.startsWith('Key')) {
    return code.slice(3);
  }
  if (code.startsWith('Digit')) {
    return code.slice(5);
  }
  return code;
}

function eventMatchesShortcut(event, action) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  return getShortcutBase(event) === state.settings.shortcuts[action];
}

function isTypingTarget(event) {
  const target = event.target;
  if (!target) {
    return false;
  }
  const tagName = target.tagName;
  // select 聚焦时仅拦截方向键（保留切换选项的原生行为），其他键放行（如 W/A/S/D/Delete）
  if (tagName === 'SELECT') {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      return true;
    }
    return false;
  }
  if (tagName && ['INPUT', 'TEXTAREA'].includes(tagName)) {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest?.('[data-shortcut-action]'));
}

function isCanvasEditingMode() {
  return state.mode === 'append-tail' || state.mode === 'append-head' || state.mode === 'pan';
}

function shouldIgnoreKeyboard(event) {
  if (handleShortcutCapture(event)) {
    return true;
  }
  // 输入框/文本域聚焦时，Ctrl+A/C/V 走原生文本操作（全选/复制/粘贴），
  // 避免触发画布的"全选车道线/复制车道线/粘贴车道线"
  const tagName = event.target?.tagName;
  if ((event.ctrlKey || event.metaKey) && ['a', 'c', 'v'].includes(event.key.toLowerCase())
      && tagName && ['INPUT', 'TEXTAREA'].includes(tagName)) {
    return true;
  }
  if ((event.ctrlKey || event.metaKey) && ['s', 'z', 'y', 'a', 'c', 'v', 'h', 'u'].includes(event.key.toLowerCase())) {
    return false;
  }
  return isTypingTarget(event);
}

function renderSettingsUI() {
  if (!dom.transformSummary) {
    return;
  }
  dom.moveStepInput.value = String(state.settings.moveStep);
  dom.moveStepFastInput.value = String(state.settings.moveStepFast);
  dom.rotateStepInput.value = String(state.settings.rotateStep);
  dom.rotateStepFastInput.value = String(state.settings.rotateStepFast);
  dom.densifyStepMetersInput.value = String(state.settings.densifyStepMeters);
  dom.densifyMinTailMetersInput.value = String(state.settings.densifyMinTailMeters);
  dom.transformSummary.textContent = `默认平移步长 ${state.settings.moveStep}px，按住 Shift 为 ${state.settings.moveStepFast}px；默认旋转步长 ${state.settings.rotateStep}°，按住 Shift 为 ${state.settings.rotateStepFast}°。若已选中某个点，则以该点为旋转轴。`;
  if (dom.densifySummary) {
    const step = state.settings.densifyStepMeters;
    const minTail = state.settings.densifyMinTailMeters;
    dom.densifySummary.textContent = `绘制完成后，在相邻点之间按 ${step} 米自动加点（最后一段 < ${minTail} 米时停止插入，避免生成过短段）。`;
  }
  dom.shortcutCaptureHint.textContent = state.shortcutCaptureAction
    ? `按下一个按键，绑定到“${SHORTCUT_LABELS[state.shortcutCaptureAction]}”；按 Esc 取消。`
    : '可自定义常用单键操作。保存 / 撤销 / 重做等组合键保持固定。';
  document.querySelectorAll('[data-shortcut-action]').forEach((button) => {
    const action = button.dataset.shortcutAction;
    button.textContent = formatShortcutCode(state.settings.shortcuts[action]);
    button.classList.toggle('is-capturing', state.shortcutCaptureAction === action);
  });
}

function resetSettings() {
  state.settings = createDefaultSettings();
  state.shortcutCaptureAction = null;
  renderSettingsUI();
  setStatus('已恢复默认快捷键与步长设置');
  recordAudit('恢复默认快捷键与步长设置', 'info');
}

function updateSettingNumber(key, value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    renderSettingsUI();
    setStatus('步长必须大于 0');
    return;
  }
  state.settings[key] = parsed;
  renderSettingsUI();
  recordAudit(`更新设置 ${key} = ${parsed}`, 'info');
}

function beginShortcutCapture(action) {
  state.shortcutCaptureAction = action;
  renderSettingsUI();
}

function assignShortcut(action, shortcutCode) {
  const reserved = new Set(['KeyS', 'KeyZ', 'KeyY', 'KeyA']);
  if (reserved.has(shortcutCode)) {
    setStatus(`${formatShortcutCode(shortcutCode)} 保留给 Ctrl/Cmd 组合键，请换其他键`);
    return;
  }
  const duplicateAction = Object.entries(state.settings.shortcuts)
    .find(([name, value]) => name !== action && value === shortcutCode);
  if (duplicateAction) {
    setStatus(`按键 ${formatShortcutCode(shortcutCode)} 已用于“${SHORTCUT_LABELS[duplicateAction[0]]}”`);
    return;
  }
  state.settings.shortcuts[action] = shortcutCode;
  state.shortcutCaptureAction = null;
  renderSettingsUI();
  setStatus(`已将“${SHORTCUT_LABELS[action]}”绑定为 ${formatShortcutCode(shortcutCode)}`);
  recordAudit(`更新快捷键: ${SHORTCUT_LABELS[action]} -> ${formatShortcutCode(shortcutCode)}`, 'info');
}

function handleShortcutCapture(event) {
  if (!state.shortcutCaptureAction) {
    return false;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    state.shortcutCaptureAction = null;
    renderSettingsUI();
    setStatus('已取消快捷键录入');
    return true;
  }
  const shortcutCode = getShortcutBase(event);
  if (!shortcutCode) {
    event.preventDefault();
    return true;
  }
  event.preventDefault();
  assignShortcut(state.shortcutCaptureAction, shortcutCode);
  return true;
}

async function saveCurrentClip({ source = 'manual', reason = '', poseSource = null } = {}) {
  if (!state.clipPayload || state.isSaving) {
    return false;
  }
  if (source === 'autosave' && !state.dirty) {
    return false;
  }

  const clipId = state.clipId;
  const datasetRoot = getCurrentDatasetRoot();
  const clipCacheStore = state.clipCache;
  const payloadToSave = clonePayload(state.clipPayload);
  const payloadSnapshot = serializePayload(payloadToSave);

  // 缺陷1 修复：pose_source 必须与"产生这次编辑时的图层"一致，
  // 防止图层切换中途用新图层把旧编辑写错变体文件
  const effectivePoseSource = poseSource ?? poseSourceForLayer();

  cancelAutosave();
  state.isSaving = true;
  setStatus(`正在保存 clip ${clipId} ...`);

  try {
    const result = await fetchJson(
      buildScopedApiPath(`/api/clip/${clipId}/save?pose_source=${effectivePoseSource}`),
      {
        method: 'POST',
        body: JSON.stringify({
          payload: payloadToSave,
          expected_revision: state.clipRevision,
        }),
      },
    );

    const savedPayload = setResolvedClipCache(clipCacheStore, clipId, result.payload);
    const savedSnapshot = serializePayload(savedPayload);
    const isSameClipContext = state.clipId === clipId && getCurrentDatasetRoot() === datasetRoot;

    if (!isSameClipContext) {
      recordAudit(source === 'autosave' ? `自动保存完成 clip ${clipId}${reason ? `: ${reason}` : ''}` : `手动保存 clip ${clipId}`, source === 'autosave' ? 'save' : 'info');
      return true;
    }

    const currentSnapshot = serializePayload(state.clipPayload);
    const canReplaceCurrentPayload = !state.dirty || currentSnapshot === payloadSnapshot;
    if (canReplaceCurrentPayload) {
      state.clipPayload = clonePayload(savedPayload);
      syncSelectionAfterPayloadChange();
      sanitizeLaneUiState();
      updateLaneList();
      updateSelectionPanel();
      updateAttrInputs();
      updateVisibilityUI();
      updateHistoryUI();
    }

    state.savedSnapshot = savedSnapshot;
    state.lastSavedAt = Date.now();
    state.clipRevision = Number(savedPayload.revision || state.clipRevision);
    applyRevisionFromPayload(savedPayload);
    refreshDirtyState();
    updateSaveMeta();

    if (canReplaceCurrentPayload) {
      await refreshProjectionPreview({ cacheBust: true });
      render();
      setStatus(`clip ${clipId} 已保存`);
    } else {
      setStatus(`clip ${clipId} 已保存，当前仍有未保存修改`);
    }

    recordAudit(source === 'autosave' ? `自动保存完成${reason ? `: ${reason}` : ''}` : `手动保存 clip ${clipId}`, source === 'autosave' ? 'save' : 'info');
    return true;
  } catch (error) {
    const message = `保存 clip ${clipId} 失败: ${error.message || String(error)}`;
    if (error.status === 409 && state.clipId === clipId && getCurrentDatasetRoot() === datasetRoot) {
      const currentRevision = error.payload?.current_revision;
      const detail = currentRevision != null ? `（服务端 revision=${currentRevision}）` : '';
      setStatus(`保存冲突${detail}，请重载本段后再保存`);
      recordAudit(`保存冲突${detail}`, 'warn');
      if (source === 'manual' && window.confirm('保存冲突：其他人可能已修改该 clip。是否立即重载？')) {
        await loadClip(clipId, { keepView: true });
      }
      return false;
    }
    if (state.clipId === clipId && getCurrentDatasetRoot() === datasetRoot) {
      setStatus(message);
    }
    recordAudit(message, 'warn');
    console.error(error);
    return false;
  } finally {
    state.isSaving = false;
    if (state.autosaveEnabled && state.dirty && state.clipPayload) {
      scheduleAutosave('保存后继续');
    }
  }
}

function distanceToSegment(point, start, end) {
  const [px, py] = point;
  const [x1, y1] = start;
  const [x2, y2] = end;
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx === 0 && dy === 0) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

function findHit(imagePoint) {
  const [ix, iy] = imagePoint;
  let bestPointHit = null;
  let bestPointDist = Infinity;
  let bestSegmentHit = null;
  let bestSegmentDist = Infinity;
  // Keep hit thresholds aligned with the original behavior:
  // pointThreshold = 8 / scale, segmentThreshold = 6 / scale
  const pointThreshold = imageHitRadiusFromScreenPx(8);
  const segmentThreshold = imageHitRadiusFromScreenPx(6);

  for (const kind of ['lane', 'curb']) {
    for (const lane of getRenderableLanesByKind(kind)) {
      const points = lane.points_image || [];
      for (let i = 0; i < points.length; i += 1) {
        const point = points[i];
        const distance = Math.hypot(point[0] - ix, point[1] - iy);
        if (distance < pointThreshold && distance < bestPointDist) {
          bestPointDist = distance;
          bestPointHit = { laneId: lane.instance_id, pointIndex: i, kind };
        }
      }
      for (let i = 0; i < points.length - 1; i += 1) {
        const distance = distanceToSegment([ix, iy], points[i], points[i + 1]);
        if (distance < segmentThreshold && distance < bestSegmentDist) {
          bestSegmentDist = distance;
          bestSegmentHit = { laneId: lane.instance_id, segmentIndex: i, kind };
        }
      }
    }
  }

  return {
    point: bestPointHit,
    segment: bestPointHit ? null : bestSegmentHit,
  };
}

function insertPointOnSegment(imagePoint, hit) {
  activateAnnotationKind(hit.kind);
  const lane = getLaneById(hit.laneId);
  if (!lane) {
    return;
  }
  if (!ensureLanesEditable([lane], '插入点')) {
    return;
  }
  pushHistory();
  lane.points_image.splice(hit.segmentIndex + 1, 0, [imagePoint[0], imagePoint[1]]);
  selectSingleLane(hit.kind, lane.instance_id, hit.segmentIndex + 1);
  finalizeMutation(`已在 ${hit.kind} #${lane.instance_id} 插入点`);
}

function activateAnnotationKind(kind) {
  const normalizedKind = kind === 'curb' ? 'curb' : 'lane';
  if (normalizedKind === getCurrentKind()) {
    return;
  }
  state.annotationKind = normalizedKind;
  state.selectedGroupId = null;
  if (dom.annotationKindInput) {
    dom.annotationKindInput.value = normalizedKind;
  }
}

function handleCanvasSelection(kind, laneId, pointIndex, additive) {
  activateAnnotationKind(kind);
  const ref = encodeRef(kind, laneId);
  if (additive) {
    if (state.selectedLaneIds.includes(ref)) {
      state.activeLaneId = ref;
      state.selectedPointIndex = pointIndex;
      updateSelectionPanel();
      updateAttrInputs();
      render();
    } else {
      setSelection([...state.selectedLaneIds, ref], ref, pointIndex);
    }
    return;
  }
  selectSingleLane(kind, laneId, pointIndex);
}

function handleCanvasMouseDown(event) {
  if (!state.clipPayload) {
    return;
  }
  // 点击画布时让输入框失焦，确保后续 Ctrl+V 等快捷键走画布逻辑而非输入框原生行为
  const activeEl = document.activeElement;
  if (activeEl && activeEl.tagName && ['INPUT', 'TEXTAREA'].includes(activeEl.tagName)) {
    activeEl.blur();
  }
  const imagePoint = screenToImage(event.clientX, event.clientY);
  state.pointerImage = imagePoint;
  updatePointerLabel();

  if (event.button === 1 || event.button === 2 || (event.shiftKey && event.button === 0)) {
    state.panning = true;
    state.panButton = event.button;
    state.panResumeMode = state.mode;
    state.panStart = { x: event.clientX, y: event.clientY, offsetX: state.view.offsetX, offsetY: state.view.offsetY };
    setMode('pan');
    event.preventDefault();
    return;
  }

  if (event.button !== 0) {
    return;
  }

  if (state.mode === 'append-tail' || state.mode === 'append-head') {
    appendPoint(imagePoint);
    return;
  }

  const hit = findHit(imagePoint);
  const mod = event.ctrlKey || event.metaKey;

  if (hit.point) {
    activateAnnotationKind(hit.point.kind);
    const lane = getLaneById(hit.point.laneId);
    handleCanvasSelection(hit.point.kind, hit.point.laneId, hit.point.pointIndex, mod);
    // Original behavior: non-additive click starts dragging immediately.
    const activeRef = encodeRef(hit.point.kind, hit.point.laneId);
    if (!mod && state.activeLaneId === activeRef && lane) {
      if (ensureLanesEditable([lane], '拖拽点')) {
        pushHistory();
        state.draggingPoint = true;
      }
    }
    event.preventDefault();
    return;
  }

  if (hit.segment) {
    activateAnnotationKind(hit.segment.kind);
    if (mod) {
      toggleLaneSelection(hit.segment.kind, hit.segment.laneId);
    } else {
      const hitRef = encodeRef(hit.segment.kind, hit.segment.laneId);
      const alreadySelected = state.selectedLaneIds.includes(hitRef);
      if (!alreadySelected) {
        // 未选中 → 仅选中，不进入拖动（需先选中再拖）
        selectSingleLane(hit.segment.kind, hit.segment.laneId, null);
      } else {
        // 已选中 → 进入整线拖动准备态（位移超阈值才真正拖动 + pushHistory）
        const selected = getSelectedLanes();
        if (selected.length && ensureLanesEditable(selected, '拖动 lane')) {
          state.laneDragging = true;
          state.laneDragLastImage = imagePoint;
          state.laneDragMoved = false;
          beginCanvasPointerSession();
        }
      }
    }
    event.preventDefault();
    return;
  }

  if (state.junctionConnectMode) {
    state.boxSelecting = true;
    state.boxSelectAdditive = false;
    state.boxSelectBaseIds = [];
    state.boxSelectStart = {
      screen: [event.clientX - dom.canvas.getBoundingClientRect().left, event.clientY - dom.canvas.getBoundingClientRect().top],
      image: imagePoint,
    };
    state.boxSelectCurrent = {
      screen: [...state.boxSelectStart.screen],
      image: [...state.boxSelectStart.image],
    };
    beginCanvasPointerSession();
    updateSelectionModeHint();
    render();
    event.preventDefault();
    return;
  }

  const additiveBox = mod || event.shiftKey;
  state.boxSelecting = true;
  state.boxSelectAdditive = additiveBox;
  state.boxSelectBaseIds = additiveBox ? [...state.selectedLaneIds] : [];
  state.boxSelectStart = {
    screen: [event.clientX - dom.canvas.getBoundingClientRect().left, event.clientY - dom.canvas.getBoundingClientRect().top],
    image: imagePoint,
  };
  state.boxSelectCurrent = {
    screen: [event.clientX - dom.canvas.getBoundingClientRect().left, event.clientY - dom.canvas.getBoundingClientRect().top],
    image: imagePoint,
  };
  beginCanvasPointerSession();
  updateSelectionModeHint();
  render();
  event.preventDefault();
}

function handleCanvasMouseMove(event) {
  const imagePoint = screenToImage(event.clientX, event.clientY);
  state.pointerImage = imagePoint;
  updatePointerLabel();

  if (state.panning && state.panStart) {
    state.view.offsetX = state.panStart.offsetX + (event.clientX - state.panStart.x);
    state.view.offsetY = state.panStart.offsetY + (event.clientY - state.panStart.y);
    render();
    return;
  }

  if (state.draggingPoint) {
    const lane = getActiveLane();
    if (!lane || state.selectedPointIndex == null) {
      return;
    }
    lane.points_image[state.selectedPointIndex] = [imagePoint[0], imagePoint[1]];
    refreshDirtyState();
    render();
    scheduleProjectionRefresh();
    return;
  }

  if (state.laneDragging) {
    const last = state.laneDragLastImage;
    if (!last) {
      state.laneDragLastImage = imagePoint;
      return;
    }
    const dx = imagePoint[0] - last[0];
    const dy = imagePoint[1] - last[1];
    // 位移阈值：超过 3px 才视为真正拖动，避免点击抖动污染 history
    if (!state.laneDragMoved && Math.hypot(dx, dy) < 3) {
      return;
    }
    if (!state.laneDragMoved) {
      pushHistory();
      state.laneDragMoved = true;
    }
    // 增量式平移所有选中线的 points_image（跨 kind 也一起平移）
    const selected = getSelectedLanes();
    for (const lane of selected) {
      if (!lane.points_image) continue;
      for (const point of lane.points_image) {
        point[0] += dx;
        point[1] += dy;
      }
    }
    state.laneDragLastImage = imagePoint;
    refreshDirtyState();
    render();
    scheduleProjectionRefresh();
    return;
  }

  if (state.boxSelecting) {
    const rect = dom.canvas.getBoundingClientRect();
    state.boxSelectCurrent = {
      screen: [event.clientX - rect.left, event.clientY - rect.top],
      image: imagePoint,
    };
    render();
  }
}

function handleCanvasMouseUp() {
  if (state.boxSelecting) {
    applyBoxSelection();
    state.boxSelecting = false;
    state.boxSelectStart = null;
    state.boxSelectCurrent = null;
    state.boxSelectBaseIds = [];
    updateSelectionModeHint();
    render();
    endCanvasPointerSession();
    return;
  }
  if (state.draggingPoint) {
    state.draggingPoint = false;
    updateLaneList();
    updateSelectionPanel();
    updateAttrInputs();
    refreshDirtyState();
    scheduleProjectionRefresh(0);
    setStatus('已更新点位置');
    endCanvasPointerSession();
  }
  if (state.laneDragging) {
    const moved = state.laneDragMoved;
    state.laneDragging = false;
    state.laneDragLastImage = null;
    state.laneDragMoved = false;
    if (moved) {
      finalizeMutation(`已平移 ${state.selectedLaneIds.length} 条 lane`);
    }
    endCanvasPointerSession();
  }
  if (state.panning) {
    state.panning = false;
    state.panButton = null;
    if (state.mode === 'pan') {
      setMode(state.panResumeMode ?? 'view');
    }
    state.panResumeMode = null;
  }
  state.panStart = null;
  endCanvasPointerSession();
}

function handleCanvasDoubleClick(event) {
  if (!state.clipPayload) {
    return;
  }
  event.preventDefault();
  const imagePoint = screenToImage(event.clientX, event.clientY);
  const hit = findHit(imagePoint);
  if (hit.segment) {
    insertPointOnSegment(imagePoint, hit.segment);
    return;
  }
  if (hit.point) {
    return;
  }
  createLane(imagePoint);
}

function handleCanvasWheel(event) {
  if (!state.currentImage) {
    return;
  }
  event.preventDefault();
  const rect = dom.canvas.getBoundingClientRect();
  const cursorX = event.clientX - rect.left;
  const cursorY = event.clientY - rect.top;
  const scaleFactor = event.deltaY < 0 ? 1.1 : 0.9;
  const nextScale = Math.min(20, Math.max(0.05, state.view.scale * scaleFactor));
  const imageX = (cursorX - state.view.offsetX) / state.view.scale;
  const imageY = (cursorY - state.view.offsetY) / state.view.scale;
  state.view.scale = nextScale;
  state.view.offsetX = cursorX - imageX * nextScale;
  state.view.offsetY = cursorY - imageY * nextScale;
  render();
}

function attachAttrInputHandlers() {
  dom.instanceIdInput.addEventListener('change', () => {
    const lane = getActiveLane();
    if (!lane || state.selectedLaneIds.length !== 1) {
      return;
    }
    // active lane 的 kind 来自 ref，避免误改另一 kind 的同 id lane
    const activeRef = decodeRef(state.activeLaneId);
    if (!activeRef) {
      return;
    }
    try {
      const nextId = validateInstanceId(dom.instanceIdInput.value);
      pushHistory();
      const previousId = lane.instance_id;
      lane.instance_id = nextId;
      replaceLaneIdInGroups(previousId, nextId);
      const newRef = encodeRef(activeRef.kind, nextId);
      state.activeLaneId = newRef;
      state.selectedLaneIds = [newRef];
      finalizeMutation(`已更新 ${activeRef.kind} instance id 为 ${nextId}`);
    } catch (error) {
      setStatus(error.message);
      dom.instanceIdInput.value = String(lane.instance_id);
    }
  });

  for (const [input, key] of [
    [dom.laneClassInput, 'class'],
    [dom.laneSubclassInput, 'subclass'],
    [dom.laneColorInput, 'color'],
    [dom.laneOrientationInput, 'orientation'],
  ]) {
    input.addEventListener('change', () => {
      const lanes = getSelectedLanes();
      if (!lanes.length || !input.value) {
        updateAttrInputs();
        return;
      }
      pushHistory();
      for (const lane of lanes) {
        lane[key] = input.value;
      }
      finalizeMutation(`已更新 ${lanes.length} 条 lane 的 ${key}`);
    });
  }

  dom.groupTypeInput.addEventListener('change', applyGroupTypeChange);
  dom.createGroupBtn.addEventListener('click', createGroupFromSelection);
  dom.deleteGroupBtn.addEventListener('click', deleteSelectedGroup);
}

function attachCanvasHandlers() {
  dom.canvas.addEventListener('mousedown', handleCanvasMouseDown);
  dom.canvas.addEventListener('mousemove', handleCanvasMouseMove);
  dom.canvas.addEventListener('mouseup', handleCanvasMouseUp);
  dom.canvas.addEventListener('mouseleave', handleCanvasMouseUp);
  dom.canvas.addEventListener('auxclick', (event) => event.preventDefault());
  dom.canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });
  dom.canvas.addEventListener('dblclick', handleCanvasDoubleClick);
  dom.canvas.addEventListener('wheel', handleCanvasWheel, { passive: false });
}

function attachGridResizers() {
  const grid = document.querySelector('.workspace-grid');
  if (!grid) return;
  const resizers = grid.querySelectorAll('.grid-resizer');
  if (!resizers.length) return;

  let dragging = null; // { resizer, startX, startLeftWidth, startRightWidth, grid }
  let rafId = 0;

  const MIN_LEFT = 300;
  const MIN_RIGHT = 360;
  const MAX_RIGHT = 640;

  const onMove = (event) => {
    if (!dragging) return;
    event.preventDefault();
    const dx = event.clientX - dragging.startX;
    const which = dragging.resizer.dataset.resizer;
    let cols;
    if (which === 'left') {
      // 左栏上限为容器宽度的 50%，防止挤占中间画布
      const maxLeft = dragging.grid.clientWidth * 0.5;
      const newLeft = Math.min(maxLeft, Math.max(MIN_LEFT, dragging.startLeftWidth + dx));
      cols = `${newLeft}px 6px minmax(0, 1fr) 6px ${dragging.startRightWidth}px`;
    } else {
      const newRight = Math.min(MAX_RIGHT, Math.max(MIN_RIGHT, dragging.startRightWidth - dx));
      cols = `${dragging.startLeftWidth}px 6px minmax(0, 1fr) 6px ${newRight}px`;
    }
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      grid.style.gridTemplateColumns = cols;
      // canvas 像素尺寸需同步更新，否则拖动画布时出现残影
      resizeCanvas();
      rafId = 0;
    });
  };

  const onUp = () => {
    if (!dragging) return;
    dragging.resizer.classList.remove('dragging');
    grid.classList.remove('resizing');
    dragging = null;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    // 拖拽结束后再同步一次，确保最终状态正确
    resizeCanvas();
  };

  resizers.forEach((resizer) => {
    resizer.addEventListener('mousedown', (event) => {
      event.preventDefault();
      const rect = grid.getBoundingClientRect();
      // 读取当前实际宽度（getComputedStyle 解析后的像素值）
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').map((s) => s.trim());
      const startLeftWidth = parseFloat(cols[0]) || 360;
      const startRightWidth = parseFloat(cols[4]) || 460;
      dragging = {
        resizer,
        startX: event.clientX,
        startLeftWidth,
        startRightWidth,
        grid,
      };
      resizer.classList.add('dragging');
      grid.classList.add('resizing');
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      void rect; // 保留以防未来需要
    });
  });
}

function attachButtonHandlers() {
  dom.prevDatasetBtn.addEventListener('click', async () => {
    if (!state.availableDatasets.length) {
      return;
    }
    const ids = state.availableDatasets.map((dataset) => dataset.dataset_root);
    const index = ids.indexOf(state.selectedDatasetRoot);
    if (index > 0) {
      await switchDataset(ids[index - 1], null);
    }
  });

  dom.nextDatasetBtn.addEventListener('click', async () => {
    if (!state.availableDatasets.length) {
      return;
    }
    const ids = state.availableDatasets.map((dataset) => dataset.dataset_root);
    const index = ids.indexOf(state.selectedDatasetRoot);
    if (index >= 0 && index < ids.length - 1) {
      await switchDataset(ids[index + 1], null);
    }
  });

  document.getElementById('prevClipBtn').addEventListener('click', async () => {
    if (!state.manifest || !state.manifest.clips.length) {
      return;
    }
    const ids = state.manifest.clips.map((clip) => clip.clip_id);
    const index = ids.indexOf(state.clipId);
    if (index > 0) {
      await loadClip(ids[index - 1]);
    }
  });

  document.getElementById('nextClipBtn').addEventListener('click', async () => {
    if (!state.manifest || !state.manifest.clips.length) {
      return;
    }
    const ids = state.manifest.clips.map((clip) => clip.clip_id);
    const index = ids.indexOf(state.clipId);
    if (index >= 0 && index < ids.length - 1) {
      await loadClip(ids[index + 1]);
    }
  });

  document.getElementById('fitViewBtn').addEventListener('click', fitView);
  document.getElementById('uploadConfigBtn').addEventListener('click', submitUploadConfig);
  document.getElementById('reloadBtn').addEventListener('click', async () => {
    if (state.clipId != null) {
      await loadClip(state.clipId, { keepView: true });
    }
  });
  document.getElementById('saveBtn').addEventListener('click', saveCurrentClip);
  dom.undoBtn.addEventListener('click', undo);
  dom.redoBtn.addEventListener('click', redo);
  dom.showAllBtn.addEventListener('click', () => setVisibilityMode('all'));
  dom.showSelectedOnlyBtn.addEventListener('click', () => setVisibilityMode('selected-only'));
  dom.hideSelectedBtn.addEventListener('click', hideSelectedLanes);
  dom.lockUnselectedBtn.addEventListener('click', lockUnselectedLanes);
  dom.unlockAllBtn.addEventListener('click', unlockAllLanes);
  document.getElementById('addLaneBtn').addEventListener('click', createLane);
  document.getElementById('deleteLaneBtn').addEventListener('click', deleteSelectedLanes);
  document.getElementById('appendHeadBtn').addEventListener('click', () => {
    if (!getActiveLane()) {
      setStatus('请先选中一个活动 lane');
      return;
    }
    setMode('append-head');
  });
  document.getElementById('appendTailBtn').addEventListener('click', () => {
    if (!getActiveLane()) {
      setStatus('请先选中一个活动 lane');
      return;
    }
    setMode('append-tail');
  });
  document.getElementById('finishModeBtn').addEventListener('click', () => setMode('view'));
  document.getElementById('deletePointBtn').addEventListener('click', deleteSelectedPoint);
  document.getElementById('trimHeadBtn').addEventListener('click', () => trimLane('head'));
  document.getElementById('trimTailBtn').addEventListener('click', () => trimLane('tail'));
  document.getElementById('splitLaneBtn').addEventListener('click', splitSelectedLane);
  dom.connectJunctionBtn?.addEventListener('click', toggleJunctionConnectMode);
  document.getElementById('moveUpBtn').addEventListener('click', () => translateSelection(0, -getMoveStep()));
  document.getElementById('moveDownBtn').addEventListener('click', () => translateSelection(0, getMoveStep()));
  document.getElementById('moveLeftBtn').addEventListener('click', () => translateSelection(-getMoveStep(), 0));
  document.getElementById('moveRightBtn').addEventListener('click', () => translateSelection(getMoveStep(), 0));
  document.getElementById('rotateLeftBtn').addEventListener('click', () => rotateSelection(-getRotateStep()));
  document.getElementById('rotateRightBtn').addEventListener('click', () => rotateSelection(getRotateStep()));
  dom.openDatasetBtn.addEventListener('click', async () => {
    try {
      await openDataset(dom.datasetRootInput.value, state.selectedDatasetRoot, state.clipId);
    } catch (error) {
      setStatus(error.message);
      console.error(error);
    }
  });
  dom.autosaveToggle.addEventListener('change', () => {
    state.autosaveEnabled = dom.autosaveToggle.checked;
    if (!state.autosaveEnabled) {
      cancelAutosave();
    } else {
      scheduleAutosave('启用自动保存');
    }
    recordAudit(state.autosaveEnabled ? '开启自动保存' : '关闭自动保存', 'info');
  });
  dom.moveStepInput.addEventListener('change', () => updateSettingNumber('moveStep', dom.moveStepInput.value));
  dom.moveStepFastInput.addEventListener('change', () => updateSettingNumber('moveStepFast', dom.moveStepFastInput.value));
  dom.rotateStepInput.addEventListener('change', () => updateSettingNumber('rotateStep', dom.rotateStepInput.value));
  dom.rotateStepFastInput.addEventListener('change', () => updateSettingNumber('rotateStepFast', dom.rotateStepFastInput.value));
  dom.densifyStepMetersInput.addEventListener('change', () => updateSettingNumber('densifyStepMeters', dom.densifyStepMetersInput.value));
  dom.densifyMinTailMetersInput.addEventListener('change', () => updateSettingNumber('densifyMinTailMeters', dom.densifyMinTailMetersInput.value));
  dom.resetSettingsBtn.addEventListener('click', resetSettings);
  dom.refreshProjectionBtn.addEventListener('click', async () => {
    await refreshProjectionPreview({ cacheBust: true });
  });
  dom.openProjectionBtn.addEventListener('click', async () => {
    await openProjectionModal();
  });
  dom.closeProjectionModalBtn.addEventListener('click', () => closeProjectionModal());
  dom.resetProjectionViewBtn.addEventListener('click', () => resetProjectionModalView());
  dom.projectionModal?.addEventListener('click', (event) => {
    if (event.target === dom.projectionModal || event.target.classList?.contains('projection-modal-backdrop')) {
      closeProjectionModal();
    }
  });
  document.querySelectorAll('[data-shortcut-action]').forEach((button) => {
    button.addEventListener('click', () => beginShortcutCapture(button.dataset.shortcutAction));
  });
}

function attachSelectHandlers() {
  dom.annotationKindInput?.addEventListener('change', () => {
    convertSelectionKind(dom.annotationKindInput.value);
  });

  // 子数据集 combobox 的事件由 datasetCombobox.attach() 统一管理
  datasetCombobox.attach();

  dom.clipSelect.addEventListener('change', async () => {
    if (dom.clipSelect.value) {
      await loadClip(Number(dom.clipSelect.value));
    }
  });

  dom.layerSelect.addEventListener('change', async () => {
    const selected = dom.layerSelect.value;
    if (selected.endsWith('_full')) {
      // 切换到全景数据集：{基准根}/{全景图层目录}，伪 clip_id=0。
      // 基准根按模式选择：clip 模式用当前数据集根；全景模式下当前根已是全景目录，
      // 必须用后端下发的 parent_dataset_root（父 collect 根），否则拼出不存在的路径
      // 导致 switchDataset 失败、下拉回弹（"永远弹回原值"的根因）
      const layer = selected.slice(0, -'_full'.length);
      const datasetRoot = isFullmapDataset()
        ? ((state.manifest && state.manifest.parent_dataset_root) || '')
        : getCurrentDatasetRoot();
      if (datasetRoot) {
        const separator = /[\\/]$/.test(datasetRoot) ? '' : '/';
        await switchDataset(`${datasetRoot}${separator}${layer}`, 0);
        // 失败时 manifest 未变，恢复下拉显示；成功时 populateLayerSelect 已对齐
        dom.layerSelect.value = state.currentLayer;
      }
      return;
    }
    // 选中 clip 图层（非 _full）：
    // - 当前在 clip：同数据集内换图层
    // - 当前在全景：切回父根数据集（bug2 终版：从全景回 clip 的入口）
    if (isFullmapDataset()) {
      const parentRoot = (state.manifest && state.manifest.parent_dataset_root) || '';
      if (parentRoot) {
        // 切回父根切割数据集，default 回 clip_0000，图层记忆交给 populateLayerSelect
        await switchDataset(parentRoot, null);
        // 切回后 populateLayerSelect 会按本数据集记忆恢复图层；显式覆盖为目标图层
        if (selected !== state.currentLayer) {
          state.currentLayer = selected;
          rememberLayerForDataset(selected);
          dom.layerSelect.value = state.currentLayer;
          if (state.clipId != null) {
            await loadClip(state.clipId, { keepView: true });
          } else {
            await loadImage();
            render();
          }
        }
      }
      return;
    }
    // 缺陷1 修复：先在旧图层作用域下保存脏编辑，再切到新图层加载
    if (state.clipPayload && state.dirty && state.autosaveEnabled && !state.isSaving) {
      const previousLayer = state.currentLayer;
      await saveCurrentClip({ source: 'autosave', reason: `切换到图层 ${selected}`, poseSource: poseSourceForLayer(previousLayer) });
    }
    state.currentLayer = selected;
    rememberLayerForDataset(state.currentLayer);
    // 图层即切分来源：切换后需重新加载对应的 *_lanes.json 与 BEV 图
    if (state.clipId != null) {
      await loadClip(state.clipId, { keepView: true });
    } else {
      await loadImage();
      render();
    }
  });

  dom.laneList.addEventListener('change', () => {
    // option value 已是 ref 字符串（kind:id），直接传入 setSelection
    const refs = [...dom.laneList.selectedOptions].map((option) => option.value);
    const activeRef = refs[refs.length - 1] ?? null;
    setSelection(refs, activeRef, null);
  });

  dom.overlayOpacityInput.addEventListener('input', () => setLayerOpacity(dom.overlayOpacityInput.value));
  dom.datasetRootInput.addEventListener('keydown', async (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      try {
        await openDataset(dom.datasetRootInput.value, state.selectedDatasetRoot, state.clipId);
      } catch (error) {
        setStatus(error.message);
        console.error(error);
      }
    }
  });
  dom.miniMapCanvas.addEventListener('click', (event) => {
    if (!state.currentImage) {
      return;
    }
    const rect = dom.miniMapCanvas.getBoundingClientRect();
    const width = dom.miniMapCanvas.clientWidth;
    const height = dom.miniMapCanvas.clientHeight;
    const scale = Math.min(width / state.currentImage.width, height / state.currentImage.height);
    const drawWidth = state.currentImage.width * scale;
    const drawHeight = state.currentImage.height * scale;
    const offsetX = (width - drawWidth) / 2;
    const offsetY = (height - drawHeight) / 2;
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    const imageX = Math.min(state.currentImage.width, Math.max(0, (localX - offsetX) / scale));
    const imageY = Math.min(state.currentImage.height, Math.max(0, (localY - offsetY) / scale));
    centerViewOnImagePoint([imageX, imageY]);
    recordAudit('通过缩略导航移动视野', 'info');
  });
}

function handleVisibilityShortcuts(event) {
  if (eventMatchesShortcut(event, 'showAll')) {
    event.preventDefault();
    setVisibilityMode('all');
    return true;
  }
  if (!state.selectedLaneIds.length) {
    return false;
  }
  if (eventMatchesShortcut(event, 'hideSelected')) {
    event.preventDefault();
    hideSelectedLanes();
    return true;
  }
  if (eventMatchesShortcut(event, 'lockUnselected')) {
    event.preventDefault();
    lockUnselectedLanes();
    return true;
  }
  return false;
}

function handleTransformShortcuts(event) {
  if (!state.selectedLaneIds.length) {
    return false;
  }
  const moveStep = getMoveStep(event.shiftKey);
  const rotateStep = getRotateStep(event.shiftKey);
  if (eventMatchesShortcut(event, 'moveUp')) {
    event.preventDefault();
    translateSelection(0, -moveStep);
    return true;
  }
  if (eventMatchesShortcut(event, 'moveDown')) {
    event.preventDefault();
    translateSelection(0, moveStep);
    return true;
  }
  if (eventMatchesShortcut(event, 'moveLeft')) {
    event.preventDefault();
    translateSelection(-moveStep, 0);
    return true;
  }
  if (eventMatchesShortcut(event, 'moveRight')) {
    event.preventDefault();
    translateSelection(moveStep, 0);
    return true;
  }
  if (eventMatchesShortcut(event, 'rotateLeft')) {
    event.preventDefault();
    rotateSelection(-rotateStep);
    return true;
  }
  if (eventMatchesShortcut(event, 'rotateRight')) {
    event.preventDefault();
    rotateSelection(rotateStep);
    return true;
  }
  return false;
}

function attachKeyboardHandlers() {
  window.addEventListener('keydown', async (event) => {
    if (shouldIgnoreKeyboard(event)) {
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      await saveCurrentClip();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault();
      undo();
      return;
    }
    if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') || ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'z')) {
      event.preventDefault();
      redo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      // Ctrl+A 全选当前 kind 的所有 lane
      const kind = getCurrentKind();
      const allRefs = getSortedLanes(kind).map((lane) => encodeRef(kind, lane.instance_id));
      setSelection(allRefs, allRefs[0] ?? null, null);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
      event.preventDefault();
      copySelectedLanes();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
      event.preventDefault();
      pasteClipboard();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h') {
      event.preventDefault();
      hideSelectedLanes();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'u') {
      event.preventDefault();
      unlockAllLanes();
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      if (dom.projectionModal && !dom.projectionModal.hidden) {
        closeProjectionModal();
        return;
      }
      if (state.junctionConnectMode) {
        setJunctionConnectMode(false);
        return;
      }
      if (isCanvasEditingMode()) {
        setMode('view');
        state.selectedPointIndex = null;
        updateSelectionPanel();
        render();
        setStatus('已退出当前编辑模式');
        return;
      }
      setMode('view');
      state.selectedPointIndex = null;
      updateSelectionPanel();
      render();
      return;
    }

    // 可视化回放模式下，播放快捷键（空格/←/→）由 viewer.js 模块处理，
    // 标注画布快捷键整体旁路（画布此时不可见）
    if (state.pageMode === 'viewer') {
      return;
    }

    if (isCanvasEditingMode()) {
      return;
    }

    if (handleVisibilityShortcuts(event)) {
      return;
    }
    if (handleTransformShortcuts(event)) {
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (state.selectedPointIndex != null && state.activeLaneId != null) {
        deleteSelectedPoint();
      } else {
        deleteSelectedLanes();
      }
      return;
    }
    if (eventMatchesShortcut(event, 'createLane')) {
      event.preventDefault();
      createLane();
      return;
    }
    if (eventMatchesShortcut(event, 'layerRgb')) {
      event.preventDefault();
      await switchLayerByIndex(0);
      return;
    }
    if (eventMatchesShortcut(event, 'layerMapillary')) {
      event.preventDefault();
      await switchLayerByIndex(1);
    }
  });

  window.addEventListener('beforeunload', (event) => {
    stopPresencePolling();
    void leavePresence();
    if (state.dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

function attachProjectionModalHandlers() {
  if (!dom.projectionModalViewport || !dom.projectionModalImage) {
    return;
  }

  dom.projectionModalViewport.addEventListener('wheel', (event) => {
    if (dom.projectionModal.hidden) {
      return;
    }
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    state.projectionModal.scale = Math.min(12, Math.max(0.2, state.projectionModal.scale * factor));
    updateProjectionModalTransform();
  }, { passive: false });

  dom.projectionModalViewport.addEventListener('mousedown', (event) => {
    if (dom.projectionModal.hidden || event.button !== 0) {
      return;
    }
    state.projectionModal.dragging = true;
    state.projectionModal.dragStartX = event.clientX - state.projectionModal.offsetX;
    state.projectionModal.dragStartY = event.clientY - state.projectionModal.offsetY;
    dom.projectionModalViewport.classList.add('dragging');
  });

  window.addEventListener('mousemove', (event) => {
    if (!state.projectionModal.dragging) {
      return;
    }
    state.projectionModal.offsetX = event.clientX - state.projectionModal.dragStartX;
    state.projectionModal.offsetY = event.clientY - state.projectionModal.dragStartY;
    updateProjectionModalTransform();
  });

  window.addEventListener('mouseup', () => {
    if (!state.projectionModal.dragging) {
      return;
    }
    state.projectionModal.dragging = false;
    dom.projectionModalViewport.classList.remove('dragging');
  });
}

function getUrlDatasetRoot() {
  const params = new URLSearchParams(window.location.search);
  const root = (params.get('root') || params.get('dataset') || '').trim();
  return root || null;
}

// =====================================================================
// 可视化回放模块：实现已拆分至 viewer.js（window.ViewerApp）
// 此处仅保留页面模式切换与依赖注入，回放内部状态不进入全局 state
// =====================================================================
function getViewerDatasetRoot() {
  return (state.selectedDatasetRoot || state.datasetRoot || '').trim();
}

function setPageMode(mode) {
  state.pageMode = mode;
  document.querySelector('.app-shell').dataset.mode = mode;
  dom.annotateModeBtn.classList.toggle('active', mode === 'annotate');
  dom.viewerModeBtn.classList.toggle('active', mode === 'viewer');
  dom.annotateModeBtn.setAttribute('aria-selected', mode === 'annotate' ? 'true' : 'false');
  dom.viewerModeBtn.setAttribute('aria-selected', mode === 'viewer' ? 'true' : 'false');
  if (mode === 'viewer') {
    dom.viewerPanel.hidden = false;
    ViewerApp.enter();
  } else {
    dom.viewerPanel.hidden = true;
    ViewerApp.leave();
    // 画布从 display:none 恢复可见后，需等布局完成再重建位图尺寸，
    // 否则隐藏期间的 resize 可能已把位图破坏，或尺寸仍读取为 0
    requestAnimationFrame(() => {
      resizeCanvas();
      // 隐藏期间若加载过新数据集/clip（fitView 被零尺寸防御跳过），此处补偿适配
      if (state.pendingFitView && state.currentImage) {
        state.pendingFitView = false;
        fitView();
      } else {
        render();
      }
    });
  }
}

function initViewerModule() {
  ViewerApp.init({
    getDatasetRoot: getViewerDatasetRoot,
    getManifest: () => state.manifest,
    fetchJson,
  });
}

function attachViewerHandlers() {
  dom.annotateModeBtn.addEventListener('click', () => setPageMode('annotate'));
  dom.viewerModeBtn.addEventListener('click', () => setPageMode('viewer'));
}

async function init() {
  ensureSessionId();
  initViewerModule();
  attachAttrInputHandlers();
  attachButtonHandlers();
  attachSelectHandlers();
  attachCanvasHandlers();
  attachGridResizers();
  attachKeyboardHandlers();
  attachProjectionModalHandlers();
  attachViewerHandlers();
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  renderSettingsUI();
  setLayerOpacity(1);
  updateHistoryUI();
  updateSelectionModeHint();
  updateVisibilityUI();
  updateSaveMeta();
  updatePreloadUI();
  renderAuditLog();
  recordAudit('Lane Studio 已就绪', 'info');
  // 从 pipeline 页面跳转进入时 URL 携带数据路径（?root=...），自动加载该数据集
  const urlDatasetRoot = getUrlDatasetRoot();
  if (urlDatasetRoot) {
    try {
      await openDataset(urlDatasetRoot);
    } catch (error) {
      setStatus(error.message);
      console.error(error);
    }
    return;
  }
  try {
    await loadManifest();
    if (state.manifest?.dataset_loaded && state.manifest.clips.length) {
      await loadClip(state.manifest.clips[0].clip_id);
    } else {
      setStatus('请填写数据路径并点击“加载数据”');
    }
  } catch (error) {
    setStatus(error.message);
    console.error(error);
  }
}

init();