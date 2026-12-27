/**
 * Contract tests: the public API checked from outside, over real HTTP and
 * WebSockets, against a running server. Nothing here imports the app, so the
 * same file checks a local server, or the deployed one with its proxy, TLS and
 * environment.
 *
 *   CONTRACT_URL               server to check (default http://localhost:3000)
 *   CONTRACT_ADMIN_EMAIL       an admin account, for the admin-only route;
 *   CONTRACT_ADMIN_PASSWORD    without them only the 401 and 403 are checked
 *   CONTRACT_AI=on             Ask the match must answer (200); otherwise a 503
 *                              from a server with AI off is accepted
 *
 * The server must be bowling the demo match. Each run signs up one new fan and
 * posts a prediction and a few chat messages as that fan.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

const BASE = (process.env['CONTRACT_URL'] ?? 'http://localhost:3000').replace(/\/$/, '');
const WS_BASE = BASE.replace(/^http/, 'ws');
const AI_ON = process.env['CONTRACT_AI'] === 'on';
const ADMIN_EMAIL = process.env['CONTRACT_ADMIN_EMAIL'];
const ADMIN_PASSWORD = process.env['CONTRACT_ADMIN_PASSWORD'];
const MATCH = 'demo';
/** The demo bowls at least one ball every 3 s; allow for a slow save. */
const NEXT_BALL_MS = 6_000;
/** Every fan of a match must get each ball within this long. */
const FANOUT_MS = 1_000;
const FANS = 50;

interface Ball {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: number;
  over: number;
}

interface Reply<T> {
  status: number;
  body: T;
  headers: Headers;
}

/** One JSON request; the body is parsed when there is one. */
async function call<T = Record<string, unknown>>(
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<Reply<T>> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T, headers: res.headers };
}

/** Opens a socket and collects its JSON frames until closed. */
function openSocket(path: string): Promise<{ socket: WebSocket; frames: { at: number; data: Record<string, unknown> }[] }> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${WS_BASE}${path}`);
    const frames: { at: number; data: Record<string, unknown> }[] = [];
    socket.on('message', (raw) => frames.push({ at: Date.now(), data: JSON.parse((raw as Buffer).toString('utf8')) as Record<string, unknown> }));
    socket.once('open', () => resolve({ socket, frames }));
    socket.once('error', reject);
  });
}

/** Resolves once `test` holds, polling every 25 ms; rejects after `ms`. */
async function waitFor(test: () => boolean, ms: number, what: string): Promise<void> {
  const until = Date.now() + ms;
  while (!test()) {
    if (Date.now() > until) throw new Error(`Timed out after ${ms} ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

const balls = (frames: { data: Record<string, unknown> }[]): Ball[] =>
  frames.map((f) => f.data).filter((d): d is Ball & Record<string, unknown> => d['type'] === 'ball');

