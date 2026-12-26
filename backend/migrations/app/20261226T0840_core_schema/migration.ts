#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2d4077ddd9abeeeaef8f122dc05f50ce8a41d010dc48aa7a5713054d58d9e724/contract';
import endContract from '../../snapshots/2d4077ddd9abeeeaef8f122dc05f50ce8a41d010dc48aa7a5713054d58d9e724/contract.json' with { type: 'json' };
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

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'ball_records',
        columns: [
          col('batter_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('batter_runs', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('dismissed_player_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('extra_type', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('extras', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('innings_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('is_valid_delivery', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('match_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('non_striker_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('over_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('seq', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('wicket_type', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['seq']),
          checkExpression(
            'ball_records_extra_type_check_57ce1c1a',
            sql`"extra_type" IN ('WIDE', 'NO_BALL', 'BYE', 'LEG_BYE')`,
          ),
          checkExpression(
            'ball_records_wicket_type_check_ca7c34c9',
            sql`"wicket_type" IN ('BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'innings',
        columns: [
          col('batting_team_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('bowling_team_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('inning_phase', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('match_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'matches',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('format', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('result_team_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('UPCOMING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('team_a_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('team_b_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('toss_won', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('matches_format_check_e7e57d6d', sql`"format" IN ('T20', 'ODI')`),
          checkExpression(
            'matches_status_check_8e2b811f',
            sql`"status" IN ('UPCOMING', 'LIVE', 'COMPLETED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'overs',
        columns: [
          col('bowler_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('completed_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('innings_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('over_number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('started_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('UPCOMING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'overs_status_check_8e2b811f',
            sql`"status" IN ('UPCOMING', 'LIVE', 'COMPLETED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'player_skills',
        columns: [
          col('aggression', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('batting', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('bowling', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('bowling_style', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('control', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('player_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['player_id']),
          checkExpression(
            'player_skills_bowling_style_check_55091b1f',
            sql`"bowling_style" IN ('PACE', 'SPIN')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'players',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('batting_order', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('bowling_order', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('team_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'players_type_check_695194a3',
            sql`"type" IN ('BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'teams',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'user_types',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'users',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('is_deleted', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('password_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_type_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'innings',
        constraint: 'innings_match_id_inning_phase_key',
        columns: ['match_id', 'inning_phase'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'overs',
        constraint: 'overs_innings_id_over_number_key',
        columns: ['innings_id', 'over_number'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'players',
        constraint: 'players_team_id_batting_order_key',
        columns: ['team_id', 'batting_order'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'teams',
        constraint: 'teams_code_key',
        columns: ['code'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'user_types',
        constraint: 'user_types_type_key',
        columns: ['type'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'users',
        constraint: 'users_email_key',
        columns: ['email'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_batter_id_idx_ad30d235',
        columns: ['batter_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_dismissed_player_id_idx_3ddb3231',
        columns: ['dismissed_player_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_innings_id_idx_7a19daf1',
        columns: ['innings_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_match_id_idx_105a9a80',
        columns: ['match_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_match_id_seq_idx_86291b43',
        columns: ['match_id', 'seq'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_non_striker_id_idx_fa5fa2c5',
        columns: ['non_striker_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ball_records',
        index: 'ball_records_over_id_idx_820144ed',
        columns: ['over_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'innings',
        index: 'innings_batting_team_id_idx_5a329d84',
        columns: ['batting_team_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'innings',
        index: 'innings_bowling_team_id_idx_9a9e9460',
        columns: ['bowling_team_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'innings',
        index: 'innings_match_id_idx_105a9a80',
        columns: ['match_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_live_slug_key_31c61668',
        columns: ['slug'],
        extras: { where: sql`(status = 'LIVE')`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_result_team_id_idx_91d705e1',
        columns: ['result_team_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_team_a_id_idx_5e42b402',
        columns: ['team_a_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_team_b_id_idx_bfe8c9b5',
        columns: ['team_b_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_toss_won_idx_209907b6',
        columns: ['toss_won'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'overs',
        index: 'overs_bowler_id_idx_3e3bbeb5',
        columns: ['bowler_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'overs',
        index: 'overs_innings_id_idx_7a19daf1',
        columns: ['innings_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'players',
        index: 'players_team_id_idx_d177da93',
        columns: ['team_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'users',
        index: 'users_user_type_id_idx_644959e1',
        columns: ['user_type_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ball_records',
        foreignKey: {
          name: 'ball_records_batter_id_fkey',
          columns: ['batter_id'],
          references: { schema: 'public', table: 'players', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ball_records',
        foreignKey: {
          name: 'ball_records_dismissed_player_id_fkey',
          columns: ['dismissed_player_id'],
          references: { schema: 'public', table: 'players', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ball_records',
        foreignKey: {
          name: 'ball_records_innings_id_fkey',
          columns: ['innings_id'],
          references: { schema: 'public', table: 'innings', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ball_records',
        foreignKey: {
          name: 'ball_records_match_id_fkey',
          columns: ['match_id'],
          references: { schema: 'public', table: 'matches', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ball_records',
        foreignKey: {
          name: 'ball_records_non_striker_id_fkey',
          columns: ['non_striker_id'],
          references: { schema: 'public', table: 'players', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ball_records',
        foreignKey: {
          name: 'ball_records_over_id_fkey',
          columns: ['over_id'],
          references: { schema: 'public', table: 'overs', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'innings',
        foreignKey: {
          name: 'innings_batting_team_id_fkey',
          columns: ['batting_team_id'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'innings',
        foreignKey: {
          name: 'innings_bowling_team_id_fkey',
          columns: ['bowling_team_id'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'innings',
        foreignKey: {
          name: 'innings_match_id_fkey',
          columns: ['match_id'],
          references: { schema: 'public', table: 'matches', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'matches',
        foreignKey: {
          name: 'matches_result_team_id_fkey',
          columns: ['result_team_id'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'matches',
        foreignKey: {
          name: 'matches_team_a_id_fkey',
          columns: ['team_a_id'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'matches',
        foreignKey: {
          name: 'matches_team_b_id_fkey',
          columns: ['team_b_id'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'matches',
        foreignKey: {
          name: 'matches_toss_won_fkey',
          columns: ['toss_won'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'overs',
        foreignKey: {
          name: 'overs_bowler_id_fkey',
          columns: ['bowler_id'],
          references: { schema: 'public', table: 'players', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'overs',
        foreignKey: {
          name: 'overs_innings_id_fkey',
          columns: ['innings_id'],
          references: { schema: 'public', table: 'innings', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'player_skills',
        foreignKey: {
          name: 'player_skills_player_id_fkey',
          columns: ['player_id'],
          references: { schema: 'public', table: 'players', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'players',
        foreignKey: {
          name: 'players_team_id_fkey',
          columns: ['team_id'],
          references: { schema: 'public', table: 'teams', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'users',
        foreignKey: {
          name: 'users_user_type_id_fkey',
          columns: ['user_type_id'],
          references: { schema: 'public', table: 'user_types', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
