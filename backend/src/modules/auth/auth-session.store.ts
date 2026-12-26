import { Inject, Injectable } from '@nestjs/common';
import { AuthenticationStorage, type RefreshTokenRecord, type RefreshTokenStore } from '@nestjs/authentication';
import { DB, type Db } from '../../prisma/prisma.module.js';

/** The fields of an `auth_sessions` row. */
interface AuthSessionRow {
  id: string;
  familyId: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  familyExpiresAt: Date;
  usedAt: Date | null;
  revoked: boolean;
  claims: string | null;
}

/**
 * Refresh tokens in Postgres (`auth_sessions`), for `TokenService`.
 * The package hashes each token and owns the rotation and reuse logic; this
 * class only stores rows and answers its questions.
 *
 * A family is revoked when any of its rows has `revoked = true`, so tokens
 * saved after the revocation are covered too, as `RefreshTokenStore` requires.
 */
@Injectable()
export class AuthSessionStore implements RefreshTokenStore {
  constructor(@Inject(DB) private readonly db: Db, storage: AuthenticationStorage) {
    storage.registerSource({ refreshTokens: this });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.db.orm.public.AuthSession.where({ id }).first();
    return row ? toRecord(row) : undefined;
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    // Families past their absolute lifetime can never be used again: drop them
    // so the table stays bounded. The time comes from TokenService's clock.
    await this.db.orm.public.AuthSession.where((s) => s.familyExpiresAt.lt(record.createdAt)).deleteAll();
    await this.db.orm.public.AuthSession.create({
      id: record.id,
      familyId: record.familyId,
      userId: record.userId,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      familyExpiresAt: record.familyExpiresAt,
      usedAt: record.usedAt ?? null,
      claims: record.claims ? JSON.stringify(record.claims) : null,
    });
  }

  /** One conditional UPDATE: of concurrent calls, only one sees a row change. */
  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    const changed = await this.db.orm.public.AuthSession.where({ id, usedAt: null }).updateAndCount({ usedAt: at });
    return changed === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.db.orm.public.AuthSession.where({ familyId }).updateAndCount({ revoked: true });
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const row = await this.db.orm.public.AuthSession.select('id').where({ familyId, revoked: true }).first();
    return row !== null;
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.db.orm.public.AuthSession.where({ userId }).updateAndCount({ revoked: true });
  }
}

/** Optional fields come back absent, never null, as `RefreshTokenStore` expects. */
function toRecord(row: AuthSessionRow): RefreshTokenRecord {
  return {
    id: row.id,
    familyId: row.familyId,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    familyExpiresAt: row.familyExpiresAt,
    ...(row.usedAt ? { usedAt: row.usedAt } : {}),
    ...(row.claims ? { claims: JSON.parse(row.claims) as Record<string, unknown> } : {}),
  };
}
