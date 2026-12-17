// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import ModelHubPage from './ModelHubPage'

const apiFetchMock = vi.fn()
const copyTextMock = vi.fn<(text: string) => Promise<boolean>>(async () => true)
vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}))
vi.mock('@/lib/clipboard', () => ({
  copyText: (text: string) => copyTextMock(text),
}))
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  copyTextMock.mockClear()
  apiFetchMock.mockReset()
  apiFetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/keys') {
      return [
        { id: 1, platform: 'google', keyless: false, enabled: true, status: 'unknown', lastHealthError: null, lastHealthyAt: '2026-12-01T00:00:00Z', lastCheckedAt: '2026-12-01T00:00:00Z' },
        { id: 2, platform: 'groq', keyless: false, enabled: true, status: 'unknown', lastHealthError: 'quota', lastHealthyAt: null, lastCheckedAt: '2026-12-01T00:00:00Z' },
        { id: 3, platform: 'openrouter', keyless: true, enabled: true, status: 'healthy', lastHealthError: null },
      ]
    }
    if (url === '/api/fallback') {
      return [
        { modelDbId: 1, platform: 'google', modelId: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', canonicalId: 'gemini-2.5-flash', keyCount: 1, enabled: true, supportsVision: true, supportsTools: true, contextWindow: 1_000_000, intelligenceRank: 2, speedRank: 3, sizeLabel: 'Large', rpmLimit: 15, rpdLimit: 1500, priority: 1, source: 'catalog', reasoning: { efforts: ['none', 'low', 'medium', 'high'], thinkingBudget: { min: 1, max: 24576 } }, maxTokensCap: null },
        { modelDbId: 2, platform: 'google', modelId: 'gemini-guard', displayName: 'Gemini Guard', keyCount: 1, enabled: true, sizeLabel: 'safety', contextWindow: 8000 },
        { modelDbId: 3, platform: 'groq', modelId: 'llama-retired', displayName: 'Llama Retired', keyCount: 1, enabled: false, retiredUpstream: true, retiredReason: 'eol', contextWindow: 8000 },
        { modelDbId: 4, platform: 'groq', modelId: 'llama-3.3-70b', displayName: 'Llama 3.3 70B', keyCount: 1, enabled: true, contextWindow: 128_000, supportsTools: true },
        { modelDbId: 5, platform: 'openrouter', modelId: 'nemotron', displayName: 'Nemotron Free', keyCount: 1, enabled: true, contextWindow: 128_000 },
      ]
    }
    if (url === '/api/fallback/routing') {
      return {
        strategy: 'balanced',
        scores: [
          { modelDbId: 1, score: 0.91, intelligence: 0.8, speed: 0.7, reliability: 0.95, headroom: 1, rateLimit: 1, totalRequests: 20, platform: 'google', modelId: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', enabled: true },
          { modelDbId: 4, score: 0.4, intelligence: 0.5, speed: 0.9, reliability: 0.2, headroom: 0.5, rateLimit: 0.5, totalRequests: 4, platform: 'groq', modelId: 'llama-3.3-70b', displayName: 'Llama 3.3 70B', enabled: true },
          { modelDbId: 5, score: 0.99, intelligence: 0.99, speed: 0.99, reliability: 0.99, headroom: 1, rateLimit: 1, totalRequests: 1, platform: 'openrouter', modelId: 'nemotron', displayName: 'Nemotron Free', enabled: true },
        ],
      }
    }
    if (url.startsWith('/api/analytics/by-model')) {
      return [
        { platform: 'groq', modelId: 'llama-3.3-70b', requests: 4, successRate: 0, avgLatencyMs: 40_000, totalInputTokens: 10, totalOutputTokens: 0 },
        { platform: 'google', modelId: 'gemini-2.5-flash', requests: 10, successRate: 100, avgLatencyMs: 800, totalInputTokens: 100, totalOutputTokens: 50 },
      ]
    }
    if (url === '/api/fallback/rate-limit-usage') {
      return { generatedAtMs: 0, rows: [{ modelDbId: 1, platform: 'google', modelId: 'gemini-2.5-flash', rpm: { used: 2, limit: 15 }, rpd: null, tpm: null }] }
    }
    return []
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function flush() {
  for (let i = 0; i < 10; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <MemoryRouter>
            <ModelHubPage />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    )
  })
}

