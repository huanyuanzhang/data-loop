import { defineStore } from 'pinia'
import { store } from '@/store'
import { CACHE_KEY } from '@/hooks/web/useCache'

/**
 * 「数据检索圈选 / 数据集版本面板圈选 → 新建数据集」的跨路由草稿。
 *
 * 设计要点（对应 review 结论）：
 * 1. 只存 clipNo，不存完整 ClipVO。消费端本来只用 clipNo 拼 textarea；
 *    存全量对象约 1.5KB/条，3000 条就逼近 sessionStorage 5MB 配额，
 *    只存 clipNo 时 1 万条约 0.27MB。
 * 2. 不删除即读、带 TTL 与 version：原实现「读过即删」，F5 或路由往返后
 *    圈选清单直接消失，且旧草稿结构变更后无法识别。
 * 3. 不用 pinia-plugin-persistedstate 落盘：该插件通过 store.$subscribe 写盘，
 *    pinia 的 $subscribe 默认是 pre flush（异步），且 persistState 内部吞异常，
 *    配额失败无法反馈给用户。这里在 action 内同步写，失败可 catch 并返回 false。
 * 4. 存储 key 带「租户 + 账号」维度：同一标签页内切换账号/租户后，
 *    不会读到上一个人圈选的 clipNo（sessionStorage 只做标签页隔离，账号维度要自己加）。
 */

/** 草稿来源，用于区分入口（同一 key 只有一份，后写覆盖先写） */
export type DatasetClipDraftSource = 'SEARCH' | 'VERSION_PANEL'

/** 读取草稿的结果，区分「没有草稿」与「有但不可用」，便于给出明确提示 */
export type DatasetClipDraftStatus = 'ok' | 'none' | 'expired' | 'stale' | 'invalid'

export const DATASET_CLIP_DRAFT_VERSION = 1
/** 草稿有效期：30 分钟 */
export const DATASET_CLIP_DRAFT_TTL = 30 * 60 * 1000
/** 草稿 key 前缀，实际 key 为 `${前缀}:${租户}:${账号}` */
export const DATASET_CLIP_DRAFT_KEY = 'dataset:create:draft'

export interface PersistedClipDraft {
  version: number
  source: DatasetClipDraftSource
  clipNos: string[]
  createdAt: number
}

export interface DatasetClipDraftState {
  /** 圈选结果：clipNo 列表（已去重、已剔除空值） */
  clipNos: string[]
  source: DatasetClipDraftSource | ''
  createdAt: number
  version: number
}

const hasSessionStorage = () => typeof sessionStorage !== 'undefined'

/**
 * 读取 wsCache 缓存值（格式 { c, e, v }），拿不到就返回 undefined。
 * 这里只读两个字符串/数字，不引入 utils/auth 与 user store 的整条加密依赖链，
 * 保持本模块可被单独加载与验证；取不到时降级为 na/anon，只弱化隔离不报错。
 */
const readCachedValue = (key: string): unknown => {
  try {
    if (typeof localStorage === 'undefined') return undefined
    const raw = localStorage.getItem(key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && 'v' in (parsed as Record<string, unknown>)) {
      return (parsed as Record<string, unknown>).v
    }
    return parsed
  } catch {
    return undefined
  }
}

/**
 * 当前草稿归属：`${tenantId}:${userId}`，任一缺失时回落 na/anon。
 *
 * 缓存形状（与 store/modules/user.ts 的 normalizeUserInfo 对齐）：
 * CACHE_KEY.USER → { permissions, roles, user: { id, avatar, nickname, deptId }, menus }
 * 这里同时兼容扁平写法（直接 { id }），避免缓存结构演进后静默降级成 anon。
 */
export const resolveDraftOwner = (): string => {
  const tenant = readCachedValue(CACHE_KEY.TenantId)
  const cachedUser = readCachedValue(CACHE_KEY.USER) as
    | { id?: number | string; user?: { id?: number | string } }
    | undefined
  const userId = cachedUser?.user?.id ?? cachedUser?.id
  const tenantPart = tenant === undefined || tenant === null || String(tenant).trim() === '' ? 'na' : String(tenant).trim()
  const userPart = userId === undefined || userId === null || String(userId).trim() === '' ? 'anon' : String(userId).trim()
  return `${tenantPart}:${userPart}`
}

/** 实际使用的 sessionStorage key（带租户与账号维度） */
export const resolveDraftStorageKey = (): string => `${DATASET_CLIP_DRAFT_KEY}:${resolveDraftOwner()}`

/**
 * 清空 sessionStorage 中「所有账号 / 租户」的圈选草稿，返回实际删除的 key 数。
 *
 * 为什么必须手动按前缀遍历，而不是像其他缓存那样 `wsCache.delete(key)`：
 * 1. sessionStorage 是浏览器原生 Storage，只提供按「精确 key」的 getItem/removeItem，
 *    没有前缀查询，也没有批量删除；WebStorageCache 同样只能按完整 key 删除。
 * 2. 草稿 key 带 `${tenant}:${user}` 维度（见 resolveDraftStorageKey）。退出登录时
 *    deleteUserCache() 先删掉 user / roleRouters / visitTenantId，旧账号的 tenant、user
 *    已无法还原，因此算不出旧 key —— 只能按公共前缀兜底。
 * 3. 历史版本还用过不带维度的裸 key `dataset:create:draft`，同样被前缀覆盖。
 * 4. 遍历前先收集 key 快照再删除：边读 length 边 removeItem 会让后续元素索引前移，
 *    导致漏删（例如删掉第 0 项后，原第 1 项变成第 0 项而被跳过）。
 * 5. 隐私模式 / 配额异常下访问 sessionStorage 本身可能抛错，这里全部吞掉，
 *    清理草稿只是退出登录的收尾动作，不能反过来阻断退出登录。
 */
