#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/c22351da99c115c6d27db5ab6a762bd487f38420fb004e52e22bca00dfe0a826/contract';
import endContract from '../../snapshots/c22351da99c115c6d27db5ab6a762bd487f38420fb004e52e22bca00dfe0a826/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d9b43b8cb83ce8141666cf3654f86bd3070defff23ed4c8094092958c0e10744/contract';
import startContract from '../../snapshots/d9b43b8cb83ce8141666cf3654f86bd3070defff23ed4c8094092958c0e10744/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'innings_summaries',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('highlights', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('innings_number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('match_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('summary', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'innings_summaries',
        constraint: 'innings_summaries_match_id_innings_number_key',
        columns: ['match_id', 'innings_number'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'innings_summaries',
        index: 'innings_summaries_match_id_idx_105a9a80',
        columns: ['match_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'innings_summaries',
        foreignKey: {
          name: 'innings_summaries_match_id_fkey',
          columns: ['match_id'],
          references: { schema: 'public', table: 'matches', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
