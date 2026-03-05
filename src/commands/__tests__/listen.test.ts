import { describe, it, expect, vi, beforeEach } from 'vitest';
import chalk from 'chalk';
import { formatDate, formatJson, createForwardHandler } from '../listen.js';
import type { HookMessage, QueueState } from '../../types.js';

// Disable chalk colors for predictable test output
chalk.level = 0;

describe('listen utilities', () => {
  describe('formatDate', () => {
    it('returns "Unknown" for undefined input', () => {
      expect(formatDate(undefined)).toBe('Unknown');
    });

    it('returns "Unknown" for empty string', () => {
      expect(formatDate('')).toBe('Unknown');
    });

    it('formats valid ISO date string', () => {
      const result = formatDate('2024-01-15T10:30:00Z');
      // Result will vary by locale, but should contain date parts
      expect(result).toMatch(/2024|Jan|15|10|30/);
    });

    it('returns original string for invalid date', () => {
      // Invalid dates return the string representation of Invalid Date
      const result = formatDate('not-a-date');
      expect(result).toBe('Invalid Date');
    });
  });

  describe('formatJson', () => {
    it('returns "(empty)" for null', () => {
      expect(formatJson(null)).toBe('  (empty)');
    });

    it('returns "(empty)" for undefined', () => {
      expect(formatJson(undefined)).toBe('  (empty)');
    });

    it('formats object as indented JSON', () => {
      const result = formatJson({ foo: 'bar' });
      expect(result).toContain('"foo"');
      expect(result).toContain('"bar"');
    });

    it('formats JSON string as indented JSON', () => {
      const result = formatJson('{"test": 123}');
      expect(result).toContain('"test"');
      expect(result).toContain('123');
    });

    it('returns raw string for invalid JSON string', () => {
      const result = formatJson('not json');
      expect(result).toContain('not json');
    });

    it('uses custom indent', () => {
      const result = formatJson({ a: 1 }, '    ');
      // Each line should start with the custom indent
      const lines = result.split('\n');
      expect(lines[0]).toMatch(/^\s{4}/);
    });

    it('handles nested objects', () => {
      const result = formatJson({ outer: { inner: 'value' } });
      expect(result).toContain('outer');
      expect(result).toContain('inner');
      expect(result).toContain('value');
    });

    it('handles arrays', () => {
      const result = formatJson([1, 2, 3]);
      expect(result).toContain('1');
      expect(result).toContain('2');
      expect(result).toContain('3');
    });
  });
});

