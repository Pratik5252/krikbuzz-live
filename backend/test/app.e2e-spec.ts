import 'dotenv/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { WsAdapter } from '@nestjs/platform-ws';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { MatchesRepository } from '../src/modules/matches/matches.repository.js';
import { SimulatorService } from '../src/modules/matches/services/simulator.service.js';
import { MatchesService } from '../src/modules/matches/services/matches.service.js';
import { UsersRepository } from '../src/modules/users/users.repository.js';
import { REDIS, type RedisClient } from '../src/core/redis/redis.constants.js';
import { chatKey } from '../src/modules/chat/services/redis-chat.store.js';
import { ChatMessagesRepository } from '../src/modules/chat/chat-messages.repository.js';

// Needs the local Postgres from docker-compose and JWT_SECRET in backend/.env.
// The simulator stays off so the tests never bowl into the dev database.
process.env['SIMULATOR_ENABLED'] = 'false';
// Never call the AI provider from tests, even with a key in .env.
process.env['COMMENTARY_ENABLED'] = 'false';
process.env['ASK_ENABLED'] = 'false';
// Chat moderation runs its word list only, with no model call.
process.env['MODERATION_ENABLED'] = 'false';
process.env['SUMMARY_ENABLED'] = 'false';

// One app for the whole file: the Prisma client is a process-wide singleton,
// and closing an app closes it.
let app: INestApplication<App>;
let port: number;

beforeAll(async () => {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 })) // fast hashes for tests
    .compile();

  app = moduleFixture.createNestApplication();
  app.setGlobalPrefix('api');
  app.useWebSocketAdapter(new WsAdapter(app)); // as in main.ts; without it Nest looks for Socket.IO
  app.use(compression());
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.listen(0);
  port = ((app.getHttpServer() as unknown as Server).address() as AddressInfo)
    .port;
});

afterAll(async () => {
  await app.close();
});

describe('Auth (e2e)', () => {
  const email = `fan-${Date.now()}@example.com`;

  it('GET /api/health is public', () =>
    request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok' }));

  it('signup returns 201 with token and fan user, then 409 for the same email', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email, password: 'correct-horse', name: 'Fan' })
      .expect(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ email, name: 'Fan', role: 'fan' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.headers['set-cookie']?.[0]).toMatch(/refresh_token=.*HttpOnly/);

    await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email, password: 'correct-horse', name: 'Fan' })
      .expect(409);
  });

  it('signup rejects a bad body with 400', () =>
    request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email: 'nope', password: 'x' })
      .expect(400));

  it('login returns 200; a wrong password is 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'correct-horse' })
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${res.body.token}`)
      .expect(200)
      .expect((r) => expect(r.body.role).toBe('fan'));

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'wrong-pass' })
      .expect(401);
  });

  it('GET /api/auth/me without a token is 401', () =>
    request(app.getHttpServer()).get('/api/auth/me').expect(401));

  it('refresh rotates the cookie; reusing the old one is 401', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'correct-horse' })
      .expect(200);
    const oldCookie = login.headers['set-cookie']![0]!.split(';')[0]!;

    const refreshed = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', oldCookie)
      .expect(200);
    expect(refreshed.body.token).toEqual(expect.any(String));

    await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', oldCookie)
      .expect(401);
  });
});

describe('Matches (e2e)', () => {
  it('GET /api/matches is public and returns a list', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/matches')
      .expect(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
  });

  it('GET /api/teams is public and lists the seeded teams', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/teams')
      .expect(200);
    const codes = (res.body as { teams: { code: string }[] }).teams.map(
      (t) => t.code,
    );
    expect(codes).toEqual(expect.arrayContaining(['IND', 'AUS']));
  });

  it('an unknown match is 404', () =>
    request(app.getHttpServer())
      .get('/api/matches/01950000-0000-7000-8000-00000000ffff/balls')
      .expect(404));

  it('a bad since is 400', () =>
    request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=-1')
      .expect(400));

  it('creating a match needs an admin: 401 without a token, 403 for a fan', async () => {
    await request(app.getHttpServer())
      .post('/api/matches')
      .send({ teamA: 'IND', teamB: 'AUS' })
      .expect(401);
    const signup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({
        email: `fan-m-${Date.now()}@example.com`,
        password: 'correct-horse',
        name: 'Fan',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({ action: 'stop' })
      .expect(403);
  });

  it('WS /ws closes with 4400 without a matchId and 4404 for an unknown match', async () => {
    const closeCode = (query: string) =>
      new Promise<number>((resolve, reject) => {
        const socket = new WebSocket(`ws://localhost:${port}/ws${query}`);
        socket.on('close', (code) => resolve(code));
        socket.on('error', reject);
      });
    expect(await closeCode('')).toBe(4400);
    expect(await closeCode('?matchId=no-such-match&since=0')).toBe(4404);
  });
});

