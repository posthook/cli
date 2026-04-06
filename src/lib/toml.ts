import { parse } from 'smol-toml';
import fs from 'fs';
import type { CLIConfigResponse, CLIConfigUpdateRequest, CLISequenceConfig, CLISequenceStep } from '../types.js';

export interface SequenceStepToml {
  path: string;
  depends_on?: string[];
  data?: unknown;
  retry_override?: {
    min_retries: number;
    delay_seconds: number;
    strategy: string;
    backoff_factor?: number;
    max_delay_seconds?: number;
    jitter: boolean;
  };
}

export interface SequenceToml {
  name: string;
  interval?: { count: number; unit: string };
  schedule?: {
    frequency: string;
    timezone: string;
    time: { hour?: number; minute?: number };
    on_days?: string[];
    on_dates?: number[];
    every_n?: number;
  };
  steps: Record<string, SequenceStepToml>;
  start_at?: string;
  end_at?: string;
}

export interface ProjectConfig {
  project: string;  // UUID
  name?: string;
  domain?: string;
  websocket_enabled?: boolean;
  retry?: {
    attempts?: number;
    strategy?: string;
    delay_seconds?: number;
    backoff_factor?: number;
    max_delay_seconds?: number;
    jitter?: boolean;
  };
  notifications?: {
    channels?: string[];
    group_wait_seconds?: number;
    follow_up_interval_seconds?: number;
    excess_failure_threshold?: number;
    baseline_window_minutes?: number;
    recent_window_minutes?: number;
    min_deliveries?: number;
    notify_on_recovery?: boolean;
  };
  retention?: {
    days?: number;
  };
  sequences?: SequenceToml[];
}

const KNOWN_TOP_LEVEL_KEYS = new Set([
  'project', 'name', 'domain', 'websocket_enabled',
  'retry', 'notifications', 'retention', 'sequences',
]);

/** Load and parse a posthook.toml file */
export function loadToml(filePath: string): ProjectConfig {
  const content = fs.readFileSync(filePath, 'utf-8');
  const parsed = parse(content) as Record<string, unknown>;

  // Validate required fields
  if (!parsed.project || typeof parsed.project !== 'string') {
    throw new Error('posthook.toml must contain a "project" field with a UUID string');
  }

  // Check for unknown top-level keys
  for (const key of Object.keys(parsed)) {
    if (!KNOWN_TOP_LEVEL_KEYS.has(key)) {
      throw new Error(`Unknown key "${key}" in posthook.toml. Valid keys: ${[...KNOWN_TOP_LEVEL_KEYS].join(', ')}`);
    }
  }

  const config = parsed as unknown as ProjectConfig;

  // Validate sequences if present
  if (config.sequences) {
    validateSequences(config.sequences);
  }

  return config;
}

/**
 * Load a posthook.toml leniently — does not require a "project" field.
 * Used by `init` to read existing files that may only contain sequences
 * (e.g., shipped in a template before the user has run `init`).
 * Returns null if the file can't be parsed at all.
 */
export function loadTomlLenient(filePath: string): Partial<ProjectConfig> | null {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const parsed = parse(content) as Record<string, unknown>;
    const config = parsed as unknown as Partial<ProjectConfig>;

    if (config.sequences) {
      validateSequences(config.sequences as SequenceToml[]);
    }

    return config;
  } catch {
    return null;
  }
}

