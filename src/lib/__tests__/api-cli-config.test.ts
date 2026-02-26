import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('api CLI config', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('getCLIConfig', () => {
    it('returns config data on success', async () => {
      const configResponse = {
        data: {
          id: 'proj-uuid',
          name: 'my-app',
          signingKey: 'phs_key',
          minRetries: 5,
          retryStrategy: 'fixed',
          notifications: { channels: [] },
          retention: { days: 30 },
        },
      };

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(configResponse),
      });

      const { getCLIConfig } = await import('../api.js');
      const result = await getCLIConfig('https://api.test.io', 'test-key');

      expect(result).toEqual(configResponse.data);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.test.io/v1/cli/config',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            'X-API-Key': 'test-key',
          }),
        })
      );
    });

    it('throws AuthenticationError on 401', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: () => Promise.resolve(''),
      });

      const { getCLIConfig, AuthenticationError } = await import('../api.js');
      await expect(getCLIConfig('https://api.test.io', 'bad-key')).rejects.toThrow(AuthenticationError);
    });

    it('throws AuthenticationError on 403', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: () => Promise.resolve(''),
      });

      const { getCLIConfig, AuthenticationError } = await import('../api.js');
      await expect(getCLIConfig('https://api.test.io', 'key')).rejects.toThrow(AuthenticationError);
    });
  });

  describe('updateCLIConfig', () => {
    it('sends PUT with config body and returns updated config', async () => {
      const updatedConfig = {
        data: {
          id: 'proj-uuid',
          name: 'my-app',
          minRetries: 10,
        },
      };

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(updatedConfig),
      });

      const { updateCLIConfig } = await import('../api.js');
      const result = await updateCLIConfig('https://api.test.io', 'test-key', {
        minRetries: 10,
      });

      expect(result).toEqual(updatedConfig.data);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.test.io/v1/cli/config',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ minRetries: 10 }),
        })
      );
    });

    it('throws ValidationError on 400', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        text: () => Promise.resolve(JSON.stringify({
          error: 'retry.attempts: exceeds your plan limit of 5',
        })),
      });

      const { updateCLIConfig, ValidationError } = await import('../api.js');
      await expect(
        updateCLIConfig('https://api.test.io', 'key', { minRetries: 20 })
      ).rejects.toThrow(ValidationError);
      await expect(
        updateCLIConfig('https://api.test.io', 'key', { minRetries: 20 })
      ).rejects.toThrow(/exceeds your plan limit/);
    });

    it('throws AuthenticationError on 401', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: () => Promise.resolve(''),
      });

      const { updateCLIConfig, AuthenticationError } = await import('../api.js');
      await expect(
        updateCLIConfig('https://api.test.io', 'bad-key', { minRetries: 10 })
      ).rejects.toThrow(AuthenticationError);
    });
  });
});
