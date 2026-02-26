import { debugLog } from './debug.js';
import type { HookMessage } from '../types.js';

export interface ForwardResult {
  success: boolean;
  statusCode?: number;
  error?: string;
  duration: number; // milliseconds
  aborted?: boolean; // True if request was aborted (e.g., server ack timeout)
}

export class HttpForwarder {
  private baseUrl: string;
  // Track in-flight requests by hookId:attempt for cancellation
  private pendingRequests: Map<string, AbortController> = new Map();

  constructor(baseUrl: string) {
    // Remove trailing slash for consistent URL construction
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private requestKey(hookId: string, attempt: number): string {
    return `${hookId}:${attempt}`;
  }

  /** Abort a pending request for the given hookId and attempt (called when server sends ack_timeout) */
  abort(hookId: string, attempt: number): void {
    const key = this.requestKey(hookId, attempt);
    const controller = this.pendingRequests.get(key);
    if (controller) {
      debugLog('Forward request - aborting', { hookId, attempt });
      controller.abort();
      this.pendingRequests.delete(key);
    }
  }

  async forward(hook: HookMessage): Promise<ForwardResult> {
    const startTime = Date.now();

    debugLog('Forward request - hook received', {
      hookId: hook.id,
      path: hook.path,
      hasForwardRequest: !!hook.forwardRequest,
      forwardRequestKeys: hook.forwardRequest ? Object.keys(hook.forwardRequest) : null,
    });

    if (!hook.forwardRequest) {
      debugLog('Forward request - missing forwardRequest', { hook });
      return {
        success: false,
        error: 'No forward request data available',
        duration: Date.now() - startTime,
      };
    }

    const { body, signature, authorization, posthookId, posthookTimestamp, posthookSignature } = hook.forwardRequest;
    const url = `${this.baseUrl}${hook.path}`;

    // Create AbortController for this request, keyed by hookId:attempt
    const key = this.requestKey(hook.id, hook.attempt);
    const controller = new AbortController();
    this.pendingRequests.set(key, controller);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'Posthook/1.0',
      };

      if (signature) {
        headers['X-Ph-Signature'] = signature;
      }

      if (authorization) {
        headers['Authorization'] = authorization;
      }

      if (posthookId) {
        headers['Posthook-Id'] = posthookId;
      }

      if (posthookTimestamp) {
        headers['Posthook-Timestamp'] = posthookTimestamp;
      }

      if (posthookSignature) {
        headers['Posthook-Signature'] = posthookSignature;
      }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      this.pendingRequests.delete(key);
      const duration = Date.now() - startTime;

      // Consider 2xx responses as success
      if (response.ok) {
        return {
          success: true,
          statusCode: response.status,
          duration,
        };
      }

      // Non-2xx response
      return {
        success: false,
        statusCode: response.status,
        error: `HTTP ${response.status} ${response.statusText}`,
        duration,
      };
    } catch (err) {
      this.pendingRequests.delete(key);
      const error = err as Error & { cause?: Error; code?: string; name?: string };

      // Check if request was aborted
      if (error.name === 'AbortError') {
        debugLog('Forward request - aborted', { hookId: hook.id });
        return {
          success: false,
          error: 'Request aborted (server timeout)',
          duration: Date.now() - startTime,
          aborted: true,
        };
      }

      // Extract more useful error message
      let errorMessage = error.message;

      // Node fetch wraps the real error in 'cause'
      if (error.cause) {
        const cause = error.cause as Error & { code?: string };
        if (cause.code === 'ECONNREFUSED') {
          errorMessage = `Connection refused (${url})`;
        } else if (cause.code === 'ENOTFOUND') {
          errorMessage = `Host not found (${new URL(url).hostname})`;
        } else if (cause.code === 'ETIMEDOUT') {
          errorMessage = 'Connection timed out';
        } else if (cause.code === 'ECONNRESET') {
          errorMessage = 'Connection reset';
        } else if (cause.code) {
          errorMessage = `${cause.code}: ${cause.message}`;
        } else if (cause.message) {
          errorMessage = cause.message;
        }
      }

      debugLog('Forward request - fetch error', { error: errorMessage, cause: error.cause });

      return {
        success: false,
        error: errorMessage,
        duration: Date.now() - startTime,
      };
    }
  }
}
