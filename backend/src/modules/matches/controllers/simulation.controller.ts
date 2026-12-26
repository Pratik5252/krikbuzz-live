import { BadRequestException, Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { CreateMatchDto } from '../dto/create-match.dto.js';
import { SimulateDto } from '../dto/simulate.dto.js';
import { MatchesService, isUuid } from '../services/matches.service.js';
import { SimulatorService } from '../services/simulator.service.js';
import type { MatchSummary } from '../types/match.types.js';

/** Admin controls for simulated matches: 401 without a token, 403 for a fan. */
@Controller('matches')
@Roles('admin')
export class SimulationController {
  constructor(
    private readonly simulator: SimulatorService,
    private readonly matches: MatchesService,
  ) {}

  /** 201 with the new match. 404 for an unknown team, 409 when the slug already has a live match. */
  @Post()
  async create(@Body() body: CreateMatchDto): Promise<{ match: MatchSummary }> {
    const slug = body.slug ?? `${body.teamA}-v-${body.teamB}`.toLowerCase();
    if (isUuid(slug)) throw new BadRequestException('slug must not look like a match id');
    const match = await this.simulator.create({
      slug,
      format: body.format ?? 'T20',
      teamA: body.teamA,
      teamB: body.teamB,
      start: body.start ?? true,
      minDelayMs: body.minDelayMs,
      maxDelayMs: body.maxDelayMs,
    });
    this.matches.invalidateList();
    return { match };
  }

  /**
   * Starts (the default), stops or restarts a match, and sets its pace.
   * Restart abandons the match and plays a new one under the same slug,
   * optionally in another format. 200 with the match now playing.
   */
  @Post(':id/simulate')
  @HttpCode(HttpStatus.OK)
  async simulate(@Param('id') id: string, @Body() body: SimulateDto): Promise<{ match: MatchSummary }> {
    const action = body.action ?? 'start';
    if (body.format && action !== 'restart') throw new BadRequestException('format can change only on restart');
    const { row } = await this.matches.view(id);
    const delays = { minDelayMs: body.minDelayMs, maxDelayMs: body.maxDelayMs };
    try {
      switch (action) {
        case 'start':
          return { match: await this.simulator.start(row.id, delays) };
        case 'stop':
          return { match: await this.simulator.stop(row.id) };
        case 'restart':
          return { match: await this.simulator.restart(row.id, { ...delays, format: body.format }) };
      }
    } finally {
      this.matches.invalidateList();
    }
  }
}
