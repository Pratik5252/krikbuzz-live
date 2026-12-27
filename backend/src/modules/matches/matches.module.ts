import { Module } from '@nestjs/common';
import { MatchesController } from './controllers/matches.controller.js';
import { SimulationController } from './controllers/simulation.controller.js';
import { TeamsController } from './controllers/teams.controller.js';
import { LiveGateway } from './live.gateway.js';
import { MatchesRepository } from './matches.repository.js';
import { LiveHubService } from './services/live-hub.service.js';
import { MatchEventsService } from './services/match-events.service.js';
import { MatchesService } from './services/matches.service.js';
import { SimulatorService } from './services/simulator.service.js';
import { TeamsService } from './services/teams.service.js';

/**
 * Matches: the simulator, the match and ball routes, and the live
 * WebSocket feed. `MatchEventsService` is exported for the features that
 * react to each ball (predictions, AI commentary).
 */
@Module({
  controllers: [MatchesController, SimulationController, TeamsController],
  providers: [MatchesRepository, TeamsService, MatchEventsService, SimulatorService, MatchesService, LiveHubService, LiveGateway],
  exports: [MatchesService, MatchEventsService, LiveHubService],
})
export class MatchesModule {}
