/** PostgreSQL's unique_violation code. */
const UNIQUE_VIOLATION = '23505';

/** True for a PostgreSQL unique violation, wherever the driver put the code. */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { sqlState?: string; code?: string; cause?: { sqlState?: string; code?: string } };
  return [e?.sqlState, e?.code, e?.cause?.sqlState, e?.cause?.code].includes(UNIQUE_VIOLATION);
}
