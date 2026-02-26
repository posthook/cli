import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Mock fs module
vi.mock('fs');

describe('config', () => {
  const mockHomedir = '/home/testuser';
  const defaultConfigDir = path.join(mockHomedir, '.posthook');
  const defaultConfigFile = path.join(defaultConfigDir, 'config.json');

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.spyOn(os, 'homedir').mockReturnValue(mockHomedir);
    delete process.env.XDG_CONFIG_HOME;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('loadConfig', () => {
    it('returns empty config when file does not exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);

      const { loadConfig } = await import('../config.js');
      const config = loadConfig();

      expect(config).toEqual({});
    });

    it('returns parsed config when file exists', async () => {
      const mockConfig = { apiKey: 'test-key', apiHost: 'https://test.api' };
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify(mockConfig));

      const { loadConfig } = await import('../config.js');
      const config = loadConfig();

      expect(config).toEqual(mockConfig);
      expect(fs.readFileSync).toHaveBeenCalledWith(defaultConfigFile, 'utf-8');
    });

    it('returns empty config on JSON parse error', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue('invalid json');

      const { loadConfig } = await import('../config.js');
      const config = loadConfig();

      expect(config).toEqual({});
    });

    it('uses XDG_CONFIG_HOME when set', async () => {
      process.env.XDG_CONFIG_HOME = '/custom/config';
      const xdgConfigFile = '/custom/config/posthook/config.json';
      const mockConfig = { apiKey: 'xdg-key' };

      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify(mockConfig));

      const { loadConfig } = await import('../config.js');
      const config = loadConfig();

      expect(config).toEqual(mockConfig);
      expect(fs.readFileSync).toHaveBeenCalledWith(xdgConfigFile, 'utf-8');
    });
  });

  describe('saveConfig', () => {
    it('creates config directory if it does not exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.mkdirSync).mockReturnValue(undefined);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveConfig } = await import('../config.js');
      saveConfig({ apiKey: 'new-key' });

      expect(fs.mkdirSync).toHaveBeenCalledWith(defaultConfigDir, { recursive: true, mode: 0o700 });
    });

    it('merges with existing config', async () => {
      const existingConfig = { apiKey: 'old-key', apiHost: 'https://old.api' };
      vi.mocked(fs.existsSync).mockImplementation((p) => p === defaultConfigFile);
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify(existingConfig));
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveConfig } = await import('../config.js');
      saveConfig({ apiKey: 'new-key' });

      expect(fs.writeFileSync).toHaveBeenCalledWith(
        defaultConfigFile,
        JSON.stringify({ apiKey: 'new-key', apiHost: 'https://old.api' }, null, 2),
        { mode: 0o600 }
      );
    });

    it('writes with secure permissions', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue('{}');
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveConfig } = await import('../config.js');
      saveConfig({ apiKey: 'test' });

      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        { mode: 0o600 }
      );
    });
  });

  describe('clearConfig', () => {
    it('deletes config file if it exists', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.unlinkSync).mockReturnValue(undefined);

      const { clearConfig } = await import('../config.js');
      clearConfig();

      expect(fs.unlinkSync).toHaveBeenCalledWith(defaultConfigFile);
    });

    it('does nothing if config file does not exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);

      const { clearConfig } = await import('../config.js');
      clearConfig();

      expect(fs.unlinkSync).not.toHaveBeenCalled();
    });
  });

  describe('resolveTomlFilename', () => {
    it('returns posthook.toml when no env is provided', async () => {
      const { resolveTomlFilename } = await import('../config.js');
      expect(resolveTomlFilename()).toBe('posthook.toml');
      expect(resolveTomlFilename(undefined)).toBe('posthook.toml');
    });

    it('returns posthook.<env>.toml when env is provided', async () => {
      const { resolveTomlFilename } = await import('../config.js');
      expect(resolveTomlFilename('dev')).toBe('posthook.dev.toml');
      expect(resolveTomlFilename('staging')).toBe('posthook.staging.toml');
    });
  });
});
