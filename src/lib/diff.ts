import chalk from 'chalk';
import type { ProjectConfig, SequenceToml } from './toml.js';

interface DiffEntry {
  key: string;
  oldValue: unknown;
  newValue: unknown;
}

interface SectionDiff {
  section: string;  // e.g., '' (root), 'retry', 'notifications', 'retention'
  entries: DiffEntry[];
}

export interface SequenceDiff {
  added: SequenceToml[];
  removed: SequenceToml[];
  modified: SequenceModification[];
}

export interface SequenceModification {
  name: string;
  changes: string[];
}

/** Compare two ProjectConfig objects and return structured diff sections */
export function computeDiff(local: ProjectConfig, remote: ProjectConfig): SectionDiff[] {
  const sections: SectionDiff[] = [];

  // Root-level fields
  const rootEntries: DiffEntry[] = [];
  compareField(rootEntries, 'name', local.name, remote.name);
  compareField(rootEntries, 'domain', local.domain, remote.domain);
  compareField(rootEntries, 'websocket_enabled', local.websocket_enabled, remote.websocket_enabled);
  if (rootEntries.length > 0) {
    sections.push({ section: '', entries: rootEntries });
  }

  // Retry section
  const retryEntries: DiffEntry[] = [];
  const lr = local.retry || {};
  const rr = remote.retry || {};
  compareField(retryEntries, 'attempts', lr.attempts, rr.attempts);
  compareField(retryEntries, 'strategy', lr.strategy, rr.strategy);
  compareField(retryEntries, 'delay_seconds', lr.delay_seconds, rr.delay_seconds);
  compareField(retryEntries, 'backoff_factor', lr.backoff_factor, rr.backoff_factor);
  compareField(retryEntries, 'max_delay_seconds', lr.max_delay_seconds, rr.max_delay_seconds);
  compareField(retryEntries, 'jitter', lr.jitter, rr.jitter);
  if (retryEntries.length > 0) {
    sections.push({ section: 'retry', entries: retryEntries });
  }

  // Notifications section
  const notifEntries: DiffEntry[] = [];
  const ln = local.notifications || {};
  const rn = remote.notifications || {};
  compareArrayField(notifEntries, 'channels', ln.channels, rn.channels);
  compareField(notifEntries, 'group_wait_seconds', ln.group_wait_seconds, rn.group_wait_seconds);
  compareField(notifEntries, 'follow_up_interval_seconds', ln.follow_up_interval_seconds, rn.follow_up_interval_seconds);
  compareField(notifEntries, 'excess_failure_threshold', ln.excess_failure_threshold, rn.excess_failure_threshold);
  compareField(notifEntries, 'baseline_window_minutes', ln.baseline_window_minutes, rn.baseline_window_minutes);
  compareField(notifEntries, 'recent_window_minutes', ln.recent_window_minutes, rn.recent_window_minutes);
  compareField(notifEntries, 'min_deliveries', ln.min_deliveries, rn.min_deliveries);
  compareField(notifEntries, 'notify_on_recovery', ln.notify_on_recovery, rn.notify_on_recovery);
  if (notifEntries.length > 0) {
    sections.push({ section: 'notifications', entries: notifEntries });
  }

  // Retention section
  const retEntries: DiffEntry[] = [];
  const lret = local.retention || {};
  const rret = remote.retention || {};
  compareField(retEntries, 'days', lret.days, rret.days);
  if (retEntries.length > 0) {
    sections.push({ section: 'retention', entries: retEntries });
  }

  return sections;
}

/** Compute diff between local and remote sequences */
export function computeSequenceDiff(local: SequenceToml[], remote: SequenceToml[]): SequenceDiff {
  const remoteByName = new Map<string, SequenceToml>();
  for (const seq of remote) {
    remoteByName.set(seq.name, seq);
  }

  const localByName = new Map<string, SequenceToml>();
  for (const seq of local) {
    localByName.set(seq.name, seq);
  }

  const added: SequenceToml[] = [];
  const removed: SequenceToml[] = [];
  const modified: SequenceModification[] = [];

  // Find added and modified
  for (const seq of local) {
    const remoteSeq = remoteByName.get(seq.name);
    if (!remoteSeq) {
      added.push(seq);
    } else {
      const changes = compareSequences(seq, remoteSeq);
      if (changes.length > 0) {
        modified.push({ name: seq.name, changes });
      }
    }
  }

  // Find removed
  for (const seq of remote) {
    if (!localByName.has(seq.name)) {
      removed.push(seq);
    }
  }

  return { added, removed, modified };
}

