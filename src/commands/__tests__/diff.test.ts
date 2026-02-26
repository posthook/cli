import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';

vi.mock('fs');
vi.mock('../../lib/api.js');
vi.mock('../../lib/config.js');
vi.mock('../../lib/toml.js');
vi.mock('../../lib/diff.js');

describe('diff command', () => {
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

    const { diff } = await import('../diff.js');
    await diff({});

    expect(process.exitCode).toBe(1);
  });

  it('exits with error when no API key available', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid' });
    vi.mocked(resolveApiKey).mockReturnValue(undefined);

    const { diff } = await import('../diff.js');
    await diff({});

    expect(process.exitCode).toBe(1);
  });

  it('prints in sync when no diff', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig } = await import('../../lib/api.js');
    const { hasDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid' });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid' });
    vi.mocked(hasDiff).mockReturnValue(false);

    const { diff } = await import('../diff.js');
    await diff({});

    // Should not exit with error
    expect(getCLIConfig).toHaveBeenCalled();
  });

  it('shows diff when local and remote differ', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', name: 'local-name' });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'remote-name', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', name: 'remote-name' });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');

    const { diff } = await import('../diff.js');
    await diff({});

    expect(formatDiff).toHaveBeenCalled();
  });

  it('uses posthook.dev.toml when --config dev is passed', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { resolveTomlFilename } = await import('../../lib/config.js');
    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.dev.toml');

    const { diff } = await import('../diff.js');
    await diff({ config: 'dev' });

    expect(resolveTomlFilename).toHaveBeenCalledWith('dev');
    expect(process.exitCode).toBe(1); // file not found
  });
});
