// Custom fallback chains on the Model Hub. The profile list already carries
// each chain's routing preset; `enabled_model_ids` is the read-only set of
// catalog models switched on in that chain. Built-in chains (the Default
// profile) stay out of the filter and the badges.

export interface HubProfileRecord {
  id?: number | null
  name?: string | null
  emoji?: string | null
  color?: string | null
  type?: string | null
  routing_strategy?: string | null
  enabled_model_ids?: readonly number[] | null
}

export interface HubProfileView {
  id: number
  name: string
  emoji: string
  color: string
  /** Null means the chain inherits the global routing strategy. */
  strategy: string | null
  /** Virtual router id, `auto:<name>`, lowercased the same way the server lists it. */
  virtualModel: string
  enabledModelIds: readonly number[]
}

const DEFAULT_COLOR = '#6366f1'

function enabledIds(value: readonly unknown[] | null | undefined): number[] {
  if (!Array.isArray(value)) return []
  const ids: number[] = []
  for (const id of value) {
    if (typeof id === 'number' && Number.isInteger(id) && !ids.includes(id)) ids.push(id)
  }
  return ids
}

function profileColor(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_COLOR
  const color = value.trim()
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_COLOR
}

export function hubProfileViews(profiles: readonly HubProfileRecord[] | null | undefined): HubProfileView[] {
  if (!Array.isArray(profiles)) return []
  const views: HubProfileView[] = []
  for (const profile of profiles) {
    if (!profile || profile.type !== 'custom') continue
    if (typeof profile.id !== 'number' || !Number.isInteger(profile.id)) continue
    const name = typeof profile.name === 'string' ? profile.name.trim() : ''
    if (!name) continue
    const ids = enabledIds(profile.enabled_model_ids)
    views.push({
      id: profile.id,
      name,
      emoji: typeof profile.emoji === 'string' ? profile.emoji.trim() : '',
      color: profileColor(profile.color),
      strategy: typeof profile.routing_strategy === 'string' && profile.routing_strategy.trim()
        ? profile.routing_strategy.trim()
        : null,
      virtualModel: `auto:${name.toLowerCase()}`,
      enabledModelIds: ids,
    })
  }
  return views
}

/** Custom profiles that include this model, in list order. */
export function profilesForModel(modelId: number, profiles: readonly HubProfileView[]): HubProfileView[] {
  return profiles.filter(profile => profile.enabledModelIds.includes(modelId))
}
