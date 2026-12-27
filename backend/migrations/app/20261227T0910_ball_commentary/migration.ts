#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5fbb100a4682e2032a80639de3d6a1fccce0e591b27f421c4ddaca2853601d91/contract';
import startContract from '../../snapshots/5fbb100a4682e2032a80639de3d6a1fccce0e591b27f421c4ddaca2853601d91/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/df65bb1bfd39fbe68c7902d6cd5229a456ac3014f920e347e6c7479b768bf65a/contract';
import endContract from '../../snapshots/df65bb1bfd39fbe68c7902d6cd5229a456ac3014f920e347e6c7479b768bf65a/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'ball_records',
        column: col('commentary', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
