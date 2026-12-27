import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Counts requests per signed-in fan instead of per IP address, so fans
 * behind one network address (a stadium, an office) do not share a limit.
 * Runs after the global sign-in guard, so the user is known.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(
    request: Record<string, unknown>,
  ): Promise<string> {
    const user = request['user'] as { id?: string } | null | undefined;
    return user?.id ? `user:${user.id}` : super.getTracker(request);
  }
}
