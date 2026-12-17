// Connectivity check for one Model Hub row. The page posts to the existing
// dashboard-authenticated `POST /api/models/:id/test` (the same ping the Keys
// page uses). Nothing here picks a key or calls a provider.

import { MODEL_TEST_MIN_INTERVAL_MS } from './test-models'

export { MODEL_TEST_MIN_INTERVAL_MS }

export type ModelHubTestView =
  | {
    kind: 'success'
    latencyMs: number | null
    modelId: string | null
    platform: string | null
    snippet: string | null
    /** Present when the server reported one (the virtual-router ping always does). */
    httpStatus: number | null
  }
  | {
    kind: 'failure'
    latencyMs: number | null
    modelId: string | null
    platform: string | null
    message: string | null
    httpStatus: number | null
  }
  | { kind: 'wait'; seconds: number }

export interface ModelHubTestRun {
  phase: 'loading' | 'idle'
  view: ModelHubTestView | null
}

export type ModelTestStart =
  | { action: 'start' }
  | { action: 'ignore' }
  | { action: 'wait'; seconds: number }

function finiteMs(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function httpStatus(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null
}

/** What a 2xx test body means. A missing success flag is a failure. */
export function modelHubTestViewFromBody(body: unknown): ModelHubTestView {
  const row = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  const latencyMs = finiteMs(row.latencyMs)
  const modelId = text(row.modelId)
  const platform = text(row.platform)
  if (row.success === true) {
    return { kind: 'success', latencyMs, modelId, platform, snippet: text(row.snippet), httpStatus: httpStatus(row.httpStatus) }
  }
  return {
    kind: 'failure',
    latencyMs,
    modelId,
    platform,
    message: text(row.error),
    httpStatus: httpStatus(row.httpStatus),
  }
}

/** A thrown apiFetch error: HTTP status when the client attached one, plus its message. */
export function modelHubTestViewFromError(err: unknown): ModelHubTestView {
  const status = err && typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number'
    ? (err as { status: number }).status
    : null
  const message = err instanceof Error ? text(err.message) : null
  return { kind: 'failure', latencyMs: null, modelId: null, platform: null, message, httpStatus: status }
}

/**
 * One in-flight test per model, and no second start inside the server's
 * throttle window. A click that loses the race is ignored; a click that is
 * merely early reports how long to wait and does not call the API.
 */
export function modelTestStartDecision(input: {
  inFlight: boolean
  lastStartedAt: number | null
  now: number
  minIntervalMs?: number
}): ModelTestStart {
  if (input.inFlight) return { action: 'ignore' }
  const interval = input.minIntervalMs ?? MODEL_TEST_MIN_INTERVAL_MS
  if (input.lastStartedAt != null && Number.isFinite(input.lastStartedAt)) {
    const remaining = interval - (input.now - input.lastStartedAt)
    if (remaining > 0) return { action: 'wait', seconds: Math.max(1, Math.ceil(remaining / 1000)) }
  }
  return { action: 'start' }
}
