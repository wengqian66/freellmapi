import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildModelHub,
  filterHubModels,
  formatHubMs,
  isKeyHealthy,
  postmanRequestBody,
  postmanRequestBodyFor,
  sortHubModels,
  suggestedMaxTokens,
  toggleProviderFilter,
  type HubCatalogRow,
  type HubFilters,
  type HubKeyInput,
} from './model-hub'

const here = path.dirname(fileURLToPath(import.meta.url))

function key(partial: HubKeyInput): HubKeyInput {
  return { enabled: true, keyless: false, platform: 'google', ...partial }
}

function row(partial: Partial<HubCatalogRow> & Pick<HubCatalogRow, 'modelDbId' | 'platform' | 'modelId'>): HubCatalogRow {
  return { keyCount: 1, enabled: true, displayName: partial.modelId, ...partial }
}

const openFilters: HubFilters = {
  scope: 'configured',
  providers: null,
  vision: false,
  tools: false,
  hideSafety: false,
  ctx: 0,
  search: '',
}

describe('isKeyHealthy', () => {
  it('counts an explicit healthy key', () => {
    expect(isKeyHealthy(key({ status: 'healthy' }))).toBe(true)
  })

  it('counts an unknown key whose last check passed with no health error', () => {
    expect(isKeyHealthy(key({
      status: 'unknown',
      lastHealthError: null,
      lastHealthyAt: '2026-12-01T00:00:00Z',
      lastCheckedAt: '2026-12-01T00:00:00Z',
    }))).toBe(true)
    expect(isKeyHealthy(key({
      status: 'unknown',
      lastHealthError: '',
      verificationBasis: 'inference_verified',
      lastHealthyAt: 'yesterday',
      lastCheckedAt: 'today',
    }))).toBe(true)
  })

  it('rejects unknown keys that failed, never passed, or are turned off', () => {
    expect(isKeyHealthy(key({
      status: 'unknown',
      lastHealthError: 'upstream 401',
      lastHealthyAt: 't',
      lastCheckedAt: 't',
    }))).toBe(false)
    expect(isKeyHealthy(key({
      status: 'unknown',
      lastHealthError: null,
      verificationBasis: 'models_only',
      lastHealthyAt: 'yesterday',
      lastCheckedAt: 'today',
    }))).toBe(false)
    expect(isKeyHealthy(key({ status: 'rate_limited' }))).toBe(false)
    expect(isKeyHealthy(key({ status: 'invalid' }))).toBe(false)
    expect(isKeyHealthy(key({ status: 'healthy', enabled: false }))).toBe(false)
  })
})

