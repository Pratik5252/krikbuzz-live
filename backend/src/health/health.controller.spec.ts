import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('returns the contract body', () => {
    expect(new HealthController().check()).toEqual({ status: 'ok' });
  });
});
