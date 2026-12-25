import 'dotenv/config';
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';
import { definePrismaConfig } from 'prisma/config';

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    db: {
      // Local Postgres in Docker (see backend/.env). For the hosted Supabase
      // database, pass its session-pooler URL explicitly:
      //   pnpm prisma db migrate --db "<DIRECT_URL from .env.supabase>"
      connection: process.env['DATABASE_URL']!,
    },
  }),
});