/** Validate sequences in the TOML config */
export function validateSequences(sequences: SequenceToml[]): void {
  const names = new Set<string>();

  for (let i = 0; i < sequences.length; i++) {
    const seq = sequences[i];
    const prefix = `sequences[${i}]`;

    // Name required and unique
    if (!seq.name || typeof seq.name !== 'string' || seq.name.trim() === '') {
      throw new Error(`${prefix}: "name" is required and must be a non-empty string`);
    }
    if (names.has(seq.name)) {
      throw new Error(`${prefix}: duplicate sequence name "${seq.name}"`);
    }
    names.add(seq.name);

    // Exactly one of interval or schedule
    const hasInterval = seq.interval !== undefined;
    const hasSchedule = seq.schedule !== undefined;
    if (!hasInterval && !hasSchedule) {
      throw new Error(`${prefix} "${seq.name}": must have either [sequences.interval] or [sequences.schedule]`);
    }
    if (hasInterval && hasSchedule) {
      throw new Error(`${prefix} "${seq.name}": cannot have both [sequences.interval] and [sequences.schedule]`);
    }

    // Validate interval
    if (hasInterval) {
      if (!seq.interval!.unit || !seq.interval!.count) {
        throw new Error(`${prefix} "${seq.name}": interval requires "count" and "unit"`);
      }
      const validUnits = ['minutes', 'hours', 'days', 'months'];
      if (!validUnits.includes(seq.interval!.unit)) {
        throw new Error(`${prefix} "${seq.name}": interval unit must be one of: ${validUnits.join(', ')}`);
      }
    }

    // Validate schedule
    if (hasSchedule) {
      const sched = seq.schedule!;
      const validFreqs = ['hourly', 'daily', 'weekly', 'monthly'];
      if (!sched.frequency || !validFreqs.includes(sched.frequency)) {
        throw new Error(`${prefix} "${seq.name}": schedule frequency must be one of: ${validFreqs.join(', ')}`);
      }
      if (!sched.timezone) {
        throw new Error(`${prefix} "${seq.name}": schedule requires "timezone"`);
      }
      if (!sched.time) {
        throw new Error(`${prefix} "${seq.name}": schedule requires "time"`);
      }
    }

    // Steps required, 1-5
    if (!seq.steps || typeof seq.steps !== 'object') {
      throw new Error(`${prefix} "${seq.name}": "steps" is required`);
    }
    const stepNames = Object.keys(seq.steps);
    if (stepNames.length === 0) {
      throw new Error(`${prefix} "${seq.name}": must have at least 1 step`);
    }
    if (stepNames.length > 5) {
      throw new Error(`${prefix} "${seq.name}": cannot have more than 5 steps`);
    }

    // Validate each step
    for (const stepName of stepNames) {
      const step = seq.steps[stepName];
      if (!step.path || typeof step.path !== 'string') {
        throw new Error(`${prefix} "${seq.name}": step "${stepName}" requires a "path"`);
      }
      // Validate depends_on references
      if (step.depends_on) {
        for (const dep of step.depends_on) {
          if (dep === stepName) {
            throw new Error(`${prefix} "${seq.name}": step "${stepName}" cannot depend on itself`);
          }
          if (!stepNames.includes(dep)) {
            throw new Error(`${prefix} "${seq.name}": step "${stepName}" depends on unknown step "${dep}"`);
          }
        }
      }
      // Validate retry_override if present
      if (step.retry_override) {
        const ro = step.retry_override;
        const validStrategies = ['fixed', 'exponential'];
        if (!ro.strategy || !validStrategies.includes(ro.strategy)) {
          throw new Error(`${prefix} "${seq.name}": step "${stepName}" retry_override.strategy must be "fixed" or "exponential"`);
        }
        if (ro.min_retries === undefined || ro.min_retries < 1 || ro.min_retries > 15) {
          throw new Error(`${prefix} "${seq.name}": step "${stepName}" retry_override.min_retries must be between 1 and 15`);
        }
        if (ro.delay_seconds === undefined || ro.delay_seconds < 5 || ro.delay_seconds > 60) {
          throw new Error(`${prefix} "${seq.name}": step "${stepName}" retry_override.delay_seconds must be between 5 and 60`);
        }
        if (ro.strategy === 'exponential') {
          if (ro.max_delay_seconds === undefined) {
            throw new Error(`${prefix} "${seq.name}": step "${stepName}" retry_override.max_delay_seconds is required for exponential strategy`);
          }
          if (ro.max_delay_seconds < 60 || ro.max_delay_seconds > 3600) {
            throw new Error(`${prefix} "${seq.name}": step "${stepName}" retry_override.max_delay_seconds must be between 60 and 3600`);
          }
          if (ro.backoff_factor !== undefined && (ro.backoff_factor < 1.1 || ro.backoff_factor > 4.0)) {
            throw new Error(`${prefix} "${seq.name}": step "${stepName}" retry_override.backoff_factor must be between 1.1 and 4.0`);
          }
        }
      }
    }
  }
}

