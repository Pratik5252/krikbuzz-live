/** WebSocket close codes the client can act on. 4xxx is the range left for applications. */
export const CLOSE_CODES = {
  /** Bad query parameters: retrying with the same URL cannot help. */
  badRequest: 4400,
  /** No such match: retrying cannot help. */
  notFound: 4404,
  /** The server failed; the client may retry. */
  serverError: 1011,
} as const;
