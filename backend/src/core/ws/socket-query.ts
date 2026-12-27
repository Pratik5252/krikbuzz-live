import type { IncomingMessage } from 'node:http';

/** The query parameters of a WebSocket upgrade request. */
export function socketQuery(request: IncomingMessage): URLSearchParams {
  return new URL(request.url ?? '/', 'http://localhost').searchParams;
}

/** `matchId` from the query: a match id or a slug, trimmed. Null when missing or too long. */
export function matchIdParam(query: URLSearchParams): string | null {
  const matchId = query.get('matchId')?.trim() ?? '';
  return matchId && matchId.length <= 64 ? matchId : null;
}
