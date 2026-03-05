import WebSocket from 'ws';
import chalk from 'chalk';
import { getTicket, AuthenticationError } from './api.js';
import { debugLog } from './debug.js';
import type {
  WebSocketClientOptions,
  ConnectedMessage,
  HookMessage,
  ServerMessage,
  AckMessage,
  AckTimeoutMessage,
  QueueState
} from '../types.js';

// Server sends pings every 30s, we expect to receive one within 45s (1.5 cycles)
const HEARTBEAT_TIMEOUT_MS = 45000;

export class WebSocketClient {
  private apiKey: string;
  private apiHost: string;
  private forwardMode: boolean;
  private ws: WebSocket | null = null;
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 10;
  private shouldReconnect: boolean = true;

  // Heartbeat detection for stale connections (e.g., after sleep/wake)
  private heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private lastServerActivity: number = 0;

  // Hook queue for sequential processing - keyed by hookId for deduplication
  private hookQueue: Map<string, HookMessage> = new Map();
  private hookOrder: string[] = []; // Maintain insertion order for FIFO processing
  private processingHook: HookMessage | null = null;
  private isProcessing: boolean = false;

  private onHook: (hook: HookMessage, queueState: QueueState) => Promise<void>;
  private onConnected: (msg: ConnectedMessage) => void;
  private onDisconnected: (code: number, reason?: string) => void;
  private onQueueChanged: (queueState: QueueState) => void;
  private onAckTimeout: (hookId: string, attempt: number) => void;
  private onAttemptUpdated: (hook: HookMessage) => void;

  constructor(options: WebSocketClientOptions) {
    this.apiKey = options.apiKey;
    this.apiHost = options.apiHost || 'https://api.posthook.io';
    this.forwardMode = options.forwardMode ?? false;
    this.onHook = options.onHook || (async () => {});
    this.onConnected = options.onConnected || (() => {});
    this.onDisconnected = options.onDisconnected || (() => {});
    this.onQueueChanged = options.onQueueChanged || (() => {});
    this.onAckTimeout = options.onAckTimeout || (() => {});
    this.onAttemptUpdated = options.onAttemptUpdated || (() => {});
  }

  /** Get current queue state */
  getQueueState(): QueueState {
    return {
      length: this.hookQueue.size,
      currentHook: this.processingHook
    };
  }

  /** Get the current processing hook (with latest attempt) */
  getCurrentHook(): HookMessage | null {
    return this.processingHook;
  }

