import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';

vi.mock('fs');
vi.mock('prompts');
vi.mock('../../lib/api.js');
vi.mock('../../lib/config.js');
vi.mock('../../lib/toml.js');
vi.mock('../../lib/diff.js');

describe('pull', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exits with error when posthook.toml not found', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { resolveTomlFilename } = await import('../../lib/config.js');
    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    const { pull } = await import('../pull.js');
    await pull({});

    expect(process.exitCode).toBe(1);
  });

  it('exits with error when no API key available', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid' });
    vi.mocked(resolveApiKey).mockReturnValue(undefined);

    const { pull } = await import('../pull.js');
    await pull({});

    expect(process.exitCode).toBe(1);
  });

  it('prints up to date when no diff', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml, saveToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig } = await import('../../lib/api.js');
    const { hasDiff } = await import('../../lib/diff.js');

    const localConfig = { project: 'proj-uuid', name: 'my-app' };
    vi.mocked(loadToml).mockReturnValue(localConfig);
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue(localConfig);
    vi.mocked(hasDiff).mockReturnValue(false);

    const { pull } = await import('../pull.js');
    await pull({});

    expect(saveToml).not.toHaveBeenCalled();
  });

  it('overwrites local TOML when remote has changes', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    const { loadToml, apiResponseToToml, saveToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', name: 'old-name' });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'new-name', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
      sequences: [],
    });
    const remoteConfig = { project: 'proj-uuid', name: 'new-name' };
    vi.mocked(apiResponseToToml).mockReturnValue(remoteConfig);
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('  - name = "old-name"\n  + name = "new-name"');
    vi.mocked(prompts.default).mockResolvedValue({ confirmed: true });

    const { pull } = await import('../pull.js');
    await pull({});

    expect(saveToml).toHaveBeenCalledWith(expect.any(String), remoteConfig);
  });

  it('uses posthook.dev.toml when --config dev is passed', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { resolveTomlFilename } = await import('../../lib/config.js');
    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.dev.toml');

    const { pull } = await import('../pull.js');
    await pull({ config: 'dev' });

    expect(resolveTomlFilename).toHaveBeenCalledWith('dev');
    expect(process.exitCode).toBe(1); // file not found
  });
});
