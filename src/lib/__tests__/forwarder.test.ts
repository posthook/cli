import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock debug module to avoid file system operations
vi.mock('../debug.js', () => ({
  debugLog: vi.fn(),
}));

describe('HttpForwarder', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const createHook = (overrides = {}) => ({
    type: 'hook' as const,
    id: 'hook-123',
    path: '/webhooks',
    data: { test: true },
    scheduledAt: '2024-01-01T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
    attempt: 1,
    maxAttempts: 3,
    ackUrl: 'https://api.posthook.io/v1/hooks/hook-123/ack?token=abc',
    nackUrl: 'https://api.posthook.io/v1/hooks/hook-123/nack?token=abc',
    forwardRequest: {
      body: '{"test":true}',
      signature: 'abc123',
      authorization: 'Bearer token',
      posthookId: 'hook-456',
      posthookTimestamp: '1706745600',
      posthookSignature: 'v1=a1b2c3d4',
    },
    ...overrides,
  });

  describe('forward', () => {
    it('forwards hook with correct headers', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook();

      await forwarder.forward(hook);

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/webhooks',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            'User-Agent': 'Posthook/1.0',
            'X-Ph-Signature': 'abc123',
            'Authorization': 'Bearer token',
          }),
          body: '{"test":true}',
        })
      );
    });

    it('injects async callback headers into forwarded request', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 202,
        headers: new Headers({
          'Posthook-Async-Timeout': '600',
        }),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const result = await forwarder.forward(createHook());

      expect(result.kind).toBe('async_accepted');
      expect(result.asyncTimeout).toBe(600);

      const callArgs = mockFetch.mock.calls[0];
      const headers = callArgs[1].headers;
      expect(headers['Posthook-Ack-URL']).toBe('https://api.posthook.io/v1/hooks/hook-123/ack?token=abc');
      expect(headers['Posthook-Nack-URL']).toBe('https://api.posthook.io/v1/hooks/hook-123/nack?token=abc');
    });

    it('omits async callback headers when hook has none', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      await forwarder.forward(createHook({
        ackUrl: undefined,
        nackUrl: undefined,
      }));

      const callArgs = mockFetch.mock.calls[0];
      const headers = callArgs[1].headers;
      expect(headers['Posthook-Ack-URL']).toBeUndefined();
      expect(headers['Posthook-Nack-URL']).toBeUndefined();
    });

    it('omits signature header when not provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook({
        forwardRequest: {
          body: '{}',
          signature: undefined,
        },
      });

      await forwarder.forward(hook);

      const callArgs = mockFetch.mock.calls[0];
      const headers = callArgs[1].headers;
      expect(headers['X-Ph-Signature']).toBeUndefined();
    });

    it('forwards Posthook-* headers when present', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook();

      await forwarder.forward(hook);

      const callArgs = mockFetch.mock.calls[0];
      const headers = callArgs[1].headers;
      expect(headers['Posthook-Id']).toBe('hook-456');
      expect(headers['Posthook-Timestamp']).toBe('1706745600');
      expect(headers['Posthook-Signature']).toBe('v1=a1b2c3d4');
    });

    it('omits Posthook-* headers when not provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook({
        forwardRequest: {
          body: '{}',
          signature: 'sig',
        },
      });

      await forwarder.forward(hook);

      const callArgs = mockFetch.mock.calls[0];
      const headers = callArgs[1].headers;
      expect(headers['Posthook-Id']).toBeUndefined();
      expect(headers['Posthook-Timestamp']).toBeUndefined();
      expect(headers['Posthook-Signature']).toBeUndefined();
    });

    it('omits authorization header when not provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook({
        forwardRequest: {
          body: '{}',
          signature: 'sig',
          authorization: undefined,
        },
      });

      await forwarder.forward(hook);

      const callArgs = mockFetch.mock.calls[0];
      const headers = callArgs[1].headers;
      expect(headers['Authorization']).toBeUndefined();
    });

    it('returns success on 2xx response', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 201,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const result = await forwarder.forward(createHook());

      expect(result.kind).toBe('sync_success');
      expect(result.statusCode).toBe(201);
      expect(result.duration).toBeGreaterThanOrEqual(0);
    });

    it('returns failure on non-2xx response', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const result = await forwarder.forward(createHook());

      expect(result.kind).toBe('failure');
      expect(result.statusCode).toBe(500);
      expect(result.error).toContain('500');
    });

    it('returns failure when forwardRequest is missing', async () => {
      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook({ forwardRequest: undefined });

      const result = await forwarder.forward(hook);

      expect(result.kind).toBe('failure');
      expect(result.error).toContain('No forward request data');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('strips trailing slash from base URL', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000/');
      await forwarder.forward(createHook());

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/webhooks',
        expect.any(Object)
      );
    });

    it('handles ECONNREFUSED error', async () => {
      const connError = new Error('fetch failed');
      (connError as any).cause = { code: 'ECONNREFUSED' };
      mockFetch.mockRejectedValue(connError);

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const result = await forwarder.forward(createHook());

      expect(result.kind).toBe('failure');
      expect(result.error).toContain('Connection refused');
    });

    it('handles ETIMEDOUT error', async () => {
      const connError = new Error('fetch failed');
      (connError as any).cause = { code: 'ETIMEDOUT' };
      mockFetch.mockRejectedValue(connError);

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const result = await forwarder.forward(createHook());

      expect(result.kind).toBe('failure');
      expect(result.error).toContain('timed out');
    });
  });

  describe('abort', () => {
    it('aborts pending request', async () => {
      mockFetch.mockImplementation((_url, options) => {
        return new Promise((_, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('Aborted');
            error.name = 'AbortError';
            reject(error);
          });
        });
      });

      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');
      const hook = createHook();

      const resultPromise = forwarder.forward(hook);
      forwarder.abort(hook.id, hook.attempt);

      const result = await resultPromise;

      expect(result.kind).toBe('aborted');
      expect(result.error).toContain('aborted');
    });

    it('does nothing when no pending request for hookId', async () => {
      const { HttpForwarder } = await import('../forwarder.js');
      const forwarder = new HttpForwarder('http://localhost:3000');

      expect(() => forwarder.abort('nonexistent', 1)).not.toThrow();
    });
  });
});
