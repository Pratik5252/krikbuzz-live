import { Global, Module } from '@nestjs/common';
import { createAi } from './ai.factory.js';
import { AI } from './ai.types.js';

/**
 * One text model client for the whole process, from `GEMINI_API_KEY` and
 * `AI_MODELS`, injected with `@Inject(AI)`. Optional: without a key the token
 * holds null and each feature falls back to its non-AI behaviour.
 */
@Global()
@Module({
  providers: [{ provide: AI, useFactory: () => createAi() }],
  exports: [AI],
})
export class AiModule {}
