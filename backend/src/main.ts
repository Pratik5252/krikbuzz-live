import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Behind a reverse proxy (Caddy in production), trust that many hops so the
  // client's address comes from X-Forwarded-For: per-IP rate limits then count
  // fans, not the proxy. Unset locally, where clients connect directly.
  const proxyHops = Number(process.env['TRUST_PROXY_HOPS'] ?? 0);
  if (proxyHops > 0) app.set('trust proxy', proxyHops);
  app.setGlobalPrefix('api');
  // Plain WebSocket at /ws. The global prefix does not apply to it.
  app.useWebSocketAdapter(new WsAdapter(app));
  // Gzips REST responses over 1 KB, such as a match's ball history. WebSocket messages are not touched.
  app.use(compression());
  app.use(cookieParser());
  // whitelist drops unknown fields; forbidNonWhitelisted turns them into a 400.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Credentials are needed only for the refresh cookie, which in production goes
  // through the Vercel rewrite (same origin). This covers direct calls in dev.
  // Retry-After is exposed so the page can say how long to wait after a 429 or 503.
  app.enableCors({ origin: process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:5173', credentials: true, exposedHeaders: ['Retry-After'] });
  app.enableShutdownHooks();
  await app.listen(process.env['PORT'] ?? 3000);
}
await bootstrap();
