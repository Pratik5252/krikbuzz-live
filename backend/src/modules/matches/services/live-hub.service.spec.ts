import { describe, expect, it } from 'vitest';
import type { BallEvent } from '../types/match.types.js';
import { LiveHubService, roomFor, type LiveSocket } from './live-hub.service.js';
import { MatchEventsService } from './match-events.service.js';

class FakeSocket implements LiveSocket {
  readyState = 1;
  bufferedAmount = 0;
  sent: number[] = [];
  terminated = false;
  send(data: string): void {
    this.sent.push((JSON.parse(data) as BallEvent).seq);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const ball = (seq: number, matchId = 'm1'): BallEvent => ({ type: 'ball', seq, matchId }) as BallEvent;

function setup() {
  const bus = new MatchEventsService();
  const hub = new LiveHubService(bus);
  hub.onModuleInit();
  const publish = (seq: number, matchId = 'm1', slug = 'demo') => bus.publish({ kind: 'ball', matchId, slug, event: ball(seq, matchId) });
  return { hub, publish };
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
    expect(fans.every((f) => f.sent.length === 1 && f.sent[0] === 1)).toBe(true);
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
