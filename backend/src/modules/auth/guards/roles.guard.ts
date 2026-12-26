import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser, Role } from '../../users/types/user.types.js';

/** Metadata key under which `@Roles()` stores the allowed roles. */
export const ROLES_KEY = 'krikbuzz:roles';

/**
 * Allows the request only when the signed-in user has one of the route's roles.
 * Runs after the global authentication guard, so the user is already loaded from
 * the DB: a role changed in SQL applies on the very next request.
 * It reads `request.user`, which that guard sets: `AuthenticationContext` is
 * empty inside guards and only filled for the handler.
 * No user (a `@Public()` route) is a 401; the wrong role is a 403.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed || allowed.length === 0) return true;
    const user = context.switchToHttp().getRequest<{ user?: AuthUser | null }>().user;
    if (!user) throw new UnauthorizedException();
    if (!allowed.includes(user.role)) throw new ForbiddenException('Not allowed for your role');
    return true;
  }
}
