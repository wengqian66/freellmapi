// Read-only Model Hub view model. Catalog rows, live routing scores, observed
// traffic, and key health are joined here so the page only filters and draws.
//
// Configured-provider health treats an enabled key as healthy when its status
// is "healthy", or when status is "unknown" with no health error and a passing
// last check. The keys API reports "unknown" for that second case: the probe
// succeeded (verificationBasis inference_verified, or lastHealthyAt equal to
// lastCheckedAt) and lastHealthError is empty. Explicit failures stay unhealthy.

import { platformColors } from '@/lib/routing'

export type HubScope = 'configured' | 'all'
export type HubMetric = 'score' | 'intelligence' | 'speed' | 'reliability' | 'context'
export type HubSortKey = 'name' | 'score' | 'intelligence' | 'speed' | 'reliability' | 'context' | 'latency' | 'success'
export type HubStatusKey = 'ok' | 'cooldown' | 'retired' | 'safety' | 'failing' | 'partial' | 'disabled'

export interface HubKeyInput {
  platform?: string | null
  enabled?: boolean
  keyless?: boolean
  status?: string | null
  lastHealthError?: string | null
  verificationBasis?: string | null
  lastHealthyAt?: string | null
  lastCheckedAt?: string | null
  cooldowns?: readonly { modelId?: string | null; remainingMs?: number | null }[] | null
}

export interface HubCatalogRow {
  modelDbId: number
  platform: string
  modelId: string
  displayName?: string | null
  canonicalId?: string | null
  groupKey?: string | null
  keyCount?: number | null
  enabled?: boolean
  retiredUpstream?: boolean
  disabledByRetirement?: boolean
  retiredReason?: string | null
  sizeLabel?: string | null
  supportsVision?: boolean
  supportsTools?: boolean
  reasoning?: {
    efforts?: readonly string[] | null
    thinkingBudget?: { min?: number | null; max?: number | null } | null
  } | null
  contextWindow?: number | null
  /** Provider output ceiling from the server's sampling policy, when one exists. */
  maxTokensCap?: number | null
  intelligenceRank?: number | null
  speedRank?: number | null
  rpmLimit?: number | null
  rpdLimit?: number | null
  tpmLimit?: number | null
  tpdLimit?: number | null
  monthlyTokenBudget?: string | null
  priority?: number | null
  source?: string | null
}

export interface HubScoreInput {
  modelDbId: number
  score?: number | null
  reliability?: number | null
  speed?: number | null
  intelligence?: number | null
  headroom?: number | null
  rateLimit?: number | null
  totalRequests?: number | null
}

export interface HubAnalyticsInput {
  platform: string
  modelId: string
  requests?: number | null
  successRate?: number | null
  avgLatencyMs?: number | null
  totalInputTokens?: number | null
  totalOutputTokens?: number | null
}

export interface HubUsageWindow {
  used: number
  limit: number
}

export interface HubRateLimitInput {
  modelDbId: number
  rpm?: { used?: number | null; limit?: number | null } | null
  rpd?: { used?: number | null; limit?: number | null } | null
  tpm?: { used?: number | null; limit?: number | null } | null
}

export interface HubUsage {
  rpm: HubUsageWindow | null
  rpd: HubUsageWindow | null
  tpm: HubUsageWindow | null
}

export interface HubModel {
  id: number
  platform: string
  modelId: string
  pinned: string
  name: string
  unifiedId: string | null
  keyless: boolean
  configured: boolean
  enabled: boolean
  retired: boolean
  retiredReason: string | null
  safety: boolean
  cooldown: { remainingMs: number | null } | null
  status: HubStatusKey
  vision: boolean
  tools: boolean
  reasoningEfforts: string[] | null
  /** Published thinking-budget ceiling, when this model honors one. */
  thinkingBudgetMax: number | null
  /** Upstream max_tokens ceiling for this provider, when the server knows one. */
  maxTokensCap: number | null
  context: number | null
  tier: string
  intelRank: number | null
  speedRank: number | null
  rpm: number | null
  rpd: number | null
  tpm: number | null
  tpd: number | null
  budget: string
  priority: number | null
  source: string
  score: number | null
  reliability: number | null
  speed: number | null
  intelligence: number | null
  headroom: number | null
  rateLimit: number | null
  scoreSamples: number | null
  requests: number
  successRate: number | null
  latency: number | null
  inTok: number | null
  outTok: number | null
  usage: HubUsage | null
  sharedWith: string[]
}

export interface HubKpis {
  healthyProviders: number
  configuredProviders: number
  providerNames: string[]
  usableModels: number
  best: HubModel | null
  fastest: { platform: string; avgMs: number } | null
  alerts: HubModel[]
}

