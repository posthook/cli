import { debugLog } from './debug.js';
import type { PosthookDelivery } from '@posthook/node';

export type ForwardResult =
  | {
      kind: 'sync_success';
      statusCode: number;
      duration: number;
    }
  | {
      kind: 'async_accepted';
      duration: number;
      asyncTimeout?: number;
    }
  | {
      kind: 'failure';
      duration: number;
      error: string;
      statusCode?: number;
    }
  | {
      kind: 'aborted';
      duration: number;
      error: string;
    };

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

  async forward(delivery: PosthookDelivery): Promise<ForwardResult> {
    const startTime = Date.now();
    const fwd = delivery.ws?.forwardRequest;

    debugLog('Forward request - hook received', {
      hookId: delivery.hookId,
      path: delivery.path,
      hasForwardRequest: !!fwd,
      forwardRequestKeys: fwd ? Object.keys(fwd) : null,
    });

    if (!fwd) {
      debugLog('Forward request - missing forwardRequest', { delivery });
      return {
        kind: 'failure',
        error: 'No forward request data available',
        duration: Date.now() - startTime,
      };
    }

    const { body, signature, authorization, posthookId, posthookTimestamp, posthookSignature } = fwd;
    const url = `${this.baseUrl}${delivery.path}`;

    // Create AbortController for this request, keyed by hookId:attempt
    const attempt = delivery.ws?.attempt ?? 1;
    const key = this.requestKey(delivery.hookId, attempt);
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

      if (delivery.ackUrl) {
        headers['Posthook-Ack-URL'] = delivery.ackUrl;
      }

      if (delivery.nackUrl) {
        headers['Posthook-Nack-URL'] = delivery.nackUrl;
      }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      this.pendingRequests.delete(key);
      const duration = Date.now() - startTime;
      const asyncTimeoutHeader = response.headers.get('Posthook-Async-Timeout');
      const parsedTimeout = asyncTimeoutHeader ? Number.parseInt(asyncTimeoutHeader, 10) : undefined;

      if (response.status === 202) {
        return {
          kind: 'async_accepted',
          duration,
          asyncTimeout: Number.isFinite(parsedTimeout) && parsedTimeout && parsedTimeout > 0 ? parsedTimeout : undefined,
        };
      }

      if (response.ok) {
        return {
          kind: 'sync_success',
          statusCode: response.status,
          duration,
        };
      }

      return {
        kind: 'failure',
        statusCode: response.status,
        error: `HTTP ${response.status} ${response.statusText}`,
        duration,
      };
    } catch (err) {
      this.pendingRequests.delete(key);
      const error = err as Error & { cause?: Error; code?: string; name?: string };

      // Check if request was aborted
      if (error.name === 'AbortError') {
        debugLog('Forward request - aborted', { hookId: delivery.hookId });
        return {
          kind: 'aborted',
          error: 'Request aborted (server timeout)',
          duration: Date.now() - startTime,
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
        kind: 'failure',
        error: errorMessage,
        duration: Date.now() - startTime,
      };
    }
  }
}
