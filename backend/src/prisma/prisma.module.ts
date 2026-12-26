import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { db } from './db.js';

/** Injection token for the shared Prisma client. */
export const DB = Symbol('DB');

/** The Prisma client type, for constructor parameters. */
export type Db = typeof db;

/** Closes the connection pool when the app shuts down (needs `app.enableShutdownHooks()`). */
@Injectable()
class DbLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly database: Db) {}

  async onApplicationShutdown(): Promise<void> {
    await this.database.close();
  }
}

/** Provides one Prisma client for the whole process. */
@Global()
@Module({
  providers: [{ provide: DB, useValue: db }, DbLifecycle],
  exports: [DB],
})
export class PrismaModule {}
