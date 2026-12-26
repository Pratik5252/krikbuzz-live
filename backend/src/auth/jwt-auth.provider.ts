import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import { UsersRepository } from '../users/users.repository.js';
import type { AuthUser } from '../users/user.types.js';

/**
 * Authenticates `Authorization: Bearer <access token>`. The token carries only
 * the user id; the user and role are loaded on every request, so a role change
 * or a deleted account takes effect at once (D28).
 */
@Injectable()
export class JwtAuth extends JwtBearerProvider<AuthUser> {
  constructor(private readonly users: UsersRepository, registry: AuthenticationRegistry) {
    super(); // verifies with the module's accessToken options
    registry.registerProvider(this);
  }

  protected validate(claims: JwtClaims): Promise<AuthUser | null> | null {
    return claims.sub ? this.users.findById(claims.sub) : null;
  }
}
