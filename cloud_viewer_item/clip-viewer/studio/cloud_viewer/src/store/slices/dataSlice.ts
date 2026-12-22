/**
 * data slice —— 数据路径 / 版本 / Profile / 索引 / 文件树 / 自定义标定
 *
 * <p>映射自 ViewerPage 共享 useState（路径/版本/Profile/扫描/文件树/索引/标定）。
 * source 存为 state（非派生 selector）：deriveSource 纯函数在相关 action 内同步重算，
 * 避免 selector 每渲染返回新对象导致 useStore 无限重渲染。
 *
 * @module store/slices/dataSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type {
  DataSource,
  DatasetIndex,
  EntrySource,
  ProfileInfo,
  TreeNode,
  VersionInfo,
} from '../../types'
import type { ViewerState } from '../viewerStore'

/** 自定义标定覆盖（仅当前 clip 的内存态；换 clip 重置，页面刷新即清除） */
export interface CustomCalib {
  fileName: string
  data: Record<string, unknown>
}

/** 数据态字段（初始工厂与 resetData 共用） */
interface DataState {
  /** 入口数据源（外部平台跳转：label / standard / dataset；null = 默认 clip 手动流程） */
  entrySource: EntrySource | null
  /** clip 根路径（输入路径；standard 入口预填） */
  rootPath: string
  /** 可用版本列表 */
  versions: VersionInfo[]
  /** 可用 Profile 列表 */
  profiles: ProfileInfo[]
  /** 选中版本目录名 */
  selectedVersion: string
  /** 选中 Profile 名称 */
  selectedProfile: string
  /** 扫描版本中 */
  scanning: boolean
  /** 物理文件树 */
  treeRoots: TreeNode[]
  /** 数据集索引（相机 + Lidar + 帧列表） */
  datasetIndex: DatasetIndex | null
  /** 索引加载中 */
  loading: boolean
  /** 自定义标定覆盖 */
  customCalib: CustomCalib | null
  /** 统一数据源（label 直取 / clip 派生；action 内同步重算） */
  source: DataSource | null
}

/** 数据 actions */
interface DataActions {
  setEntrySource: (entrySource: EntrySource | null) => void
  setRootPath: (rootPath: string) => void
  setVersions: (versions: VersionInfo[]) => void
  setProfiles: (profiles: ProfileInfo[]) => void
  setSelectedVersion: (version: string) => void
  setSelectedProfile: (profile: string) => void
  setScanning: (scanning: boolean) => void
  setTreeRoots: (treeRoots: TreeNode[]) => void
  setDatasetIndex: (datasetIndex: DatasetIndex | null) => void
  setLoading: (loading: boolean) => void
  setCustomCalib: (customCalib: CustomCalib | null) => void
  /** 直写 source（派生重算之外的显式覆盖入口） */
  setSource: (source: DataSource | null) => void
  /** 换 clip 重置数据态（保留当前 entrySource） */
  resetData: () => void
}

export type DataSlice = DataState & DataActions

/**
 * 统一数据源派生（逐行镜像 ViewerPage source useMemo）：
 * label 入口直取；standard/默认 clip 流程由路径/版本/Profile 派生，任一缺失返回 null。
 * 纯函数，可独立单测。
 */
export function deriveSource(
  entrySource: EntrySource | null,
  rootPath: string,
  selectedVersion: string,
  selectedProfile: string,
): DataSource | null {
  if (entrySource?.kind === 'label') return entrySource
  if (!rootPath || !selectedVersion || !selectedProfile) return null
  return { kind: 'clip', clipRoot: rootPath, version: selectedVersion, profile: selectedProfile }
}

/** 初始数据态（entrySource 决定 rootPath 预填与 source 派生） */
function initialDataState(entrySource: EntrySource | null): DataState {
  const rootPath = entrySource?.kind === 'standard' ? entrySource.clipRoot : ''
  return {
    entrySource,
    rootPath,
    versions: [],
    profiles: [],
    selectedVersion: '',
    selectedProfile: '',
    scanning: false,
    treeRoots: [],
    datasetIndex: null,
    loading: false,
    customCalib: null,
    source: deriveSource(entrySource, rootPath, '', ''),
  }
}

/** data slice 工厂（entrySource 注入初始态） */
export function createDataSlice(
  entrySource: EntrySource | null,
): StateCreator<ViewerState, [], [], DataSlice> {
  return (set) => ({
    ...initialDataState(entrySource),
    setEntrySource: (next) =>
      set((s) => ({
        entrySource: next,
        source: deriveSource(next, s.rootPath, s.selectedVersion, s.selectedProfile),
      })),
    setRootPath: (rootPath) =>
      set((s) => ({
        rootPath,
        source: deriveSource(s.entrySource, rootPath, s.selectedVersion, s.selectedProfile),
      })),
    setVersions: (versions) => set({ versions }),
    setProfiles: (profiles) => set({ profiles }),
    setSelectedVersion: (selectedVersion) =>
      set((s) => ({
        selectedVersion,
        source: deriveSource(s.entrySource, s.rootPath, selectedVersion, s.selectedProfile),
      })),
    setSelectedProfile: (selectedProfile) =>
      set((s) => ({
        selectedProfile,
        source: deriveSource(s.entrySource, s.rootPath, s.selectedVersion, selectedProfile),
      })),
    setScanning: (scanning) => set({ scanning }),
    setTreeRoots: (treeRoots) => set({ treeRoots }),
    setDatasetIndex: (datasetIndex) => set({ datasetIndex }),
    setLoading: (loading) => set({ loading }),
    setCustomCalib: (customCalib) => set({ customCalib }),
    setSource: (source) => set({ source }),
    resetData: () => set((s) => initialDataState(s.entrySource)),
  })
}