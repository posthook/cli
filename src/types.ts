// Configuration types
export interface Config {
  // Legacy single-project fields (backward compat)
  apiKey?: string;
  apiHost?: string;
  // Multi-project support
  projects?: Record<string, ProjectAuth>;
}

export interface ProjectAuth {
  apiKey: string;
  signingKey?: string;
  name: string;
  apiHost?: string;
}

// API response types
export interface TicketResponse {
  ticket: string;
  url: string;
  expiresAt: string;
  projectName?: string;
}

// CLI config API types (GET/PUT /v1/cli/config)
export interface CLIConfigResponse {
  id: string;
  name: string;
  signingKey: string;
  domain: string;
  websocketEnabled: boolean;
  minRetries: number;
  retryDelaySecs: number;
  retryStrategy: string;
  retryBackoffFactor?: number;  // exponential only (omitted by server for fixed)
  retryMaxDelaySecs?: number;   // exponential only
  retryJitter?: boolean;        // exponential only
  notifications: CLINotificationConfig;
  retention: CLIRetentionConfig;
  sequences: CLISequenceConfig[];
}

export interface CLISequenceConfig {
  name: string;
  interval?: { count: number; unit: string };
  schedule?: {
    frequency: string;
    timezone: string;
    time: { hour?: number; minute?: number };
    onDays?: string[];
    onDates?: number[];
    everyN?: number;
  };
  steps: Record<string, CLISequenceStep>;
  startAt?: string;
  endAt?: string;
  nextRuns?: string[];
}

export interface CLISequenceStep {
  path: string;
  dependsOn?: string[];
  data?: unknown;
  retryOverride?: {
    minRetries: number;
    delaySecs: number;
    strategy: string;
    backoffFactor?: number;
    maxDelaySecs?: number;
    jitter: boolean;
  };
}

export interface CLINotificationConfig {
  channels: string[];
  groupWaitSecs: number;
  followUpIntervalSecs: number;
  excessFailureThreshold: number;
  baselineWindowMins: number;
  recentWindowMins: number;
  minDeliveries: number;
  notifyOnRecovery: boolean;
}

export interface CLIRetentionConfig {
  days: number;
  confirm?: boolean;  // Required when decreasing retention (permanently deletes data)
}

export interface CLIConfigUpdateRequest {
  name?: string;
  domain?: string;
  websocketEnabled?: boolean;
  minRetries?: number;
  retryDelaySecs?: number;
  retryStrategy?: string;
  retryBackoffFactor?: number;
  retryMaxDelaySecs?: number;
  retryJitter?: boolean;
  notifications?: CLINotificationUpdateConfig;
  retention?: CLIRetentionConfig;
  sequences?: CLISequenceConfig[];  // undefined = no change, [] = delete all
}

export interface CLINotificationUpdateConfig {
  channels?: string[];
  groupWaitSecs?: number;
  followUpIntervalSecs?: number;
  excessFailureThreshold?: number;
  notifyOnRecovery?: boolean;
}

// Command options
export interface ListenOptions {
  apiKey?: string;
  apiHost?: string;
  forward?: string;  // Base URL for forwarding hooks
  debug?: string;    // Debug log file path
  verbose?: boolean; // Show full headers and body in forward mode
}

export interface LoginOptions {
  apiHost?: string;
}

export interface ConfigCommandOptions {
  apiKey?: string;
  apiHost?: string;
  config?: string;
  nonInteractive?: boolean;
  dryRun?: boolean;
}

// Hook action types
export type HookAction = 'accept' | 'fail' | 'skip' | 'server_timeout' | 'hook_exhausted';