export interface HubSnapshot {
  rows: HubModel[]
  kpis: HubKpis
}

export interface HubFilters {
  scope: HubScope
  providers: readonly string[] | null
  vision: boolean
  tools: boolean
  hideSafety: boolean
  ctx: number
  search: string
  /** When set, only models enabled in the selected custom profile. */
  profileModelIds?: ReadonlySet<number> | null
}

const ALERT_STATUSES = new Set<HubStatusKey>(['retired', 'disabled', 'cooldown', 'failing', 'partial'])
const OTHER_PALETTE = ['#8a8a93', '#b08a6a', '#6f9a8f', '#9a86a8', '#a39a6a']

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asList<T>(value: readonly T[] | null | undefined): readonly T[] {
  return Array.isArray(value) ? value : []
}

export function isKeyHealthy(key: HubKeyInput | null | undefined): boolean {
  if (!key || key.enabled === false) return false
  if (key.status === 'healthy') return true
  if (key.status && key.status !== 'unknown') return false
  if (key.lastHealthError) return false
  if (key.verificationBasis === 'inference_verified') return true
  return !!key.lastHealthyAt && key.lastHealthyAt === key.lastCheckedAt
}

export function hubProviderColor(platform: string): string {
  return platformColors[platform] ?? OTHER_PALETTE[hash(platform) % OTHER_PALETTE.length]
}

function hash(value: string): number {
  let s = 0
  for (let i = 0; i < value.length; i++) s = (s * 31 + value.charCodeAt(i)) >>> 0
  return s
}

function isSafetyModel(row: HubCatalogRow): boolean {
  const id = String(row.modelId || '').toLowerCase()
  const name = String(row.displayName || '').toLowerCase()
  if (String(row.sizeLabel || '').toLowerCase() === 'safety') return true
  return /guard|safeguard|moderation/.test(id) || /guard/.test(name)
}

function activeCooldown(cooldown: { modelId?: string | null; remainingMs?: number | null }): boolean {
  if (!cooldown.modelId) return false
  return !cooldown.remainingMs || cooldown.remainingMs > 0
}

interface PlatformInfo {
  keyless: boolean
  cooldowns: Map<string, { remainingMs: number | null }>
}

function platformsOf(keys: readonly HubKeyInput[]): Map<string, PlatformInfo> {
  const map = new Map<string, PlatformInfo>()
  for (const key of keys) {
    if (!key?.platform) continue
    let info = map.get(key.platform)
    if (!info) {
      info = { keyless: true, cooldowns: new Map() }
      map.set(key.platform, info)
    }
    if (key.keyless === false) info.keyless = false
    for (const cooldown of key.cooldowns ?? []) {
      if (!cooldown || !activeCooldown(cooldown) || !cooldown.modelId) continue
      info.cooldowns.set(cooldown.modelId, {
        remainingMs: num(cooldown.remainingMs),
      })
    }
  }
  return map
}

function windowOf(value: { used?: number | null; limit?: number | null } | null | undefined): HubUsageWindow | null {
  const used = num(value?.used)
  const limit = num(value?.limit)
  if (used === null || limit === null) return null
  return { used, limit }
}

function statusOf(row: {
  retired: boolean
  enabled: boolean
  cooldown: HubModel['cooldown']
  safety: boolean
  requests: number
  successRate: number | null
}): HubStatusKey {
  if (row.retired) return 'retired'
  if (!row.enabled) return 'disabled'
  if (row.cooldown) return 'cooldown'
  if (row.safety) return 'safety'
  if (row.requests > 0 && row.successRate === 0) return 'failing'
  if (row.requests > 0 && row.successRate !== null && row.successRate < 100) return 'partial'
  return 'ok'
}

