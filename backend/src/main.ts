import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  // whitelist drops unknown fields; forbidNonWhitelisted turns them into a 400.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Credentials are needed only for the refresh cookie, which in production goes
  // through the Vercel rewrite (same origin). This covers direct calls in dev.
  app.enableCors({ origin: process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:5173', credentials: true });
  app.enableShutdownHooks();
  await app.listen(process.env['PORT'] ?? 3000);
}
await bootstrap();
