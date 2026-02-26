import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { validateApiKeyFormat } from '../login.js';

// Mock dependencies
vi.mock('prompts');
vi.mock('../../lib/config.js');
vi.mock('../../lib/api.js');

describe('login', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('validateApiKeyFormat', () => {
    it('returns error for empty string', () => {
      expect(validateApiKeyFormat('')).toBe('API key is required');
    });

    it('returns error for invalid format - too short', () => {
      expect(validateApiKeyFormat('abc123')).toBe('Invalid API key format');
    });

    it('returns error for invalid format - too long', () => {
      expect(validateApiKeyFormat('a'.repeat(33))).toBe('Invalid API key format');
    });

    it('returns error for invalid characters', () => {
      expect(validateApiKeyFormat('zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz')).toBe('Invalid API key format');
    });

    it('returns error for format with dashes (UUID format)', () => {
      expect(validateApiKeyFormat('12345678-1234-1234-1234-123456789abc')).toBe('Invalid API key format');
    });

    it('returns true for valid 32 hex lowercase', () => {
      expect(validateApiKeyFormat('abcdef0123456789abcdef0123456789')).toBe(true);
    });

    it('returns true for valid 32 hex uppercase', () => {
      expect(validateApiKeyFormat('ABCDEF0123456789ABCDEF0123456789')).toBe(true);
    });

    it('returns true for valid 32 hex mixed case', () => {
      expect(validateApiKeyFormat('AbCdEf0123456789aBcDeF0123456789')).toBe(true);
    });

    it('returns true for valid phk_ format with alpha prefix', () => {
      expect(validateApiKeyFormat('phk_abc_ABCDEFGHIJKLMNOPQRSTUVWX')).toBe(true);
    });

    it('returns true for valid phk_ format with alphanumeric prefix', () => {
      expect(validateApiKeyFormat('phk_ab3_ABCDEFGHIJKLMNOPQRSTUVWX')).toBe(true);
    });

    it('returns error for phk_ format with wrong prefix length', () => {
      expect(validateApiKeyFormat('phk_ab_ABCDEFGHIJKLMNOPQRSTUVWX')).toBe('Invalid API key format');
    });

    it('returns error for phk_ format with wrong body length', () => {
      expect(validateApiKeyFormat('phk_abc_ABCDEFGHIJKLMNOPQRSTUV')).toBe('Invalid API key format');
    });

    it('returns error for phk_ format with uppercase prefix', () => {
      expect(validateApiKeyFormat('phk_ABC_ABCDEFGHIJKLMNOPQRSTUVWX')).toBe('Invalid API key format');
    });

    it('returns error for phk_ format with invalid body characters', () => {
      expect(validateApiKeyFormat('phk_abc_ABCDEFGHIJKLMNOPQRSTUV_!')).toBe('Invalid API key format');
    });
  });

  describe('login flow', () => {
    it('saves config on successful login', async () => {
      const prompts = await import('prompts');
      const { saveConfig } = await import('../../lib/config.js');
      const { validateApiKey } = await import('../../lib/api.js');

      vi.mocked(prompts.default).mockResolvedValue({ apiKey: 'abcdef0123456789abcdef0123456789' });
      vi.mocked(validateApiKey).mockResolvedValue({
        ticket: 'test',
        url: 'wss://test',
        expiresAt: '',
        projectName: 'Test Project'
      });

      const { login } = await import('../login.js');
      await login();

      expect(validateApiKey).toHaveBeenCalledWith('abcdef0123456789abcdef0123456789', 'https://api.posthook.io');
      expect(saveConfig).toHaveBeenCalledWith({ apiKey: 'abcdef0123456789abcdef0123456789' });
    });

    it('saves custom apiHost when provided', async () => {
      const prompts = await import('prompts');
      const { saveConfig } = await import('../../lib/config.js');
      const { validateApiKey } = await import('../../lib/api.js');

      vi.mocked(prompts.default).mockResolvedValue({ apiKey: 'abcdef0123456789abcdef0123456789' });
      vi.mocked(validateApiKey).mockResolvedValue({
        ticket: 'test',
        url: 'wss://test',
        expiresAt: ''
      });

      const { login } = await import('../login.js');
      await login({ apiHost: 'https://custom.api.io' });

      expect(validateApiKey).toHaveBeenCalledWith('abcdef0123456789abcdef0123456789', 'https://custom.api.io');
      expect(saveConfig).toHaveBeenCalledWith({
        apiKey: 'abcdef0123456789abcdef0123456789',
        apiHost: 'https://custom.api.io'
      });
    });

    it('does not save config when prompt is cancelled', async () => {
      const prompts = await import('prompts');
      const { saveConfig } = await import('../../lib/config.js');
      const { validateApiKey } = await import('../../lib/api.js');

      vi.mocked(prompts.default).mockResolvedValue({ apiKey: undefined });

      const { login } = await import('../login.js');
      await login();

      expect(validateApiKey).not.toHaveBeenCalled();
      expect(saveConfig).not.toHaveBeenCalled();
    });

    it('exits with code 1 on validation failure', async () => {
      const prompts = await import('prompts');
      const { validateApiKey } = await import('../../lib/api.js');

      vi.mocked(prompts.default).mockResolvedValue({ apiKey: 'abcdef0123456789abcdef0123456789' });
      vi.mocked(validateApiKey).mockRejectedValue(new Error('Invalid API key'));

      const mockExit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

      const { login } = await import('../login.js');
      await login();

      expect(mockExit).toHaveBeenCalledWith(1);
      mockExit.mockRestore();
    });
  });
});
