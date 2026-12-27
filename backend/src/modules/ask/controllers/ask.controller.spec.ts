import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  AskUnavailableError,
  type AskService,
} from '../services/ask.service.js';
import { AskController } from './ask.controller.js';

function setup(ask: AskService['ask']) {
  const setHeader = vi.fn();
  const res = { setHeader } as unknown as Response;
  const controller = new AskController({ ask } as AskService);
  return {
    setHeader,
    call: () => controller.ask('demo', { question: 'Score?' }, res),
  };
}

describe('AskController', () => {
  it('returns the answer', async () => {
    const { call } = setup(async () => 'IND made 180.');
    await expect(call()).resolves.toEqual({ answer: 'IND made 180.' });
  });

  it('turns a busy model into 503 with Retry-After', async () => {
    const { call, setHeader } = setup(() =>
      Promise.reject(new AskUnavailableError(30)),
    );
    await expect(call()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '30');
  });

  it('sends 503 without Retry-After when Ask is off', async () => {
    const { call, setHeader } = setup(() =>
      Promise.reject(new AskUnavailableError(null)),
    );
    await expect(call()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('lets other errors through', async () => {
    const { call } = setup(() => Promise.reject(new NotFoundException()));
    await expect(call()).rejects.toBeInstanceOf(NotFoundException);
  });
});
