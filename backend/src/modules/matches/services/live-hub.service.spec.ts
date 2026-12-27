import { describe, expect, it } from 'vitest';
import type { BallEvent, CommentaryFrame } from '../types/match.types.js';
import {
  LiveHubService,
  roomFor,
  type LiveSocket,
} from './live-hub.service.js';
import { MatchEventsService } from './match-events.service.js';

class FakeSocket implements LiveSocket {
  readyState = 1;
  bufferedAmount = 0;
  sent: number[] = [];
  /** Every frame in the order sent: `ball:<seq>` or `line:<ballSeq>`. */
  log: string[] = [];
  terminated = false;
  send(data: string): void {
    const frame = JSON.parse(data) as BallEvent | CommentaryFrame | { type: 'innings-summary'; innings: number };
    if (frame.type === 'commentary') {
      this.log.push(`line:${frame.ballSeq}`);
    } else if (frame.type === 'innings-summary') {
      this.log.push(`summary:${frame.innings}`);
    } else {
      this.sent.push(frame.seq);
      this.log.push(`ball:${frame.seq}`);
    }
  }
  terminate(): void {
    this.terminated = true;
  }
}

const ball = (seq: number, matchId = 'm1'): BallEvent =>
  ({ type: 'ball', seq, matchId }) as BallEvent;

function setup() {
  const bus = new MatchEventsService();
  const hub = new LiveHubService(bus);
  hub.onModuleInit();
  const publish = (seq: number, matchId = 'm1', slug = 'demo') =>
    bus.publish({ kind: 'ball', matchId, slug, event: ball(seq, matchId) });
  const line = (ballSeq: number, matchId = 'm1', slug = 'demo') =>
    bus.publish({
      kind: 'commentary',
      slug,
      frame: { type: 'commentary', matchId, ballSeq, text: `line ${ballSeq}` },
    });
  return { hub, publish, line };
}

describe('LiveHubService replay', () => {
  it('sends missed balls first, then balls that arrived during the replay, with no repeats', () => {
    const { hub, publish } = setup();
    const socket = new FakeSocket();
    hub.join(socket, roomFor('m1', true), 10);
    publish(13); // arrives while the history is being read
    publish(14);
    hub.completeReplay(socket, [ball(11), ball(12), ball(13)]); // the read already saw 13
    publish(15);
    expect(socket.sent).toEqual([11, 12, 13, 14, 15]);
  });

  it('skips history the client already has', () => {
    const { hub } = setup();
    const socket = new FakeSocket();
    hub.join(socket, roomFor('m1', true), 12);
    hub.completeReplay(socket, [ball(11), ball(12), ball(13)]);
    expect(socket.sent).toEqual([13]);
  });

  it('reaches every socket in the room, by id and through the slug alias', () => {
    const { hub, publish } = setup();
    const byId = new FakeSocket();
    const byAlias = new FakeSocket();
    const other = new FakeSocket();
    hub.join(byId, roomFor('m1', true), 0);
    hub.join(byAlias, roomFor('DEMO', false), 0);
    hub.join(other, roomFor('m2', true), 0);
    for (const s of [byId, byAlias, other]) hub.completeReplay(s, []);
    publish(20);
    publish(21, 'm3', 'demo'); // the next demo loop: only the alias follows it
    expect(byId.sent).toEqual([20]);
    expect(byAlias.sent).toEqual([20, 21]);
    expect(other.sent).toEqual([]);
  });

  it('sends one ball to 50 fans', () => {
    const { hub, publish } = setup();
    const fans = Array.from({ length: 50 }, () => new FakeSocket());
    for (const f of fans) {
      hub.join(f, roomFor('demo', false), 0);
      hub.completeReplay(f, []);
    }
    publish(1);
    expect(fans.every((f) => f.sent.length === 1 && f.sent[0] === 1)).toBe(
      true,
    );
  });

  it('stops sending after a socket leaves, and drops one that stopped reading', () => {
    const { hub, publish } = setup();
    const gone = new FakeSocket();
    const slow = new FakeSocket();
    for (const s of [gone, slow]) {
      hub.join(s, roomFor('m1', true), 0);
      hub.completeReplay(s, []);
    }
    hub.leave(gone);
    slow.bufferedAmount = 2 * 1024 * 1024;
    publish(5);
    expect(gone.sent).toEqual([]);
    expect(slow.terminated).toBe(true);
    expect(hub.connections).toBe(0);
  });
});

