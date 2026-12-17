// One live chat ping against a route the caller already selected.
//
// The pinned model test (`POST /api/models/:id/test`) and the named-chain
// test (`POST /api/profiles/:id/test`, model `auto:<name>`) both land here so
// the timeout, the output cap, the usage ledger, and the snippet stay the
// same. The caller decides WHICH route: a pin never leaves its model, a
// profile test uses the router.

import type { ChatCompletionResponse, ChatMessage } from '@freellmapi/shared/types.js';
import { getDb } from '../db/index.js';
import { contentToString } from '../lib/content.js';
import { sanitizeProviderErrorMessage } from '../lib/error-redaction.js';
import { withKeyProxy, withModelEgress } from '../lib/proxy.js';
import { providerTimeoutMs } from '../lib/provider-timeout.js';
import { logRequest } from '../lib/request-log.js';
import { recordMonthlyUsage } from './key-budget.js';
import { recordRequest, recordTokens } from './ratelimit.js';
import { failureAttributionFor, type RouteResult } from './router.js';

export const MODEL_PING_THROTTLE_MS = 5_000;
// Fits ~30 s free providers; PROVIDER_TIMEOUT_<PLATFORM> overrides it like the gateway budget.
export const MODEL_PING_TIMEOUT_MS = 45_000;
// Enough of a reply to show the operator it worked, not the whole completion.
const MODEL_PING_SNIPPET_MAX = 160;
// The prompt is the single word "ping".
export const MODEL_PING_INPUT_ESTIMATE = 16;
// Reasoning models spend their first tokens thinking, and OpenAI-family
// upstreams reject max_output_tokens below 16, so a tiny cap fails live models.
export const MODEL_PING_OUTPUT_LIMIT = 256;

export interface ModelPingOutcome {
  success: boolean;
  /** The model id the route selected (the row the router dispatched to). */
  modelId: string;
  platform: string;
  latencyMs: number;
  error?: string;
  snippet?: string;
  /** Upstream HTTP status when the provider attached one. 200 when the call completed. */
  httpStatus: number | null;
  /** `ChatCompletionResponse.model`, when the upstream named one. */
  responseModel: string | null;
  /** Adapter-reported model (`_routed_via.model`), when the provider set it. */
  routedModel: string | null;
  routedPlatform: string | null;
}

export function statusFromError(err: unknown): number | null {
  if (!err || typeof err !== 'object' || !('status' in err)) return null;
  const status = (err as { status: unknown }).status;
  return typeof status === 'number' && Number.isFinite(status) ? Math.round(status) : null;
}

/**
 * One in-flight window per id. A hit inside the window does not refresh it,
 * matching the pinned model test: the operator waits out the first click.
 */
export function takeTestThrottle(
  cooldowns: Map<number, number>,
  id: number,
  now = Date.now(),
): { ok: true } | { ok: false; waitSec: number } {
  for (const [key, testedAt] of cooldowns) {
    if (now - testedAt >= MODEL_PING_THROTTLE_MS) cooldowns.delete(key);
  }
  const last = cooldowns.get(id);
  if (last != null) {
    const waitSec = Math.ceil((MODEL_PING_THROTTLE_MS - (now - last)) / 1000);
    return { ok: false, waitSec: Math.max(1, waitSec) };
  }
  cooldowns.set(id, now);
  return { ok: true };
}

function snippetOf(message: ChatMessage | undefined): string | undefined {
  const visible = contentToString(message?.content).replace(/\s+/g, ' ').trim();
  const reasoning = (message?.reasoning_content ?? '').replace(/\s+/g, ' ').trim();
  const toolName = message?.tool_calls?.find(call => call.function?.name)?.function?.name;
  const text = visible || reasoning || (toolName ?? '');
  if (!text) return undefined;
  if (text.length <= MODEL_PING_SNIPPET_MAX) return text;
  return `${text.slice(0, MODEL_PING_SNIPPET_MAX - 1)}…`;
}

