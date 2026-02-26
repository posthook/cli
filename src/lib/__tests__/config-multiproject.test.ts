import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('fs');

describe('config multi-project', () => {
  const mockHomedir = '/home/testuser';
  const defaultConfigDir = path.join(mockHomedir, '.posthook');
  const defaultConfigFile = path.join(defaultConfigDir, 'config.json');

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.spyOn(os, 'homedir').mockReturnValue(mockHomedir);
    delete process.env.XDG_CONFIG_HOME;
    delete process.env.POSTHOOK_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getProjectApiKey', () => {
    it('returns project-specific key when available', async () => {
      const { getProjectApiKey } = await import('../config.js');
      const config = {
        apiKey: 'legacy-key',
        projects: {
          'proj-uuid': { apiKey: 'project-key', name: 'my-app' },
        },
      };

      expect(getProjectApiKey(config, 'proj-uuid')).toBe('project-key');
    });

    it('falls back to legacy apiKey when project not found', async () => {
      const { getProjectApiKey } = await import('../config.js');
      const config = {
        apiKey: 'legacy-key',
        projects: {
          'other-uuid': { apiKey: 'other-key', name: 'other-app' },
        },
      };

      expect(getProjectApiKey(config, 'proj-uuid')).toBe('legacy-key');
    });

    it('falls back to legacy apiKey when no projects map', async () => {
      const { getProjectApiKey } = await import('../config.js');
      const config = { apiKey: 'legacy-key' };

      expect(getProjectApiKey(config, 'proj-uuid')).toBe('legacy-key');
    });

    it('returns undefined when no key found at all', async () => {
      const { getProjectApiKey } = await import('../config.js');
      const config = {};

      expect(getProjectApiKey(config, 'proj-uuid')).toBeUndefined();
    });
  });

  describe('saveProjectAuth', () => {
    it('saves project auth under project UUID', async () => {
      const existingConfig = { apiKey: 'legacy-key' };
      vi.mocked(fs.existsSync).mockImplementation((p) => p === defaultConfigFile);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify(existingConfig));
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveProjectAuth } = await import('../config.js');
      saveProjectAuth('proj-uuid', 'new-key', 'my-app', 'signing-key');

      const written = JSON.parse(vi.mocked(fs.writeFileSync).mock.calls[0][1] as string);
      expect(written.apiKey).toBe('legacy-key');
      expect(written.projects['proj-uuid']).toEqual({
        apiKey: 'new-key',
        name: 'my-app',
        signingKey: 'signing-key',
      });
    });

    it('saves apiHost when provided', async () => {
      vi.mocked(fs.existsSync).mockImplementation((p) => p === defaultConfigFile);
      vi.mocked(fs.readFileSync).mockReturnValue('{}');
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveProjectAuth } = await import('../config.js');
      saveProjectAuth('proj-uuid', 'key', 'app', undefined, 'http://localhost:8080');

      const written = JSON.parse(vi.mocked(fs.writeFileSync).mock.calls[0][1] as string);
      expect(written.projects['proj-uuid'].apiHost).toBe('http://localhost:8080');
    });

    it('omits signingKey when not provided', async () => {
      vi.mocked(fs.existsSync).mockImplementation((p) => p === defaultConfigFile);
      vi.mocked(fs.readFileSync).mockReturnValue('{}');
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveProjectAuth } = await import('../config.js');
      saveProjectAuth('proj-uuid', 'key', 'app');

      const written = JSON.parse(vi.mocked(fs.writeFileSync).mock.calls[0][1] as string);
      expect(written.projects['proj-uuid']).toEqual({
        apiKey: 'key',
        name: 'app',
      });
    });

    it('creates config directory if it does not exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.readFileSync).mockImplementation(() => { throw new Error('no file'); });
      vi.mocked(fs.mkdirSync).mockReturnValue(undefined);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveProjectAuth } = await import('../config.js');
      saveProjectAuth('proj-uuid', 'key', 'app');

      expect(fs.mkdirSync).toHaveBeenCalledWith(defaultConfigDir, { recursive: true, mode: 0o700 });
    });

    it('preserves existing projects when adding a new one', async () => {
      const existingConfig = {
        projects: {
          'existing-uuid': { apiKey: 'existing-key', name: 'existing-app' },
        },
      };
      vi.mocked(fs.existsSync).mockImplementation((p) => p === defaultConfigFile);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify(existingConfig));
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveProjectAuth } = await import('../config.js');
      saveProjectAuth('new-uuid', 'new-key', 'new-app');

      const written = JSON.parse(vi.mocked(fs.writeFileSync).mock.calls[0][1] as string);
      expect(written.projects['existing-uuid']).toEqual({ apiKey: 'existing-key', name: 'existing-app' });
      expect(written.projects['new-uuid']).toEqual({ apiKey: 'new-key', name: 'new-app' });
    });
  });

  describe('resolveApiKey', () => {
    it('prefers CLI flag over env var', async () => {
      process.env.POSTHOOK_API_KEY = 'env-key';

      const { resolveApiKey } = await import('../config.js');
      expect(resolveApiKey({ apiKey: 'flag-key' })).toBe('flag-key');
    });

    it('uses env var when no CLI flag', async () => {
      process.env.POSTHOOK_API_KEY = 'env-key';

      const { resolveApiKey } = await import('../config.js');
      expect(resolveApiKey({})).toBe('env-key');
    });

    it('uses project-specific key when no flag or env', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        projects: {
          'proj-uuid': { apiKey: 'project-key', name: 'app' },
        },
      }));

      const { resolveApiKey } = await import('../config.js');
      expect(resolveApiKey({}, 'proj-uuid')).toBe('project-key');
    });

    it('falls back to legacy key', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        apiKey: 'legacy-key',
      }));

      const { resolveApiKey } = await import('../config.js');
      expect(resolveApiKey({})).toBe('legacy-key');
    });

    it('returns undefined when nothing available', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);

      const { resolveApiKey } = await import('../config.js');
      expect(resolveApiKey({})).toBeUndefined();
    });
  });

  describe('resolveApiHost', () => {
    it('uses option when provided', async () => {
      const { resolveApiHost } = await import('../config.js');
      expect(resolveApiHost({ apiHost: 'http://localhost:8080' })).toBe('http://localhost:8080');
    });

    it('uses project-specific apiHost when project ID provided', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        projects: { 'proj-uuid': { apiKey: 'key', name: 'app', apiHost: 'https://dev.api.io' } },
      }));

      const { resolveApiHost } = await import('../config.js');
      expect(resolveApiHost({}, 'proj-uuid')).toBe('https://dev.api.io');
    });

    it('falls back to default when project has no apiHost', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
        projects: { 'proj-uuid': { apiKey: 'key', name: 'app' } },
      }));

      const { resolveApiHost } = await import('../config.js');
      expect(resolveApiHost({}, 'proj-uuid')).toBe('https://api.posthook.io');
    });

    it('falls back to default production host', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);

      const { resolveApiHost } = await import('../config.js');
      expect(resolveApiHost({})).toBe('https://api.posthook.io');
    });
  });
});
