import type { TicketResponse, CLIConfigResponse, CLIConfigUpdateRequest } from '../types.js';

const DEFAULT_API_HOST = 'https://api.posthook.io';
const REQUEST_TIMEOUT_MS = 10000; // 10 seconds

/** Error thrown when authentication fails (401/403) - should not be retried */
export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

/** Error thrown when the server returns a validation error (400) */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function handleNetworkError(error: Error & { name?: string; cause?: Error & { code?: string } }, url: URL): never {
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

    if (response.status === 200) {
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

    handleNetworkError(error, url);
  }
}

export async function validateApiKey(apiKey: string, apiHost: string = DEFAULT_API_HOST): Promise<TicketResponse> {
  // Try to get a ticket - if it works, the API key is valid
  // The ticket response includes project info
  return getTicket(apiHost, apiKey);
}

async function apiRequest<T>(
  method: string,
  path: string,
  apiHost: string,
  apiKey: string,
  body?: unknown,
): Promise<T> {
  const url = new URL(path, apiHost);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'X-API-Key': apiKey,
      'Content-Type': 'application/json',
      'User-Agent': 'posthook-cli/1.0',
    };

    const options: RequestInit = {
      method,
      headers,
      signal: controller.signal,
    };

    if (body !== undefined) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url.toString(), options);

    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      // API wraps response in { data: ... }
      return (data.data || data) as T;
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
      throw new AuthenticationError('Access denied. Check your API key permissions.');
    }

    if (response.status === 400) {
      // Extract error message from JSON response
      let errorMessage = bodyText;
      try {
        const parsed = JSON.parse(bodyText);
        if (parsed.error) errorMessage = parsed.error;
      } catch {
        // Use raw body text
      }
      throw new ValidationError(errorMessage);
    }

    throw new Error(`API error: ${response.status} ${response.statusText}${bodyText ? ` - ${bodyText.slice(0, 200)}` : ''}`);
  } catch (err) {
    clearTimeout(timeoutId);
    const error = err as Error & { name?: string; cause?: Error & { code?: string } };

    // Re-throw known error types as-is
    if (error instanceof AuthenticationError || error instanceof ValidationError) {
      throw error;
    }

    handleNetworkError(error, url);
  }
}

/** Fetch the combined project config for CLI use */
export async function getCLIConfig(apiHost: string = DEFAULT_API_HOST, apiKey: string): Promise<CLIConfigResponse> {
  return apiRequest<CLIConfigResponse>('GET', '/v1/cli/config', apiHost, apiKey);
}

/** Update the combined project config from the CLI */
export async function updateCLIConfig(apiHost: string = DEFAULT_API_HOST, apiKey: string, config: CLIConfigUpdateRequest): Promise<CLIConfigResponse> {
  return apiRequest<CLIConfigResponse>('PUT', '/v1/cli/config', apiHost, apiKey, config);
}
