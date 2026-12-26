import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';

/** `GET /api/health`: liveness check. */
@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