/** Compare two sequences and return list of change descriptions */
function compareSequences(local: SequenceToml, remote: SequenceToml): string[] {
  const changes: string[] = [];

  // Compare schedule type
  const localType = local.interval ? 'interval' : 'calendar';
  const remoteType = remote.interval ? 'interval' : 'calendar';
  if (localType !== remoteType) {
    changes.push(`schedule type: ${remoteType} → ${localType}`);
    return changes; // If type changed, everything else is different
  }

  // Compare interval
  if (local.interval && remote.interval) {
    if (local.interval.count !== remote.interval.count || local.interval.unit !== remote.interval.unit) {
      changes.push(`interval: ${remote.interval.count} ${remote.interval.unit} → ${local.interval.count} ${local.interval.unit}`);
    }
  }

  // Compare schedule
  if (local.schedule && remote.schedule) {
    if (local.schedule.frequency !== remote.schedule.frequency) {
      changes.push(`frequency: ${remote.schedule.frequency} → ${local.schedule.frequency}`);
    }
    if (local.schedule.timezone !== remote.schedule.timezone) {
      changes.push(`timezone: ${remote.schedule.timezone} → ${local.schedule.timezone}`);
    }
    if (!deepEqual(local.schedule.time, remote.schedule.time)) {
      const rTime = remote.schedule.time || {};
      const lTime = local.schedule.time || {};
      changes.push(`time: ${formatTime(rTime)} → ${formatTime(lTime)}`);
    }
    if (!deepEqual(local.schedule.on_days || [], remote.schedule.on_days || [])) {
      changes.push(`on_days: [${(remote.schedule.on_days || []).join(', ')}] → [${(local.schedule.on_days || []).join(', ')}]`);
    }
    if (!deepEqual(local.schedule.on_dates || [], remote.schedule.on_dates || [])) {
      changes.push(`on_dates: [${(remote.schedule.on_dates || []).join(', ')}] → [${(local.schedule.on_dates || []).join(', ')}]`);
    }
    if ((local.schedule.every_n || 0) !== (remote.schedule.every_n || 0)) {
      changes.push(`every_n: ${remote.schedule.every_n || '(not set)'} → ${local.schedule.every_n || '(not set)'}`);
    }
  }

  // Compare start_at and end_at (omitted = keep server value, not a change)
  if (local.start_at && local.start_at !== (remote.start_at || '')) {
    changes.push(`start_at: ${remote.start_at || '(not set)'} → ${local.start_at}`);
  }
  if (local.end_at && local.end_at !== (remote.end_at || '')) {
    changes.push(`end_at: ${remote.end_at || '(not set)'} → ${local.end_at}`);
  }

  // Compare steps
  const localStepNames = Object.keys(local.steps).sort();
  const remoteStepNames = Object.keys(remote.steps).sort();
  const addedSteps = localStepNames.filter(n => !remoteStepNames.includes(n));
  const removedSteps = remoteStepNames.filter(n => !localStepNames.includes(n));
  if (addedSteps.length > 0) {
    for (const name of addedSteps) {
      changes.push(`step "${name}": added (${local.steps[name].path})`);
    }
  }
  if (removedSteps.length > 0) {
    for (const name of removedSteps) {
      changes.push(`step "${name}": removed`);
    }
  }
  // Compare shared steps
  for (const name of localStepNames.filter(n => remoteStepNames.includes(n))) {
    const ls = local.steps[name];
    const rs = remote.steps[name];
    if (ls.path !== rs.path) {
      changes.push(`step "${name}" path: ${rs.path} → ${ls.path}`);
    }
    if (!deepEqual(ls.depends_on || [], rs.depends_on || [])) {
      changes.push(`step "${name}" depends_on: [${(rs.depends_on || []).join(', ')}] → [${(ls.depends_on || []).join(', ')}]`);
    }
    if (!deepEqual(ls.data, rs.data)) {
      changes.push(`step "${name}" data: ${JSON.stringify(rs.data) ?? '(none)'} → ${JSON.stringify(ls.data) ?? '(none)'}`);
    }
  }

  return changes;
}