const purgeDraftKeys = (): number => {
  if (!hasSessionStorage()) return 0
  let removed = 0
  try {
    const keys: string[] = []
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index)
      if (key && key.startsWith(DATASET_CLIP_DRAFT_KEY)) keys.push(key)
    }
    for (const key of keys) {
      sessionStorage.removeItem(key)
      removed += 1
    }
  } catch (error) {
    console.error('[dataset] 清理全部圈选草稿失败', error)
  }
  return removed
}

/** 清理所有账号 / 租户的圈选草稿（仅 sessionStorage，不依赖 pinia 实例） */
export const clearAllOwners = (): number => purgeDraftKeys()

/** 把 store 内存态恢复为初始值，避免旧账号草稿在本次会话内继续可见 */
const resetDraftState = (state: DatasetClipDraftState) => {
  state.clipNos = []
  state.source = ''
  state.createdAt = 0
  state.version = DATASET_CLIP_DRAFT_VERSION
}

export const useDatasetClipDraftStore = defineStore('datasetClipDraft', {
  state: (): DatasetClipDraftState => ({
    clipNos: [],
    source: '',
    createdAt: 0,
    version: DATASET_CLIP_DRAFT_VERSION
  }),
  getters: {
    /** 有内容且未过期、版本匹配 */
    isUsable: (state) =>
      state.clipNos.length > 0 && state.version === DATASET_CLIP_DRAFT_VERSION && !isExpired(state)
  },
  actions: {
    /**
     * 从 sessionStorage 载入草稿。
     * - 读到但过期 / 版本不符 / 结构非法：清掉并返回对应状态，调用方可提示用户
     */
    hydrate(): DatasetClipDraftStatus {
      if (!hasSessionStorage()) return 'none'
      // 历史版本（无账号维度）的 key 直接丢弃，不做迁移：旧结构是完整 ClipVO 且无 version
      dropLegacyDraft()
      const raw = sessionStorage.getItem(resolveDraftStorageKey())
      if (!raw) {
        this.clear()
        return 'none'
      }
      let parsed: Partial<PersistedClipDraft>
      try {
        parsed = JSON.parse(raw) as Partial<PersistedClipDraft>
      } catch {
        this.clear()
        return 'invalid'
      }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.clipNos)) {
        this.clear()
        return 'invalid'
      }
      if (parsed.version !== DATASET_CLIP_DRAFT_VERSION) {
        this.clear()
        return 'stale'
      }
      const clipNos = normalizeClipNos(parsed.clipNos)
      if (!clipNos.length) {
        this.clear()
        return 'none'
      }
      const createdAt = Number(parsed.createdAt) || 0
      if (createdAt > 0 && Date.now() - createdAt > DATASET_CLIP_DRAFT_TTL) {
        this.clear()
        return 'expired'
      }
      this.clipNos = clipNos
      this.source = parsed.source === 'VERSION_PANEL' ? 'VERSION_PANEL' : 'SEARCH'
      this.createdAt = createdAt
      this.version = DATASET_CLIP_DRAFT_VERSION
      return 'ok'
    },
    /** 写入草稿；失败（配额 / 隐私模式）返回 false，由调用方提示用户 */
    save(clipNos: string[], source: DatasetClipDraftSource): boolean {
      const cleaned = normalizeClipNos(clipNos)
      if (!cleaned.length) return false
      const createdAt = Date.now()
      const payload: PersistedClipDraft = {
        version: DATASET_CLIP_DRAFT_VERSION,
        source,
        clipNos: cleaned,
        createdAt
      }
      try {
        if (!hasSessionStorage()) return false
        sessionStorage.setItem(resolveDraftStorageKey(), JSON.stringify(payload))
      } catch (error) {
        console.error('[dataset] 暂存圈选 Clip 失败', error)
        return false
      }
      this.clipNos = cleaned
      this.source = source
      this.createdAt = createdAt
      this.version = DATASET_CLIP_DRAFT_VERSION
      return true
    },
    /** 清空草稿（内存 + sessionStorage） */
    clear() {
      resetDraftState(this)
      if (!hasSessionStorage()) return
      try {
        sessionStorage.removeItem(resolveDraftStorageKey())
        dropLegacyDraft()
      } catch (error) {
        console.error('[dataset] 清理圈选草稿失败', error)
      }
    },
    /**
     * 清空「所有账号 / 租户」的草稿（内存 + sessionStorage）。
     * 登出、切换账号时由 useCache.deleteUserCache() 调用：此时旧 key 已无法由
     * 当前 tenant/user 推导，必须走 clearAllOwners 的前缀兜底清理。
     * 返回实际删除的 sessionStorage key 数量，便于测试断言。
     */
    clearAllOwners(): number {
      const removed = purgeDraftKeys()
      resetDraftState(this)
      return removed
    }
  }
})

function isExpired(state: DatasetClipDraftState) {
  return state.createdAt > 0 && Date.now() - state.createdAt > DATASET_CLIP_DRAFT_TTL
}

function normalizeClipNos(input: unknown[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of input) {
    const no = typeof raw === 'string' ? raw.trim() : ''
    if (!no || seen.has(no)) continue
    seen.add(no)
    result.push(no)
  }
  return result
}

/** 清掉历史无账号维度的 key（release 曾用 `dataset:create:draft` 裸 key） */
function dropLegacyDraft() {
  if (!hasSessionStorage()) return
  try {
    sessionStorage.removeItem(DATASET_CLIP_DRAFT_KEY)
  } catch {
    // 忽略：清理失败不影响主流程
  }
}

export const useDatasetClipDraftStoreWithOut = () => {
  return useDatasetClipDraftStore(store)
}