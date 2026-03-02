import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import type { CLIConfigResponse } from '../../types.js';

vi.mock('fs');

describe('toml', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('loadToml', () => {
    it('parses a valid TOML file', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"
name = "my-app"
websocket_enabled = true

[retry]
attempts = 5
strategy = "exponential"
delay_seconds = 15

[notifications]
channels = ["oncall-slack", "ops-email"]
group_wait_seconds = 120

[retention]
days = 60
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.project).toBe('aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee');
      expect(config.name).toBe('my-app');
      expect(config.websocket_enabled).toBe(true);
      expect(config.retry?.attempts).toBe(5);
      expect(config.retry?.strategy).toBe('exponential');
      expect(config.retry?.delay_seconds).toBe(15);
      expect(config.notifications?.channels).toEqual(['oncall-slack', 'ops-email']);
      expect(config.notifications?.group_wait_seconds).toBe(120);
      expect(config.retention?.days).toBe(60);
    });

    it('throws if project field is missing', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
name = "my-app"
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/must contain a "project" field/);
    });

    it('throws if project field is not a string', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = 12345
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/must contain a "project" field/);
    });

    it('throws on unknown top-level keys', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"
rety = { attempts = 5 }
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/Unknown key "rety"/);
    });

    it('parses minimal TOML with only project field', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.project).toBe('aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee');
      expect(config.retry).toBeUndefined();
      expect(config.notifications).toBeUndefined();
      expect(config.retention).toBeUndefined();
    });
  });

  describe('saveToml', () => {
    it('writes a complete config to TOML (new file)', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee',
        name: 'my-app',
        domain: 'api.myapp.com',
        websocket_enabled: true,
        retry: {
          attempts: 10,
          strategy: 'exponential',
          delay_seconds: 15,
          backoff_factor: 2.0,
          max_delay_seconds: 3600,
          jitter: true,
        },
        notifications: {
          channels: ['oncall-slack'],
          group_wait_seconds: 120,
          notify_on_recovery: true,
        },
        retention: {
          days: 60,
        },
      });

      expect(fs.writeFileSync).toHaveBeenCalledWith(
        '/path/to/posthook.toml',
        expect.any(String),
        'utf-8'
      );

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"');
      expect(written).toContain('name = "my-app"');
      expect(written).toContain('domain = "api.myapp.com"');
      expect(written).toContain('websocket_enabled = true');
      expect(written).toContain('attempts = 10');
      expect(written).toContain('strategy = "exponential"');
      expect(written).toMatch(/channels = \[.*"oncall-slack".*\]/);
      expect(written).toContain('days = 60');
    });

    it('includes empty domain as empty string', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee',
        name: 'my-app',
        domain: '',
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('domain = ""');
    });

    it('omits undefined sections', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee',
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).not.toContain('[retry]');
      expect(written).not.toContain('[notifications]');
      expect(written).not.toContain('[retention]');
    });

    it('includes above-line comments in generated TOML', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        name: 'my-app',
        domain: '',
        websocket_enabled: true,
        retry: {
          attempts: 5,
          strategy: 'fixed',
          delay_seconds: 15,
        },
        notifications: {
          channels: ['oncall-slack'],
          group_wait_seconds: 120,
        },
        retention: { days: 60 },
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      // Useful field comments only (no redundant section headers)
      expect(written).toContain('# Requires domain verification\ndomain = ""');
      expect(written).toContain('# Number of retry attempts\nattempts = 5');
      expect(written).toContain('# Hook retention in days\ndays = 60');
      expect(written).not.toContain('# Retry configuration');
      expect(written).not.toContain('# Notification settings');
      expect(written).not.toContain('# Data retention');
    });

    it('removes stale keys when overwriting existing file', async () => {
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      // Simulate: server switched from exponential → fixed,
      // so backoff_factor and max_delay_seconds are no longer present
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        name: 'my-app',
        domain: '',
        websocket_enabled: true,
        retry: {
          attempts: 5,
          strategy: 'fixed',
          delay_seconds: 15,
          // backoff_factor, max_delay_seconds, jitter intentionally absent
        },
        retention: { days: 60 },
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('attempts = 5');
      expect(written).toContain('strategy = "fixed"');
      expect(written).not.toContain('backoff_factor');
      expect(written).not.toContain('max_delay_seconds');
      expect(written).not.toContain('jitter');
    });
  });

  describe('apiResponseToToml', () => {
    it('converts API response to ProjectConfig with correct field mapping', async () => {
      const { apiResponseToToml } = await import('../toml.js');

      // Server includes exponential-only fields because strategy is "exponential"
      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: 'phs_test_key',
        domain: 'api.myapp.com',
        websocketEnabled: true,
        minRetries: 10,
        retryDelaySecs: 15,
        retryStrategy: 'exponential',
        retryBackoffFactor: 2.0,
        retryMaxDelaySecs: 3600,
        retryJitter: true,
        notifications: {
          channels: ['oncall-slack'],
          groupWaitSecs: 120,
          followUpIntervalSecs: 900,
          excessFailureThreshold: 0,
          baselineWindowMins: 60,
          recentWindowMins: 5,
          minDeliveries: 10,
          notifyOnRecovery: true,
        },
        retention: {
          days: 60,
        },
      };

      const config = apiResponseToToml(apiResp);

      expect(config.project).toBe('proj-uuid');
      expect(config.name).toBe('my-app');
      expect(config.domain).toBe('api.myapp.com');
      expect(config.websocket_enabled).toBe(true);
      expect(config.retry?.attempts).toBe(10);
      expect(config.retry?.delay_seconds).toBe(15);
      expect(config.retry?.strategy).toBe('exponential');
      expect(config.retry?.backoff_factor).toBe(2.0);
      expect(config.retry?.max_delay_seconds).toBe(3600);
      expect(config.retry?.jitter).toBe(true);
      expect(config.notifications?.channels).toEqual(['oncall-slack']);
      expect(config.notifications?.group_wait_seconds).toBe(120);
      expect(config.notifications?.follow_up_interval_seconds).toBe(900);
      expect(config.notifications?.excess_failure_threshold).toBe(0);
      expect(config.notifications?.baseline_window_minutes).toBe(60);
      expect(config.notifications?.recent_window_minutes).toBe(5);
      expect(config.notifications?.min_deliveries).toBe(10);
      expect(config.notifications?.notify_on_recovery).toBe(true);
      expect(config.retention?.days).toBe(60);
    });

    it('sets domain to empty string when not set', async () => {
      const { apiResponseToToml } = await import('../toml.js');

      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: '',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [],
          groupWaitSecs: 0,
          followUpIntervalSecs: 0,
          excessFailureThreshold: 0,
          baselineWindowMins: 0,
          recentWindowMins: 0,
          minDeliveries: 0,
          notifyOnRecovery: false,
        },
        retention: { days: 30 },
      };

      const config = apiResponseToToml(apiResp);
      expect(config.domain).toBe('');
    });

    it('omits exponential-only fields for fixed strategy', async () => {
      const { apiResponseToToml } = await import('../toml.js');

      // Server omits retryBackoffFactor, retryMaxDelaySecs, retryJitter for fixed
      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: '',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [],
          groupWaitSecs: 0,
          followUpIntervalSecs: 0,
          excessFailureThreshold: 0,
          baselineWindowMins: 0,
          recentWindowMins: 0,
          minDeliveries: 0,
          notifyOnRecovery: false,
        },
        retention: { days: 30 },
      };

      const config = apiResponseToToml(apiResp);
      expect(config.retry?.backoff_factor).toBeUndefined();
      expect(config.retry?.max_delay_seconds).toBeUndefined();
      expect(config.retry?.jitter).toBeUndefined();
    });
  });

  describe('tomlToApiRequest', () => {
    it('converts ProjectConfig to API request with correct field mapping', async () => {
      const { tomlToApiRequest } = await import('../toml.js');

      const req = tomlToApiRequest({
        project: 'proj-uuid',
        name: 'my-app',
        domain: 'api.myapp.com',
        websocket_enabled: true,
        retry: {
          attempts: 10,
          strategy: 'exponential',
          delay_seconds: 15,
          backoff_factor: 2.0,
          max_delay_seconds: 3600,
          jitter: true,
        },
        notifications: {
          channels: ['oncall-slack'],
          group_wait_seconds: 120,
          follow_up_interval_seconds: 900,
          excess_failure_threshold: 0,
          notify_on_recovery: true,
        },
        retention: {
          days: 60,
        },
      });

      expect(req.name).toBe('my-app');
      expect(req.domain).toBe('api.myapp.com');
      expect(req.websocketEnabled).toBe(true);
      expect(req.minRetries).toBe(10);
      expect(req.retryStrategy).toBe('exponential');
      expect(req.retryDelaySecs).toBe(15);
      expect(req.retryBackoffFactor).toBe(2.0);
      expect(req.retryMaxDelaySecs).toBe(3600);
      expect(req.retryJitter).toBe(true);
      expect(req.notifications?.channels).toEqual(['oncall-slack']);
      expect(req.notifications?.groupWaitSecs).toBe(120);
      expect(req.notifications?.followUpIntervalSecs).toBe(900);
      expect(req.notifications?.excessFailureThreshold).toBe(0);
      expect(req.notifications?.notifyOnRecovery).toBe(true);
      expect(req.retention?.days).toBe(60);
    });

    it('omits undefined scalar fields but always sends sequences', async () => {
      const { tomlToApiRequest } = await import('../toml.js');

      const req = tomlToApiRequest({
        project: 'proj-uuid',
      });

      expect(req.name).toBeUndefined();
      expect(req.domain).toBeUndefined();
      expect(req.websocketEnabled).toBeUndefined();
      expect(req.minRetries).toBeUndefined();
      expect(req.notifications).toBeUndefined();
      expect(req.retention).toBeUndefined();
      // Sequences always sent (undefined TOML → empty array → delete all on server)
      expect(req.sequences).toEqual([]);
    });

    it('round-trips through apiResponseToToml and tomlToApiRequest', async () => {
      const { apiResponseToToml, tomlToApiRequest } = await import('../toml.js');

      // Exponential strategy — server includes all retry fields
      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: 'key',
        domain: 'api.myapp.com',
        websocketEnabled: true,
        minRetries: 10,
        retryDelaySecs: 15,
        retryStrategy: 'exponential',
        retryBackoffFactor: 2.0,
        retryMaxDelaySecs: 3600,
        retryJitter: true,
        notifications: {
          channels: ['oncall-slack'],
          groupWaitSecs: 120,
          followUpIntervalSecs: 900,
          excessFailureThreshold: 0,
          baselineWindowMins: 60,
          recentWindowMins: 5,
          minDeliveries: 10,
          notifyOnRecovery: true,
        },
        retention: { days: 60 },
      };

      const toml = apiResponseToToml(apiResp);
      const req = tomlToApiRequest(toml);

      expect(req.name).toBe('my-app');
      expect(req.domain).toBe('api.myapp.com');
      expect(req.websocketEnabled).toBe(true);
      expect(req.minRetries).toBe(10);
      expect(req.retryDelaySecs).toBe(15);
      expect(req.retryStrategy).toBe('exponential');
      expect(req.retryBackoffFactor).toBe(2.0);
      expect(req.retryMaxDelaySecs).toBe(3600);
      expect(req.retryJitter).toBe(true);
      expect(req.notifications?.channels).toEqual(['oncall-slack']);
      expect(req.notifications?.groupWaitSecs).toBe(120);
      expect(req.notifications?.followUpIntervalSecs).toBe(900);
      expect(req.retention?.days).toBe(60);
      // Sequences always present
      expect(req.sequences).toEqual([]);
    });
  });

  // ─── Sequence-specific tests ──────────────────────────────────────────

  describe('loadToml with sequences', () => {
    it('parses a TOML file with a calendar sequence', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "daily-check"

[sequences.schedule]
frequency = "daily"
timezone = "America/Chicago"
time = { hour = 9, minute = 0 }

[sequences.steps.check-api]
path = "/webhooks/health/api"

[sequences.steps.report]
path = "/webhooks/health/report"
depends_on = ["check-api"]
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.sequences).toHaveLength(1);
      const seq = config.sequences![0];
      expect(seq.name).toBe('daily-check');
      expect(seq.schedule?.frequency).toBe('daily');
      expect(seq.schedule?.timezone).toBe('America/Chicago');
      expect(seq.schedule?.time).toEqual({ hour: 9, minute: 0 });
      expect(Object.keys(seq.steps)).toEqual(['check-api', 'report']);
      expect(seq.steps['report'].depends_on).toEqual(['check-api']);
    });

    it('parses a TOML file with an interval sequence', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "hourly-poll"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.poll]