/** Check if there are any sequence differences */
export function hasSequenceDiff(local: SequenceToml[], remote: SequenceToml[]): boolean {
  const diff = computeSequenceDiff(local, remote);
  return diff.added.length > 0 || diff.removed.length > 0 || diff.modified.length > 0;
}

function compareField(entries: DiffEntry[], key: string, localVal: unknown, remoteVal: unknown): void {
  if (!valuesEqual(localVal, remoteVal)) {
    entries.push({ key, oldValue: remoteVal, newValue: localVal });
  }
}

function compareArrayField(entries: DiffEntry[], key: string, localArr: unknown[] | undefined, remoteArr: unknown[] | undefined): void {
  const l = localArr || [];
  const r = remoteArr || [];
  if (l.length !== r.length || !l.every((v, i) => v === r[i])) {
    entries.push({ key, oldValue: r, newValue: l });
  }
}

/** Deep equality check that ignores object key order */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj).sort();
    const bKeys = Object.keys(bObj).sort();
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k, i) => k === bKeys[i] && deepEqual(aObj[k], bObj[k]));
  }
  return false;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  return false;
}

function formatValue(val: unknown): string {
  if (val === undefined) return '(not set)';
  if (typeof val === 'string') return `"${val}"`;
  if (Array.isArray(val)) return `[${val.map(v => `"${v}"`).join(', ')}]`;
  return String(val);
}

/** Check if there are any differences (config + sequences) */
export function hasDiff(local: ProjectConfig, remote: ProjectConfig): boolean {
  if (computeDiff(local, remote).length > 0) return true;
  return hasSequenceDiff(local.sequences || [], remote.sequences || []);
}

/** Format diff for display. Direction: local changes relative to remote. */
export function formatDiff(local: ProjectConfig, remote: ProjectConfig): string {
  const sections = computeDiff(local, remote);
  const seqDiff = computeSequenceDiff(local.sequences || [], remote.sequences || []);
  if (sections.length === 0 && !seqDiff.added.length && !seqDiff.removed.length && !seqDiff.modified.length) {
    return '';
  }

  const lines: string[] = [];

  // Config sections
  for (const section of sections) {
    if (section.section) {
      lines.push(`  [${section.section}]`);
    }

    for (const entry of section.entries) {
      const indent = section.section ? '    ' : '  ';
      if (entry.oldValue !== undefined) {
        lines.push(chalk.red(`${indent}- ${entry.key} = ${formatValue(entry.oldValue)}`));
      }
      if (entry.newValue !== undefined) {
        lines.push(chalk.green(`${indent}+ ${entry.key} = ${formatValue(entry.newValue)}`));
      }
    }

    lines.push('');
  }

  // Sequence diff
  if (seqDiff.added.length > 0 || seqDiff.removed.length > 0 || seqDiff.modified.length > 0) {
    lines.push('  [[sequences]]');

    for (const seq of seqDiff.added) {
      lines.push(chalk.green(`    + sequence "${seq.name}"`));
      for (const line of describeSequenceFull(seq)) {
        lines.push(chalk.green(`        ${line}`));
      }
    }

    for (const seq of seqDiff.removed) {
      lines.push(chalk.red(`    - sequence "${seq.name}"`));
      for (const line of describeSequenceFull(seq)) {
        lines.push(chalk.red(`        ${line}`));
      }
    }

    for (const mod of seqDiff.modified) {
      lines.push(chalk.yellow(`    ~ sequence "${mod.name}"`));
      for (const change of mod.changes) {
        lines.push(chalk.yellow(`        ${change}`));
      }
    }

    lines.push('');
  }

  return lines.join('\n');
}

