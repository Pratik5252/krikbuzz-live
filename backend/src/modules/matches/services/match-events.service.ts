import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Subject, type Observable } from 'rxjs';
import type { LiveEvent } from '../types/match.types.js';

/**
 * The in-process channel from the simulator to everything that reacts to a
 * ball: the WebSocket hub now, predictions and AI commentary later. Events
 * are published only after the ball is stored. With two instances
 * this is where Redis pub/sub plugs in.
 */
@Injectable()
export class MatchEventsService implements OnModuleDestroy {
  private readonly subject = new Subject<LiveEvent>();

  get events(): Observable<LiveEvent> {
    return this.subject.asObservable();
  }

  publish(event: LiveEvent): void {
    this.subject.next(event);
  }

  onModuleDestroy(): void {
    this.subject.complete();
  }
}