function named(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function reported(response: ChatCompletionResponse): Pick<ModelPingOutcome, 'responseModel' | 'routedModel' | 'routedPlatform'> {
  const via = response._routed_via;
  return {
    responseModel: named(response.model),
    routedModel: named(via?.model),
    routedPlatform: named(via?.platform),
  };
}

/**
 * Ping `route` and settle usage the same way the pinned model test does.
 * Always releases the route's in-flight lease.
 */
export async function runModelPing(
  route: RouteResult,
  options?: { requestedModel?: string | null; caller?: string },
): Promise<ModelPingOutcome> {
  const requestedModel = options?.requestedModel ?? route.modelId;
  const caller = options?.caller ?? 'model-test';
  const startTime = Date.now();
  try {
    const response = await withModelEgress(route.egress, () => withKeyProxy(route.proxyUrl, () => route.provider.chatCompletion(
      route.apiKey,
      [{ role: 'user', content: 'ping' }],
      route.modelId,
      { max_tokens: MODEL_PING_OUTPUT_LIMIT, timeoutMs: providerTimeoutMs(route.platform, MODEL_PING_TIMEOUT_MS) },
    )));
    const latencyMs = Date.now() - startTime;
    const names = reported(response);
    const message = response.choices?.[0]?.message;
    const outputChars = contentToString(message?.content).length + (message?.reasoning_content?.length ?? 0)
      + (message?.tool_calls ?? []).reduce((sum, call) => sum + (call.function?.arguments?.length ?? 0), 0);
    const outputTokens = response.usage?.completion_tokens ?? Math.ceil(outputChars / 4);
    const inputTokens = response.usage?.prompt_tokens ?? Math.max(0, (response.usage?.total_tokens ?? MODEL_PING_INPUT_ESTIMATE + outputTokens) - outputTokens);
    recordRequest(route.platform, route.modelId, route.keyId);
    recordTokens(route.platform, route.modelId, route.keyId, response.usage?.total_tokens ?? inputTokens + outputTokens);
    // Reasoning text alone still proves the model is served.
    if (!contentToString(message?.content ?? '') && !message?.reasoning_content && !message?.tool_calls?.length) {
      const error = 'Empty completion; the test output limit may be too small for this model.';
      // The upstream completed a request even though it produced no usable
      // answer. Error rows do not settle the monthly ledger automatically.
      getDb().transaction(() => {
        recordMonthlyUsage(route.keyId, response.usage?.total_tokens ?? inputTokens + outputTokens);
        if (!logRequest(route.platform, route.modelId, route.keyId, 'error', inputTokens, outputTokens,
          latencyMs, error, null, requestedModel, null, caller)) {
          throw new Error('Failed to persist model test usage.');
        }
      })();
      return {
        success: false,
        modelId: route.modelId,
        platform: route.platform,
        latencyMs,
        error,
        httpStatus: 200,
        ...names,
      };
    }
    // The request-log transaction also settles the durable monthly ledger.
    logRequest(route.platform, route.modelId, route.keyId, 'success', inputTokens, outputTokens,
      latencyMs, null, null, requestedModel, null, caller);
    const snippet = snippetOf(message);
    return {
      success: true,
      modelId: route.modelId,
      platform: route.platform,
      latencyMs,
      ...(snippet ? { snippet } : {}),
      httpStatus: 200,
      ...names,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startTime;
    const error = sanitizeProviderErrorMessage(err instanceof Error ? err.message : String(err));
    logRequest(route.platform, route.modelId, route.keyId, 'error', 0, 0,
      latencyMs, error, null, requestedModel, null, caller, failureAttributionFor(err));
    return {
      success: false,
      modelId: route.modelId,
      platform: route.platform,
      latencyMs,
      error,
      httpStatus: statusFromError(err),
      responseModel: null,
      routedModel: null,
      routedPlatform: null,
    };
  } finally {
    route.release?.();
  }
}
