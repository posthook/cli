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

// WebSocket message types
export type MessageType =
  | 'connected'
  | 'hook'
  | 'ping'
  | 'pong'
  | 'ack'
  | 'async_ack'
  | 'ack_timeout'
  | 'closing'
  | 'error';

export interface BaseMessage {
  type: MessageType;
}

export interface ConnectedMessage extends BaseMessage {
  type: 'connected';
  connectionId: string;
  projectId: string;
  projectName: string;
  serverTime: string;
}

// ForwardRequest contains pre-computed HTTP request data for CLI forward mode
export interface ForwardRequest {
  body: string;           // Serialized HookPost JSON
  signature: string;      // HMAC-SHA256 signature, hex-encoded
  authorization?: string; // Authorization header value (optional)
  posthookId?: string;        // Posthook-Id header value
  posthookTimestamp?: string;  // Posthook-Timestamp header value
  posthookSignature?: string;  // Posthook-Signature header value
}

export interface HookMessage extends BaseMessage {
  type: 'hook';
  id: string;
  path: string;
  data: unknown;
  scheduledAt: string;
  createdAt: string;    // When the hook was created
  attempt: number;
  maxAttempts: number;  // Maximum attempts (min_retries + 1)
  ackUrl?: string;
  nackUrl?: string;
  forwardRequest?: ForwardRequest;  // Pre-computed HTTP request for forward mode
}

export interface PingMessage extends BaseMessage {
  type: 'ping';
  timestamp: string;
}

export interface ClosingMessage extends BaseMessage {
  type: 'closing';
  reason: string;
  message: string;
}

export interface ErrorMessage extends BaseMessage {
  type: 'error';
  code: string;
  message: string;
}

export interface AckTimeoutMessage extends BaseMessage {
  type: 'ack_timeout';
  hookId: string;
  attempt: number;
}

export interface AckMessage {
  type: 'ack';
  hookId: string;
  success: boolean;
  error?: string;
  async?: boolean;
  timeout?: number;
}

export interface AsyncAckMessage extends BaseMessage {
  type: 'async_ack';
  hookId: string;
  ackUrl: string;
  nackUrl: string;
  deadline: string;
}

export type ServerMessage = ConnectedMessage | HookMessage | PingMessage | ClosingMessage | ErrorMessage | AckTimeoutMessage | AsyncAckMessage;

// Queue state for tracking pending hooks
export interface QueueState {
  length: number;
  currentHook: HookMessage | null;
}

// WebSocket client options
export interface WebSocketClientOptions {
  apiKey: string;
  apiHost?: string;
  forwardMode?: boolean;  // Request forward mode from server
  onConnected?: (msg: ConnectedMessage) => void;
  onDisconnected?: (code: number, reason?: string) => void;
  onHook?: (hook: HookMessage, queueState: QueueState) => Promise<void>;
  onQueueChanged?: (queueState: QueueState) => void;
  onAckTimeout?: (hookId: string, attempt: number) => void;
  onAttemptUpdated?: (hook: HookMessage) => void; // New attempt for current hook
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
