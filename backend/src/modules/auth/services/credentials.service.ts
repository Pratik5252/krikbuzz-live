import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { UsersRepository } from '../../users/users.repository.js';
import type { AuthUser } from '../../users/types/user.types.js';

/** Sign-up and password checks. Hashing runs on libuv's thread pool, never on the event loop. */
@Injectable()
export class CredentialsService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /** Creates a fan account. Throws 409 when the email is taken. */
  async register(name: string, email: string, password: string): Promise<AuthUser> {
    return this.users.createFan(name, email, await this.passwordHasher.hash(password));
  }

  /**
   * The user, or null when the email or password is wrong. The hash is checked
   * even for an unknown email (against a dummy), so timing reveals nothing.
   */
  async verify(email: string, password: string): Promise<AuthUser | null> {
    const found = await this.users.findCredentials(email);
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found) return null;
    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.users.updatePasswordHash(found.user.id, await this.passwordHasher.hash(password));
    }
    return found.user;
  }
}
