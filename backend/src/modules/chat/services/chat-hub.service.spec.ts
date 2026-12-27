import type { RoomSocket } from '../../../core/ws/socket-rooms.js';
import type { ChatMessage } from '../types/chat.types.js';
import { ChatHubService } from './chat-hub.service.js';

class FakeSocket implements RoomSocket {
  readyState = 1;
  bufferedAmount = 0;
  sent: { type: string; message?: ChatMessage; messages?: ChatMessage[] }[] =
    [];
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  terminate(): void {
    this.readyState = 3;
  }
}

const message = (id: string, matchId = 'm1'): ChatMessage => ({
  id,
  matchId,
  userId: 'u',
  name: 'Fan',
  text: id,
  createdAt: '',
});

describe('ChatHubService', () => {
  it('sends the history first, then what arrived while it was read, without repeats', () => {
    const hub = new ChatHubService();
    const socket = new FakeSocket();
    hub.join(socket, 'm1');
    hub.publish(message('a')); // already in the history read below
    hub.publish(message('b')); // not in it
    hub.completeHistory(socket, [message('x'), message('a')]);
    hub.publish(message('c'));
    expect(socket.sent.map((f) => f.type)).toEqual([
      'chat-history',
      'chat',
      'chat',
    ]);
    expect(socket.sent[0]!.messages!.map((m) => m.id)).toEqual(['x', 'a']);
    expect(socket.sent.slice(1).map((f) => f.message!.id)).toEqual(['b', 'c']);
  });

  it('sends a message only to fans of its match', () => {
    const hub = new ChatHubService();
    const here = new FakeSocket();
    const there = new FakeSocket();
    hub.join(here, 'm1');
    hub.join(there, 'm2');
    hub.completeHistory(here, []);
    hub.completeHistory(there, []);
    hub.publish(message('a', 'm1'));
    expect(here.sent).toHaveLength(2);
    expect(there.sent).toHaveLength(1);
  });

  it('drops a socket that has fallen too far behind', () => {
    const hub = new ChatHubService();
    const slow = new FakeSocket();
    hub.join(slow, 'm1');
    hub.completeHistory(slow, []);
    slow.bufferedAmount = 2 * 1024 * 1024;
    hub.publish(message('a'));
    expect(slow.readyState).toBe(3);
    expect(hub.connections).toBe(0);
  });
});