/** Build a fresh TOML string with above-line comments documenting each field. */
export function buildCommentedToml(config: ProjectConfig): string {
  const lines: string[] = [];
  const q = (v: string) => `"${v}"`;

  const field = (comment: string, kv: string) => {
    lines.push('');
    lines.push(`# ${comment}`);
    lines.push(kv);
  };

  // Top-level
  lines.push('# Set by `posthook init` — do not edit');
  lines.push(`project = ${q(config.project)}`);
  lines.push('');
  if (config.name !== undefined) lines.push(`name = ${q(config.name)}`);
  field('Requires domain verification', `domain = ${q(config.domain ?? '')}`);
  if (config.websocket_enabled !== undefined) {
    lines.push(`websocket_enabled = ${config.websocket_enabled}`);
  }

  // [retry]
  if (config.retry && Object.keys(config.retry).length > 0) {
    lines.push('');
    lines.push('[retry]');
    const r = config.retry;
    if (r.attempts !== undefined) field('Number of retry attempts', `attempts = ${r.attempts}`);
    if (r.strategy !== undefined) field('"fixed" or "exponential"', `strategy = ${q(r.strategy)}`);
    if (r.delay_seconds !== undefined) field('Seconds between retries', `delay_seconds = ${r.delay_seconds}`);
    if (r.backoff_factor !== undefined) field('Exponential only', `backoff_factor = ${formatFloat(r.backoff_factor)}`);
    if (r.max_delay_seconds !== undefined) field('Exponential only', `max_delay_seconds = ${r.max_delay_seconds}`);
    if (r.jitter !== undefined) field('Randomize retry delay', `jitter = ${r.jitter}`);
  }

  // [notifications]
  if (config.notifications && Object.keys(config.notifications).length > 0) {
    lines.push('');
    lines.push('[notifications]');
    const n = config.notifications;
    if (n.channels !== undefined) field('Account-level channel names', `channels = ${JSON.stringify(n.channels)}`);
    if (n.group_wait_seconds !== undefined) lines.push(`group_wait_seconds = ${n.group_wait_seconds}`);
    if (n.follow_up_interval_seconds !== undefined) lines.push(`follow_up_interval_seconds = ${n.follow_up_interval_seconds}`);
    if (n.excess_failure_threshold !== undefined) field('0 = alert on any excess failures', `excess_failure_threshold = ${n.excess_failure_threshold}`);
    if (n.baseline_window_minutes !== undefined) lines.push(`baseline_window_minutes = ${n.baseline_window_minutes}`);
    if (n.recent_window_minutes !== undefined) lines.push(`recent_window_minutes = ${n.recent_window_minutes}`);
    if (n.min_deliveries !== undefined) field('Min deliveries before anomaly detection activates', `min_deliveries = ${n.min_deliveries}`);
    if (n.notify_on_recovery !== undefined) lines.push(`notify_on_recovery = ${n.notify_on_recovery}`);
  }

  // [retention]
  if (config.retention && Object.keys(config.retention).length > 0) {
    lines.push('');
    lines.push('[retention]');
    if (config.retention.days !== undefined) field('Hook retention in days', `days = ${config.retention.days}`);
  }

  // [[sequences]]
  if (config.sequences && config.sequences.length > 0) {
    for (const seq of config.sequences) {
      lines.push('');
      lines.push('[[sequences]]');
      lines.push(`name = ${q(seq.name)}`);

      // start_at/end_at must be before sub-tables ([sequences.interval], [sequences.schedule], [sequences.steps.*])
      if (seq.start_at) {
        lines.push(`start_at = ${q(seq.start_at)}`);
      }
      if (seq.end_at) {
        lines.push(`end_at = ${q(seq.end_at)}`);
      }

      // Schedule or interval
      if (seq.schedule) {
        lines.push('');
        lines.push('# daily, weekly, monthly, yearly');
        lines.push('[sequences.schedule]');
        lines.push(`frequency = ${q(seq.schedule.frequency)}`);
        lines.push(`timezone = ${q(seq.schedule.timezone)}`);
        // Render time as inline table
        const timeParts: string[] = [];
        if (seq.schedule.time.hour !== undefined) timeParts.push(`hour = ${seq.schedule.time.hour}`);
        if (seq.schedule.time.minute !== undefined) timeParts.push(`minute = ${seq.schedule.time.minute}`);
        lines.push(`time = { ${timeParts.join(', ')} }`);
        if (seq.schedule.on_days && seq.schedule.on_days.length > 0) {
          lines.push(`on_days = ${JSON.stringify(seq.schedule.on_days)}`);
        }
        if (seq.schedule.on_dates && seq.schedule.on_dates.length > 0) {
          lines.push(`on_dates = ${JSON.stringify(seq.schedule.on_dates)}`);
        }
        if (seq.schedule.every_n && seq.schedule.every_n > 1) {
          lines.push(`every_n = ${seq.schedule.every_n}`);
        }
      } else if (seq.interval) {
        lines.push('');
        lines.push('# minutes, hours, days, months');
        lines.push('[sequences.interval]');
        lines.push(`count = ${seq.interval.count}`);
        lines.push(`unit = ${q(seq.interval.unit)}`);
      }

      // Steps
      for (const [stepName, step] of Object.entries(seq.steps)) {
        lines.push('');
        lines.push(`[sequences.steps.${stepName}]`);
        lines.push(`path = ${q(step.path)}`);
        if (step.depends_on && step.depends_on.length > 0) {
          lines.push(`# step names from this sequence`);
          lines.push(`depends_on = ${JSON.stringify(step.depends_on)}`);
        }
        if (step.data !== undefined && step.data !== null) {
          // Render data as inline table
          lines.push(`data = ${formatInlineData(step.data)}`);
        }
        if (step.retry_override) {
          const ro = step.retry_override;
          lines.push('');
          lines.push(`[sequences.steps.${stepName}.retry_override]`);
          lines.push(`min_retries = ${ro.min_retries}`);
          lines.push(`delay_seconds = ${ro.delay_seconds}`);
          lines.push(`strategy = ${q(ro.strategy)}`);
          if (ro.backoff_factor !== undefined) {
            lines.push(`backoff_factor = ${formatFloat(ro.backoff_factor)}`);
          }
          if (ro.max_delay_seconds !== undefined) {
            lines.push(`max_delay_seconds = ${ro.max_delay_seconds}`);
          }
          lines.push(`jitter = ${ro.jitter}`);
        }
      }
    }
  } else {
    // No sequences — include commented-out example
    lines.push('');
    lines.push('# [[sequences]]');
    lines.push('# name = "daily-health-check"');
    lines.push('# # When the sequence starts running (ISO 8601). Defaults to now on create.');
    lines.push('# start_at = "2026-01-01T00:00:00Z"');
    lines.push('#');
    lines.push('# [sequences.schedule]');
    lines.push('# frequency = "daily"        # daily, weekly, monthly');
    lines.push('# timezone = "America/Chicago"');
    lines.push('# time = { hour = 6, minute = 0 }');
    lines.push('# # on_days = ["monday", "wednesday", "friday"]  # weekly only');
    lines.push('# # on_dates = [1, 15]                            # monthly only');
    lines.push('# # every_n = 2                                    # e.g. every 2 weeks');
    lines.push('#');
    lines.push('# [sequences.steps.check-api]');
    lines.push('# path = "/webhooks/health/api"');
    lines.push('# data = { service = "api" }');
    lines.push('#');
    lines.push('# [sequences.steps.report]');
    lines.push('# path = "/webhooks/health/report"');
    lines.push('# depends_on = ["check-api"]');
  }

  lines.push('');
  return lines.join('\n');
}