export function buildModelHub(input: {
  keys?: readonly HubKeyInput[] | null
  catalog?: readonly HubCatalogRow[] | null
  scores?: readonly HubScoreInput[] | null
  analytics?: readonly HubAnalyticsInput[] | null
  rateLimits?: readonly HubRateLimitInput[] | null
}): HubSnapshot {
  const keys = asList(input.keys)
  const catalog = asList(input.catalog).filter(row => row && (row.keyCount ?? 0) > 0)
  const platforms = platformsOf(keys)
  const scores = new Map(asList(input.scores).filter(Boolean).map(score => [score.modelDbId, score]))
  const analytics = new Map(asList(input.analytics).filter(Boolean).map(row => [`${row.platform}|${row.modelId}`, row]))
  const limits = new Map(asList(input.rateLimits).filter(Boolean).map(row => [row.modelDbId, row]))

  const groupMembers = new Map<string, string[]>()
  for (const row of catalog) {
    const group = row.groupKey || row.canonicalId || row.modelId
    const members = groupMembers.get(group) ?? []
    members.push(row.platform)
    groupMembers.set(group, members)
  }

  const rows = catalog.map((row): HubModel => {
    const info = platforms.get(row.platform) ?? { keyless: false, cooldowns: new Map() }
    const score = scores.get(row.modelDbId)
    const observed = analytics.get(`${row.platform}|${row.modelId}`)
    const limit = limits.get(row.modelDbId)
    const usage: HubUsage | null = limit
      ? { rpm: windowOf(limit.rpm), rpd: windowOf(limit.rpd), tpm: windowOf(limit.tpm) }
      : null
    const hasUsage = !!usage && (usage.rpm || usage.rpd || usage.tpm)
    const retired = row.retiredUpstream === true || row.disabledByRetirement === true
    const safety = isSafetyModel(row)
    const cooldown = info.cooldowns.get(row.modelId) ?? null
    const requests = num(observed?.requests) ?? 0
    const successRate = observed ? num(observed.successRate) : null
    const efforts = (row.reasoning?.efforts ?? []).filter((effort): effort is string => typeof effort === 'string' && effort.length > 0)
    const group = row.groupKey || row.canonicalId || row.modelId
    const sharedWith = [...new Set((groupMembers.get(group) ?? []).filter(platform => platform !== row.platform))]
    const built = {
      id: row.modelDbId,
      platform: row.platform,
      modelId: row.modelId,
      pinned: `${row.platform}:${row.modelId}`,
      name: row.displayName || row.modelId,
      unifiedId: row.canonicalId || null,
      keyless: info.keyless === true,
      configured: info.keyless === false,
      enabled: row.enabled !== false,
      retired,
      retiredReason: row.retiredReason || null,
      safety,
      cooldown,
      vision: row.supportsVision === true,
      tools: row.supportsTools === true,
      reasoningEfforts: efforts.length ? efforts : null,
      thinkingBudgetMax: num(row.reasoning?.thinkingBudget?.max),
      maxTokensCap: num(row.maxTokensCap),
      context: num(row.contextWindow),
      tier: row.sizeLabel || '',
      intelRank: num(row.intelligenceRank),
      speedRank: num(row.speedRank),
      rpm: num(row.rpmLimit),
      rpd: num(row.rpdLimit),
      tpm: num(row.tpmLimit),
      tpd: num(row.tpdLimit),
      budget: row.monthlyTokenBudget || '',
      priority: num(row.priority),
      source: row.source || '',
      score: num(score?.score),
      reliability: num(score?.reliability),
      speed: num(score?.speed),
      intelligence: num(score?.intelligence),
      headroom: num(score?.headroom),
      rateLimit: num(score?.rateLimit),
      scoreSamples: num(score?.totalRequests),
      requests,
      successRate,
      latency: observed ? num(observed.avgLatencyMs) : null,
      inTok: observed ? num(observed.totalInputTokens) : null,
      outTok: observed ? num(observed.totalOutputTokens) : null,
      usage: hasUsage ? usage : null,
      sharedWith,
    }
    return { ...built, status: statusOf(built) }
  })

  return { rows, kpis: computeKpis(keys, rows) }
}

function computeKpis(keys: readonly HubKeyInput[], rows: readonly HubModel[]): HubKpis {
  const health = new Map<string, boolean>()
  for (const key of keys) {
    if (!key?.platform || key.keyless !== false) continue
    health.set(key.platform, (health.get(key.platform) ?? false) || isKeyHealthy(key))
  }
  const providerNames = [...health.keys()]
  const mine = rows.filter(row => row.configured)
  const main = mine.filter(row => row.enabled && !row.retired && !row.safety)
  let best: HubModel | null = null
  let bestScore = -Infinity
  for (const row of main) {
    if (row.score !== null && row.score > bestScore) {
      best = row
      bestScore = row.score
    }
  }

  const latency = new Map<string, { sum: number; weight: number }>()
  for (const row of mine) {
    if (row.latency === null || !row.requests || row.successRate === null || row.successRate <= 0) continue
    const weight = row.requests * row.successRate / 100
    const acc = latency.get(row.platform) ?? { sum: 0, weight: 0 }
    acc.sum += row.latency * weight
    acc.weight += weight
    latency.set(row.platform, acc)
  }
  let fastest: HubKpis['fastest'] = null
  for (const [platform, acc] of latency) {
    if (!acc.weight) continue
    const avgMs = acc.sum / acc.weight
    if (!fastest || avgMs < fastest.avgMs) fastest = { platform, avgMs }
  }

  return {
    healthyProviders: providerNames.filter(name => health.get(name)).length,
    configuredProviders: providerNames.length,
    providerNames,
    usableModels: main.length,
    best,
    fastest,
    alerts: mine.filter(row => ALERT_STATUSES.has(row.status)),
  }
}

