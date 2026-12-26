import type { AuthUser } from '../../users/types/user.types.js';

/** Types `@CurrentUser()` and `AuthenticationContext.user` as our user. */
declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
  }
}