/** Format a data value as TOML inline table/value */
function formatInlineData(data: unknown): string {
  if (data === null || data === undefined) return '{}';
  if (typeof data === 'object' && !Array.isArray(data)) {
    const entries = Object.entries(data as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    const parts = entries.map(([k, v]) => `${k} = ${formatTomlValue(v)}`);
    return `{ ${parts.join(', ')} }`;
  }
  return JSON.stringify(data);
}

/** Format a single value for TOML */
function formatTomlValue(v: unknown): string {
  if (typeof v === 'string') return `"${v}"`;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === 'object' && v !== null) return formatInlineData(v);
  return String(v);
}

/** Ensure floats like 2.0 are rendered with a decimal point. */
function formatFloat(n: number): string {
  const s = String(n);
  return s.includes('.') ? s : s + '.0';
}

/** Serialize a ProjectConfig and write to a TOML file.
 *  Always generates fresh commented TOML so that keys removed from the
 *  config (e.g. exponential-only fields after switching to fixed strategy)
 *  don't persist as stale entries.
 */
export function saveToml(filePath: string, config: ProjectConfig): void {
  fs.writeFileSync(filePath, buildCommentedToml(config), 'utf-8');
}

/**
 * Convert an API response to a ProjectConfig for TOML output.
 * The server controls which fields are present (e.g. exponential-only
 * retry fields are omitted when strategy is "fixed"), so the CLI
 * just maps field names without any filtering logic.
 */