export function modelsInScope(rows: readonly HubModel[], scope: HubScope): HubModel[] {
  return scope === 'all' ? rows.filter(() => true) : rows.filter(row => row.configured)
}

export function filterHubModels(rows: readonly HubModel[], filters: HubFilters): HubModel[] {
  const query = filters.search.trim().toLowerCase()
  const allowed = filters.providers
  return modelsInScope(rows, filters.scope).filter(row => {
    if (allowed && !allowed.includes(row.platform)) return false
    if (filters.vision && !row.vision) return false
    if (filters.tools && !row.tools) return false
    if (filters.hideSafety && (row.safety || row.retired || !row.enabled)) return false
    if (filters.profileModelIds && !filters.profileModelIds.has(row.id)) return false
    if (filters.ctx > 0 && !(row.context !== null && row.context >= filters.ctx)) return false
    if (!query) return true
    const hay = `${row.name} ${row.modelId} ${row.platform} ${row.unifiedId ?? ''} ${row.pinned}`.toLowerCase()
    return hay.includes(query)
  })
}

export interface HubProviderChip {
  platform: string
  count: number
  keyless: boolean
}

export function providerChips(rows: readonly HubModel[]): HubProviderChip[] {
  const map = new Map<string, HubProviderChip>()
  for (const row of rows) {
    const chip = map.get(row.platform)
    if (chip) chip.count += 1
    else map.set(row.platform, { platform: row.platform, count: 1, keyless: row.keyless })
  }
  return [...map.values()].sort((a, b) => {
    if (a.keyless !== b.keyless) return a.keyless ? 1 : -1
    return b.count - a.count || a.platform.localeCompare(b.platform)
  })
}

/** Click isolates a provider; clicking the only selected one clears it.
 *  A modifier click (or a click on a second chip) adds and removes. */
export function toggleProviderFilter(
  current: readonly string[] | null,
  platform: string,
  additive: boolean,
): string[] | null {
  if (!current) return [platform]
  if (additive) {
    const next = current.includes(platform) ? current.filter(item => item !== platform) : [...current, platform]
    return next.length ? next : null
  }
  if (current.length === 1 && current[0] === platform) return null
  if (current.includes(platform)) return current.filter(item => item !== platform)
  return [...current, platform]
}

export function metricValue(row: HubModel, metric: HubMetric): number | null {
  switch (metric) {
    case 'score': return row.score
    case 'intelligence': return row.intelligence
    case 'speed': return row.speed
    case 'reliability': return row.reliability
    case 'context': return row.context
  }
}

export function topHubModels(rows: readonly HubModel[], metric: HubMetric, limit = 15): HubModel[] {
  return rows
    .filter(row => metricValue(row, metric) !== null)
    .sort((a, b) => (metricValue(b, metric) ?? 0) - (metricValue(a, metric) ?? 0))
    .slice(0, limit)
}

export function metricCeiling(metric: HubMetric, rows: readonly HubModel[]): number {
  if (metric !== 'context') return 1
  return Math.max(1, ...rows.map(row => row.context ?? 0))
}

export function sortHubModels(rows: readonly HubModel[], key: HubSortKey, direction: 'asc' | 'desc'): HubModel[] {
  const sign = direction === 'asc' ? 1 : -1
  const valueOf = (row: HubModel): number | string | null => {
    switch (key) {
      case 'name': return row.name.toLowerCase()
      case 'score': return row.score
      case 'intelligence': return row.intelligence
      case 'speed': return row.speed
      case 'reliability': return row.reliability
      case 'context': return row.context
      case 'latency': return row.latency
      case 'success': return row.successRate
    }
  }
  return rows.slice().sort((a, b) => {
    const av = valueOf(a)
    const bv = valueOf(b)
    if (av === null && bv === null) return 0
    if (av === null) return 1
    if (bv === null) return -1
    if (typeof av === 'number' && typeof bv === 'number') return sign * (av - bv)
    return sign * String(av).localeCompare(String(bv))
  })
}

