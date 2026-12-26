import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticationContext, AuthenticationError } from '@nestjs/authentication';
import { RolesGuard } from './roles.guard.js';
import type { AuthUser, Role } from '../users/user.types.js';

const fan: AuthUser = { id: 'u1', name: 'Fan', email: 'fan@example.com', role: 'fan' };
const admin: AuthUser = { ...fan, id: 'u2', role: 'admin' };

function setup(roles: Role[] | undefined) {
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(roles) } as unknown as Reflector;
  const auth = new AuthenticationContext<AuthUser>();
  const guard = new RolesGuard(reflector, auth);
  const context = { getHandler: () => () => {}, getClass: () => class {} } as unknown as ExecutionContext;
  const check = (user: AuthUser | null) =>
    auth.run(user ? { user } : null, () => guard.canActivate(context));
  return { check };
}

describe('RolesGuard', () => {
  it('allows any signed-in user on a route without @Roles', () => {
    expect(setup(undefined).check(fan)).toBe(true);
  });

  it('allows an admin on an admin route', () => {
    expect(setup(['admin']).check(admin)).toBe(true);
  });

  it('rejects a fan on an admin route with 403', () => {
    expect(() => setup(['admin']).check(fan)).toThrow(ForbiddenException);
  });

  it('rejects an anonymous caller with 401', () => {
    expect(() => setup(['admin']).check(null)).toThrow(AuthenticationError);
  });
});
