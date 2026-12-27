import { randomBytes } from 'node:crypto';

/**
 * UUIDv7 ids (RFC 9562): the first 48 bits are the Unix time in ms, so ids
 * sort by creation time. Within one millisecond a 12-bit counter in place of
 * the first random bits keeps them in the order they were made, so sorting by
 * id is send order on this process.
 */
let lastMs = -1;
let counter = 0;

/** A new UUIDv7, later than every id this process made before it. */
export function uuid7(now: number = Date.now()): string {
  let ms = now;
  if (ms <= lastMs) {
    ms = lastMs;
    counter += 1;
    // 4,096 ids in one millisecond: borrow the next millisecond.
    if (counter > 0xfff) {
      ms = lastMs + 1;
      counter = 0;
    }
  } else {
    counter = 0;
  }
  lastMs = ms;

  const bytes = randomBytes(16);
  bytes.writeUIntBE(ms, 0, 6);
  bytes[6] = 0x70 | (counter >> 8); // version 7, then the counter's top 4 bits
  bytes[7] = counter & 0xff;
  bytes[8] = 0x80 | (bytes[8]! & 0x3f); // variant 10
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
