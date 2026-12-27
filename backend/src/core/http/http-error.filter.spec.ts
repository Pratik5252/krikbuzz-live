import {
  BadRequestException,
  ConflictException,
  HttpException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpErrorFilter, errorParts } from './http-error.filter.js';

/** A fake HTTP host that records the status and body sent. */
function httpHost(headersSent = false) {
  const sent: { status?: number; body?: unknown } = {};
  const response = {
    headersSent,
    status: vi.fn((code: number) => {
      sent.status = code;
      return response;
    }),
    json: vi.fn((body: unknown) => {
      sent.body = body;
      return response;
    }),
  };
  const request = { method: 'POST', originalUrl: '/api/matches/demo/chat' };
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { host, sent, response };
}

describe('errorParts', () => {
  it('keeps a thrown message and status', () => {
    expect(errorParts(new UnprocessableEntityException('That message breaks the chat rules'))).toEqual({
      statusCode: 422,
      message: 'That message breaks the chat rules',
    });
    expect(errorParts(new ConflictException('Email already registered'))).toEqual({
      statusCode: 409,
      message: 'Email already registered',
    });
  });

  it('turns validation messages into details with one sentence on top', () => {
    const many = errorParts(new BadRequestException(['email must be an email', 'password is too short']));
    expect(many).toEqual({
      statusCode: 400,
      message: 'The request is not valid.',
      details: ['email must be an email', 'password is too short'],
    });
    const one = errorParts(new BadRequestException(['text must be shorter than or equal to 280 characters']));
    expect(one.message).toBe('text must be shorter than or equal to 280 characters');
    expect(one.details).toHaveLength(1);
  });

  it("keeps a library's machine-readable code", () => {
    const exception = new HttpException({ statusCode: 401, message: 'Missing credentials', errorCode: 'MISSING' }, 401);
    expect(errorParts(exception)).toEqual({ statusCode: 401, message: 'Missing credentials', code: 'MISSING' });
  });

  it('uses the reason phrase when an exception has no message', () => {
    expect(errorParts(new HttpException({}, 404))).toEqual({ statusCode: 404, message: 'Not Found' });
  });

  it('answers a body that is not JSON with 400', () => {
    const parseError = Object.assign(new SyntaxError('Unexpected token } in JSON'), {
      status: 400,
      expose: true,
      type: 'entity.parse.failed',
    });
    expect(errorParts(parseError)).toEqual({ statusCode: 400, message: 'The request body is not valid JSON.' });
    // As Express's adapter hands it over: wrapped, with the parser's error as the cause.
    const wrapped = new BadRequestException('Unexpected end of JSON input', { cause: parseError });
    expect(errorParts(wrapped)).toEqual({ statusCode: 400, message: 'The request body is not valid JSON.' });
  });

  it('hides the cause of anything unexpected behind a 500', () => {
    expect(errorParts(new TypeError('cannot read properties of undefined'))).toEqual({
      statusCode: 500,
      message: 'Something went wrong on our side.',
    });
    expect(errorParts('a string')).toEqual({ statusCode: 500, message: 'Something went wrong on our side.' });
  });
});

describe('HttpErrorFilter', () => {
  it('sends the shared shape with path and time', () => {
    const { host, sent } = httpHost();
    new HttpErrorFilter().catch(new ServiceUnavailableException('Chat checks are busy'), host);
    expect(sent.status).toBe(503);
    expect(sent.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Chat checks are busy',
      path: '/api/matches/demo/chat',
      timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown as string,
    });
  });

  it('adds details and code only when there are some', () => {
    const { host, sent } = httpHost();
    new HttpErrorFilter().catch(new UnauthorizedException(), host);
    expect(sent.body).not.toHaveProperty('details');
    expect(sent.body).not.toHaveProperty('code');
    expect(sent.body).toMatchObject({ statusCode: 401, error: 'Unauthorized', message: 'Unauthorized' });
  });

  it('sends nothing once the response has started', () => {
    const { host, response } = httpHost(true);
    new HttpErrorFilter().catch(new Error('stream broke'), host);
    expect(response.status).not.toHaveBeenCalled();
  });
});
