import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';

// Mock fs module
vi.mock('fs');

describe('debug', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initDebugLog', () => {
    it('creates debug log file with header', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { initDebugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');

      expect(fs.writeFileSync).toHaveBeenCalledWith(
        '/tmp/debug.log',
        expect.stringContaining('=== Posthook CLI Debug Log ===')
      );
    });
  });

  describe('debugLog', () => {
    it('does nothing when debug not initialized', async () => {
      const { debugLog } = await import('../debug.js');
      debugLog('test', { foo: 'bar' });

      expect(fs.appendFileSync).not.toHaveBeenCalled();
    });

    it('writes log entry when initialized', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('test label', { foo: 'bar' });

      expect(fs.appendFileSync).toHaveBeenCalledWith(
        '/tmp/debug.log',
        expect.stringContaining('test label')
      );
    });

    it('redacts sensitive "data" field', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('hook', { id: 'hook123', data: 'sensitive payload here' });

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('hook123');
      expect(logContent).not.toContain('sensitive payload here');
      expect(logContent).toContain('[REDACTED');
    });

    it('redacts sensitive "body" field', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('forward', { url: '/test', body: '{"secret": "value"}' });

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('/test');
      expect(logContent).not.toContain('secret');
      expect(logContent).toContain('[REDACTED');
    });

    it('redacts sensitive "authorization" field', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('headers', { contentType: 'json', authorization: 'Bearer secret123' });

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('json');
      expect(logContent).not.toContain('secret123');
      expect(logContent).toContain('[REDACTED');
    });

    it('redacts sensitive "signature" field', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('request', { path: '/hook', signature: 'abc123def456' });

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('/hook');
      expect(logContent).not.toContain('abc123def456');
      expect(logContent).toContain('[REDACTED');
    });

    it('redacts nested sensitive fields', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('nested', {
        id: 'test',
        forwardRequest: {
          body: 'nested secret',
          signature: 'nested sig',
        },
      });

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('test');
      expect(logContent).not.toContain('nested secret');
      expect(logContent).not.toContain('nested sig');
    });

    it('shows redacted length for strings', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('test', { data: '12345678901234567890' }); // 20 chars

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('[REDACTED 20 chars]');
    });

    it('handles string data directly', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
      vi.mocked(fs.appendFileSync).mockReturnValue(undefined);

      const { initDebugLog, debugLog } = await import('../debug.js');
      initDebugLog('/tmp/debug.log');
      debugLog('raw message', 'this is a raw string');

      const call = vi.mocked(fs.appendFileSync).mock.calls[0];
      const logContent = call[1] as string;

      expect(logContent).toContain('this is a raw string');
    });
  });
});