path = "/webhooks/poll"
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.sequences).toHaveLength(1);
      const seq = config.sequences![0];
      expect(seq.name).toBe('hourly-poll');
      expect(seq.interval).toEqual({ count: 1, unit: 'hours' });
      expect(seq.steps['poll'].path).toBe('/webhooks/poll');
    });

    it('parses a TOML file with step data', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "test-seq"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.check]
path = "/webhooks/check"
data = { service = "api", env = "prod" }
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.sequences![0].steps['check'].data).toEqual({ service: 'api', env: 'prod' });
    });

    it('parses start_at and end_at', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "bounded-seq"
start_at = "2026-03-01T00:00:00Z"
end_at = "2026-12-31T23:59:59Z"

[sequences.interval]
count = 1
unit = "days"

[sequences.steps.run]
path = "/webhooks/run"
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.sequences![0].start_at).toBe('2026-03-01T00:00:00Z');
      expect(config.sequences![0].end_at).toBe('2026-12-31T23:59:59Z');
    });
  });

  describe('validateSequences', () => {
    it('rejects duplicate sequence names', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "dup"
[sequences.interval]
count = 1
unit = "hours"
[sequences.steps.a]
path = "/a"

[[sequences]]
name = "dup"
[sequences.interval]
count = 2
unit = "hours"
[sequences.steps.b]
path = "/b"
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/duplicate sequence name "dup"/);
    });

    it('rejects sequence with both interval and schedule', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "both"
[sequences.interval]
count = 1
unit = "hours"
[sequences.schedule]
frequency = "daily"
timezone = "UTC"
time = { hour = 9, minute = 0 }
[sequences.steps.a]
path = "/a"
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/cannot have both/);
    });

    it('rejects sequence with neither interval nor schedule', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "none"
[sequences.steps.a]
path = "/a"
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/must have either/);
    });

    it('rejects self-referencing depends_on', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "self-ref"
[sequences.interval]
count = 1
unit = "hours"
[sequences.steps.a]
path = "/a"
depends_on = ["a"]
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/cannot depend on itself/);
    });

    it('rejects depends_on referencing unknown step', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "bad-dep"
[sequences.interval]
count = 1
unit = "hours"
[sequences.steps.a]
path = "/a"
depends_on = ["nonexistent"]
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/depends on unknown step "nonexistent"/);
    });

    it('rejects invalid interval unit', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "bad-unit"
[sequences.interval]
count = 1
unit = "weeks"
[sequences.steps.a]
path = "/a"
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/interval unit must be one of/);
    });

    it('rejects sequence with no steps', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "empty"
[sequences.interval]
count = 1
unit = "hours"
[sequences.steps]
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/must have at least 1 step/);
    });
  });

  describe('apiResponseToToml with sequences', () => {
    it('converts API sequences to TOML format (camelCase → snake_case)', async () => {
      const { apiResponseToToml } = await import('../toml.js');

      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: '',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0,
          excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0,
          minDeliveries: 0, notifyOnRecovery: false,
        },
        retention: { days: 30 },
        sequences: [
          {
            name: 'daily-check',
            schedule: {
              frequency: 'daily',
              timezone: 'America/Chicago',
              time: { hour: 9, minute: 0 },
              onDays: ['monday', 'friday'],
            },
            steps: {
              'check-api': { path: '/webhooks/health', dependsOn: ['init'] },
              'init': { path: '/webhooks/init', data: { service: 'api' } },
            },
            startAt: '2026-03-01T00:00:00Z',
          },
        ],
      };

      const config = apiResponseToToml(apiResp);

      expect(config.sequences).toHaveLength(1);
      const seq = config.sequences![0];
      expect(seq.name).toBe('daily-check');
      expect(seq.schedule?.frequency).toBe('daily');
      expect(seq.schedule?.on_days).toEqual(['monday', 'friday']);
      expect(seq.steps['check-api'].depends_on).toEqual(['init']);
      expect(seq.steps['init'].data).toEqual({ service: 'api' });
      expect(seq.start_at).toBe('2026-03-01T00:00:00Z');
    });

    it('always sets sequences array (empty when none)', async () => {
      const { apiResponseToToml } = await import('../toml.js');

      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: '',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0,
          excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0,
          minDeliveries: 0, notifyOnRecovery: false,
        },
        retention: { days: 30 },
        sequences: [],
      };

      const config = apiResponseToToml(apiResp);
      expect(config.sequences).toEqual([]);
    });
  });

  describe('tomlToApiRequest with sequences', () => {
    it('converts TOML sequences to API format (snake_case → camelCase)', async () => {
      const { tomlToApiRequest } = await import('../toml.js');

      const req = tomlToApiRequest({
        project: 'proj-uuid',
        sequences: [
          {
            name: 'daily-check',
            schedule: {
              frequency: 'daily',
              timezone: 'America/Chicago',
              time: { hour: 9, minute: 0 },
              on_days: ['monday', 'friday'],
              every_n: 2,
            },
            steps: {
              'check-api': { path: '/webhooks/health', depends_on: ['init'] },
              'init': { path: '/webhooks/init', data: { service: 'api' } },
            },
            start_at: '2026-03-01T00:00:00Z',
            end_at: '2026-12-31T23:59:59Z',
          },
        ],
      });

      expect(req.sequences).toHaveLength(1);
      const seq = req.sequences![0];
      expect(seq.name).toBe('daily-check');
      expect(seq.schedule?.frequency).toBe('daily');
      expect(seq.schedule?.onDays).toEqual(['monday', 'friday']);
      expect(seq.schedule?.everyN).toBe(2);
      expect(seq.steps['check-api'].dependsOn).toEqual(['init']);
      expect(seq.steps['init'].data).toEqual({ service: 'api' });
      expect(seq.startAt).toBe('2026-03-01T00:00:00Z');
      expect(seq.endAt).toBe('2026-12-31T23:59:59Z');
    });

    it('sends empty array when no sequences in TOML (delete all)', async () => {
      const { tomlToApiRequest } = await import('../toml.js');

      const req = tomlToApiRequest({
        project: 'proj-uuid',
        name: 'my-app',
        // sequences not set (undefined)
      });

      expect(req.sequences).toEqual([]);
    });

    it('sends empty array when sequences is explicit empty array', async () => {
      const { tomlToApiRequest } = await import('../toml.js');

      const req = tomlToApiRequest({
        project: 'proj-uuid',
        sequences: [],
      });

      expect(req.sequences).toEqual([]);
    });
  });

  describe('round-trip with sequences', () => {
    it('round-trips calendar sequence through apiResponseToToml and tomlToApiRequest', async () => {
      const { apiResponseToToml, tomlToApiRequest } = await import('../toml.js');

      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: 'key',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0,
          excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0,
          minDeliveries: 0, notifyOnRecovery: false,
        },
        retention: { days: 30 },
        sequences: [
          {
            name: 'daily-check',
            schedule: {
              frequency: 'daily',
              timezone: 'America/Chicago',
              time: { hour: 9, minute: 0 },
            },
            steps: {
              'check-api': { path: '/webhooks/health' },
              'report': { path: '/webhooks/report', dependsOn: ['check-api'] },
            },
            startAt: '2026-03-01T00:00:00Z',
          },
        ],
      };

      const toml = apiResponseToToml(apiResp);
      const req = tomlToApiRequest(toml);

      expect(req.sequences).toHaveLength(1);
      const seq = req.sequences![0];
      expect(seq.name).toBe('daily-check');
      expect(seq.schedule?.frequency).toBe('daily');
      expect(seq.schedule?.timezone).toBe('America/Chicago');
      expect(seq.schedule?.time).toEqual({ hour: 9, minute: 0 });
      expect(seq.steps['report'].dependsOn).toEqual(['check-api']);
      expect(seq.startAt).toBe('2026-03-01T00:00:00Z');
    });

    it('round-trips interval sequence with data', async () => {
      const { apiResponseToToml, tomlToApiRequest } = await import('../toml.js');

      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: 'key',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0,
          excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0,
          minDeliveries: 0, notifyOnRecovery: false,
        },
        retention: { days: 30 },
        sequences: [
          {
            name: 'poll',
            interval: { count: 5, unit: 'minutes' },
            steps: {
              'run': { path: '/webhooks/poll', data: { target: 'api', timeout: 3000 } },
            },
          },
        ],
      };

      const toml = apiResponseToToml(apiResp);
      const req = tomlToApiRequest(toml);

      expect(req.sequences).toHaveLength(1);
      const seq = req.sequences![0];
      expect(seq.interval).toEqual({ count: 5, unit: 'minutes' });
      expect(seq.steps['run'].data).toEqual({ target: 'api', timeout: 3000 });
    });
  });

  describe('loadToml with step retry_override', () => {
    it('parses a step with retry_override', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "retry-test"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.ping]
path = "/webhooks/ping"

[sequences.steps.ping.retry_override]
min_retries = 3
delay_seconds = 10
strategy = "exponential"
backoff_factor = 2.0
max_delay_seconds = 300
jitter = true
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      const step = config.sequences![0].steps['ping'];
      expect(step.retry_override).toBeDefined();
      expect(step.retry_override!.min_retries).toBe(3);
      expect(step.retry_override!.delay_seconds).toBe(10);
      expect(step.retry_override!.strategy).toBe('exponential');
      expect(step.retry_override!.backoff_factor).toBe(2.0);
      expect(step.retry_override!.max_delay_seconds).toBe(300);
      expect(step.retry_override!.jitter).toBe(true);
    });

    it('allows steps without retry_override (project defaults)', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "no-retry"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.ping]
