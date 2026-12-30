import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockFrom = vi.fn();

vi.mock('../../src/config/env', () => ({
  env: {
    NODE_ENV: 'test',
    JWT_SECRET: '0123456789abcdef0123456789abcdef',
    JWT_ISSUER: 'rse-api',
    ACCESS_TOKEN_TTL: '30m',
    REFRESH_TOKEN_TTL_DAYS: 30,
  },
}));

vi.mock('../../src/lib/supabase', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mockFrom(...args) },
}));

import { rotateRefreshToken } from '../../src/services/refreshToken.service';

describe('refreshToken.service', () => {
  beforeEach(() => {
    mockFrom.mockReset();
  });

  it('rejects unknown refresh token with 401 AUTH_INVALID_REFRESH_TOKEN', async () => {
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    });

    await expect(rotateRefreshToken('unknown-token-value-1234567890')).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_INVALID_REFRESH_TOKEN',
    });
  });

  it('revokes all user tokens when a rotated refresh token is reused', async () => {
    const updateRevokeMock = vi.fn().mockReturnValue({
      eq: () => ({
        is: async () => ({ error: null }),
      }),
    });

    let call = 0;
    mockFrom.mockImplementation(() => {
      call += 1;
      if (call === 1) {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'rt-1',
                  company_id: 'comp-1',
                  user_id: 'user-1',
                  token_version: 1,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                  revoked_at: new Date().toISOString(),
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return { update: updateRevokeMock };
    });

    await expect(rotateRefreshToken('reused-token-value-1234567890')).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REFRESH_TOKEN_REUSED',
    });
    expect(updateRevokeMock).toHaveBeenCalledTimes(1);
  });
});
