import { appendFileSync, writeFileSync } from 'fs';

let debugFilePath: string | null = null;

/** Fields that should be redacted in debug logs */
const SENSITIVE_FIELDS = ['data', 'body', 'authorization', 'signature', 'apiKey', 'password', 'secret', 'token'];

export function initDebugLog(filePath: string): void {
  debugFilePath = filePath;
  // Clear/create the file with a header
  writeFileSync(filePath, `=== Posthook CLI Debug Log ===\nStarted: ${new Date().toISOString()}\n\n`);
}

export function debugLog(label: string, data: unknown): void {
  if (!debugFilePath) return;

  const timestamp = new Date().toISOString();
  let content: string;

  if (typeof data === 'string') {
    content = data;
  } else {
    try {
      content = JSON.stringify(redactSensitiveData(data), null, 2);
    } catch {
      content = String(data);
    }
  }

  appendFileSync(debugFilePath, `[${timestamp}] ${label}:\n${content}\n\n`);
}

/** Recursively redact sensitive fields from an object for safe logging */
function redactSensitiveData(obj: unknown, depth: number = 0): unknown {
  // Prevent infinite recursion
  if (depth > 10) return '[MAX_DEPTH]';

  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => redactSensitiveData(item, depth + 1));
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_FIELDS.some(field => lowerKey.includes(field.toLowerCase()))) {
      // Redact sensitive fields but show type/length hint
      if (typeof value === 'string') {
        result[key] = `[REDACTED ${value.length} chars]`;
      } else if (value === null || value === undefined) {
        result[key] = value;
      } else {
        result[key] = '[REDACTED]';
      }
    } else if (typeof value === 'object' && value !== null) {
      result[key] = redactSensitiveData(value, depth + 1);
    } else {
      result[key] = value;
    }
  }

  return result;
}
