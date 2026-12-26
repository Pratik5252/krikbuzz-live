/** The two roles M1 enforces on the server. Matches the rows of `user_types.type`. */
export type Role = 'FAN' | 'ADMIN';

/** A user as the app sees it: never carries the password hash. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}
