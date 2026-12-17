import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { mintDashboardToken, isGatedApiPath } from '../helpers/auth.js';
import { getProvider } from '../../providers/index.js';

let app: Express;
let dashToken = '';

async function request(method: string, path: string, body?: unknown) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(isGatedApiPath(path) ? { Authorization: `Bearer ${dashToken}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body: data };
}

function addGroqKey(label: string): void {
  const enc = encrypt(`key-${label}`);
  getDb().prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, enabled, status)
    VALUES ('groq', ?, ?, ?, ?, 1, 'healthy')
  `).run(label, enc.encrypted, enc.iv, enc.authTag);
}

async function addGroqModel(modelId: string): Promise<number> {
  const created = await request('POST', '/api/models', { platform: 'groq', modelId, contextWindow: 8192 });
  expect(created.status).toBe(201);
  return created.body.id as number;
}

describe('profile router test', () => {
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashToken = mintDashboardToken();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists enabled model ids and skips rows that are off', async () => {
    const db = getDb();
    const profile = await request('POST', '/api/profiles', { name: 'membership', emoji: '🧠', empty: true });
    expect(profile.status).toBe(201);
    const on = db.prepare(`
      INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
      VALUES ('groq', 'member-on', 'On', 1, 1, '', 1)
    `).run();
    const offInChain = db.prepare(`
      INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
      VALUES ('groq', 'member-off', 'Off', 1, 1, '', 1)
    `).run();
    const catalogOff = db.prepare(`
      INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
      VALUES ('groq', 'member-disabled', 'Disabled', 1, 1, '', 0)
    `).run();
    const insert = db.prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, ?, ?)');
    insert.run(profile.body.id, Number(on.lastInsertRowid), 1, 1);
    insert.run(profile.body.id, Number(offInChain.lastInsertRowid), 2, 0);
    insert.run(profile.body.id, Number(catalogOff.lastInsertRowid), 3, 1);

    const listed = await request('GET', '/api/profiles');
    const row = listed.body.find((item: { name: string }) => item.name === 'membership');
    expect(row.enabled_model_ids).toEqual([Number(on.lastInsertRowid)]);
    expect(row.routing_strategy).toBeNull();
  });

  it('refuses the built-in profile and an unknown id', async () => {
    const builtin = getDb().prepare("SELECT id FROM profiles WHERE type != 'custom' LIMIT 1").get() as { id: number };
    const denied = await request('POST', `/api/profiles/${builtin.id}/test`);
    expect(denied.status).toBe(400);
    expect(denied.body.error.message).toMatch(/custom profile/i);

    const missing = await request('POST', '/api/profiles/999999/test');
    expect(missing.status).toBe(404);
  });

  it('refuses an empty custom chain before calling a provider', async () => {
    const profile = await request('POST', '/api/profiles', { name: 'empty-chain', empty: true });
    const result = await request('POST', `/api/profiles/${profile.body.id}/test`);
    expect(result.status).toBe(400);
    expect(result.body.error.message).toMatch(/no enabled models/i);
  });

  it('pings auto:<name> and reports the upstream response.model', async () => {
    const profile = await request('POST', '/api/profiles', {
      name: 'strong', emoji: '🧠', empty: true,
    });
    await request('PUT', `/api/profiles/${profile.body.id}`, { routing_strategy: 'smartest' });
    const modelId = `strong-member-${Date.now()}`;
    const modelDbId = await addGroqModel(modelId);
    getDb().prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 1, 1)')
      .run(profile.body.id, modelDbId);
    addGroqKey('strong');

    const otherId = `other-member-${Date.now()}`;
    await addGroqModel(otherId);

    const chatSpy = vi.spyOn(getProvider('groq')!, 'chatCompletion').mockResolvedValueOnce({
      id: 'profile-ping',
      model: 'upstream/selected',
      choices: [{ message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 },
      _routed_via: { platform: 'groq', model: 'adapter-reported' },
    } as never);

    const result = await request('POST', `/api/profiles/${profile.body.id}/test`);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      success: true,
      requestedModel: 'auto:strong',
      modelId: 'upstream/selected',
      platform: 'groq',
      httpStatus: 200,
      snippet: 'pong',
    });
    expect(typeof result.body.latencyMs).toBe('number');
    expect(chatSpy).toHaveBeenCalledWith(
      expect.any(String),
      [{ role: 'user', content: 'ping' }],
      modelId,
      { max_tokens: 256, timeoutMs: 45_000 },
    );
  });

  it('falls back to the adapter model, then the routed row', async () => {
    const profile = await request('POST', '/api/profiles', { name: 'quick', emoji: '⚡', empty: true });
    const modelId = `quick-member-${Date.now()}`;
    const modelDbId = await addGroqModel(modelId);
    getDb().prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 1, 1)')
      .run(profile.body.id, modelDbId);
    addGroqKey('quick');

    vi.spyOn(getProvider('groq')!, 'chatCompletion')
      .mockResolvedValueOnce({
        id: 'adapter-ping',
        choices: [{ message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        _routed_via: { platform: 'groq', model: 'adapter-reported' },
      } as never)
      .mockResolvedValueOnce({
        id: 'row-ping',
        choices: [{ message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      } as never);

    const viaAdapter = await request('POST', `/api/profiles/${profile.body.id}/test`);
    expect(viaAdapter.body.modelId).toBe('adapter-reported');
    expect(viaAdapter.body.platform).toBe('groq');

    const second = await request('POST', '/api/profiles', { name: 'plain', empty: true });
    getDb().prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 1, 1)')
      .run(second.body.id, modelDbId);
    const viaRow = await request('POST', `/api/profiles/${second.body.id}/test`);
    expect(viaRow.body.modelId).toBe(modelId);
    expect(viaRow.body.platform).toBe('groq');
  });

  it('keeps an upstream HTTP status on a failed ping', async () => {
    const profile = await request('POST', '/api/profiles', { name: 'quota', empty: true });
    const modelDbId = await addGroqModel(`quota-member-${Date.now()}`);
    getDb().prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 1, 1)')
      .run(profile.body.id, modelDbId);
    addGroqKey('quota');
    const err = Object.assign(new Error('Groq API error 429: quota'), { status: 429 });
    vi.spyOn(getProvider('groq')!, 'chatCompletion').mockRejectedValueOnce(err);

    const result = await request('POST', `/api/profiles/${profile.body.id}/test`);
    expect(result.status).toBe(200);
    expect(result.body.success).toBe(false);
    expect(result.body.httpStatus).toBe(429);
    expect(result.body.requestedModel).toBe('auto:quota');
    expect(result.body.error).toMatch(/429/);
    expect(result.body.modelId).toContain('quota-member-');
  });

  it('throttles a second ping of the same profile', async () => {
    const profile = await request('POST', '/api/profiles', { name: 'throttle', empty: true });
    const modelDbId = await addGroqModel(`throttle-member-${Date.now()}`);
    getDb().prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 1, 1)')
      .run(profile.body.id, modelDbId);
    addGroqKey('throttle');
    vi.spyOn(getProvider('groq')!, 'chatCompletion').mockResolvedValue({
      id: 'throttle-ping',
      model: 'upstream/selected',
      choices: [{ message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    } as never);

    const first = await request('POST', `/api/profiles/${profile.body.id}/test`);
    expect(first.status).toBe(200);
    const second = await request('POST', `/api/profiles/${profile.body.id}/test`);
    expect(second.status).toBe(429);
    expect(second.body.error.message).toMatch(/throttled/i);
  });
});
