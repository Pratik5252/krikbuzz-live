/*
 * SAMPLE DATA for calls, the table and chat until they are wired. Shapes are
 * close to what the API will send, so the components can switch to real data
 * with little change. Fans are fictional.
 */

export type Bucket = '0-5' | '6-10' | '11+'

export const BUCKETS: { value: Bucket; label: string }[] = [
  { value: '0-5', label: 'Tight' },
  { value: '6-10', label: 'Par' },
  { value: '11+', label: 'Big' },
]

/** The over being bowled now, with the fan's locked call for it. */
export const CURRENT_CALL = { over: 17, pick: '6-10' as Bucket, runsSoFar: 5 }
/** The next over: calls are open until it starts. */
export const NEXT_CALL = { over: 18, ballsUntilLock: 4 }

/** Points per call: 10 right bucket, 3 adjacent, 0 otherwise. */
export type CallResult = 10 | 3 | 0

export interface TableRow {
  rank: number
  name: string
  points: number
  lastCalls: CallResult[]
  you?: boolean
}

export const TABLE: TableRow[] = [
  { rank: 1, name: 'cover_drive_88', points: 86, lastCalls: [10, 10, 3, 10] },
  { rank: 2, name: 'Ananya P', points: 79, lastCalls: [3, 10, 10, 3] },
  { rank: 3, name: 'deepfinelegs', points: 73, lastCalls: [10, 0, 10, 10] },
  { rank: 4, name: 'Rohan K', points: 70, lastCalls: [10, 3, 3, 10] },
  { rank: 5, name: 'yorkerqueen', points: 66, lastCalls: [0, 10, 10, 3] },
  { rank: 6, name: 'Sam T', points: 61, lastCalls: [3, 3, 10, 0] },
  { rank: 7, name: 'midwicket_mo', points: 58, lastCalls: [10, 0, 3, 10] },
  { rank: 8, name: 'Priya S', points: 55, lastCalls: [0, 3, 10, 3] },
]

export const YOUR_ROW: TableRow = { rank: 37, name: 'You', points: 34, lastCalls: [3, 10, 0, 3], you: true }
export const TABLE_SIZE = 1284

export interface ChatMessage {
  id: number
  name: string
  text: string
  /** Over and ball the message was sent at, e.g. "16.1". */
  at: string
}

export const CHAT: ChatMessage[] = [
  { id: 1, name: 'Ananya P', text: 'Walsh took that well, swirling in the lights.', at: '14.2' },
  { id: 2, name: 'Rohan K', text: '27 off 22 with seven in hand. This is ours.', at: '15.6' },
  { id: 3, name: 'deepfinelegs', text: 'Carter has one more after this. Keep him to singles.', at: '16.1' },
  { id: 4, name: 'Sam T', text: 'That straight drive though.', at: '16.1' },
  { id: 5, name: 'cover_drive_88', text: 'Calling 6-10 for the 18th, Lyle is back.', at: '16.2' },
]
