#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/d9b43b8cb83ce8141666cf3654f86bd3070defff23ed4c8094092958c0e10744/contract';
import endContract from '../../snapshots/d9b43b8cb83ce8141666cf3654f86bd3070defff23ed4c8094092958c0e10744/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/df65bb1bfd39fbe68c7902d6cd5229a456ac3014f920e347e6c7479b768bf65a/contract';
import startContract from '../../snapshots/df65bb1bfd39fbe68c7902d6cd5229a456ac3014f920e347e6c7479b768bf65a/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'chat_messages',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('match_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_match_id_created_at_id_idx_1e73ffe9',
        columns: ['match_id', 'created_at', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_match_id_idx_105a9a80',
        columns: ['match_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_user_id_idx_6c952402',
        columns: ['user_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_messages',
        foreignKey: {
          name: 'chat_messages_match_id_fkey',
          columns: ['match_id'],
          references: { schema: 'public', table: 'matches', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_messages',
        foreignKey: {
          name: 'chat_messages_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
