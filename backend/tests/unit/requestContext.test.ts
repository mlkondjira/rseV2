import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { getRequestContext, requestContext } from '../../src/utils/requestContext';

function makeReqRes(headers: Record<string, string> = {}) {
  const resHeaders: Record<string, string> = {};
  const req = {
    ip: '203.0.113.10',
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      resHeaders[k.toLowerCase()] = v;
    }),
  } as unknown as Response;
  return { req, res, resHeaders };
}

describe('requestContext', () => {
  it('propagates a valid incoming x-request-id and sets response header', () => {
    const { req, res, resHeaders } = makeReqRes({
      'x-request-id': 'req-abc-123456',
      'user-agent': 'RSE-Test-Agent/1.0',
    });

    let captured: ReturnType<typeof getRequestContext>;
    requestContext(req, res, () => {
      captured = getRequestContext();
    });

    expect(captured?.requestId).toBe('req-abc-123456');
    expect(captured?.ip).toBe('203.0.113.10');
    expect(captured?.userAgent).toBe('RSE-Test-Agent/1.0');
    expect(resHeaders['x-request-id']).toBe('req-abc-123456');
  });

  it('generates a UUID when x-request-id is missing or invalid', () => {
    const { req, res, resHeaders } = makeReqRes({
      'x-request-id': 'invalid id with spaces!',
    });

    let captured: ReturnType<typeof getRequestContext>;
    requestContext(req, res, () => {
      captured = getRequestContext();
    });

    expect(captured?.requestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(resHeaders['x-request-id']).toBe(captured?.requestId);
  });
});
