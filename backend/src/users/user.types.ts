/** The two roles M1 enforces on the server. Matches the rows of `user_types.type`. */
/** Roles as the API spells them (the spec says `fan` and `admin`). The database stores FAN and ADMIN. */
export type Role = 'fan' | 'admin';

/** A user as the app sees it: never carries the password hash. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}
