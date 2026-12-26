import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';

/** `GET /api/health`, fixed by the contest contract. */
@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
