import { Logger } from '@nestjs/common';
import { parseModels, type AiClient } from './ai.types.js';
import { ChainTextModel } from './chain.model.js';

/**
 * Used when `AI_MODELS` is unset, tried in this order. Each has its own
 * free-tier quota (15, 15 and 30 requests a minute when chosen), so together
 * they cover more than one model alone. Gemma comes last: on the free tier it
 * was often overloaded or slower than a ball.
 */
export const DEFAULT_AI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemma-4-26b-a4b-it',
];

/**
 * The shared text model from env, or null with neither `GEMINI_API_KEY` nor
 * `GROQ_API_KEY`, so the app runs without AI. `AI_MODELS` lists the models to
 * try in order (`groq:<model>` for Groq); a feature may pass its own list per
 * request. Whether a feature uses AI at all is that feature's switch.
 */
export function createAi(
  env: NodeJS.ProcessEnv = process.env,
  logger = new Logger('AI'),
): AiClient {
  const keys = { gemini: env['GEMINI_API_KEY'], groq: env['GROQ_API_KEY'] };
  if (!keys.gemini && !keys.groq) {
    logger.log(
      'Neither GEMINI_API_KEY nor GROQ_API_KEY is set: running without AI',
    );
    return null;
  }
  const listed = parseModels(env['AI_MODELS']);
  const model = new ChainTextModel(
    keys,
    listed.length ? listed : DEFAULT_AI_MODELS,
    logger,
  );
  logger.log(
    `AI providers ${model.provider}, models ${model.models.join(' > ')}`,
  );
  return model;
}
