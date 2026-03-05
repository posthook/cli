import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('api', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('getTicket', () => {
    it('returns ticket data on success', async () => {
      const ticketResponse = {
        data: {
          ticket: 'test-ticket',
          url: 'wss://ws.posthook.io',
          expiresAt: '2024-01-01T00:00:00Z',
          projectName: 'Test Project',
        },
      };

      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: () => Promise.resolve(ticketResponse),
      });

      const { getTicket } = await import('../api.js');
      const result = await getTicket('https://api.test.io', 'test-api-key');

      expect(result).toEqual(ticketResponse.data);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.test.io/v1/ws/ticket',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'X-API-Key': 'test-api-key',
          }),
        })
      );
    });

    it('throws AuthenticationError on 401', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: () => Promise.resolve('Invalid key'),
      });

      const { getTicket, AuthenticationError } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'bad-key')).rejects.toThrow(AuthenticationError);
      await expect(getTicket('https://api.test.io', 'bad-key')).rejects.toThrow(/Invalid API key/);
    });

    it('throws AuthenticationError on 403', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: () => Promise.resolve('WebSocket not enabled'),
      });

      const { getTicket, AuthenticationError } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'valid-key')).rejects.toThrow(AuthenticationError);
      await expect(getTicket('https://api.test.io', 'valid-key')).rejects.toThrow(/WebSocket not enabled/);
    });

    it('throws generic error on other status codes', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: () => Promise.resolve('Server error'),
      });

      const { getTicket, AuthenticationError } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'key')).rejects.toThrow(/API error: 500/);
      await expect(getTicket('https://api.test.io', 'key')).rejects.not.toThrow(AuthenticationError);
    });

    it('rejects unexpected 201 ticket responses', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 201,
        statusText: 'Created',
        text: () => Promise.resolve('created unexpectedly'),
      });

      const { getTicket } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'key')).rejects.toThrow(/API error: 201 Created/);
    });

    it('throws timeout error when request aborted', async () => {
      const abortError = new Error('Aborted');
      abortError.name = 'AbortError';
      mockFetch.mockRejectedValue(abortError);

      const { getTicket } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'key')).rejects.toThrow(/timed out/);
    });

    it('handles ECONNREFUSED error', async () => {
      const connError = new Error('fetch failed');
      (connError as any).cause = { code: 'ECONNREFUSED' };
      mockFetch.mockRejectedValue(connError);

      const { getTicket } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'key')).rejects.toThrow(/Connection refused/);
    });

    it('handles ENOTFOUND error', async () => {
      const connError = new Error('fetch failed');
      (connError as any).cause = { code: 'ENOTFOUND' };
      mockFetch.mockRejectedValue(connError);

      const { getTicket } = await import('../api.js');

      await expect(getTicket('https://api.test.io', 'key')).rejects.toThrow(/Host not found/);
    });

    it('uses default API host when not specified', async () => {
      const ticketResponse = { data: { ticket: 'test', url: 'wss://test', expiresAt: '' } };
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: () => Promise.resolve(ticketResponse),
      });

      const { getTicket } = await import('../api.js');
      await getTicket(undefined as any, 'key');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.posthook.io/v1/ws/ticket',
        expect.any(Object)
      );
    });
  });

  describe('validateApiKey', () => {
    it('calls getTicket and returns result', async () => {
      const ticketResponse = {
        data: {
          ticket: 'test',
          url: 'wss://test',
          expiresAt: '',
          projectName: 'Test',
        },
      };
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: () => Promise.resolve(ticketResponse),
      });

      const { validateApiKey } = await import('../api.js');
      const result = await validateApiKey('test-key', 'https://api.test.io');

      expect(result).toEqual(ticketResponse.data);
    });
  });
});
