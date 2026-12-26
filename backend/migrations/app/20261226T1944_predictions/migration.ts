#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5fbb100a4682e2032a80639de3d6a1fccce0e591b27f421c4ddaca2853601d91/contract';
import endContract from '../../snapshots/5fbb100a4682e2032a80639de3d6a1fccce0e591b27f421c4ddaca2853601d91/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9c1e256e355264dab1242e93797c8a62c7ada63da89a9e6a380a41434dde1232/contract';
import startContract from '../../snapshots/9c1e256e355264dab1242e93797c8a62c7ada63da89a9e6a380a41434dde1232/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'match_scores',
        columns: [
          col('calls', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('hits', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('match_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('points', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'predictions',
        columns: [
          col('bucket', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('innings_number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('match_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('over_number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('points', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'predictions_bucket_check_88ced698',
            sql`"bucket" IN ('RUNS_0_5', 'RUNS_6_10', 'RUNS_11_PLUS')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'match_scores',
        constraint: 'match_scores_match_id_user_id_key',
        columns: ['match_id', 'user_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'predictions',
        constraint: 'predictions_user_id_match_id_innings_number_over_number_key',
        columns: ['user_id', 'match_id', 'innings_number', 'over_number'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'match_scores',
        index: 'match_scores_match_id_idx_105a9a80',
        columns: ['match_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'match_scores',
        index: 'match_scores_match_id_points_idx_99355f98',
        columns: ['match_id', 'points'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'match_scores',
        index: 'match_scores_user_id_idx_6c952402',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'predictions',
        index: 'predictions_match_id_idx_105a9a80',
        columns: ['match_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'predictions',
        index: 'predictions_match_id_innings_number_over_number_idx_7653ee85',
        columns: ['match_id', 'innings_number', 'over_number'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'predictions',
        index: 'predictions_user_id_idx_6c952402',
        columns: ['user_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'match_scores',
        foreignKey: {
          name: 'match_scores_match_id_fkey',
          columns: ['match_id'],
          references: { schema: 'public', table: 'matches', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'match_scores',
        foreignKey: {
          name: 'match_scores_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'predictions',
        foreignKey: {
          name: 'predictions_match_id_fkey',
          columns: ['match_id'],
          references: { schema: 'public', table: 'matches', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'predictions',
        foreignKey: {
          name: 'predictions_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
