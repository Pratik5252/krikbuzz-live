import 'dotenv/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

// Needs the local Postgres from docker-compose and JWT_SECRET in backend/.env.
describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  const email = `fan-${Date.now()}@example.com`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 })) // fast hashes for tests
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health is public', () =>
    request(app.getHttpServer()).get('/api/health').expect(200).expect({ status: 'ok' }));

  it('signup returns 201 with token and fan user, then 409 for the same email', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email, password: 'correct-horse', name: 'Fan' })
      .expect(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ email, name: 'Fan', role: 'FAN' });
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
      .expect((r) => expect(r.body.role).toBe('FAN'));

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
