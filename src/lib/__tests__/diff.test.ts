import { describe, it, expect } from 'vitest';
import { computeDiff, hasDiff, formatDiff, computeSequenceDiff, hasSequenceDiff } from '../diff.js';
import type { ProjectConfig, SequenceToml } from '../toml.js';

describe('diff', () => {
  const baseConfig: ProjectConfig = {
    project: 'proj-uuid',
    name: 'my-app',
    domain: 'api.myapp.com',
    websocket_enabled: true,
    retry: {
      attempts: 5,
      strategy: 'exponential',
      delay_seconds: 30,
      backoff_factor: 2.0,
      max_delay_seconds: 3600,
      jitter: true,
    },
    notifications: {
      channels: ['oncall-slack', 'ops-email'],
      group_wait_seconds: 120,
      follow_up_interval_seconds: 900,
      excess_failure_threshold: 0,
      baseline_window_minutes: 60,
      recent_window_minutes: 5,
      min_deliveries: 10,
      notify_on_recovery: true,
    },
    retention: {
      days: 60,
    },
  };

  describe('hasDiff', () => {
    it('returns false when configs are identical', () => {
      expect(hasDiff(baseConfig, { ...baseConfig })).toBe(false);
    });

    it('returns true when a root field differs', () => {
      expect(hasDiff({ ...baseConfig, name: 'changed' }, baseConfig)).toBe(true);
    });

    it('returns true when a retry field differs', () => {
      const modified = { ...baseConfig, retry: { ...baseConfig.retry!, attempts: 10 } };
      expect(hasDiff(modified, baseConfig)).toBe(true);
    });

    it('returns true when notification channels differ', () => {
      const modified = {
        ...baseConfig,
        notifications: { ...baseConfig.notifications!, channels: ['new-channel'] },
      };
      expect(hasDiff(modified, baseConfig)).toBe(true);
    });

    it('returns true when retention days differ', () => {
      const modified = { ...baseConfig, retention: { days: 30 } };
      expect(hasDiff(modified, baseConfig)).toBe(true);
    });
  });

  describe('computeDiff', () => {
    it('returns empty array for identical configs', () => {
      expect(computeDiff(baseConfig, { ...baseConfig })).toEqual([]);
    });

    it('detects root-level changes', () => {
      const modified = { ...baseConfig, name: 'new-name' };
      const sections = computeDiff(modified, baseConfig);

      expect(sections).toHaveLength(1);
      expect(sections[0].section).toBe('');
      expect(sections[0].entries).toHaveLength(1);
      expect(sections[0].entries[0]).toEqual({
        key: 'name',
        oldValue: 'my-app',
        newValue: 'new-name',
      });
    });

    it('detects retry section changes', () => {
      const modified = {
        ...baseConfig,
        retry: { ...baseConfig.retry!, attempts: 10, delay_seconds: 15 },
      };
      const sections = computeDiff(modified, baseConfig);

      expect(sections).toHaveLength(1);
      expect(sections[0].section).toBe('retry');
      expect(sections[0].entries).toHaveLength(2);
      expect(sections[0].entries.map(e => e.key)).toContain('attempts');
      expect(sections[0].entries.map(e => e.key)).toContain('delay_seconds');
    });

    it('detects notification channel changes', () => {
      const modified = {
        ...baseConfig,
        notifications: { ...baseConfig.notifications!, channels: ['new-channel'] },
      };
      const sections = computeDiff(modified, baseConfig);

      expect(sections).toHaveLength(1);
      expect(sections[0].section).toBe('notifications');
      const channelEntry = sections[0].entries.find(e => e.key === 'channels');
      expect(channelEntry?.oldValue).toEqual(['oncall-slack', 'ops-email']);
      expect(channelEntry?.newValue).toEqual(['new-channel']);
    });

    it('detects changes across multiple sections', () => {
      const modified = {
        ...baseConfig,
        name: 'changed',
        retry: { ...baseConfig.retry!, attempts: 10 },
        retention: { days: 30 },
      };
      const sections = computeDiff(modified, baseConfig);

      const sectionNames = sections.map(s => s.section);
      expect(sectionNames).toContain('');
      expect(sectionNames).toContain('retry');
      expect(sectionNames).toContain('retention');
    });

    it('handles undefined vs defined values', () => {
      const local: ProjectConfig = { project: 'uuid', name: 'app' };
      const remote: ProjectConfig = { project: 'uuid', name: 'app', domain: 'api.test.com' };
      const sections = computeDiff(local, remote);

      expect(sections).toHaveLength(1);
      const domainEntry = sections[0].entries.find(e => e.key === 'domain');
      expect(domainEntry?.oldValue).toBe('api.test.com');
      expect(domainEntry?.newValue).toBeUndefined();
    });

    it('handles both retry sections being undefined', () => {
      const local: ProjectConfig = { project: 'uuid' };
      const remote: ProjectConfig = { project: 'uuid' };
      const sections = computeDiff(local, remote);

      expect(sections).toEqual([]);
    });
  });

  describe('formatDiff', () => {
    it('returns empty string when no diff', () => {
      expect(formatDiff(baseConfig, { ...baseConfig })).toBe('');
    });

    it('formats section headers and changes', () => {
      const modified = {
        ...baseConfig,
        retry: { ...baseConfig.retry!, attempts: 10 },
      };
      const output = formatDiff(modified, baseConfig);

      // Strip ANSI codes for assertions
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');
      expect(plain).toContain('[retry]');
      expect(plain).toContain('- attempts = 5');
      expect(plain).toContain('+ attempts = 10');
    });

    it('formats string values with quotes', () => {
      const modified = { ...baseConfig, name: 'new-name' };
      const output = formatDiff(modified, baseConfig);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('- name = "my-app"');
      expect(plain).toContain('+ name = "new-name"');
    });

    it('formats array values with brackets', () => {
      const modified = {
        ...baseConfig,
        notifications: { ...baseConfig.notifications!, channels: ['new-slack'] },
      };
      const output = formatDiff(modified, baseConfig);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('- channels = ["oncall-slack", "ops-email"]');
      expect(plain).toContain('+ channels = ["new-slack"]');
    });
  });

  // ─── Sequence diff tests ─────────────────────────────────────────────

  const calendarSequence: SequenceToml = {
    name: 'daily-check',
    schedule: {
      frequency: 'daily',
      timezone: 'America/Chicago',
      time: { hour: 9, minute: 0 },
    },
    steps: {
      'check-api': { path: '/webhooks/health/api' },
      'report': { path: '/webhooks/health/report', depends_on: ['check-api'] },
    },
  };

  const intervalSequence: SequenceToml = {
    name: 'hourly-poll',
    interval: { count: 1, unit: 'hours' },
    steps: {
      poll: { path: '/webhooks/poll' },
    },
  };

  describe('computeSequenceDiff', () => {
    it('returns empty diff for identical sequences', () => {
      const diff = computeSequenceDiff([calendarSequence], [calendarSequence]);
      expect(diff.added).toEqual([]);
      expect(diff.removed).toEqual([]);
      expect(diff.modified).toEqual([]);
    });

    it('detects added sequences', () => {
      const diff = computeSequenceDiff([calendarSequence, intervalSequence], [calendarSequence]);
      expect(diff.added).toHaveLength(1);
      expect(diff.added[0].name).toBe('hourly-poll');
      expect(diff.removed).toHaveLength(0);
      expect(diff.modified).toHaveLength(0);
    });

    it('detects removed sequences', () => {
      const diff = computeSequenceDiff([calendarSequence], [calendarSequence, intervalSequence]);
      expect(diff.removed).toHaveLength(1);
      expect(diff.removed[0].name).toBe('hourly-poll');
      expect(diff.added).toHaveLength(0);
    });

    it('detects modified schedule time', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        schedule: { ...calendarSequence.schedule!, time: { hour: 10, minute: 30 } },
      };
      const diff = computeSequenceDiff([modified], [calendarSequence]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].name).toBe('daily-check');
      expect(diff.modified[0].changes).toContainEqual(expect.stringContaining('time: 09:00 → 10:30'));
    });

    it('detects schedule type change (calendar → interval)', () => {
      const changed: SequenceToml = {
        name: 'daily-check',
        interval: { count: 1, unit: 'hours' },
        steps: calendarSequence.steps,
      };
      const diff = computeSequenceDiff([changed], [calendarSequence]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(expect.stringContaining('schedule type: calendar → interval'));
    });

    it('detects interval changes', () => {
      const modified: SequenceToml = {
        ...intervalSequence,
        interval: { count: 2, unit: 'hours' },
      };
      const diff = computeSequenceDiff([modified], [intervalSequence]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(expect.stringContaining('interval: 1 hours → 2 hours'));
    });

    it('detects added and removed steps', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        steps: {
          'check-api': calendarSequence.steps['check-api'],
          'notify': { path: '/webhooks/notify' },
        },
      };
      const diff = computeSequenceDiff([modified], [calendarSequence]);
      expect(diff.modified).toHaveLength(1);
      const changes = diff.modified[0].changes;
      expect(changes).toContainEqual(expect.stringContaining('step "notify": added'));
      expect(changes).toContainEqual(expect.stringContaining('step "report": removed'));
    });

    it('detects step path change', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        steps: {
          ...calendarSequence.steps,
          'check-api': { path: '/webhooks/health/v2/api' },
        },
      };
      const diff = computeSequenceDiff([modified], [calendarSequence]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(
        expect.stringContaining('step "check-api" path: /webhooks/health/api → /webhooks/health/v2/api')
      );
    });

    it('detects start_at and end_at changes', () => {
      const withDates: SequenceToml = {
        ...calendarSequence,
        start_at: '2026-03-01T00:00:00Z',
        end_at: '2026-12-31T23:59:59Z',
      };
      const diff = computeSequenceDiff([withDates], [calendarSequence]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(expect.stringContaining('start_at'));
      expect(diff.modified[0].changes).toContainEqual(expect.stringContaining('end_at'));
    });

    it('is insensitive to JSON key order in step data (deepEqual)', () => {
      const seqA: SequenceToml = {
        name: 'test',
        interval: { count: 1, unit: 'hours' },
        steps: { s1: { path: '/hook', data: { service: 'api', env: 'prod' } } },
      };
      const seqB: SequenceToml = {
        name: 'test',
        interval: { count: 1, unit: 'hours' },
        steps: { s1: { path: '/hook', data: { env: 'prod', service: 'api' } } },
      };
      const diff = computeSequenceDiff([seqA], [seqB]);
      expect(diff.modified).toHaveLength(0);
    });

    it('detects data value changes despite same keys', () => {
      const seqA: SequenceToml = {
        name: 'test',
        interval: { count: 1, unit: 'hours' },
        steps: { s1: { path: '/hook', data: { service: 'api' } } },
      };
      const seqB: SequenceToml = {
        name: 'test',
        interval: { count: 1, unit: 'hours' },
        steps: { s1: { path: '/hook', data: { service: 'worker' } } },
      };
      const diff = computeSequenceDiff([seqA], [seqB]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(expect.stringContaining('step "s1" data'));
    });

    it('detects retry_override added to step', () => {
      const withRetry: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([withRetry], [intervalSequence]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(
        expect.stringContaining('step "poll" retry_override')
      );
    });

    it('detects retry_override removed from step', () => {
      const withRetry: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([intervalSequence], [withRetry]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(
        expect.stringContaining('step "poll" retry_override: fixed, 3 retries, 10s delay → (project defaults)')
      );
    });

    it('detects retry_override strategy change', () => {
      const fixed: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const exponential: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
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
      };
      const diff = computeSequenceDiff([exponential], [fixed]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(
        expect.stringContaining('step "poll" retry_override: fixed, 3 retries, 10s delay → exponential, 3 retries, 10s delay, 2x backoff, 300s max, jitter')
      );
    });

    it('no diff when retry_override is identical', () => {
      const withRetry: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([withRetry], [{ ...withRetry }]);
      expect(diff.modified).toHaveLength(0);
    });

    it('no diff when exponential backoff_factor defaults to 2.0', () => {
      const localWithoutBackoff: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'exponential',
              max_delay_seconds: 300,
              jitter: false,
            },
          },
        },
      };
      const remoteWithBackoff: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'exponential',
              backoff_factor: 2.0,
              max_delay_seconds: 300,
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([localWithoutBackoff], [remoteWithBackoff]);
      expect(diff.modified).toHaveLength(0);
    });

    it('no diff when jitter defaults to false', () => {
      const localNoJitter: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
            } as SequenceStepToml['retry_override'] & object,
          },
        },
      };
      const remoteWithJitter: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([localNoJitter], [remoteWithJitter]);
      expect(diff.modified).toHaveLength(0);
    });

    it('no diff when fixed strategy strips backoff fields', () => {
      const localWithExtra: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              backoff_factor: 2.0,
              max_delay_seconds: 300,
              jitter: false,
            },
          },
        },
      };
      const remoteClean: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([localWithExtra], [remoteClean]);
      expect(diff.modified).toHaveLength(0);
    });

    it('still detects actual retry_override changes after normalization', () => {
      const local: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 5,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const remote: SequenceToml = {
        ...intervalSequence,
        steps: {
          poll: {
            path: '/webhooks/poll',
            retry_override: {
              min_retries: 3,
              delay_seconds: 10,
              strategy: 'fixed',
              jitter: false,
            },
          },
        },
      };
      const diff = computeSequenceDiff([local], [remote]);
      expect(diff.modified).toHaveLength(1);
      expect(diff.modified[0].changes).toContainEqual(
        expect.stringContaining('step "poll" retry_override')
      );
    });

    it('handles empty local and remote sequences', () => {
      const diff = computeSequenceDiff([], []);
      expect(diff.added).toEqual([]);
      expect(diff.removed).toEqual([]);
      expect(diff.modified).toEqual([]);
    });

    it('handles delete-all (local empty, remote has sequences)', () => {
      const diff = computeSequenceDiff([], [calendarSequence, intervalSequence]);
      expect(diff.removed).toHaveLength(2);
      expect(diff.added).toHaveLength(0);
    });
  });

  describe('hasSequenceDiff', () => {
    it('returns false when sequences are identical', () => {
      expect(hasSequenceDiff([calendarSequence], [calendarSequence])).toBe(false);
    });

    it('returns true when sequences differ', () => {
      expect(hasSequenceDiff([calendarSequence], [])).toBe(true);
    });

    it('returns false for both empty', () => {
      expect(hasSequenceDiff([], [])).toBe(false);
    });
  });

  describe('hasDiff with sequences', () => {
    it('returns true when only sequences differ', () => {
      const local: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [] };
      expect(hasDiff(local, remote)).toBe(true);
    });

    it('returns false when both config and sequences are identical', () => {
      const configWithSeq: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      expect(hasDiff(configWithSeq, { ...configWithSeq })).toBe(false);
    });

    it('returns true when sequences undefined vs empty', () => {
      const local: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const remote: ProjectConfig = { ...baseConfig }; // sequences undefined
      expect(hasDiff(local, remote)).toBe(true);
    });
  });

  describe('formatDiff with sequences', () => {
    it('shows added sequence with full details', () => {
      const local: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [] };
      const output = formatDiff(local, remote);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('[[sequences]]');
      expect(plain).toContain('+ sequence "daily-check"');
      expect(plain).toContain('schedule: daily, America/Chicago');
      expect(plain).toContain('time: 09:00');
    });

    it('shows removed sequence with full details', () => {
      const local: ProjectConfig = { ...baseConfig, sequences: [] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [intervalSequence] };
      const output = formatDiff(local, remote);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('- sequence "hourly-poll"');
      expect(plain).toContain('interval: every 1 hours');
    });

    it('shows modified sequence with specific changes', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        schedule: { ...calendarSequence.schedule!, time: { hour: 10, minute: 30 } },
      };
      const local: ProjectConfig = { ...baseConfig, sequences: [modified] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const output = formatDiff(local, remote);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('~ sequence "daily-check"');
      expect(plain).toContain('time: 09:00 → 10:30');
    });

    it('returns empty string when no diff including sequences', () => {
      const configWithSeq: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      expect(formatDiff(configWithSeq, { ...configWithSeq })).toBe('');
    });

    it('shows next runs for modified sequences when remoteSequences provided', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        schedule: { ...calendarSequence.schedule!, time: { hour: 10, minute: 30 } },
      };
      const local: ProjectConfig = { ...baseConfig, sequences: [modified] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const remoteSequences = [
        { name: 'daily-check', nextRuns: ['2026-03-01T15:00:00Z', '2026-03-02T15:00:00Z'] },
      ];
      const output = formatDiff(local, remote, remoteSequences);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('~ sequence "daily-check"');
      expect(plain).toContain('Next runs:');
    });

    it('does not show next runs when remoteSequences is not provided', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        schedule: { ...calendarSequence.schedule!, time: { hour: 10, minute: 30 } },
      };
      const local: ProjectConfig = { ...baseConfig, sequences: [modified] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const output = formatDiff(local, remote);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('~ sequence "daily-check"');
      expect(plain).not.toContain('Next runs:');
    });

    it('does not show next runs for sequences with no nextRuns data', () => {
      const modified: SequenceToml = {
        ...calendarSequence,
        schedule: { ...calendarSequence.schedule!, time: { hour: 10, minute: 30 } },
      };
      const local: ProjectConfig = { ...baseConfig, sequences: [modified] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const remoteSequences = [
        { name: 'daily-check', nextRuns: [] },
      ];
      const output = formatDiff(local, remote, remoteSequences);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('~ sequence "daily-check"');
      expect(plain).not.toContain('Next runs:');
    });

    it('does not show next runs for added or removed sequences', () => {
      const local: ProjectConfig = { ...baseConfig, sequences: [calendarSequence] };
      const remote: ProjectConfig = { ...baseConfig, sequences: [] };
      const remoteSequences = [
        { name: 'daily-check', nextRuns: ['2026-03-01T15:00:00Z'] },
      ];
      const output = formatDiff(local, remote, remoteSequences);
      const plain = output.replace(/\x1b\[[0-9;]*m/g, '');

      expect(plain).toContain('+ sequence "daily-check"');
      expect(plain).not.toContain('Next runs:');
    });
  });
});