  /** Start heartbeat timer to detect stale connections */
  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.lastServerActivity = Date.now();
    this.heartbeatTimer = setTimeout(() => this.checkHeartbeat(), HEARTBEAT_TIMEOUT_MS);
  }

  /** Stop heartbeat timer */
  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /** Reset heartbeat timer on any server activity */
  private resetHeartbeat(): void {
    this.lastServerActivity = Date.now();
    this.startHeartbeat();
  }

  /** Check if connection is stale and force reconnect if needed */
  private checkHeartbeat(): void {
    const elapsed = Date.now() - this.lastServerActivity;
    if (elapsed >= HEARTBEAT_TIMEOUT_MS) {
      debugLog('Heartbeat timeout - connection appears stale', { elapsed });
      console.log(chalk.yellow('\n  Connection stale, reconnecting...'));
      // Force close to trigger reconnect
      if (this.ws) {
        this.ws.terminate();
      }
    } else {
      // Schedule next check
      this.heartbeatTimer = setTimeout(() => this.checkHeartbeat(), HEARTBEAT_TIMEOUT_MS - elapsed);
    }
  }

  /** Process hooks sequentially from the queue (interactive mode) */
  private async processQueue(): Promise<void> {
    if (this.isProcessing || this.hookQueue.size === 0) {
      return;
    }

    this.isProcessing = true;

    while (this.hookOrder.length > 0) {
      const hookId = this.hookOrder.shift()!;
      const hook = this.hookQueue.get(hookId);
      if (!hook) continue; // Skip if already removed

      this.hookQueue.delete(hookId);
      this.processingHook = hook;
      const queueState = this.getQueueState();

      // Notify about queue change (hook started processing)
      this.onQueueChanged(queueState);

      try {
        await this.onHook(this.processingHook, queueState);
      } catch (err) {
        const error = err as Error;
        console.error(chalk.red('Error processing hook:'), error.message);
      }

      this.processingHook = null;

      // Notify about queue change (hook finished)
      this.onQueueChanged(this.getQueueState());
    }

    this.isProcessing = false;
  }

  /** Process a hook immediately in parallel (forward mode) */
  private processHookParallel(hook: HookMessage): void {
    // Fire and forget - don't await
    this.onHook(hook, { length: 0, currentHook: null }).catch(err => {
      const error = err as Error;
      console.error(chalk.red('Error processing hook:'), error.message);
    });
  }

  async connect(): Promise<void> {
    try {
      // Get ticket from API
      const ticket = await getTicket(this.apiHost, this.apiKey);

      // Use URL from ticket response
      const wsUrl = ticket.url;
      const params = new URLSearchParams({ ticket: ticket.ticket });
      if (this.forwardMode) {
        params.set('forward', 'true');
      }
      const url = `${wsUrl}?${params.toString()}`;
      debugLog('WebSocket connecting', { url: url.replace(/ticket=[^&]+/, 'ticket=***'), forwardMode: this.forwardMode });
      this.ws = new WebSocket(url);

      this.ws.on('open', () => {
        this.reconnectAttempts = 0;
        this.startHeartbeat();
      });

      // Handle WebSocket protocol-level pings (server sends these every 30s)
      this.ws.on('ping', () => {
        debugLog('WebSocket ping received', {});
        this.resetHeartbeat();
      });

      this.ws.on('message', (data: WebSocket.RawData) => {
        const rawMessage = data.toString();
        debugLog('WebSocket message received (raw)', rawMessage);
        this.resetHeartbeat(); // Any message counts as server activity
        try {
          const msg = JSON.parse(rawMessage) as ServerMessage;
          debugLog('WebSocket message parsed', msg);
          this.handleMessage(msg);
        } catch (err) {
          const error = err as Error;
          debugLog('WebSocket message parse error', { error: error.message, raw: rawMessage });
          console.error(chalk.red('Failed to parse message:'), error.message);
        }
      });

      this.ws.on('close', (code: number, reason: Buffer) => {
        this.stopHeartbeat();
        this.onDisconnected(code, reason?.toString());
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      });

      this.ws.on('error', (err: Error) => {
        console.error(chalk.red('WebSocket error:'), err.message);
      });
    } catch (err) {
      const error = err as Error & { cause?: Error & { code?: string } };

      // Authentication errors should not be retried - exit immediately
      if (error instanceof AuthenticationError) {
        console.error(chalk.red('\n  Authentication failed:'), error.message);
        process.exit(1);
      }

      let errorMessage = error.message || 'Unknown error';

      // Extract more useful error from cause if available
      if (error.cause) {
        if (error.cause.code === 'ECONNREFUSED') {
          errorMessage = 'Connection refused - is the server running?';
        } else if (error.cause.code === 'ENOTFOUND') {
          errorMessage = 'Host not found';
        } else if (error.cause.code === 'ETIMEDOUT') {
          errorMessage = 'Connection timed out';
        } else if (error.cause.code) {
          errorMessage = `${error.cause.code}: ${error.cause.message || ''}`;
        } else if (error.cause.message) {
          errorMessage = error.cause.message;
        }
      }

      console.error(chalk.red('  Connection failed:'), errorMessage);
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private handleMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'connected':
        this.onConnected(msg);
        break;

      case 'ping':
        this.ws?.send(JSON.stringify({ type: 'pong' }));
        break;

      case 'hook': {
        // Forward mode: process hooks in parallel immediately
        if (this.forwardMode) {
          this.processHookParallel(msg);
          break;
        }

        // Interactive mode: queue hooks for sequential processing
        const hookId = msg.id;

        // Check if this is an update to the currently processing hook
        if (this.processingHook && this.processingHook.id === hookId) {
          // Update the current hook with the new attempt
          this.processingHook = msg;
          this.onAttemptUpdated(msg);
          break;
        }

        // Check if this hook is already in the queue
        if (this.hookQueue.has(hookId)) {
          // Replace with newer attempt (no change to queue order)
          this.hookQueue.set(hookId, msg);
          this.onQueueChanged(this.getQueueState());
        } else {
          // New hook - add to queue
          this.hookQueue.set(hookId, msg);
          this.hookOrder.push(hookId);
          this.onQueueChanged(this.getQueueState());
          // Start processing (will be no-op if already processing)
          this.processQueue();
        }
        break;
      }

      case 'closing':
        console.log(chalk.yellow(`\n  Server closing: ${msg.reason}`));
        break;

      case 'error':
        console.error(chalk.red(`\n  Server error: ${msg.message}`));
        break;

      case 'ack_timeout': {
        const timeoutMsg = msg as AckTimeoutMessage;
        this.onAckTimeout(timeoutMsg.hookId, timeoutMsg.attempt);
        break;
      }

      default:
        // Unknown message type, ignore
        break;
    }
  }

  sendAck(
    hookId: string,
    success: boolean,
    error: string | null = null,
    options: { async?: boolean; timeout?: number } = {}
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.error(chalk.red('Cannot send ack: not connected'));
      return;
    }
    const msg: AckMessage = { type: 'ack', hookId, success };
    if (error) msg.error = error;
    if (options.async) msg.async = true;
    if (options.timeout && options.timeout > 0) msg.timeout = options.timeout;
    this.ws.send(JSON.stringify(msg));
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error(chalk.red('\n  Max reconnect attempts reached. Exiting.'));
      process.exit(1);
    }

    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    this.reconnectAttempts++;

    console.log(chalk.yellow(`\n  Reconnecting in ${delay/1000}s... (attempt ${this.reconnectAttempts})`));
    setTimeout(() => this.connect(), delay);
  }

  close(): void {
    this.shouldReconnect = false;
    this.stopHeartbeat();
    if (this.ws) {
      this.ws.close();
    }
  }
}