describe('createForwardHandler', () => {
  const createHook = (overrides = {}): HookMessage => ({
    type: 'hook',
    id: 'hook-123',
    path: '/webhooks/test',
    data: { test: true },
    scheduledAt: '2024-01-01T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
    attempt: 1,
    maxAttempts: 3,
    forwardRequest: {
      body: '{"test":true}',
      signature: 'sig123',
      authorization: 'Bearer token',
    },
    ...overrides,
  });

  const emptyQueue: QueueState = { length: 0, currentHook: null };

  let mockClient: { sendAck: ReturnType<typeof vi.fn> };
  let mockForwarder: { forward: ReturnType<typeof vi.fn>; abort: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = { sendAck: vi.fn() };
    mockForwarder = { forward: vi.fn(), abort: vi.fn() };
  });

  it('sends positive ack on successful forward', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'sync_success',
      statusCode: 200,
      duration: 50,
    });

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      false
    );

    await handler(createHook(), emptyQueue);

    expect(mockForwarder.forward).toHaveBeenCalledWith(expect.objectContaining({ id: 'hook-123' }));
    expect(mockClient.sendAck).toHaveBeenCalledWith('hook-123', true);
  });

  it('sends async ack when forward target returns 202', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'async_accepted',
      asyncTimeout: 600,
      duration: 50,
    });

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      false
    );

    await handler(createHook({ ackUrl: 'https://api.posthook.io/ack', nackUrl: 'https://api.posthook.io/nack' }), emptyQueue);

    expect(mockClient.sendAck).toHaveBeenCalledWith('hook-123', true, null, {
      async: true,
      timeout: 600,
    });
  });

  it('rejects 202 when callback URLs are unavailable', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'async_accepted',
      duration: 50,
    });

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      false
    );

    await handler(createHook({ ackUrl: undefined, nackUrl: undefined }), emptyQueue);

    expect(mockClient.sendAck).toHaveBeenCalledWith(
      'hook-123',
      false,
      'Forward target returned 202 but async callback URLs are unavailable'
    );
  });

  it('sends negative ack on failed forward', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'failure',
      statusCode: 500,
      error: 'Internal Server Error',
      duration: 100,
    });

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      false
    );

    await handler(createHook(), emptyQueue);

    expect(mockClient.sendAck).toHaveBeenCalledWith('hook-123', false, 'Internal Server Error');
  });

  it('does not send ack when request was aborted', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'aborted',
      error: 'Request aborted',
      duration: 5000,
    });

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      false
    );

    await handler(createHook(), emptyQueue);

    expect(mockClient.sendAck).not.toHaveBeenCalled();
  });

  it('sends negative ack with returned error message', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'failure',
      statusCode: 502,
      error: 'Forward failed',
      duration: 100,
    });

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      false
    );

    await handler(createHook(), emptyQueue);

    expect(mockClient.sendAck).toHaveBeenCalledWith('hook-123', false, 'Forward failed');
  });

  it('logs verbose output when verbose flag is true', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'sync_success',
      statusCode: 200,
      duration: 50,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      true // verbose mode
    );

    await handler(createHook(), emptyQueue);

    // Check that verbose logging occurred (headers and body)
    const allOutput = consoleSpy.mock.calls.map(c => c[0]).join('\n');
    expect(allOutput).toContain('Headers');
    expect(allOutput).toContain('Body');

    consoleSpy.mockRestore();
  });

  it('logs Posthook-* headers in verbose mode when present', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'sync_success',
      statusCode: 200,
      duration: 50,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      true
    );

    const hook = createHook({
      forwardRequest: {
        body: '{"test":true}',
        signature: 'sig123',
        posthookId: 'hook-789',
        posthookTimestamp: '1706745600',
        posthookSignature: 'v1=abcdef',
      },
    });

    await handler(hook, emptyQueue);

    const allOutput = consoleSpy.mock.calls.map(c => c[0]).join('\n');
    expect(allOutput).toContain('Posthook-Id: hook-789');
    expect(allOutput).toContain('Posthook-Timestamp: 1706745600');
    expect(allOutput).toContain('Posthook-Signature: v1=abcdef');

    consoleSpy.mockRestore();
  });

  it('omits Posthook-* headers in verbose mode when absent', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'sync_success',
      statusCode: 200,
      duration: 50,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      true
    );

    // Default createHook() has no posthook* fields
    await handler(createHook(), emptyQueue);

    const allOutput = consoleSpy.mock.calls.map(c => c[0]).join('\n');
    expect(allOutput).not.toContain('Posthook-Id');
    expect(allOutput).not.toContain('Posthook-Timestamp');
    expect(allOutput).not.toContain('Posthook-Signature');

    consoleSpy.mockRestore();
  });

  it('handles hook without forwardRequest in verbose mode gracefully', async () => {
    mockForwarder.forward.mockResolvedValue({
      kind: 'sync_success',
      statusCode: 200,
      duration: 50,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const handler = createForwardHandler(
      () => mockClient as any,
      mockForwarder as any,
      true
    );

    const hookWithoutForwardRequest = createHook({ forwardRequest: undefined });
    await handler(hookWithoutForwardRequest, emptyQueue);

    // Should not throw, verbose output just won't include headers/body
    expect(mockForwarder.forward).toHaveBeenCalled();

    consoleSpy.mockRestore();
  });
});
