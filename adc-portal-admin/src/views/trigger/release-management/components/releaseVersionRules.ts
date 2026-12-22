import type { TriggerConfigVersionVO, TriggerDefVO } from '@/api/trigger/config'

const toText = (value: unknown) => (value == null ? '' : String(value))

/** 发布校验必须使用版本快照，不能读取规则当前态。 */
export const getReleaseVersionRules = (version?: TriggerConfigVersionVO): TriggerDefVO[] => {
  const triggers = version?.configJson?.triggers
  const snapshotRules = Array.isArray(triggers)
    ? triggers
        .map((item: unknown): TriggerDefVO | undefined => {
          if (typeof item === 'string') return { triggerId: item, name: '-' }
          if (!item || typeof item !== 'object') return undefined
          const rule = item as Record<string, unknown>
          const triggerId = toText(rule.triggerId || rule.trigger_id || rule.id)
          if (!triggerId) return undefined
          return {
            triggerId,
            name: toText(rule.name || rule.triggerName || rule.trigger_name) || '-',
            description: toText(rule.description),
            triggerType: toText(rule.triggerType || rule.trigger_type || rule.type),
            priority: toText(rule.priority),
            ownerTeam: toText(rule.ownerTeam || rule.owner_team),
            status: toText(rule.status)
          }
        })
        .filter((item): item is TriggerDefVO => !!item)
    : []

  const snapshotMap = new Map(snapshotRules.map((rule) => [rule.triggerId, rule]))
  const triggerIds = version?.triggerIds?.length
    ? version.triggerIds
    : snapshotRules.map((rule) => rule.triggerId)
  return triggerIds.map(
    (triggerId) => snapshotMap.get(triggerId) || { triggerId, name: '-' }
  )
}