/** Opens a socket and collects every message until `count` balls have arrived. */
function collect(
  url: string,
  count: number,
  timeoutMs = 15_000,
): Promise<{ seq: number; type: string; at: number }[]> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const got: { seq: number; type: string; at: number }[] = [];
    const timer = setTimeout(() => {
      socket.close();
      reject(
        new Error(`Only ${got.length} of ${count} balls in ${timeoutMs} ms`),
      );
    }, timeoutMs);
    socket.on('message', (data) => {
      const msg = JSON.parse(String(data)) as { seq: number; type: string };
      got.push({ ...msg, at: Date.now() });
      if (got.length === count) {
        clearTimeout(timer);
        socket.close();
        resolve(got);
      }
    });
    socket.on('error', reject);
  });
}

describe('Live feed (e2e)', () => {
  let matchId: string;

  beforeAll(async () => {
    // Bowl one throwaway match quickly; the rest of the app keeps the simulator off.
    process.env['SIMULATOR_ENABLED'] = 'true';
    const match = await app.get(SimulatorService).create({
      slug: `e2e-${Date.now()}`,
      format: 'T20',
      teamA: 'IND',
      teamB: 'AUS',
      start: true,
      minDelayMs: 500,
      maxDelayMs: 600,
    });
    matchId = match.id;
  });

  afterAll(async () => {
    await app.get(SimulatorService).stop(matchId);
    await app.get(MatchesRepository).setStatus(matchId, 'COMPLETED');
    process.env['SIMULATOR_ENABLED'] = 'false';
  });

  it('sends live balls as type "ball" with increasing seq', async () => {
    const balls = await collect(
      `ws://localhost:${port}/ws?matchId=${matchId}&since=0`,
      3,
    );
    expect(balls.every((b) => b.type === 'ball')).toBe(true);
    expect(balls.map((b) => b.seq)).toEqual(
      balls.map((b) => b.seq).sort((a, b) => a - b),
    );
  });

  it('replays every missed ball, in order, before live ones', async () => {
    const first = await collect(
      `ws://localhost:${port}/ws?matchId=${matchId}&since=0`,
      1,
    );
    const last = first[0]!.seq;
    await new Promise((r) => setTimeout(r, 1500)); // offline for 2-3 balls
    const stored = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}/balls?since=${last}`)
        .expect(200)
    ).body.balls as { seq: number }[];
    expect(stored.length).toBeGreaterThanOrEqual(2);
    const replay = await collect(
      `ws://localhost:${port}/ws?matchId=${matchId}&since=${last}`,
      stored.length + 1,
    );
    expect(replay.slice(0, stored.length).map((b) => b.seq)).toEqual(
      stored.map((b) => b.seq),
    );
    expect(replay.at(-1)!.seq).toBeGreaterThan(stored.at(-1)!.seq);
  });

  it('sends the line of the since ball only to a socket that opts in with a valid token', async () => {
    const { lastSeq } = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}`)
        .expect(200)
    ).body as { lastSeq: number };
    expect(lastSeq).toBeGreaterThan(0);
    await app
      .get(MatchesService)
      .setCommentary(matchId, lastSeq, 'Stored AI line.');
    const balls = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}/balls?since=${lastSeq - 1}`)
        .expect(200)
    ).body.balls as { seq: number; commentary: string | null }[];
    expect(balls[0]).toMatchObject({
      seq: lastSeq,
      commentary: 'Stored AI line.',
    });

    const user = await app
      .get(UsersRepository)
      .createFan(
        'Watcher',
        `watcher-${Date.now()}@example.com`,
        'not-a-real-hash',
      );
    const { accessToken } = await app.get(TokenService).issue(user.id);

    /** Opens a socket at `since=lastSeq`, sends `optIn`, collects frames for 1.5 s. */
    const framesAfter = (optIn: object | null) =>
      new Promise<
        { type: string; seq?: number; ballSeq?: number; text?: string }[]
      >((resolve, reject) => {
        const socket = new WebSocket(
          `ws://localhost:${port}/ws?matchId=${matchId}&since=${lastSeq}`,
        );
        const got: {
          type: string;
          seq?: number;
          ballSeq?: number;
          text?: string;
        }[] = [];
        socket.on('open', () => optIn && socket.send(JSON.stringify(optIn)));
        socket.on('message', (data) => got.push(JSON.parse(String(data))));
        socket.on('error', reject);
        setTimeout(() => {
          socket.close();
          resolve(got);
        }, 1500);
      });

    const [signedIn, badToken, plain] = await Promise.all([
      framesAfter({ type: 'commentary', token: accessToken }),
      framesAfter({ type: 'commentary', token: 'not-a-token' }),
      framesAfter(null),
    ]);
    expect(signedIn).toContainEqual({
      type: 'commentary',
      matchId,
      ballSeq: lastSeq,
      text: 'Stored AI line.',
    });
    for (const frames of [badToken, plain]) {
      expect(frames.every((f) => f.type === 'ball')).toBe(true);
      expect(frames.length).toBeGreaterThan(0); // the ball stream carries on
    }
    // Balls on the opted-in socket still come in increasing seq, after since.
    const seqs = signedIn.filter((f) => f.type === 'ball').map((f) => f.seq!);
    expect(
      seqs.every((seq, i) => seq > lastSeq && (i === 0 || seq > seqs[i - 1]!)),
    ).toBe(true);
  });

  it('reaches 50 fans with each ball within 1 s', async () => {
    const { lastSeq } = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}`)
        .expect(200)
    ).body as { lastSeq: number };
    const fans = await Promise.all(
      Array.from({ length: 50 }, () =>
        collect(
          `ws://localhost:${port}/ws?matchId=${matchId}&since=${lastSeq}`,
          2,
        ),
      ),
    );
    for (const i of [0, 1]) {
      const seqs = new Set(fans.map((f) => f[i]!.seq));
      expect(seqs.size).toBe(1);
      const times = fans.map((f) => f[i]!.at);
      expect(Math.max(...times) - Math.min(...times)).toBeLessThan(1000);
    }
  });

  it('gzips a ball history for a client that accepts it', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/matches/${matchId}/balls?since=0`)
      .set('Accept-Encoding', 'gzip')
      .expect(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect((res.body as { balls: unknown[] }).balls.length).toBeGreaterThan(0);
  });
});

/** Signs up a new fan and returns their bearer token. */
async function signUpFan(name: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/signup')
    .send({
      email: `${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
      password: 'correct-horse',
      name,
    })
    .expect(201);
  return res.body.token as string;
}

