import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { ROLES_KEY, RolesGuard } from '../guards/roles.guard.js';
import type { Role } from '../../users/types/user.types.js';

/**
 * Restricts a route or controller to the given roles: `@Roles('admin')`.
 * It attaches `RolesGuard` itself, so the check can't be declared without the
 * guard that enforces it. A route without `@Roles()` is open to any signed-in
 * user: put it on every route that needs a role.
 */
export const Roles = (...roles: [Role, ...Role[]]) =>
  applyDecorators(SetMetadata(ROLES_KEY, roles), UseGuards(RolesGuard));