// Sample max_tokens for the copied chat-completions body.
//
// The catalog has no output-limit column (the server learns ceilings only
// after a rejection). What each fallback row already carries is the context
// window, the reasoning control (efforts, and a thinking-budget range when
// the model honors one), and — from the server's sampling policy — the
// provider's own max_tokens ceiling. This sizes the sample from those, and
// falls back to the historical 1500 when none of them say otherwise.
//
// Reasoning traces count against max_tokens (Gemini's maxOutputTokens
// includes thoughts; OpenAI-compatible reasoning models do the same). A
// 1500 cap is often spent before any visible answer, so those models get a
// larger sample. A small context window cannot hold that sample: the value
// stays inside the window after the short prompt, and a small window gets a
// fraction of itself rather than the whole thing. The provider ceiling, when
// the server sent one, wins over both.
const FALLBACK_MAX_TOKENS = 1500
const REASONING_MAX_TOKENS = 4096
const ABSOLUTE_MAX_TOKENS = 8192
const MIN_MAX_TOKENS = 16
const PROMPT_RESERVE_TOKENS = 256
const ANSWER_RESERVE_TOKENS = 512
const SMALL_CONTEXT_TOKENS = 8192

export interface MaxTokensInput {
  context?: number | null
  reasoningEfforts?: readonly string[] | null
  thinkingBudgetMax?: number | null
  maxTokensCap?: number | null
}

function positiveInt(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return Math.round(value)
}

/** max_tokens for one model's copied request. Always a positive integer. */
export function suggestedMaxTokens(input: MaxTokensInput): number {
  const context = positiveInt(input.context)
  const thinkingMax = positiveInt(input.thinkingBudgetMax)
  const providerCap = positiveInt(input.maxTokensCap)
  const reasoning = (input.reasoningEfforts ?? []).some(effort => typeof effort === 'string' && effort.length > 0)

  let tokens = FALLBACK_MAX_TOKENS
  if (reasoning) {
    // Cover a published thinking ceiling plus a short answer, but stop at
    // the reasoning sample so a 24k budget does not become a 24k request.
    // No published ceiling (gpt-oss) gets the reasoning sample outright.
    tokens = thinkingMax == null
      ? REASONING_MAX_TOKENS
      : Math.min(REASONING_MAX_TOKENS, Math.max(FALLBACK_MAX_TOKENS, thinkingMax + ANSWER_RESERVE_TOKENS))
  }

  if (context != null) {
    const room = Math.max(MIN_MAX_TOKENS, context - PROMPT_RESERVE_TOKENS)
    tokens = Math.min(tokens, room)
    if (context <= SMALL_CONTEXT_TOKENS) {
      tokens = Math.min(tokens, Math.max(MIN_MAX_TOKENS, Math.floor(context / 4)))
    }
  }

  if (providerCap != null) tokens = Math.min(tokens, providerCap)
  return Math.min(ABSOLUTE_MAX_TOKENS, Math.max(MIN_MAX_TOKENS, tokens))
}

export function postmanRequestBody(pinned: string, maxTokens: number = FALLBACK_MAX_TOKENS): string {
  const tokens = positiveInt(maxTokens) ?? FALLBACK_MAX_TOKENS
  return JSON.stringify({
    model: pinned,
    messages: [{ role: 'user', content: 'Reply with the single word: pong' }],
    max_tokens: Math.min(ABSOLUTE_MAX_TOKENS, Math.max(MIN_MAX_TOKENS, tokens)),
  }, null, 2)
}

/** The request body and the copy button share this string. */
export function postmanRequestBodyFor(model: MaxTokensInput & { pinned: string }): string {
  return postmanRequestBody(model.pinned, suggestedMaxTokens(model))
}

export function formatHubPercent(value: number | null): string {
  if (value === null) return '—'
  return `${Math.round(value * 100)}%`
}

export function formatHubInt(value: number | null): string {
  if (value === null) return '—'
  if (value >= 1_000_000) {
    const scaled = value / 1_000_000
    const text = value % 1_000_000 === 0 ? String(scaled) : scaled.toFixed(2).replace(/\.?0+$/, '')
    return `${text}M`
  }
  if (value >= 1000) return `${Math.round(value / 1000)}K`
  return String(value)
}

export function formatHubMs(value: number | null): string {
  if (value === null) return '—'
  return value >= 10_000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`
}

export function formatHubScore(value: number | null): string {
  if (value === null) return '—'
  return value.toFixed(3)
}

export function statusLabelKey(status: HubStatusKey): string {
  switch (status) {
    case 'ok': return 'modelHub.statusOk'
    case 'cooldown': return 'modelHub.statusCooldown'
    case 'retired': return 'modelHub.statusRetired'
    case 'safety': return 'modelHub.statusSafety'
    case 'failing': return 'modelHub.statusFailing'
    case 'partial': return 'modelHub.statusPartial'
    case 'disabled': return 'modelHub.statusDisabled'
  }
}
