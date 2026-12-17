import { describe, expect, it } from 'vitest'
import { filterHubModels, type HubFilters, type HubModel } from './model-hub'
import { hubProfileViews, profilesForModel } from './model-hub-profiles'

const filters: HubFilters = {
  scope: 'all',
  providers: null,
  vision: false,
  tools: false,
  hideSafety: false,
  ctx: 0,
  search: '',
}

function model(id: number): HubModel {
  return {
    id,
    platform: 'groq',
    modelId: `m${id}`,
    pinned: `groq:m${id}`,
    name: `Model ${id}`,
    unifiedId: null,
    keyless: false,
    configured: true,
    enabled: true,
    retired: false,
    retiredReason: null,
    safety: false,
    cooldown: null,
    status: 'ok',
    vision: false,
    tools: false,
    reasoningEfforts: null,
    thinkingBudgetMax: null,
    maxTokensCap: null,
    context: 8000,
    tier: '',
    intelRank: null,
    speedRank: null,
    rpm: null,
    rpd: null,
    tpm: null,
    tpd: null,
    budget: '',
    priority: null,
    source: 'catalog',
    score: null,
    reliability: null,
    speed: null,
    intelligence: null,
    headroom: null,
    rateLimit: null,
    scoreSamples: null,
    requests: 0,
    successRate: null,
    latency: null,
    inTok: null,
    outTok: null,
    usage: null,
    sharedWith: [],
  }
}

describe('hubProfileViews', () => {
  it('keeps custom chains and drops the built-in Default profile', () => {
    const views = hubProfileViews([
      { id: 1, name: 'Default', emoji: '⭐', color: '#6366f1', type: 'default', routing_strategy: null, enabled_model_ids: [1, 2, 3] },
      { id: 2, name: 'Strong', emoji: '🧠', color: '#7c3aed', type: 'custom', routing_strategy: 'smartest', enabled_model_ids: [2, 2, 4] },
      { id: 3, name: 'quick', emoji: '⚡', color: 'nope', type: 'custom', routing_strategy: null, enabled_model_ids: [4] },
      { id: 4, name: 'builtin', type: 'builtin', enabled_model_ids: [1] },
    ])
    expect(views.map(view => view.virtualModel)).toEqual(['auto:strong', 'auto:quick'])
    expect(views[0]).toMatchObject({
      name: 'Strong',
      emoji: '🧠',
      strategy: 'smartest',
      enabledModelIds: [2, 4],
      color: '#7c3aed',
    })
    expect(views[1].strategy).toBeNull()
    expect(views[1].color).toBe('#6366f1')
    expect(profilesForModel(4, views).map(view => view.name)).toEqual(['Strong', 'quick'])
    expect(profilesForModel(1, views)).toEqual([])
  })
})

describe('filterHubModels profile membership', () => {
  const rows = [model(1), model(2), model(4)]

  it('limits the list to the selected profile and leaves All alone', () => {
    expect(filterHubModels(rows, { ...filters, profileModelIds: new Set([2, 4]) }).map(row => row.id)).toEqual([2, 4])
    expect(filterHubModels(rows, { ...filters, profileModelIds: null }).map(row => row.id)).toEqual([1, 2, 4])
    expect(filterHubModels(rows, filters).map(row => row.id)).toEqual([1, 2, 4])
  })
})