export function apiResponseToToml(resp: CLIConfigResponse): ProjectConfig {
  const config: ProjectConfig = {
    project: resp.id,
    name: resp.name,
    domain: resp.domain || '',
    websocket_enabled: resp.websocketEnabled,
  };

  // Retry — server omits exponential-only fields for fixed strategy
  const retry: ProjectConfig['retry'] = {
    attempts: resp.minRetries,
    strategy: resp.retryStrategy || 'fixed',
    delay_seconds: resp.retryDelaySecs,
  };
  if (resp.retryBackoffFactor !== undefined) retry.backoff_factor = resp.retryBackoffFactor;
  if (resp.retryMaxDelaySecs !== undefined) retry.max_delay_seconds = resp.retryMaxDelaySecs;
  if (resp.retryJitter !== undefined) retry.jitter = resp.retryJitter;
  config.retry = retry;

  // Notifications
  if (resp.notifications) {
    const notif: ProjectConfig['notifications'] = {
      group_wait_seconds: resp.notifications.groupWaitSecs,
      follow_up_interval_seconds: resp.notifications.followUpIntervalSecs,
      excess_failure_threshold: resp.notifications.excessFailureThreshold,
      baseline_window_minutes: resp.notifications.baselineWindowMins,
      recent_window_minutes: resp.notifications.recentWindowMins,
      min_deliveries: resp.notifications.minDeliveries,
      notify_on_recovery: resp.notifications.notifyOnRecovery,
    };
    const channels = resp.notifications.channels || [];
    if (channels.length > 0) {
      notif.channels = channels;
    }
    config.notifications = notif;
  }

  // Retention
  if (resp.retention) {
    config.retention = { days: resp.retention.days };
  }

  // Sequences — convert API camelCase to TOML snake_case
  config.sequences = (resp.sequences || []).map(apiSequenceToToml);

  return config;
}

/** Convert a single API sequence to TOML format (camelCase → snake_case) */
function apiSequenceToToml(seq: CLISequenceConfig): SequenceToml {
  const toml: SequenceToml = {
    name: seq.name,
    steps: {},
  };

  if (seq.interval) {
    toml.interval = { count: seq.interval.count, unit: seq.interval.unit };
  } else if (seq.schedule) {
    toml.schedule = {
      frequency: seq.schedule.frequency,
      timezone: seq.schedule.timezone,
      time: seq.schedule.time,
    };
    if (seq.schedule.onDays && seq.schedule.onDays.length > 0) {
      toml.schedule.on_days = seq.schedule.onDays;
    }
    if (seq.schedule.onDates && seq.schedule.onDates.length > 0) {
      toml.schedule.on_dates = seq.schedule.onDates;
    }
    if (seq.schedule.everyN && seq.schedule.everyN > 1) {
      toml.schedule.every_n = seq.schedule.everyN;
    }
  }

  // start_at is always present from the API
  toml.start_at = seq.startAt;
  if (seq.endAt) {
    toml.end_at = seq.endAt;
  }

  // Convert steps: dependsOn → depends_on, retryOverride → retry_override
  for (const [name, step] of Object.entries(seq.steps)) {
    const tomlStep: SequenceStepToml = { path: step.path };
    if (step.dependsOn && step.dependsOn.length > 0) {
      tomlStep.depends_on = step.dependsOn;
    }
    if (step.data !== undefined && step.data !== null) {
      tomlStep.data = step.data;
    }
    if (step.retryOverride) {
      const ro = step.retryOverride;
      tomlStep.retry_override = {
        min_retries: ro.minRetries,
        delay_seconds: ro.delaySecs,
        strategy: ro.strategy,
        jitter: ro.jitter,
      };
      if (ro.backoffFactor !== undefined) {
        tomlStep.retry_override.backoff_factor = ro.backoffFactor;
      }
      if (ro.maxDelaySecs !== undefined) {
        tomlStep.retry_override.max_delay_seconds = ro.maxDelaySecs;
      }
    }
    toml.steps[name] = tomlStep;
  }

  return toml;
}

