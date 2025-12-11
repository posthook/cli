// Configuration types
export interface Config {
  apiKey?: string;
  apiHost?: string;
}

// API response types
export interface TicketResponse {
  ticket: string;
  url: string;
  expiresAt: string;
  projectName?: string;
}

// WebSocket message types
export type MessageType =
  | 'connected'
  | 'hook'
  | 'ping'
  | 'pong'
  | 'ack'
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
}

export type ServerMessage = ConnectedMessage | HookMessage | PingMessage | ClosingMessage | ErrorMessage | AckTimeoutMessage;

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

// Hook action types
export type HookAction = 'accept' | 'fail' | 'skip' | 'server_timeout' | 'hook_exhausted';