/** Resolves with the first ball message that matches. */
function waitForBall(
  url: string,
  match: (ball: {
    innings: number;
    over: number;
    overComplete: boolean;
    inningsComplete: boolean;
  }) => boolean,
  timeoutMs = 20_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('No matching ball in time'));
    }, timeoutMs);
    socket.on('message', (data) => {
      if (!match(JSON.parse(String(data)))) return;
      clearTimeout(timer);
      socket.close();
      resolve();
    });
    socket.on('error', reject);
  });
}

describe('Predictions, leaderboard and chat (e2e)', () => {
  let matchId: string;
  let token: string;

  beforeAll(async () => {
    process.env['SIMULATOR_ENABLED'] = 'true';
    const match = await app.get(SimulatorService).create({
      slug: `e2e-calls-${Date.now()}`,
      format: 'T20',
      teamA: 'IND',
      teamB: 'AUS',
      start: true,
      minDelayMs: 500,
      maxDelayMs: 600,
    });
    matchId = match.id;
    token = await signUpFan('Caller');
  });

  afterAll(async () => {
    await app.get(SimulatorService).stop(matchId);
    await app.get(MatchesRepository).setStatus(matchId, 'COMPLETED');
    process.env['SIMULATOR_ENABLED'] = 'false';
  });

  it('a call needs sign-in and a valid bucket', async () => {
    await request(app.getHttpServer())
      .post(`/api/matches/${matchId}/predictions`)
      .send({ innings: 1, over: 2, bucket: '6-10' })
      .expect(401);
    await request(app.getHttpServer())
      .post(`/api/matches/${matchId}/predictions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 2, bucket: '7-9' })
      .expect(400);
  });

  it('takes one call for the open over, refuses a second and other overs, then scores it', async () => {
    const { open } = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}/predictions`)
        .expect(200)
    ).body as {
      open: { innings: number; over: number };
    };
    expect(open).toEqual({
      innings: expect.any(Number),
      over: expect.any(Number),
    });

    const call = (over: number) =>
      request(app.getHttpServer())
        .post(`/api/matches/${matchId}/predictions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: open.innings, over, bucket: '6-10' });
    const first = await call(open.over).expect(201);
    expect(first.body.prediction).toMatchObject({
      innings: open.innings,
      over: open.over,
      bucket: '6-10',
      points: null,
    });
    await call(open.over).expect(409);
    await call(open.over + 1).expect(409);

    // Wait for the called over to end, then the table shows the fan.
    await waitForBall(
      `ws://localhost:${port}/ws?matchId=${matchId}&since=0`,
      (b) =>
        b.innings === open.innings &&
        b.over === open.over &&
        (b.overComplete || b.inningsComplete),
    );
    const board = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}/leaderboard`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body as {
      leaderboard: { name: string; you: boolean; calls: number }[];
      you: { calls: number; points: number };
    };
    expect(board.you).toMatchObject({ calls: 1 });
    expect([0, 3, 10]).toContain(board.you.points);
    expect(board.leaderboard.find((row) => row.you)).toMatchObject({
      name: 'Caller',
      calls: 1,
      lastCalls: [board.you.points],
    });

    const mine = (
      await request(app.getHttpServer())
        .get(`/api/matches/${matchId}/predictions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body as { predictions: { points: number | null }[] };
    expect(mine.predictions).toHaveLength(1);
    expect(mine.predictions[0]!.points).toBe(board.you.points);
  });

  it('the scorecard is public, matches the scoreboard, and is 404 for an unknown match', async () => {
    const [card, detail] = await Promise.all([
      request(app.getHttpServer())
        .get(`/api/matches/${matchId}/scorecard`)
        .expect(200),
      request(app.getHttpServer()).get(`/api/matches/${matchId}`).expect(200),
    ]);
    expect(card.body).toMatchObject({
      matchId,
      lastSeq: detail.body.lastSeq,
      scorecard: { innings: expect.any(Array), toss: expect.any(String) },
    });
    for (const inn of card.body.scorecard.innings as {
      score: string;
      battingCard: unknown[];
    }[]) {
      expect(inn.score).toMatch(/^\d+\/\d+$/);
      expect(inn.battingCard.length).toBeGreaterThan(0);
    }
    await request(app.getHttpServer())
      .get('/api/matches/no-such-match/scorecard')
      .expect(404);
  });

  it('the leaderboard is public and 404 for an unknown match', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/matches/${matchId}/leaderboard`)
      .expect(200);
    expect(res.body).toMatchObject({
      matchId,
      leaderboard: expect.any(Array),
      totalFans: expect.any(Number),
      you: null,
    });
    await request(app.getHttpServer())
      .get('/api/matches/no-such-match/leaderboard')
      .expect(404);
  });

  it('chat: sign-in, 1-280 characters, 422 for abuse, live and history on /ws/chat, 5 messages in 10 s', async () => {
    await request(app.getHttpServer())
      .post(`/api/matches/${matchId}/chat`)
      .send({ text: 'hi' })
      .expect(401);
    // One fan for the whole test: a rejected message counts towards the limit too.
    const send = (text: string) =>
      request(app.getHttpServer())
        .post(`/api/matches/${matchId}/chat`)
        .set('Authorization', `Bearer ${token}`)
        .send({ text });
    const sent = await send('  first!  ').expect(201);
    expect(sent.body.message).toMatchObject({
      matchId,
      name: 'Caller',
      text: 'first!',
    });

    const frames: {
      type: string;
      message?: { text: string };
      messages?: { text: string }[];
    }[] = [];
    const socket = new WebSocket(
      `ws://localhost:${port}/ws/chat?matchId=${matchId}`,
    );
    await new Promise<void>((resolve, reject) => {
      socket.on('message', (data) => {
        frames.push(JSON.parse(String(data)));
        resolve();
      });
      socket.on('error', reject);
    });
    expect(frames[0]!.type).toBe('chat-history');
    expect(frames[0]!.messages!.map((m) => m.text)).toContain('first!');

    await send('   ').expect(400);
    await send('x'.repeat(281)).expect(400);
    // Blocked by moderation: never stored, never sent.
    const blocked = await send('you absolute b4stard').expect(422);
    expect(blocked.body.message).toBe('That message breaks the chat rules');
    await send('message 5').expect(201);
    const limited = await send('one too many').expect(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);

    await new Promise((r) => setTimeout(r, 200));
    socket.close();
    expect(frames.slice(1).map((f) => f.message!.text)).toEqual(['message 5']);

    // Every accepted message is stored for good, in send order; the blocked one is not.
    expect(await app.get(ChatMessagesRepository).textsOf(matchId)).toEqual([
      'first!',
      'message 5',
    ]);

    // With REDIS_URL set, the same messages are in the match's Redis list, newest first.
    const redis = app.get<RedisClient>(REDIS);
    if (redis) {
      const kept = (await redis.lrange(chatKey(matchId), 0, -1)).map(
        (item) => (JSON.parse(item) as { text: string }).text,
      );
      expect(kept).toEqual(['message 5', 'first!']);
      expect(await redis.ttl(chatKey(matchId))).toBeGreaterThan(0);
    }
  });

  it('innings summary: 400 for a bad innings, 404 while in play or for an unknown match', async () => {
    const path = (n: string, id = matchId) => `/api/matches/${id}/innings/${n}/summary`;
    await request(app.getHttpServer()).get(path('3')).expect(400);
    await request(app.getHttpServer()).get(path('x')).expect(400);
    await request(app.getHttpServer()).get(path('1')).expect(404);
    await request(app.getHttpServer()).get(path('1', 'no-such-match')).expect(404);
  });

  it('every error has one JSON shape: validation, unknown route, broken JSON', async () => {
    const shape = {
      statusCode: expect.any(Number),
      error: expect.any(String),
      message: expect.any(String),
      path: expect.any(String),
      timestamp: expect.any(String),
    };
    const invalid = await request(app.getHttpServer()).get(`/api/matches/${matchId}/balls?since=abc`).expect(400);
    expect(invalid.body).toMatchObject({
      ...shape,
      statusCode: 400,
      error: 'Bad Request',
      path: `/api/matches/${matchId}/balls?since=abc`,
    });
    expect(invalid.body.details).toEqual(expect.arrayContaining([expect.any(String)]));

    const missing = await request(app.getHttpServer()).get('/api/no-such-route').expect(404);
    expect(missing.body).toMatchObject({ ...shape, statusCode: 404, error: 'Not Found' });

    const broken = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ')
      .expect(400);
    expect(broken.body).toMatchObject({ ...shape, message: 'The request body is not valid JSON.' });
  });

  it('WS /ws/chat closes with 4404 for an unknown match', async () => {
    const code = await new Promise<number>((resolve, reject) => {
      const socket = new WebSocket(
        `ws://localhost:${port}/ws/chat?matchId=no-such-match`,
      );
      socket.on('close', (c) => resolve(c));
      socket.on('error', reject);
    });
    expect(code).toBe(4404);
  });

  it('ask: sign-in, 1-300 characters, 503 while switched off', async () => {
    await request(app.getHttpServer())
      .post(`/api/matches/${matchId}/ask`)
      .send({ question: 'Who is top scorer?' })
      .expect(401);
    const ask = (question: string) =>
      request(app.getHttpServer())
        .post(`/api/matches/${matchId}/ask`)
        .set('Authorization', `Bearer ${token}`)
        .send({ question });
    await ask('   ').expect(400);
    await ask('x'.repeat(301)).expect(400);
    const off = await ask('Who is top scorer?').expect(503);
    expect(off.headers['retry-after']).toBeUndefined();
  });
});
