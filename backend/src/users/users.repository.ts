import { ConflictException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DB, type Db } from '../prisma/prisma.module.js';
import type { AuthUser, Role } from './user.types.js';

/** `user_types.type` for each API role. The API speaks lowercase (spec); the table keeps its seeded values. */
const DB_TYPE: Record<Role, string> = { fan: 'FAN', admin: 'ADMIN' };

/** PostgreSQL's unique_violation code. */
const UNIQUE_VIOLATION = '23505';

/** The fields of a `users` row this repository reads. */
interface UserRow {
  id: string;
  name: string;
  email: string;
  userTypeId: number;
}

/**
 * Users and their roles. The password hash never leaves this class except
 * through `findCredentials()`, so it can't end up in a response or a log.
 */
@Injectable()
export class UsersRepository implements OnModuleInit {
  /** `user_types.id` by role, and back. Two rows that never change, so they're cached. */
  private readonly roleIds = new Map<Role, number>();
  private readonly rolesById = new Map<number, Role>();

  constructor(@Inject(DB) private readonly db: Db) {}

  /** Makes sure the FAN and ADMIN rows exist, then caches their ids. */
  async onModuleInit(): Promise<void> {
    for (const [role, type] of Object.entries(DB_TYPE) as [Role, string][]) {
      let row = await this.db.orm.public.UserType.where({ type }).first();
      if (!row) {
        try {
          row = await this.db.orm.public.UserType.create({ type });
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
          row = await this.db.orm.public.UserType.where({ type }).first(); // another instance created it
        }
      }
      if (!row) throw new Error(`user_types row ${type} is missing`);
      this.roleIds.set(role, row.id);
      this.rolesById.set(row.id, role);
    }
  }

  /** Creates a fan. Throws 409 when the email is taken; the unique index decides, so two racing signups can't both win. */
  async createFan(name: string, email: string, passwordHash: string): Promise<AuthUser> {
    try {
      const row = await this.db.orm.public.User.select('id', 'name', 'email', 'userTypeId').create({
        name,
        email,
        passwordHash,
        userTypeId: this.roleId('fan'),
      });
      return this.toUser(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Email is already registered');
      throw error;
    }
  }

  /** The current user with their current role, or null when unknown or deleted. Runs on every authenticated request. */
  async findById(id: string): Promise<AuthUser | null> {
    const row = await this.db.orm.public.User.select('id', 'name', 'email', 'userTypeId')
      .where({ id, isDeleted: false })
      .first();
    return row ? this.toUser(row) : null;
  }

  /** The user and their password hash, for sign-in only. */
  async findCredentials(email: string): Promise<{ user: AuthUser; passwordHash: string } | null> {
    const row = await this.db.orm.public.User.select('id', 'name', 'email', 'userTypeId', 'passwordHash')
      .where({ email, isDeleted: false })
      .first();
    return row ? { user: this.toUser(row), passwordHash: row.passwordHash } : null;
  }

  /** Stores a fresh hash after the hashing cost changed. */
  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.orm.public.User.where({ id }).updateFirst({ passwordHash });
  }

  private roleId(role: Role): number {
    const id = this.roleIds.get(role);
    if (id === undefined) throw new Error(`Role ${role} is not loaded`);
    return id;
  }

  private toUser(row: UserRow): AuthUser {
    const role = this.rolesById.get(row.userTypeId);
    if (!role) throw new Error(`Unknown user_type_id ${row.userTypeId}`);
    return { id: row.id, name: row.name, email: row.email, role };
  }
}

/** True for a PostgreSQL unique violation, wherever the driver put the code. */
function isUniqueViolation(error: unknown): boolean {
  const e = error as { sqlState?: string; code?: string; cause?: { sqlState?: string; code?: string } };
  return [e?.sqlState, e?.code, e?.cause?.sqlState, e?.cause?.code].includes(UNIQUE_VIOLATION);
}