path = "/webhooks/ping"
`);

      const { loadToml } = await import('../toml.js');
      const config = loadToml('/path/to/posthook.toml');

      expect(config.sequences![0].steps['ping'].retry_override).toBeUndefined();
    });

    it('rejects invalid strategy in retry_override', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "bad-retry"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.ping]
path = "/webhooks/ping"

[sequences.steps.ping.retry_override]
min_retries = 3
delay_seconds = 10
strategy = "invalid"
jitter = false
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/retry_override.strategy must be "fixed" or "exponential"/);
    });

    it('rejects min_retries out of range', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "bad-retries"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.ping]
path = "/webhooks/ping"

[sequences.steps.ping.retry_override]
min_retries = 20
delay_seconds = 10
strategy = "fixed"
jitter = false
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/retry_override.min_retries must be between 1 and 15/);
    });

    it('rejects exponential without max_delay_seconds', async () => {
      vi.mocked(fs.readFileSync).mockReturnValue(`
project = "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"

[[sequences]]
name = "missing-max-delay"

[sequences.interval]
count = 1
unit = "hours"

[sequences.steps.ping]
path = "/webhooks/ping"

[sequences.steps.ping.retry_override]
min_retries = 3
delay_seconds = 10
strategy = "exponential"
jitter = false
`);

      const { loadToml } = await import('../toml.js');
      expect(() => loadToml('/path/to/posthook.toml')).toThrow(/retry_override.max_delay_seconds is required for exponential/);
    });
  });

  describe('round-trip with retry_override', () => {
    it('round-trips retry_override through apiResponseToToml and tomlToApiRequest', async () => {
      const { apiResponseToToml, tomlToApiRequest } = await import('../toml.js');

      const apiResp: CLIConfigResponse = {
        id: 'proj-uuid',
        name: 'my-app',
        signingKey: 'key',
        domain: '',
        websocketEnabled: false,
        minRetries: 3,
        retryDelaySecs: 30,
        retryStrategy: 'fixed',
        notifications: {
          channels: [], groupWaitSecs: 0, followUpIntervalSecs: 0,
          excessFailureThreshold: 0, baselineWindowMins: 0, recentWindowMins: 0,
          minDeliveries: 0, notifyOnRecovery: false,
        },
        retention: { days: 30 },
        sequences: [
          {
            name: 'retry-seq',
            interval: { count: 1, unit: 'hours' },
            steps: {
              'ping': {
                path: '/webhooks/ping',
                retryOverride: {
                  minRetries: 5,
                  delaySecs: 15,
                  strategy: 'exponential',
                  backoffFactor: 2.0,
                  maxDelaySecs: 300,
                  jitter: true,
                },
              },
              'check': { path: '/webhooks/check' },
            },
          },
        ],
      };

      const toml = apiResponseToToml(apiResp);
      const req = tomlToApiRequest(toml);

      expect(req.sequences).toHaveLength(1);
      const pingStep = req.sequences![0].steps['ping'];
      expect(pingStep.retryOverride).toBeDefined();
      expect(pingStep.retryOverride!.minRetries).toBe(5);
      expect(pingStep.retryOverride!.delaySecs).toBe(15);
      expect(pingStep.retryOverride!.strategy).toBe('exponential');
      expect(pingStep.retryOverride!.backoffFactor).toBe(2.0);
      expect(pingStep.retryOverride!.maxDelaySecs).toBe(300);
      expect(pingStep.retryOverride!.jitter).toBe(true);

      // Step without retryOverride should have undefined
      expect(req.sequences![0].steps['check'].retryOverride).toBeUndefined();
    });
  });

  describe('saveToml with sequences', () => {
    it('includes sequence example when no sequences', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        sequences: [],
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('# [[sequences]]');
      expect(written).toContain('# name = "daily-health-check"');
    });

    it('includes real sequences instead of example', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        sequences: [
          {
            name: 'hourly-poll',
            interval: { count: 1, unit: 'hours' },
            steps: {
              poll: { path: '/webhooks/poll' },
            },
          },
        ],
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('[[sequences]]');
      expect(written).toContain('name = "hourly-poll"');
      expect(written).toContain('[sequences.interval]');
      expect(written).toContain('count = 1');
      expect(written).toContain('unit = "hours"');
      expect(written).toContain('[sequences.steps.poll]');
      expect(written).toContain('path = "/webhooks/poll"');
      // Should NOT contain the commented-out example
      expect(written).not.toContain('# [[sequences]]');
    });

    it('serializes calendar schedule with all optional fields', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        sequences: [
          {
            name: 'weekly-report',
            schedule: {
              frequency: 'weekly',
              timezone: 'UTC',
              time: { hour: 8, minute: 30 },
              on_days: ['monday', 'wednesday'],
              every_n: 2,
            },
            start_at: '2026-03-01T00:00:00Z',
            end_at: '2026-12-31T23:59:59Z',
            steps: {
              report: { path: '/webhooks/report' },
            },
          },
        ],
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('frequency = "weekly"');
      expect(written).toContain('timezone = "UTC"');
      expect(written).toContain('time = { hour = 8, minute = 30 }');
      expect(written).toContain('on_days = ["monday","wednesday"]');
      expect(written).toContain('every_n = 2');
      expect(written).toContain('start_at = "2026-03-01T00:00:00Z"');
      expect(written).toContain('end_at = "2026-12-31T23:59:59Z"');
    });

    it('serializes step retry_override as sub-table', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        sequences: [
          {
            name: 'retry-seq',
            interval: { count: 1, unit: 'hours' },
            steps: {
              ping: {
                path: '/webhooks/ping',
                retry_override: {
                  min_retries: 3,
                  delay_seconds: 10,
                  strategy: 'exponential',
                  backoff_factor: 2.0,
                  max_delay_seconds: 300,
                  jitter: true,
                },
              },
            },
          },
        ],
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('[sequences.steps.ping.retry_override]');
      expect(written).toContain('min_retries = 3');
      expect(written).toContain('delay_seconds = 10');
      expect(written).toContain('strategy = "exponential"');
      expect(written).toContain('backoff_factor = 2.0');
      expect(written).toContain('max_delay_seconds = 300');
      expect(written).toContain('jitter = true');
    });

    it('serializes step data and depends_on', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      vi.mocked(fs.writeFileSync).mockReturnValue(undefined);

      const { saveToml } = await import('../toml.js');
      saveToml('/path/to/posthook.toml', {
        project: 'proj-uuid',
        sequences: [
          {
            name: 'pipeline',
            interval: { count: 1, unit: 'hours' },
            steps: {
              init: { path: '/webhooks/init', data: { service: 'api' } },
              check: { path: '/webhooks/check', depends_on: ['init'] },
            },
          },
        ],
      });

      const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
      expect(written).toContain('[sequences.steps.init]');
      expect(written).toContain('data = { service = "api" }');
      expect(written).toContain('[sequences.steps.check]');
      expect(written).toContain('depends_on = ["init"]');
    });
  });
});
