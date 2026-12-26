#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/373a0913ffdd563f028ded5fc9c7f56138cf27f3240c862ab1a8020cb883ec09/contract';
import startContract from '../../snapshots/373a0913ffdd563f028ded5fc9c7f56138cf27f3240c862ab1a8020cb883ec09/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9c1e256e355264dab1242e93797c8a62c7ada63da89a9e6a380a41434dde1232/contract';
import endContract from '../../snapshots/9c1e256e355264dab1242e93797c8a62c7ada63da89a9e6a380a41434dde1232/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'auth_sessions',
        constraint: 'auth_sessions_token_hash_key',
      }),
      this.dropDefault({ schema: 'public', table: 'auth_sessions', column: 'created_at' }),
      this.dropColumn({ schema: 'public', table: 'auth_sessions', column: 'replaced_by' }),
      this.dropColumn({ schema: 'public', table: 'auth_sessions', column: 'revoked_at' }),
      this.dropColumn({ schema: 'public', table: 'auth_sessions', column: 'token_hash' }),
      this.addColumn({
        schema: 'public',
        table: 'auth_sessions',
        column: col('claims', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'auth_sessions',
        column: col('revoked', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'auth_sessions',
        column: col('used_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.alterColumnType({
        schema: 'public',
        table: 'auth_sessions',
        column: 'family_id',
        type: 'text',
      }),
      this.alterColumnType({
        schema: 'public',
        table: 'auth_sessions',
        column: 'id',
        type: 'text',
      }),
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'auth_sessions',
        column: 'family_expires_at',
        type: 'timestamptz(3)',
        temporaryDefault: sql`'epoch'`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'auth_sessions',
        index: 'auth_sessions_family_expires_at_idx_db8e2f8d',
        columns: ['family_expires_at'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