let fanToken = '';
const fanEmail = `contract-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
const fanPassword = 'contract-Passw0rd!';

beforeAll(async () => {
  const health = await fetch(`${BASE}/api/health`).catch(() => null);
  if (!health?.ok) throw new Error(`No server answering at ${BASE}`);
});

describe('GET /api/health', () => {
  it('returns { status: "ok" }', async () => {
    const res = await call('GET', '/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('Auth', () => {
  it('POST /api/auth/signup returns { token, user } for a new fan', async () => {
    const res = await call<{ token: string; user: Record<string, unknown> }>('POST', '/api/auth/signup', {
      body: { email: fanEmail, password: fanPassword, name: 'Contract Fan' },
    });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({ email: fanEmail, name: 'Contract Fan' });
    expect(JSON.stringify(res.body.user)).not.toMatch(/password/i);
    fanToken = res.body.token;
  });

  it('POST /api/auth/signup with a taken email is 409', async () => {
    const res = await call('POST', '/api/auth/signup', {
      body: { email: fanEmail, password: fanPassword, name: 'Again' },
    });
    expect(res.status).toBe(409);
  });

  it('POST /api/auth/login returns { token, user }, and 401 for a wrong password', async () => {
    const ok = await call<{ token: string; user: Record<string, unknown> }>('POST', '/api/auth/login', {
      body: { email: fanEmail, password: fanPassword },
    });
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe('string');
    expect(ok.body.user).toMatchObject({ email: fanEmail });
    fanToken = ok.body.token;

    const wrong = await call('POST', '/api/auth/login', { body: { email: fanEmail, password: 'not-it-at-all' } });
    expect(wrong.status).toBe(401);
  });
});

describe('Matches and balls', () => {
  it('GET /api/matches lists the live demo match', async () => {
    const res = await call<{ matches: { slug: string; status: string }[] }>('GET', '/api/matches');
    expect(res.status).toBe(200);
    expect(res.body.matches.find((m) => m.slug === MATCH)).toMatchObject({ status: 'LIVE' });
  });

  it('GET /api/matches/demo/balls?since=<seq> returns every ball after seq, in increasing seq order', async () => {
    const all = await call<{ balls: Ball[] }>('GET', `/api/matches/${MATCH}/balls?since=0`);
    expect(all.status).toBe(200);
    expect(all.body.balls.length).toBeGreaterThan(1);
    const seqs = all.body.balls.map((b) => b.seq);
    for (let i = 1; i < seqs.length; i += 1) expect(seqs[i]!).toBeGreaterThan(seqs[i - 1]!);
    expect(seqs.every(Number.isInteger)).toBe(true);

    const mid = seqs[Math.floor(seqs.length / 2)]!;
    const after = await call<{ balls: Ball[] }>('GET', `/api/matches/${MATCH}/balls?since=${mid}`);
    expect(after.body.balls.length).toBeGreaterThan(0);
    expect(after.body.balls.every((b) => b.seq > mid)).toBe(true);
    expect(after.body.balls.map((b) => b.seq)).toEqual(seqs.filter((s) => s > mid).slice(0, after.body.balls.length));
  });

  it('GET for an unknown match is 404', async () => {
    expect((await call('GET', '/api/matches/no-such-match/balls?since=0')).status).toBe(404);
  });
});

describe('WS /ws (realtime)', () => {
  it('a reconnecting client gets every missed ball, in order, before live ones', async () => {
    const rest = await call<{ balls: Ball[] }>('GET', `/api/matches/${MATCH}/balls?since=0`);
    const seqs = rest.body.balls.map((b) => b.seq);
    const since = seqs[Math.max(0, seqs.length - 10)]!;
    const missed = seqs.filter((s) => s > since);

    const { socket, frames } = await openSocket(`/ws?matchId=${MATCH}&since=${since}`);
    try {
      // The replay, then at least one live ball after it.
      await waitFor(() => balls(frames).length > missed.length, NEXT_BALL_MS + 2_000, 'a live ball after the replay');
      const got = balls(frames).map((b) => b.seq);
      expect(got.slice(0, missed.length)).toEqual(missed);
      for (let i = 1; i < got.length; i += 1) expect(got[i]!).toBeGreaterThan(got[i - 1]!);
      expect(new Set(got).size).toBe(got.length);
      expect(balls(frames)[0]).toMatchObject({ type: 'ball' });
    } finally {
      socket.close();
    }
  });

  it(`a new ball reaches all ${FANS} fans within ${FANOUT_MS} ms of each other`, async () => {
    const latest = await call<{ balls: Ball[] }>('GET', `/api/matches/${MATCH}/balls?since=0`);
    const since = latest.body.balls.at(-1)!.seq;
    const fans = await Promise.all(Array.from({ length: FANS }, () => openSocket(`/ws?matchId=${MATCH}&since=${since}`)));
    try {
      await waitFor(() => fans.every((f) => balls(f.frames).length > 0), NEXT_BALL_MS + 2_000, 'the next ball on every socket');
      const first = balls(fans[0]!.frames)[0]!.seq;
      const arrivals = fans.map((f) => {
        const frame = f.frames.find((fr) => fr.data['type'] === 'ball' && fr.data['seq'] === first);
        expect(frame, 'every fan gets the same next ball').toBeDefined();
        return frame!.at;
      });
      expect(Math.max(...arrivals) - Math.min(...arrivals)).toBeLessThan(FANOUT_MS);
    } finally {
      for (const f of fans) f.socket.close();
    }
  });
});

describe('Predictions and leaderboard', () => {
  it('POST /api/matches/demo/predictions takes one call per fan per open over', async () => {
    const buckets = ['0-5', '6-10', '11+'];
    expect((await call('POST', `/api/matches/${MATCH}/predictions`, { body: { innings: 1, over: 1, bucket: '0-5' } })).status).toBe(401);
    const bad = await call('POST', `/api/matches/${MATCH}/predictions`, {
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '99+' },
    });
    expect(bad.status).toBe(400);

    // The open over can lock between reading it and calling it; read it again once.
    let created: Reply<{ prediction: Record<string, unknown> }> | null = null;
    let open: { innings: number; over: number } | null = null;
    for (let attempt = 0; attempt < 2 && created?.status !== 201; attempt += 1) {
      const state = await call<{ open: { innings: number; over: number } | null }>('GET', `/api/matches/${MATCH}/predictions`, {
        token: fanToken,
      });
      expect(state.status).toBe(200);
      open = state.body.open;
      expect(open, 'an open over on the live demo').not.toBeNull();
      created = await call('POST', `/api/matches/${MATCH}/predictions`, {
        token: fanToken,
        body: { innings: open!.innings, over: open!.over, bucket: buckets[attempt]! },
      });
    }
    expect(created!.status).toBe(201);
    expect(created!.body.prediction).toMatchObject({ innings: open!.innings, over: open!.over });

    const again = await call('POST', `/api/matches/${MATCH}/predictions`, {
      token: fanToken,
      body: { innings: open!.innings, over: open!.over, bucket: '11+' },
    });
    expect(again.status).toBe(409);
  });

  it('GET /api/matches/demo/leaderboard returns the table', async () => {
    const res = await call<{ leaderboard: { rank: number; name: string; points: number }[] }>(
      'GET',
      `/api/matches/${MATCH}/leaderboard`,
    );
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.leaderboard)).toBe(true);
    for (const row of res.body.leaderboard) {
      expect(typeof row.rank).toBe('number');
      expect(typeof row.points).toBe('number');
    }
  });
});

describe('Chat', () => {
  let chat: Awaited<ReturnType<typeof openSocket>> | null = null;
  afterAll(() => chat?.socket.close());

  it('POST /api/matches/demo/chat sends to every fan, blocks abuse with 422, and limits 5 per 10 s', async () => {
    expect((await call('POST', `/api/matches/${MATCH}/chat`, { body: { text: 'hi' } })).status).toBe(401);
    chat = await openSocket(`/ws/chat?matchId=${MATCH}`);
    const send = (text: string) => call<{ message: { text: string } }>('POST', `/api/matches/${MATCH}/chat`, { token: fanToken, body: { text } });

    // The same text each time, so a moderation model checks it once.
    const text = 'Contract check: what a game';
    const sent = await send(text);
    expect(sent.status).toBe(201);
    expect(sent.body.message.text).toBe(text);
    await waitFor(() => chat!.frames.some((f) => f.data['type'] === 'chat'), 3_000, 'the message on /ws/chat');

    const blocked = await send('you absolute b4stard');
    expect(blocked.status).toBe(422);
    expect(chat.frames.filter((f) => f.data['type'] === 'chat')).toHaveLength(1);

    for (let i = 0; i < 3; i += 1) expect((await send(text)).status).toBe(201);
    const limited = await send(text);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('Ask the match', () => {
  it('POST /api/matches/demo/ask returns { answer }', async () => {
    expect((await call('POST', `/api/matches/${MATCH}/ask`, { body: { question: 'Score?' } })).status).toBe(401);
    const res = await call<{ answer: string }>('POST', `/api/matches/${MATCH}/ask`, {
      token: fanToken,
      body: { question: 'What is the score in this innings?' },
    });
    if (!AI_ON && res.status === 503) return; // AI switched off on this server
    expect(res.status).toBe(200);
    expect(typeof res.body.answer).toBe('string');
    expect(res.body.answer.length).toBeGreaterThan(0);
  });
});

describe('POST /api/matches/demo/simulate (admin only)', () => {
  it('is 401 signed out and 403 for a fan', async () => {
    expect((await call('POST', `/api/matches/${MATCH}/simulate`, { body: {} })).status).toBe(401);
    expect((await call('POST', `/api/matches/${MATCH}/simulate`, { token: fanToken, body: {} })).status).toBe(403);
  });

  it.runIf(ADMIN_EMAIL && ADMIN_PASSWORD)('lets an admin keep the demo running', async () => {
    const login = await call<{ token: string }>('POST', '/api/auth/login', {
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(login.status).toBe(200);
    const res = await call<{ match: { slug: string; status: string } }>('POST', `/api/matches/${MATCH}/simulate`, {
      token: login.body.token,
      body: {},
    });
    expect(res.status).toBe(200);
    expect(res.body.match).toMatchObject({ slug: MATCH, status: 'LIVE' });
  });
});