/** Format sequence diff with next run preview for diff/apply output */
export function formatSequenceDiffWithPreview(
  local: ProjectConfig,
  remote: ProjectConfig,
  remoteSequences?: { name: string; nextRuns?: string[] }[],
): string {
  const seqDiff = computeSequenceDiff(local.sequences || [], remote.sequences || []);
  if (!seqDiff.added.length && !seqDiff.removed.length && !seqDiff.modified.length) {
    return '';
  }

  // Build nextRuns lookup from remote response
  const nextRunsByName = new Map<string, string[]>();
  if (remoteSequences) {
    for (const seq of remoteSequences) {
      if (seq.nextRuns && seq.nextRuns.length > 0) {
        nextRunsByName.set(seq.name, seq.nextRuns);
      }
    }
  }

  const lines: string[] = [];
  lines.push('  [[sequences]]');

  for (const seq of seqDiff.added) {
    lines.push(chalk.green(`    + sequence "${seq.name}"`));
    for (const line of describeSequenceFull(seq)) {
      lines.push(chalk.green(`        ${line}`));
    }
  }

  for (const seq of seqDiff.removed) {
    lines.push(chalk.red(`    - sequence "${seq.name}"`));
    for (const line of describeSequenceFull(seq)) {
      lines.push(chalk.red(`        ${line}`));
    }
  }

  for (const mod of seqDiff.modified) {
    lines.push(chalk.yellow(`    ~ sequence "${mod.name}"`));
    for (const change of mod.changes) {
      lines.push(chalk.yellow(`        ${change}`));
    }
    // Show next runs for modified sequences (from remote data)
    const nextRuns = nextRunsByName.get(mod.name);
    if (nextRuns && nextRuns.length > 0) {
      const formatted = nextRuns.map(r => formatRunTime(r)).join(', ');
      lines.push(chalk.gray(`        Next runs: ${formatted}`));
    }
  }

  lines.push('');
  return lines.join('\n');
}

/** Format a schedule time object for display */
function formatTime(time: { hour?: number; minute?: number }): string {
  const h = time.hour ?? 0;
  const m = time.minute ?? 0;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Describe all fields of a sequence for added/removed display */
function describeSequenceFull(seq: SequenceToml): string[] {
  const lines: string[] = [];

  if (seq.schedule) {
    lines.push(`schedule: ${seq.schedule.frequency}, ${seq.schedule.timezone}`);
    if (seq.schedule.time) {
      lines.push(`time: ${formatTime(seq.schedule.time)}`);
    }
    if (seq.schedule.on_days && seq.schedule.on_days.length > 0) {
      lines.push(`on_days: [${seq.schedule.on_days.join(', ')}]`);
    }
    if (seq.schedule.on_dates && seq.schedule.on_dates.length > 0) {
      lines.push(`on_dates: [${seq.schedule.on_dates.join(', ')}]`);
    }
    if (seq.schedule.every_n) {
      lines.push(`every_n: ${seq.schedule.every_n}`);
    }
  }

  if (seq.interval) {
    lines.push(`interval: every ${seq.interval.count} ${seq.interval.unit}`);
  }

  if (seq.start_at) {
    lines.push(`start_at: ${seq.start_at}`);
  }
  if (seq.end_at) {
    lines.push(`end_at: ${seq.end_at}`);
  }

  for (const [name, step] of Object.entries(seq.steps)) {
    let stepLine = `step "${name}": ${step.path}`;
    if (step.depends_on && step.depends_on.length > 0) {
      stepLine += ` (depends_on: ${step.depends_on.join(', ')})`;
    }
    if (step.data !== undefined && step.data !== null) {
      stepLine += ` data=${JSON.stringify(step.data)}`;
    }
    lines.push(stepLine);
  }

  return lines;
}

/** Describe a sequence's schedule type for display */
function describeSequenceType(seq: SequenceToml): string {
  if (seq.schedule) {
    const parts = [seq.schedule.frequency];
    if (seq.schedule.timezone) parts.push(seq.schedule.timezone);
    return parts.join(', ');
  }
  if (seq.interval) {
    return `every ${seq.interval.count} ${seq.interval.unit}`;
  }
  return 'unknown';
}

/** Format a run time string for display */
function formatRunTime(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return isoString;
  }
}
