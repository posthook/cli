import type { TicketResponse } from '../types.js';

const DEFAULT_API_HOST = 'https://api.posthook.io';
const REQUEST_TIMEOUT_MS = 10000; // 10 seconds

/** Error thrown when authentication fails (401/403) - should not be retried */
export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export async function getTicket(apiHost: string = DEFAULT_API_HOST, apiKey: string): Promise<TicketResponse> {
  const url = new URL('/v1/ws/ticket', apiHost);

  // Create abort controller for timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'posthook-cli/1.0',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      // API wraps response in { data: ... }
      return (data.data || data) as TicketResponse;
    }

    // Get response body for error messages
    let bodyText = '';
    try {
      bodyText = await response.text();
    } catch {
      // Ignore if we can't read the body
    }

    if (response.status === 401) {
      throw new AuthenticationError('Invalid API key. Run `posthook login` or use `--api-key <key>` to authenticate.');
    }

    if (response.status === 403) {
      throw new AuthenticationError('WebSocket not enabled for this project. Run `posthook login` or use `--api-key <key>` to authenticate.');
    }

    throw new Error(`API error: ${response.status} ${response.statusText}${bodyText ? ` - ${bodyText.slice(0, 200)}` : ''}`);
  } catch (err) {
    clearTimeout(timeoutId);
    const error = err as Error & { name?: string; cause?: Error & { code?: string } };

    // Re-throw authentication errors as-is
    if (error instanceof AuthenticationError) {
      throw error;
    }

    // Handle abort (timeout)
    if (error.name === 'AbortError') {
      throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s - check your network connection`);
    }

    // Handle network errors with better messages
    if (error.cause) {
      const cause = error.cause;
      if (cause.code === 'ECONNREFUSED') {
        throw new Error(`Connection refused (${url.host}) - is the server running?`);
      }
      if (cause.code === 'ENOTFOUND') {
        throw new Error(`Host not found (${url.host}) - check your network connection`);
      }
      if (cause.code === 'ETIMEDOUT') {
        throw new Error('Connection timed out - check your network connection');
      }
      if (cause.code) {
        throw new Error(`Network error: ${cause.code}`);
      }
    }

    throw error;
  }
}

export async function validateApiKey(apiKey: string, apiHost: string = DEFAULT_API_HOST): Promise<TicketResponse> {
  // Try to get a ticket - if it works, the API key is valid
  // The ticket response includes project info
  return getTicket(apiHost, apiKey);
}