describe('ModelHubPage', () => {
  it('summarizes healthy providers, hides safety models, and opens a pinned detail drawer', async () => {
    renderPage()
    await flush()

    expect(container.textContent).toContain('1 / 2')
    expect(container.textContent).toContain('Gemini 2.5 Flash')
    expect(container.textContent).toContain('800 ms')
    const table = container.querySelector('table')
    expect(table?.textContent).toContain('Gemini 2.5 Flash')
    expect(table?.textContent).toContain('Llama 3.3 70B')
    expect(table?.textContent).not.toContain('Gemini Guard')
    expect(table?.textContent).not.toContain('Nemotron Free')
    expect(table?.textContent).not.toContain('Llama Retired')

    const hide = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('Hide safety'))
    expect(hide?.getAttribute('aria-pressed')).toBe('true')
    await act(async () => { hide!.click() })
    expect(container.querySelector('table')?.textContent).toContain('Gemini Guard')
    expect(container.querySelector('table')?.textContent).toContain('Llama Retired')

    const gemini = [...container.querySelectorAll('tr')].find(row => row.textContent?.includes('Gemini 2.5 Flash'))
    await act(async () => { gemini!.click() })
    expect(container.textContent).toContain('Reply with the single word: pong')
    expect(container.textContent).toContain('"max_tokens": 4096')
    expect(container.textContent).toContain('google:gemini-2.5-flash')
    expect(container.textContent).toContain('RPM 2/15')

    const copyBody = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('Copy Postman JSON'))
    await act(async () => { copyBody!.click() })
    expect(copyTextMock).toHaveBeenCalledWith(expect.stringContaining('"max_tokens": 4096'))

    const copy = container.querySelector('button[data-copy="google:gemini-2.5-flash"]')
    await act(async () => { copy!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(copyTextMock).toHaveBeenCalledWith('google:gemini-2.5-flash')
  })

  it('pings a model from the row, ignores a second click while it is running, and shows the result in the drawer', async () => {
    let release: (value: unknown) => void = () => {}
    const pending = new Promise(resolve => { release = resolve })
    const calls: unknown[][] = []
    const previous = apiFetchMock.getMockImplementation()
    apiFetchMock.mockImplementation(async (url: string, options?: unknown) => {
      if (url === '/api/models/1/test') {
        calls.push([url, options])
        return pending
      }
      return previous?.(url)
    })

    renderPage()
    await flush()

    const test = container.querySelector('button[data-test="1"]') as HTMLButtonElement
    expect(test).toBeTruthy()
    await act(async () => { test.click() })
    await act(async () => { test.click() })
    expect(calls).toEqual([['/api/models/1/test', { method: 'POST' }]])
    expect(container.textContent).not.toContain('Request sample')
    expect(container.textContent).toContain('Testing')

    await act(async () => {
      release({ success: true, modelId: 'gemini-2.5-flash', platform: 'google', latencyMs: 321, snippet: 'pong' })
      await pending
    })
    await flush()
    expect(container.textContent).toContain('Working · 321 ms')

    const gemini = [...container.querySelectorAll('tr')].find(row => row.textContent?.includes('Gemini 2.5 Flash'))
    await act(async () => { gemini!.click() })
    expect(container.textContent).toContain('google / gemini-2.5-flash')
    expect(container.textContent).toContain('Reply: pong')
  })

  it('shows a readable failure from the drawer test button', async () => {
    const previous = apiFetchMock.getMockImplementation()
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models/4/test') {
        const err = new Error('Groq API error 429: quota') as Error & { status?: number }
        err.status = 429
        throw err
      }
      return previous?.(url)
    })

    renderPage()
    await flush()
    const llama = [...container.querySelectorAll('tr')].find(row => row.textContent?.includes('Llama 3.3 70B'))
    await act(async () => { llama!.click() })
    const test = container.querySelector('button[data-test="drawer-4"]') as HTMLButtonElement
    await act(async () => { test.click() })
    await flush()
    expect(container.textContent).toContain('Groq API error 429: quota')
    expect(container.textContent).toContain('HTTP 429')
  })

  it('filters models by a custom profile, badges membership, and tests auto:name', async () => {
    const previous = apiFetchMock.getMockImplementation()
    apiFetchMock.mockImplementation(async (url: string, options?: unknown) => {
      if (url === '/api/profiles') {
        return [
          { id: 1, name: 'Default', emoji: '⭐', color: '#6366f1', type: 'default', routing_strategy: null, enabled_model_ids: [1, 4, 5] },
          { id: 9, name: 'strong', emoji: '🧠', color: '#7c3aed', type: 'custom', routing_strategy: 'smartest', enabled_model_ids: [1] },
          { id: 10, name: 'quick', emoji: '⚡', color: '#f59e0b', type: 'custom', routing_strategy: 'fastest', enabled_model_ids: [4] },
        ]
      }
      if (url === '/api/profiles/9/test') {
        return {
          success: true,
          requestedModel: 'auto:strong',
          modelId: 'upstream/selected',
          platform: 'groq',
          latencyMs: 210,
          httpStatus: 200,
          snippet: 'pong',
        }
      }
      return previous?.(url, options)
    })

    renderPage()
    await flush()

    expect(container.querySelector('[data-profile-filter="all"]')).toBeTruthy()
    expect(container.querySelector('[data-profile-filter="1"]')).toBeNull()
    expect(container.textContent).toContain('auto:strong')
    expect(container.querySelector('[data-profile-filter="9"]')?.textContent).toContain('Smartest')
    expect(container.querySelector('[data-profile-filter="10"]')?.textContent).toContain('Fastest')
    const gemini = [...container.querySelectorAll('tr')].find(row => row.textContent?.includes('Gemini 2.5 Flash'))
    const llama = [...container.querySelectorAll('tr')].find(row => row.textContent?.includes('Llama 3.3 70B'))
    expect(gemini?.querySelector('[data-profile-badge="9"]')?.textContent).toContain('strong')
    expect(llama?.querySelector('[data-profile-badge="10"]')?.textContent).toContain('quick')
    expect(gemini?.querySelector('[data-profile-badge="1"]')).toBeNull()

    const strong = container.querySelector('[data-profile-filter="9"]') as HTMLButtonElement
    await act(async () => { strong.click() })
    expect(container.querySelector('table')?.textContent).toContain('Gemini 2.5 Flash')
    expect(container.querySelector('table')?.textContent).not.toContain('Llama 3.3 70B')

    const test = container.querySelector('[data-profile-test="9"]') as HTMLButtonElement
    await act(async () => { test.click() })
    await flush()
    expect(apiFetchMock).toHaveBeenCalledWith('/api/profiles/9/test', { method: 'POST' })
    expect(container.textContent).toContain('HTTP 200')
    expect(container.textContent).toContain('210 ms')
    expect(container.textContent).toContain('groq / upstream/selected')
    expect(container.textContent).toContain('Reply: pong')

    const reset = [...container.querySelectorAll('button')].find(button => button.textContent === 'Reset filters')
    await act(async () => { reset!.click() })
    expect(container.querySelector('table')?.textContent).toContain('Llama 3.3 70B')
  })

  it('shows the upstream model when a virtual-router ping fails', async () => {
    const previous = apiFetchMock.getMockImplementation()
    apiFetchMock.mockImplementation(async (url: string, options?: unknown) => {
      if (url === '/api/profiles') {
        return [
          { id: 9, name: 'strong', emoji: '🧠', color: '#7c3aed', type: 'custom', routing_strategy: 'smartest', enabled_model_ids: [1] },
        ]
      }
      if (url === '/api/profiles/9/test') {
        return {
          success: false,
          requestedModel: 'auto:strong',
          modelId: 'gemini-2.5-flash',
          platform: 'google',
          latencyMs: 54,
          httpStatus: 400,
          error: 'Google API error 400: API key not valid',
        }
      }
      return previous?.(url, options)
    })

    renderPage()
    await flush()
    const test = container.querySelector('[data-profile-test="9"]') as HTMLButtonElement
    await act(async () => { test.click() })
    await flush()
    expect(container.textContent).toContain('HTTP 400')
    expect(container.textContent).toContain('54 ms')
    expect(container.textContent).toContain('google / gemini-2.5-flash')
    expect(container.textContent).toContain('API key not valid')
  })

  it('can include keyless providers from the scope toggle', async () => {
    renderPage()
    await flush()
    const all = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('All available'))
    await act(async () => { all!.click() })
    expect(container.querySelector('table')?.textContent).toContain('Nemotron Free')
  })
})
