import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { TeamsService } from '../services/teams.service.js';
import type { TeamRef } from '../types/match.types.js';

/** The teams a match can be created between. Public, like every match read. */
@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Public()
  @Get()
  async list(): Promise<{ teams: TeamRef[] }> {
    return { teams: await this.teams.list() };
  }
}
