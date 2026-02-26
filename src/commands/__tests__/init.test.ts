import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';

vi.mock('fs');
vi.mock('prompts');
vi.mock('../../lib/api.js');
vi.mock('../../lib/config.js');
vi.mock('../../lib/toml.js');

describe('init', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates posthook.toml and saves project auth on success', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { getCLIConfig } = await import('../../lib/api.js');
    const { saveProjectAuth, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');
    const { apiResponseToToml, saveToml } = await import('../../lib/toml.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid',
      name: 'my-app',
      signingKey: 'phs_key',
      websocketEnabled: false,
      minRetries: 3,
      retryDelaySecs: 30,
      retryStrategy: 'fixed',
      retryBackoffFactor: 1.5,
      retryJitter: false,
      notifications: {
        channels: [],
        groupWaitSecs: 120,
        followUpIntervalSecs: 900,
        excessFailureThreshold: 0,
        baselineWindowMins: 60,
        recentWindowMins: 5,
        minDeliveries: 10,
        notifyOnRecovery: false,
      },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid', name: 'my-app' });

    const { init } = await import('../init.js');
    await init({ apiKey: 'test-key-abcdef0123456789abcdef01' });

    expect(getCLIConfig).toHaveBeenCalledWith('https://api.posthook.io', 'test-key-abcdef0123456789abcdef01');
    expect(saveProjectAuth).toHaveBeenCalledWith(
      'proj-uuid',
      'test-key-abcdef0123456789abcdef01',
      'my-app',
      'phs_key',
      undefined,
    );
    expect(saveToml).toHaveBeenCalled();
  });

  it('prompts for overwrite when posthook.toml exists and user declines', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    vi.mocked(prompts.default).mockResolvedValue({ overwrite: false });

    const { getCLIConfig } = await import('../../lib/api.js');
    const { resolveTomlFilename } = await import('../../lib/config.js');
    const { saveToml } = await import('../../lib/toml.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    const { init } = await import('../init.js');
    await init({ apiKey: 'test-key' });

    expect(getCLIConfig).not.toHaveBeenCalled();
    expect(saveToml).not.toHaveBeenCalled();
  });

  it('proceeds with overwrite when user confirms', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    vi.mocked(prompts.default).mockResolvedValue({ overwrite: true });

    const { getCLIConfig } = await import('../../lib/api.js');
    const { resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');
    const { apiResponseToToml, saveToml } = await import('../../lib/toml.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid',
      name: 'my-app',
      signingKey: '',
      websocketEnabled: false,
      minRetries: 3,
      retryDelaySecs: 30,
      retryStrategy: 'fixed',
      retryBackoffFactor: 1.5,
      retryJitter: false,
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid' });

    const { init } = await import('../init.js');
    await init({ apiKey: 'test-key' });

    expect(getCLIConfig).toHaveBeenCalled();
    expect(saveToml).toHaveBeenCalled();
  });

  it('exits with code 1 on auth error', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { getCLIConfig, AuthenticationError } = await import('../../lib/api.js');
    const { resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockRejectedValue(new AuthenticationError('Invalid API key'));

    const { init } = await import('../init.js');
    await init({ apiKey: 'bad-key' });

    expect(process.exitCode).toBe(1);
  });

  it('prompts for API key when not provided via flag', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const prompts = await import('prompts');
    vi.mocked(prompts.default).mockResolvedValue({ apiKey: undefined });

    const { getCLIConfig } = await import('../../lib/api.js');
    const { resolveTomlFilename } = await import('../../lib/config.js');
    const { saveToml } = await import('../../lib/toml.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');

    const { init } = await import('../init.js');
    await init({});

    expect(prompts.default).toHaveBeenCalled();
    expect(getCLIConfig).not.toHaveBeenCalled();
    expect(saveToml).not.toHaveBeenCalled();
  });

  it('does not delete existing config when auth fails after overwrite confirmation', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);

    const prompts = await import('prompts');
    vi.mocked(prompts.default).mockResolvedValue({ overwrite: true });

    const { getCLIConfig, AuthenticationError } = await import('../../lib/api.js');
    const { resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.toml');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockRejectedValue(new AuthenticationError('Invalid API key'));

    const { init } = await import('../init.js');
    await init({ apiKey: 'bad-key' });

    expect(fs.unlinkSync).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('uses posthook.dev.toml when --config dev is passed', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const { getCLIConfig } = await import('../../lib/api.js');
    const { saveProjectAuth, resolveApiHost, resolveTomlFilename } = await import('../../lib/config.js');
    const { apiResponseToToml, saveToml } = await import('../../lib/toml.js');

    vi.mocked(resolveTomlFilename).mockReturnValue('posthook.dev.toml');
    vi.mocked(resolveApiHost).mockReturnValue('https://api.posthook.io');
    vi.mocked(getCLIConfig).mockResolvedValue({
      id: 'proj-uuid',
      name: 'my-app',
      signingKey: '',
      websocketEnabled: false,
      minRetries: 3,
      retryDelaySecs: 30,
      retryStrategy: 'fixed',
      retryBackoffFactor: 1.5,
      retryJitter: false,
      notifications: { channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0, excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0, minDeliveries: 0, notifyOnRecovery: false },
      retention: { days: 30 },
    });
    vi.mocked(apiResponseToToml).mockReturnValue({ project: 'proj-uuid' });

    const { init } = await import('../init.js');
    await init({ apiKey: 'test-key', config: 'dev' });

    expect(resolveTomlFilename).toHaveBeenCalledWith('dev');
    expect(saveToml).toHaveBeenCalledWith(
      expect.stringContaining('posthook.dev.toml'),
      expect.any(Object),
    );
  });
});
