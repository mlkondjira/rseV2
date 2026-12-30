import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/config/env', () => ({
  env: { NODE_ENV: 'production' },
}));

import { logger } from '../../src/utils/logger';
import { requestContext } from '../../src/utils/requestContext';
import type { Request, Response } from 'express';

describe('logger (production mode)', () => {
  it('outputs single-line JSON with requestId and omits error stack in production', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = { ip: '127.0.0.1', get: () => 'vitest' } as unknown as Request;
    const res = { setHeader: vi.fn() } as unknown as Response;

    requestContext(req, res, () => {
      logger.error('Boom', { err: new Error('secret failure') });
    });

    expect(errSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(errSpy.mock.calls[0][0]));
    expect(parsed.level).toBe('error');
    expect(parsed.msg).toBe('Boom');
    expect(parsed.requestId).toBeTruthy();
    expect(parsed.err.message).toBe('secret failure');
    expect(parsed.err.stack).toBeUndefined();
    errSpy.mockRestore();
  });
});
