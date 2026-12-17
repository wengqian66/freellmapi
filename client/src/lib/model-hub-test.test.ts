import { describe, expect, it } from 'vitest'
import {
  MODEL_TEST_MIN_INTERVAL_MS,
  modelHubTestViewFromBody,
  modelHubTestViewFromError,
  modelTestStartDecision,
} from './model-hub-test'

describe('modelHubTestViewFromBody', () => {
  it('reads a successful ping, including routed provider and a short snippet', () => {
    expect(modelHubTestViewFromBody({
      success: true,
      modelId: 'gemini-2.5-flash',
      platform: 'google',
      latencyMs: 321.4,
      snippet: ' pong ',
    })).toEqual({
      kind: 'success',
      latencyMs: 321,
      modelId: 'gemini-2.5-flash',
      platform: 'google',
      snippet: 'pong',
      httpStatus: null,
    })
  })

  it('keeps the HTTP status and routed model a virtual-router ping reports', () => {
    expect(modelHubTestViewFromBody({
      success: true,
      requestedModel: 'auto:strong',
      modelId: 'upstream/selected',
      platform: 'groq',
      latencyMs: 210,
      httpStatus: 200,
      snippet: 'pong',
    })).toMatchObject({
      kind: 'success',
      modelId: 'upstream/selected',
      platform: 'groq',
      latencyMs: 210,
      httpStatus: 200,
      snippet: 'pong',
    })
    expect(modelHubTestViewFromBody({
      success: false,
      modelId: 'llama',
      platform: 'groq',
      latencyMs: 40,
      error: 'quota',
      httpStatus: 429,
    })).toMatchObject({ kind: 'failure', message: 'quota', httpStatus: 429, modelId: 'llama' })
  })

  it('reads a failed ping without inventing a snippet', () => {
    expect(modelHubTestViewFromBody({
      success: false,
      modelId: 'llama',
      platform: 'groq',
      latencyMs: 40,
      error: 'Groq API error 429: quota',
    })).toEqual({
      kind: 'failure',
      latencyMs: 40,
      modelId: 'llama',
      platform: 'groq',
      message: 'Groq API error 429: quota',
      httpStatus: null,
    })
  })

  it('treats a body with no success flag as a failure', () => {
    expect(modelHubTestViewFromBody(null)).toMatchObject({ kind: 'failure', message: null, httpStatus: null })
  })
})

describe('modelHubTestViewFromError', () => {
  it('keeps the HTTP status and message from a thrown client error', () => {
    const err = new Error('Model test is throttled. Please wait 4s before testing again.') as Error & { status?: number }
    err.status = 429
    expect(modelHubTestViewFromError(err)).toEqual({
      kind: 'failure',
      latencyMs: null,
      modelId: null,
      platform: null,
      message: 'Model test is throttled. Please wait 4s before testing again.',
      httpStatus: 429,
    })
  })

  it('still reports a non-Error throw', () => {
    expect(modelHubTestViewFromError('nope')).toMatchObject({ kind: 'failure', message: null, httpStatus: null })
  })
})

describe('modelTestStartDecision', () => {
  it('ignores a second click while the same model is in flight', () => {
    expect(modelTestStartDecision({ inFlight: true, lastStartedAt: 1_000, now: 1_100 })).toEqual({ action: 'ignore' })
  })

  it('asks the caller to wait out the server throttle instead of starting again', () => {
    const started = 10_000
    expect(modelTestStartDecision({
      inFlight: false,
      lastStartedAt: started,
      now: started + 1_200,
      minIntervalMs: MODEL_TEST_MIN_INTERVAL_MS,
    })).toEqual({ action: 'wait', seconds: 4 })
  })

  it('starts once the throttle window has passed', () => {
    expect(modelTestStartDecision({
      inFlight: false,
      lastStartedAt: 0,
      now: MODEL_TEST_MIN_INTERVAL_MS,
    })).toEqual({ action: 'start' })
    expect(modelTestStartDecision({ inFlight: false, lastStartedAt: null, now: 0 })).toEqual({ action: 'start' })
  })
})
