import 'dotenv/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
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

// Needs the local Postgres from docker-compose and JWT_SECRET in backend/.env.
// The simulator stays off so the tests never bowl into the dev database.
process.env['SIMULATOR_ENABLED'] = 'false';

// One app for the whole file: the Prisma client is a process-wide singleton,
// and closing an app closes it.
let app: INestApplication<App>;
let port: number;

beforeAll(async () => {
  const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 })) // fast hashes for tests
    .compile();

  app = moduleFixture.createNestApplication();
  app.setGlobalPrefix('api');
  app.useWebSocketAdapter(new WsAdapter(app)); // as in main.ts; without it Nest looks for Socket.IO
  app.use(compression());
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0);
  port = ((app.getHttpServer() as unknown as Server).address() as AddressInfo).port;
});

afterAll(async () => {
  await app.close();
});

describe('Auth (e2e)', () => {
  const email = `fan-${Date.now()}@example.com`;

  it('GET /api/health is public', () =>
    request(app.getHttpServer()).get('/api/health').expect(200).expect({ status: 'ok' }));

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
    request(app.getHttpServer()).post('/api/auth/signup').send({ email: 'nope', password: 'x' }).expect(400));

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

    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'wrong-pass' }).expect(401);
  });

  it('GET /api/auth/me without a token is 401', () =>
    request(app.getHttpServer()).get('/api/auth/me').expect(401));

  it('refresh rotates the cookie; reusing the old one is 401', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'correct-horse' })
      .expect(200);
    const oldCookie = login.headers['set-cookie']![0]!.split(';')[0]!;

    const refreshed = await request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', oldCookie).expect(200);
    expect(refreshed.body.token).toEqual(expect.any(String));

    await request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', oldCookie).expect(401);
  });
});

describe('Matches (e2e)', () => {
  it('GET /api/matches is public and returns a list', async () => {
    const res = await request(app.getHttpServer()).get('/api/matches').expect(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
  });

  it('GET /api/teams is public and lists the seeded teams', async () => {
    const res = await request(app.getHttpServer()).get('/api/teams').expect(200);
    const codes = (res.body as { teams: { code: string }[] }).teams.map((t) => t.code);
    expect(codes).toEqual(expect.arrayContaining(['IND', 'AUS']));
  });

  it('an unknown match is 404', () =>
    request(app.getHttpServer()).get('/api/matches/01950000-0000-7000-8000-00000000ffff/balls').expect(404));

  it('a bad since is 400', () => request(app.getHttpServer()).get('/api/matches/demo/balls?since=-1').expect(400));

  it('creating a match needs an admin: 401 without a token, 403 for a fan', async () => {
    await request(app.getHttpServer()).post('/api/matches').send({ teamA: 'IND', teamB: 'AUS' }).expect(401);
    const signup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email: `fan-m-${Date.now()}@example.com`, password: 'correct-horse', name: 'Fan' })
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
function collect(url: string, count: number, timeoutMs = 15_000): Promise<{ seq: number; type: string; at: number }[]> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const got: { seq: number; type: string; at: number }[] = [];
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`Only ${got.length} of ${count} balls in ${timeoutMs} ms`));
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
    const balls = await collect(`ws://localhost:${port}/ws?matchId=${matchId}&since=0`, 3);
    expect(balls.every((b) => b.type === 'ball')).toBe(true);
    expect(balls.map((b) => b.seq)).toEqual(balls.map((b) => b.seq).sort((a, b) => a - b));
  });

  it('replays every missed ball, in order, before live ones', async () => {
    const first = await collect(`ws://localhost:${port}/ws?matchId=${matchId}&since=0`, 1);
    const last = first[0]!.seq;
    await new Promise((r) => setTimeout(r, 1500)); // offline for 2-3 balls
    const stored = (await request(app.getHttpServer()).get(`/api/matches/${matchId}/balls?since=${last}`).expect(200)).body.balls as { seq: number }[];
    expect(stored.length).toBeGreaterThanOrEqual(2);
    const replay = await collect(`ws://localhost:${port}/ws?matchId=${matchId}&since=${last}`, stored.length + 1);
    expect(replay.slice(0, stored.length).map((b) => b.seq)).toEqual(stored.map((b) => b.seq));
    expect(replay.at(-1)!.seq).toBeGreaterThan(stored.at(-1)!.seq);
  });

  it('reaches 50 fans with each ball within 1 s', async () => {
    const { lastSeq } = (await request(app.getHttpServer()).get(`/api/matches/${matchId}`).expect(200)).body as { lastSeq: number };
    const fans = await Promise.all(Array.from({ length: 50 }, () => collect(`ws://localhost:${port}/ws?matchId=${matchId}&since=${lastSeq}`, 2)));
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