describe('LiveHubService frames for every socket', () => {
  it('sends an innings summary to every socket of the match, opted in or not, held during a replay', () => {
    const { hub, publish } = setup();
    const live = new FakeSocket();
    const alias = new FakeSocket();
    const replaying = new FakeSocket();
    const other = new FakeSocket();
    hub.join(live, roomFor('m1', true), 0);
    hub.join(alias, roomFor('demo', false), 0);
    hub.join(other, roomFor('m2', true), 0);
    for (const s of [live, alias, other]) hub.completeReplay(s, []);
    hub.join(replaying, roomFor('m1', true), 0);
    publish(60);
    const bus = (hub as unknown as { bus: MatchEventsService }).bus;
    bus.publish({ kind: 'frame', matchId: 'm1', slug: 'demo', frame: { type: 'innings-summary', innings: 1 } as never });
    expect(live.log).toEqual(['ball:60', 'summary:1']);
    expect(alias.log).toEqual(['ball:60', 'summary:1']);
    expect(other.log).toEqual([]);
    expect(replaying.log).toEqual([]);
    hub.completeReplay(replaying, []);
    expect(replaying.log).toEqual(['ball:60', 'summary:1']);
  });
});

describe('LiveHubService commentary', () => {
  const HOUR = 3_600_000;

  it('sends lines only to sockets that opted in, after their ball', () => {
    const { hub, publish, line } = setup();
    const fan = new FakeSocket();
    const plain = new FakeSocket();
    for (const s of [fan, plain]) {
      hub.join(s, roomFor('m1', true), 0);
      hub.completeReplay(s, []);
    }
    hub.optIn(fan, Date.now() + HOUR);
    publish(30);
    line(30);
    expect(fan.log).toEqual(['ball:30', 'line:30']);
    expect(plain.log).toEqual(['ball:30']);
  });

  it('does not let a line move the ball stream back', () => {
    const { hub, publish, line } = setup();
    const fan = new FakeSocket();
    hub.join(fan, roomFor('m1', true), 0);
    hub.completeReplay(fan, []);
    hub.optIn(fan, Date.now() + HOUR);
    publish(40);
    publish(41);
    line(40); // late line for an older ball
    publish(42);
    expect(fan.log).toEqual(['ball:40', 'ball:41', 'line:40', 'ball:42']);
  });

  it('holds a line that arrives during the replay until the history is sent', () => {
    const { hub, line } = setup();
    const fan = new FakeSocket();
    hub.join(fan, roomFor('m1', true), 10);
    hub.optIn(fan, Date.now() + HOUR);
    line(11);
    hub.completeReplay(fan, [ball(11)]);
    expect(fan.log).toEqual(['ball:11', 'line:11']);
  });

  it('counts a watcher only until the token expires, by id or slug room', () => {
    const { hub } = setup();
    const byAlias = new FakeSocket();
    hub.join(byAlias, roomFor('demo', false), 0);
    expect(hub.hasWatcher('m1', 'demo')).toBe(false);
    hub.optIn(byAlias, Date.now() + HOUR);
    expect(hub.hasWatcher('m1', 'demo')).toBe(true);
    expect(hub.hasWatcher('m2', 'other')).toBe(false);

    const expired = new FakeSocket();
    hub.join(expired, roomFor('m2', true), 0);
    hub.optIn(expired, Date.now() - 1);
    expect(hub.hasWatcher('m2', 'other')).toBe(false);
  });

  it('reports the first opt-in once, with the since the socket connected with', () => {
    const { hub } = setup();
    const fan = new FakeSocket();
    hub.join(fan, roomFor('m1', true), 40);
    expect(hub.optIn(fan, Date.now() + HOUR)).toEqual({
      first: true,
      room: 'id:m1',
      since: 40,
    });
    expect(hub.optIn(fan, Date.now() + 2 * HOUR)?.first).toBe(false);
    hub.leave(fan);
    expect(hub.optIn(fan, Date.now() + HOUR)).toBeNull();
    expect(hub.hasWatcher('m1', 'demo')).toBe(false);
  });
});