/** Convert a ProjectConfig to an API update request (snake_case → camelCase) */
export function tomlToApiRequest(config: ProjectConfig): CLIConfigUpdateRequest {
  const req: CLIConfigUpdateRequest = {};

  if (config.name !== undefined) req.name = config.name;
  if (config.domain !== undefined) req.domain = config.domain;
  if (config.websocket_enabled !== undefined) req.websocketEnabled = config.websocket_enabled;

  if (config.retry) {
    if (config.retry.attempts !== undefined) req.minRetries = config.retry.attempts;
    if (config.retry.strategy !== undefined) req.retryStrategy = config.retry.strategy;
    if (config.retry.delay_seconds !== undefined) req.retryDelaySecs = config.retry.delay_seconds;
    if (config.retry.backoff_factor !== undefined) req.retryBackoffFactor = config.retry.backoff_factor;
    if (config.retry.max_delay_seconds !== undefined) req.retryMaxDelaySecs = config.retry.max_delay_seconds;
    if (config.retry.jitter !== undefined) req.retryJitter = config.retry.jitter;
  }

  if (config.notifications) {
    req.notifications = {};
    if (config.notifications.channels !== undefined) req.notifications.channels = config.notifications.channels;
    if (config.notifications.group_wait_seconds !== undefined) req.notifications.groupWaitSecs = config.notifications.group_wait_seconds;
    if (config.notifications.follow_up_interval_seconds !== undefined) req.notifications.followUpIntervalSecs = config.notifications.follow_up_interval_seconds;
    if (config.notifications.excess_failure_threshold !== undefined) req.notifications.excessFailureThreshold = config.notifications.excess_failure_threshold;
    if (config.notifications.notify_on_recovery !== undefined) req.notifications.notifyOnRecovery = config.notifications.notify_on_recovery;
  }

  if (config.retention) {
    if (config.retention.days !== undefined) req.retention = { days: config.retention.days };
  }

  // Sequences: always send the full list. No sequences in TOML = [] = delete all.
  req.sequences = (config.sequences || []).map(tomlSequenceToApi);

  return req;
}

/** Convert a single TOML sequence to API format (snake_case → camelCase) */
function tomlSequenceToApi(seq: SequenceToml): CLISequenceConfig {
  const apiSeq: CLISequenceConfig = {
    name: seq.name,
    steps: {},
  };

  if (seq.interval) {
    apiSeq.interval = { count: seq.interval.count, unit: seq.interval.unit };
  } else if (seq.schedule) {
    apiSeq.schedule = {
      frequency: seq.schedule.frequency,
      timezone: seq.schedule.timezone,
      time: seq.schedule.time,
    };
    if (seq.schedule.on_days && seq.schedule.on_days.length > 0) {
      apiSeq.schedule.onDays = seq.schedule.on_days;
    }
    if (seq.schedule.on_dates && seq.schedule.on_dates.length > 0) {
      apiSeq.schedule.onDates = seq.schedule.on_dates;
    }
    if (seq.schedule.every_n && seq.schedule.every_n > 1) {
      apiSeq.schedule.everyN = seq.schedule.every_n;
    }
  }

  if (seq.start_at) {
    apiSeq.startAt = seq.start_at;
  }
  if (seq.end_at) {
    apiSeq.endAt = seq.end_at;
  }

  // Convert steps: depends_on → dependsOn, retry_override → retryOverride
  for (const [name, step] of Object.entries(seq.steps)) {
    const apiStep: CLISequenceStep = { path: step.path };
    if (step.depends_on && step.depends_on.length > 0) {
      apiStep.dependsOn = step.depends_on;
    }
    if (step.data !== undefined && step.data !== null) {
      apiStep.data = step.data;
    }
    if (step.retry_override) {
      const ro = step.retry_override;
      apiStep.retryOverride = {
        minRetries: ro.min_retries,
        delaySecs: ro.delay_seconds,
        strategy: ro.strategy,
        jitter: ro.jitter ?? false,
      };
      if (ro.backoff_factor !== undefined) {
        apiStep.retryOverride.backoffFactor = ro.backoff_factor;
      }
      if (ro.max_delay_seconds !== undefined) {
        apiStep.retryOverride.maxDelaySecs = ro.max_delay_seconds;
      }
    }
    apiSeq.steps[name] = apiStep;
  }

  return apiSeq;
}