describe('buildModelHub', () => {
  const keys: HubKeyInput[] = [
    key({ platform: 'google', status: 'unknown', lastHealthError: null, lastHealthyAt: 't', lastCheckedAt: 't' }),
    key({
      platform: 'groq',
      status: 'unknown',
      lastHealthError: 'quota',
      cooldowns: [{ modelId: 'llama-cool', remainingMs: 60_000 }],
    }),
    key({ platform: 'openrouter', keyless: true, status: 'healthy' }),
  ]
  const catalog: HubCatalogRow[] = [
    row({ modelDbId: 1, platform: 'google', modelId: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', contextWindow: 1_000_000, supportsVision: true, supportsTools: true, canonicalId: 'gemini', rpmLimit: 15, rpdLimit: 1500, priority: 1, source: 'catalog', intelligenceRank: 2, speedRank: 4 }),
    row({ modelDbId: 2, platform: 'google', modelId: 'gemini-guard', displayName: 'Gemini Guard', sizeLabel: 'Safety', contextWindow: 8000 }),
    row({ modelDbId: 3, platform: 'groq', modelId: 'llama-retired', displayName: 'Llama Retired', retiredUpstream: true, retiredReason: 'eol', enabled: false }),
    row({ modelDbId: 4, platform: 'groq', modelId: 'llama-3.3-70b', displayName: 'Llama 3.3 70B', contextWindow: 128_000, supportsTools: true }),
    row({ modelDbId: 6, platform: 'groq', modelId: 'llama-cool', displayName: 'Llama Cool', contextWindow: 8000 }),
    row({ modelDbId: 5, platform: 'openrouter', modelId: 'nemotron', displayName: 'Nemotron Free', contextWindow: 128_000, canonicalId: 'gemini' }),
    row({ modelDbId: 7, platform: 'google', modelId: 'hidden', keyCount: 0 }),
  ]
  const snapshot = buildModelHub({
    keys,
    catalog,
    scores: [
      { modelDbId: 1, score: 0.91, intelligence: 0.8, speed: 0.7, reliability: 0.95, headroom: 1, rateLimit: 1, totalRequests: 12 },
      { modelDbId: 4, score: 0.4, intelligence: 0.55, speed: 0.9, reliability: 0.2, headroom: 0.4, rateLimit: 0.4, totalRequests: 4 },
      { modelDbId: 5, score: 0.99, intelligence: 0.99, speed: 0.2, reliability: 0.9, headroom: 1, rateLimit: 1, totalRequests: 1 },
    ],
    analytics: [
      { platform: 'google', modelId: 'gemini-2.5-flash', requests: 10, successRate: 100, avgLatencyMs: 100, totalInputTokens: 20, totalOutputTokens: 8 },
      { platform: 'google', modelId: 'gemini-2.5-flash-b', requests: 0, successRate: 0, avgLatencyMs: 1 },
      { platform: 'groq', modelId: 'llama-3.3-70b', requests: 4, successRate: 50, avgLatencyMs: 300, totalInputTokens: 4, totalOutputTokens: 1 },
      { platform: 'groq', modelId: 'llama-fast', requests: 2, successRate: 100, avgLatencyMs: 50 },
    ],
    rateLimits: [{ modelDbId: 1, rpm: { used: 2, limit: 15 }, rpd: null, tpm: { used: 10, limit: 1000 } }],
  })

  it('rolls unknown-but-passing keys into healthy configured providers and ignores keyless rows', () => {
    expect(snapshot.kpis.healthyProviders).toBe(1)
    expect(snapshot.kpis.configuredProviders).toBe(2)
    expect(snapshot.kpis.providerNames).toEqual(['google', 'groq'])
    expect(snapshot.rows.map(row => row.id)).not.toContain(7)
    expect(snapshot.rows.find(row => row.id === 5)?.configured).toBe(false)
    expect(snapshot.rows.find(row => row.id === 5)?.keyless).toBe(true)
  })

  it('counts usable chat models, the best composite score, and weighted provider latency', () => {
    expect(snapshot.kpis.usableModels).toBe(3)
    expect(snapshot.kpis.best?.pinned).toBe('google:gemini-2.5-flash')
    // google: 100ms × 10 successful requests. groq llama-3.3: 300ms × 2 successful
    // (50% of 4). The 50ms row has no catalog model, so groq's average is 300.
    expect(snapshot.kpis.fastest).toEqual({ platform: 'google', avgMs: 100 })
  })

  it('classifies retired, safety, cooldown, partial, and shared providers', () => {
    expect(snapshot.rows.find(row => row.id === 3)?.status).toBe('retired')
    expect(snapshot.rows.find(row => row.id === 2)?.status).toBe('safety')
    expect(snapshot.rows.find(row => row.id === 6)?.status).toBe('cooldown')
    expect(snapshot.rows.find(row => row.id === 4)?.status).toBe('partial')
    expect(snapshot.kpis.alerts.map(row => row.status).sort()).toEqual(['cooldown', 'partial', 'retired'])
    expect(snapshot.rows.find(row => row.id === 1)?.sharedWith).toEqual(['openrouter'])
    expect(snapshot.rows.find(row => row.id === 1)?.usage).toEqual({
      rpm: { used: 2, limit: 15 },
      rpd: null,
      tpm: { used: 10, limit: 1000 },
    })
  })

  it('weights a provider by successful requests when several models reported latency', () => {
    const weighted = buildModelHub({
      keys: [key({ platform: 'google', status: 'healthy' }), key({ platform: 'groq', status: 'healthy' })],
      catalog: [
        row({ modelDbId: 1, platform: 'google', modelId: 'a' }),
        row({ modelDbId: 2, platform: 'google', modelId: 'b' }),
        row({ modelDbId: 3, platform: 'groq', modelId: 'c' }),
      ],
      analytics: [
        { platform: 'google', modelId: 'a', requests: 10, successRate: 100, avgLatencyMs: 100 },
        { platform: 'google', modelId: 'b', requests: 10, successRate: 50, avgLatencyMs: 300 },
        { platform: 'groq', modelId: 'c', requests: 2, successRate: 100, avgLatencyMs: 50 },
      ],
    })
    expect(weighted.kpis.fastest).toEqual({ platform: 'groq', avgMs: 50 })
    const googleOnly = buildModelHub({
      keys: [key({ platform: 'google', status: 'healthy' })],
      catalog: [
        row({ modelDbId: 1, platform: 'google', modelId: 'a' }),
        row({ modelDbId: 2, platform: 'google', modelId: 'b' }),
      ],
      analytics: [
        { platform: 'google', modelId: 'a', requests: 10, successRate: 100, avgLatencyMs: 100 },
        { platform: 'google', modelId: 'b', requests: 10, successRate: 50, avgLatencyMs: 300 },
      ],
    })
    expect(googleOnly.kpis.fastest?.avgMs).toBeCloseTo(2500 / 15)
  })

  it('marks a model failed only when every observed request failed', () => {
    const failed = buildModelHub({
      keys: [key({ platform: 'groq', status: 'healthy' })],
      catalog: [row({ modelDbId: 4, platform: 'groq', modelId: 'llama-3.3-70b' })],
      analytics: [{ platform: 'groq', modelId: 'llama-3.3-70b', requests: 4, successRate: 0, avgLatencyMs: 40_000 }],
    })
    expect(failed.rows[0].status).toBe('failing')
    expect(failed.kpis.fastest).toBeNull()
    expect(formatHubMs(failed.rows[0].latency)).toBe('40.0 s')
  })
})

describe('filterHubModels', () => {
  const { rows } = buildModelHub({
    keys: [
      key({ platform: 'google', status: 'healthy' }),
      key({ platform: 'openrouter', keyless: true, status: 'healthy' }),
    ],
    catalog: [
      row({ modelDbId: 1, platform: 'google', modelId: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportsVision: true, supportsTools: true, contextWindow: 1_000_000 }),
      row({ modelDbId: 2, platform: 'google', modelId: 'guard', displayName: 'Guard', sizeLabel: 'safety', contextWindow: 8000 }),
      row({ modelDbId: 3, platform: 'openrouter', modelId: 'nemotron', displayName: 'Nemotron Free', contextWindow: 128_000 }),
    ],
    scores: [
      { modelDbId: 1, score: 0.2, intelligence: 0.2, speed: 0.2, reliability: 0.2, headroom: 1, rateLimit: 1, totalRequests: 1 },
      { modelDbId: 3, score: 0.9, intelligence: 0.9, speed: 0.9, reliability: 0.9, headroom: 1, rateLimit: 1, totalRequests: 1 },
    ],
  })

  it('hides safety and retired models by default and can search the pinned id', () => {
    const hidden = filterHubModels(rows, { ...openFilters, hideSafety: true })
    expect(hidden.map(row => row.modelId)).toEqual(['gemini-2.5-flash'])
    const found = filterHubModels(rows, { ...openFilters, search: 'google:gemini-2.5-flash' })
    expect(found.map(row => row.id)).toEqual([1])
  })

  it('applies scope, capability, and context-window filters', () => {
    expect(filterHubModels(rows, { ...openFilters, scope: 'all' }).map(row => row.platform)).toEqual(['google', 'google', 'openrouter'])
    expect(filterHubModels(rows, { ...openFilters, vision: true, tools: true }).map(row => row.id)).toEqual([1])
    expect(filterHubModels(rows, { ...openFilters, scope: 'all', ctx: 128_000 }).map(row => row.id)).toEqual([1, 3])
  })

  it('sorts null scores last in both directions', () => {
    const asc = sortHubModels(rows, 'score', 'asc').map(row => row.score)
    const desc = sortHubModels(rows, 'score', 'desc').map(row => row.score)
    expect(asc).toEqual([0.2, 0.9, null])
    expect(desc).toEqual([0.9, 0.2, null])
  })
})

describe('toggleProviderFilter', () => {
  it('isolates, extends, and clears a provider selection', () => {
    expect(toggleProviderFilter(null, 'google', false)).toEqual(['google'])
    expect(toggleProviderFilter(['google'], 'groq', false)).toEqual(['google', 'groq'])
    expect(toggleProviderFilter(['google'], 'google', false)).toBeNull()
    expect(toggleProviderFilter(['google', 'groq'], 'google', true)).toEqual(['groq'])
  })
})

describe('suggestedMaxTokens', () => {
  it('falls back to 1500 when the row has no context, reasoning, or provider cap', () => {
    expect(suggestedMaxTokens({})).toBe(1500)
    expect(suggestedMaxTokens({ context: null, reasoningEfforts: null, thinkingBudgetMax: null, maxTokensCap: null })).toBe(1500)
    expect(suggestedMaxTokens({ context: 0, thinkingBudgetMax: -1, maxTokensCap: Number.NaN })).toBe(1500)
  })

  it('keeps a normal chat model at 1500 when the context window is large', () => {
    expect(suggestedMaxTokens({ context: 128_000 })).toBe(1500)
    expect(suggestedMaxTokens({ context: 1_000_000 })).toBe(1500)
    expect(suggestedMaxTokens({ context: 8192 })).toBe(1500)
  })

  it('shrinks the sample for a small context window and never goes below 16', () => {
    expect(suggestedMaxTokens({ context: 4096 })).toBe(1024)
    expect(suggestedMaxTokens({ context: 2048 })).toBe(512)
    expect(suggestedMaxTokens({ context: 100 })).toBe(16)
  })

  it('raises the sample for reasoning models, using a published thinking ceiling when it is tighter', () => {
    expect(suggestedMaxTokens({
      context: 1_000_000,
      reasoningEfforts: ['low', 'medium', 'high'],
    })).toBe(4096)
    expect(suggestedMaxTokens({
      context: 1_000_000,
      reasoningEfforts: ['none', 'low', 'medium', 'high'],
      thinkingBudgetMax: 24576,
    })).toBe(4096)
    expect(suggestedMaxTokens({
      context: 1_000_000,
      reasoningEfforts: ['low', 'medium', 'high'],
      thinkingBudgetMax: 1024,
    })).toBe(1536)
  })

  it('lets a small window and a provider output cap win over the reasoning sample', () => {
    expect(suggestedMaxTokens({
      context: 4096,
      reasoningEfforts: ['low', 'medium', 'high'],
      thinkingBudgetMax: 24576,
    })).toBe(1024)
    expect(suggestedMaxTokens({ context: 1_000_000, maxTokensCap: 1024 })).toBe(1024)
    expect(suggestedMaxTokens({
      context: 128_000,
      reasoningEfforts: ['low', 'medium', 'high'],
      maxTokensCap: 1024,
    })).toBe(1024)
  })
})

describe('postmanRequestBody', () => {
  it('pins the platform:model id into a chat completion body', () => {
    expect(postmanRequestBody('openrouter:nvidia/nemotron')).toBe(`{
  "model": "openrouter:nvidia/nemotron",
  "messages": [
    {
      "role": "user",
      "content": "Reply with the single word: pong"
    }
  ],
  "max_tokens": 1500
}`)
  })

  it('uses the adaptive max_tokens in the JSON the copy button sends', () => {
    const body = postmanRequestBodyFor({
      pinned: 'groq:openai/gpt-oss-120b',
      context: 131_072,
      reasoningEfforts: ['low', 'medium', 'high'],
      thinkingBudgetMax: null,
      maxTokensCap: null,
    })
    expect(body).toContain('"model": "groq:openai/gpt-oss-120b"')
    expect(body).toContain('"max_tokens": 4096')
    expect(postmanRequestBody('groq:openai/gpt-oss-120b', 4096)).toBe(body)
  })
})

describe('model hub route', () => {
  it('is a top-level nav destination', () => {
    const app = readFileSync(path.join(here, '../App.tsx'), 'utf8')
    expect(app).toContain('path="/model-hub"')
    expect(app).toContain("to: '/model-hub', labelKey: 'nav.modelHub'")
  })
})
