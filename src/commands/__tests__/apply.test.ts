import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';

vi.mock('fs');
vi.mock('prompts');
vi.mock('../../lib/api.js');
vi.mock('../../lib/config.js');
vi.mock('../../lib/toml.js');
vi.mock('../../lib/diff.js');

describe('apply', () => {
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

    const { apply } = await import('../apply.js');
    await apply({});

    expect(process.exitCode).toBe(1);
  });

  it('exits with error when no API key available', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid' });
    vi.mocked(resolveApiKey).mockReturnValue(undefined);

    const { apply } = await import('../apply.js');
    await apply({});

    expect(process.exitCode).toBe(1);
  });

  it('prints in sync when no diff', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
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

    const { apply } = await import('../apply.js');
    await apply({});

    expect(updateCLIConfig).not.toHaveBeenCalled();
    expect(tomlToApiRequest).not.toHaveBeenCalled();
  });

  it('applies changes in non-interactive mode', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff } = await import('../../lib/diff.js');

    const { computeSequenceDiff } = await import('../../lib/diff.js');

    const localConfig = { project: 'proj-uuid', name: 'new-name' };
    vi.mocked(loadToml).mockReturnValue(localConfig);
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'old-name', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
      sequences: [],
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', name: 'old-name' });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');
    vi.mocked(computeSequenceDiff).mockReturnValue({ added: [], removed: [], modified: [] });
    vi.mocked(tomlToApiRequest).mockReturnValue({ name: 'new-name' });
    vi.mocked(updateCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'new-name', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
      sequences: [],
    });

    const { apply } = await import('../apply.js');
    await apply({ nonInteractive: true });

    expect(updateCLIConfig).toHaveBeenCalledWith('https://api.posthook.io', 'test-key', { name: 'new-name' });
  });

  it('does not apply when user declines confirmation', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    const { loadToml, apiResponseToToml } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', name: 'new-name' });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'old-name', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', name: 'old-name' });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');
    vi.mocked(prompts.default).mockResolvedValue({ confirm: false });

    const { apply } = await import('../apply.js');
    await apply({});

    expect(updateCLIConfig).not.toHaveBeenCalled();
  });

  it('shows changes without applying in dry-run mode', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', name: 'new-name' });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'old-name', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', name: 'old-name' });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');

    const { apply } = await import('../apply.js');
    await apply({ dryRun: true });

    expect(updateCLIConfig).not.toHaveBeenCalled();
    expect(tomlToApiRequest).not.toHaveBeenCalled();
  });

  it('exits with code 1 on validation error', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig, ValidationError } = await import('../../lib/api.js');
    const { hasDiff, formatDiff, computeSequenceDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', retry: { attempts: 20 } });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed', retryBackoffFactor: 1.5,
      retryJitter: false, notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
      sequences: [],
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid' });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');
    vi.mocked(computeSequenceDiff).mockReturnValue({ added: [], removed: [], modified: [] });
    vi.mocked(tomlToApiRequest).mockReturnValue({ minRetries: 20 });
    vi.mocked(updateCLIConfig).mockRejectedValue(new ValidationError('exceeds plan limit'));

    const { apply } = await import('../apply.js');
    await apply({ nonInteractive: true });

    expect(process.exitCode).toBe(1);
  });

  it('prompts for retention decrease confirmation and sends confirm: true', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff, computeSequenceDiff } = await import('../../lib/diff.js');

    // Local has retention 30, remote has 60 → decrease
    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', retention: { days: 30 } });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed',
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 60 },
      sequences: [],
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', retention: { days: 60 } });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');
    vi.mocked(computeSequenceDiff).mockReturnValue({ added: [], removed: [], modified: [] });
    vi.mocked(tomlToApiRequest).mockReturnValue({ retention: { days: 30 } });
    vi.mocked(updateCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed',
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
      sequences: [],
    });

    // First prompt: "Apply these changes?" → yes, second: retention confirm → yes
    vi.mocked(prompts.default)
      .mockResolvedValueOnce({ confirm: true })
      .mockResolvedValueOnce({ confirm: true });

    const { apply } = await import('../apply.js');
    await apply({});

    expect(updateCLIConfig).toHaveBeenCalledWith(
      'https://api.posthook.io', 'test-key',
      { retention: { days: 30, confirm: true } },
    );
  });

  it('cancels when user declines retention decrease confirmation', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', retention: { days: 30 } });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed',
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 60 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', retention: { days: 60 } });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');
    vi.mocked(tomlToApiRequest).mockReturnValue({ retention: { days: 30 } });

    // "Apply these changes?" → yes, retention confirm → no
    vi.mocked(prompts.default)
      .mockResolvedValueOnce({ confirm: true })
      .mockResolvedValueOnce({ confirm: false });

    const { apply } = await import('../apply.js');
    await apply({});

    expect(updateCLIConfig).not.toHaveBeenCalled();
  });

  it('sends confirm: true for retention decrease in non-interactive mode', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const { loadToml, apiResponseToToml, tomlToApiRequest } = await import('../../lib/toml.js');
    const { resolveApiKey, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    const { getCLIConfig, updateCLIConfig } = await import('../../lib/api.js');
    const { hasDiff, formatDiff, computeSequenceDiff } = await import('../../lib/diff.js');

    vi.mocked(loadToml).mockReturnValue({ project: 'proj-uuid', retention: { days: 30 } });
    vi.mocked(resolveApiKey).mockReturnValue('test-key');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed',
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 60 },
      sequences: [],
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', retention: { days: 60 } });
    vi.mocked(hasDiff).mockReturnValue(true);
    vi.mocked(formatDiff).mockReturnValue('diff output');
    vi.mocked(computeSequenceDiff).mockReturnValue({ added: [], removed: [], modified: [] });
    vi.mocked(tomlToApiRequest).mockReturnValue({ retention: { days: 30 } });
    vi.mocked(updateCLIConfig).mockResolvedValue({
      id: 'proj-uuid', name: 'my-app', signingKey: '', websocketEnabled: false,
      minRetries: 3, retryDelaySecs: 30, retryStrategy: 'fixed',
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
      sequences: [],
    });

    const { apply } = await import('../apply.js');
    await apply({ nonInteractive: true });

    expect(updateCLIConfig).toHaveBeenCalledWith(
      'https://api.posthook.io', 'test-key',
      { retention: { days: 30, confirm: true } },
    );
  });

  it('uses posthook.dev.toml when --config dev is passed', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { resolveTomlFilename } = await import('../../lib/config.js');
    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.dev.toml');

    const { apply } = await import('../apply.js');
    await apply({ config: 'dev' });

    expect(resolveTomlFilename).toHaveBeenCalledWith('dev');
    expect(process.exitCode).toBe(1); // file not found
  });
});
