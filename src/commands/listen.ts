import chalk from 'chalk';
import { Posthook, WebSocketError, AuthenticationError, ForbiddenError } from '@posthook/node';
import type { PosthookDelivery, Stream } from '@posthook/node';
import { HttpForwarder } from '../lib/forwarder.js';
import { promptHookAction, type HookActionPrompt } from '../prompts/hookAction.js';
import { loadConfig } from '../lib/config.js';
import { initDebugLog, debugLog } from '../lib/debug.js';
import type { ListenOptions, HookAction } from '../types.js';

export async function listen(options: ListenOptions = {}): Promise<void> {
  const config = loadConfig();
  // Precedence: --api-key flag > POSTHOOK_API_KEY env var > config file
  const apiKey = options.apiKey || process.env.POSTHOOK_API_KEY || config.apiKey;
  const apiHost = options.apiHost || config.apiHost || 'https://api.posthook.io';
  const forwardUrl = options.forward;

  // Initialize debug logging if requested
  if (options.debug) {
    initDebugLog(options.debug);
    debugLog('CLI started', { options: { ...options, apiKey: options.apiKey ? '***' : undefined } });
    console.log(chalk.gray(`  Debug log: ${options.debug}`));
    console.log(chalk.yellow('  Warning: Debug logs may contain sensitive data (payloads are redacted)\n'));
  }

  if (!apiKey) {
    console.error(chalk.red('\n  No API key found.'));
    console.error(chalk.red('  Use `posthook login`, `--api-key <key>`, or set POSTHOOK_API_KEY.\n'));
    process.exit(1);
  }

  // Determine mode based on forward option
  const isForwardMode = !!forwardUrl;

  // Validate forward URL if provided
  if (forwardUrl) {
    try {
      const url = new URL(forwardUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        console.error(chalk.red(`\n  Invalid forward URL: must use http:// or https:// (got ${url.protocol})\n`));
        process.exit(1);
      }
    } catch {
      console.error(chalk.red(`\n  Invalid forward URL: ${forwardUrl}\n`));
      process.exit(1);
    }
  }

  if (isForwardMode) {
    console.log(chalk.cyan('\n  Posthook Listener — Forward Mode (Beta)\n'));
  } else {
    console.log(chalk.cyan('\n  Posthook Listener (Beta)\n'));
  }

  // Create forwarder if in forward mode
  const forwarder = forwardUrl ? new HttpForwarder(forwardUrl) : null;

  // State for interactive mode
  let activePrompt: HookActionPrompt | null = null;
  let currentMaxAttempts = 0;
  let currentHookId: string | null = null;
  let pendingCount = 0;
  const queuedHookIds = new Set<string>();

  const client = new Posthook(apiKey, { baseURL: apiHost });

  let stream: Stream;
  try {
    stream = await client.hooks.stream({
      forwardMode: isForwardMode,
      onConnected: (info) => {
        console.log(`  ${chalk.bold('Project:')} ${info.projectName || 'Unknown'}`);
        if (isForwardMode) {
          console.log(`  ${chalk.bold('Forward:')} ${forwardUrl}`);
        }
        console.log(`  ${chalk.bold('Status:')}  ${chalk.green('● Connected')}\n`);
        console.log(chalk.gray('  Waiting for hooks... (Ctrl+C to quit)\n'));
      },
      onDisconnected: () => {
        if (!activePrompt) {
          console.log(`\n  ${chalk.bold('Status:')}  ${chalk.yellow('○ Disconnected')}`);
        }
      },
      onReconnecting: (attempt) => {
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 30000);
        console.log(chalk.yellow(`\n  Reconnecting in ${delay / 1000}s... (attempt ${attempt})`));
      },
      onAckTimeout: (hookId, attempt) => {
        if (isForwardMode && forwarder) {
          // Forward mode: abort the pending HTTP request for this specific attempt
          forwarder.abort(hookId, attempt);
        } else if (currentMaxAttempts > 0 && attempt >= currentMaxAttempts) {
          // Interactive mode: final attempt timed out - hook is exhausted
          if (activePrompt) {
            activePrompt.cancel('hook_exhausted');
          }
        }
      },
      onDelivery: isForwardMode ? undefined : (delivery) => {
        if (currentHookId && delivery.hookId === currentHookId) {
          // Same hook retried (ack timeout elapsed) — update prompt in place, don't queue
          if (activePrompt) {
            activePrompt.updateAttempt(delivery.ws?.attempt ?? 1, delivery.ws?.maxAttempts);
            currentMaxAttempts = delivery.ws?.maxAttempts ?? currentMaxAttempts;
          }
          return false;
        }
        // Retry of a hook already waiting in the queue — suppress duplicate
        if (queuedHookIds.has(delivery.hookId)) {
          return false;
        }
        // Different hook — track queue depth so prompt shows "[N waiting]"
        if (activePrompt) {
          pendingCount++;
          activePrompt.updateQueueCount(pendingCount);
        }
        queuedHookIds.add(delivery.hookId);
        return; // allow delivery into iterator queue
      },
    });
  } catch (err) {
    if (err instanceof AuthenticationError || err instanceof ForbiddenError || err instanceof WebSocketError) {
      console.error(chalk.red('\n  Authentication failed:'), (err as Error).message);
    } else {
      console.error(chalk.red('\n  Connection failed:'), (err as Error).message);
    }
    process.exit(1);
  }

  // Handle graceful shutdown
  let userClosed = false;

  process.once('SIGINT', () => {
    userClosed = true;
    console.log(chalk.yellow('\n\n  Disconnecting...'));
    stream.close();
    setTimeout(() => process.exit(0), 100);
  });

  process.once('SIGTERM', () => {
    userClosed = true;
    stream.close();
    setTimeout(() => process.exit(0), 100);
  });

  if (isForwardMode) {
    const forwardHandler = createForwardHandler(stream, forwarder!, options.verbose ?? false);
    for await (const delivery of stream) {
      // Fire and forget - process forwards in parallel
      forwardHandler(delivery).catch(err => {
        console.error(chalk.red('Error processing hook:'), (err as Error).message);
      });
    }
  } else {
    for await (const delivery of stream) {
      // Decrement pending count (this delivery was counted when it arrived via onDelivery)
      if (pendingCount > 0) pendingCount--;
      queuedHookIds.delete(delivery.hookId);
      currentHookId = delivery.hookId;
      currentMaxAttempts = delivery.ws?.maxAttempts ?? 0;

      // Display hook header
      console.log(chalk.gray('  ' + '─'.repeat(45)));
      console.log(chalk.bold('  INCOMING HOOK') + chalk.gray(`        ${new Date().toLocaleTimeString()}`));
      console.log(chalk.gray('  ' + '─'.repeat(45)));
      console.log();

      // Display hook details
      console.log(`  ${chalk.bold('Hook ID:')}    ${chalk.gray(delivery.hookId)}`);
      console.log(`  ${chalk.bold('Path:')}        ${delivery.path || '/'}`);
      console.log(`  ${chalk.bold('Created:')}    ${formatDate(delivery.createdAt)}`);
      console.log(`  ${chalk.bold('Scheduled:')}  ${formatDate(delivery.postAt)}`);
      console.log();

      // Display payload data
      console.log(`  ${chalk.bold('Data:')}`);
      console.log(formatJson(delivery.data, '    '));
      console.log();

      // Prompt for action
      const attempt = delivery.ws?.attempt ?? 1;
      const maxAttempts = delivery.ws?.maxAttempts ?? 0;
      activePrompt = promptHookAction(attempt, pendingCount, maxAttempts);
      const action: HookAction = await activePrompt.promise;
      activePrompt = null;
      currentHookId = null;

      switch (action) {
        case 'accept':
          stream.ack(delivery.hookId);
          console.log(chalk.green('\n  ✓ Accepted — Hook marked as delivered\n'));
          break;

        case 'fail':
          stream.nack(delivery.hookId, 'Manually rejected');
          console.log(chalk.red('\n  ✗ Failed — Hook will retry\n'));
          break;

        case 'skip':
          // Don't send ack - server will timeout and retry
          console.log(chalk.yellow('\n  ⏭ Skipped — Server will retry\n'));
          break;

        case 'server_timeout':
          // Server already timed out - just acknowledge and move on
          console.log(chalk.yellow('\n  ⏱ Server timed out — Hook will retry\n'));
          break;

        case 'hook_exhausted':
          // Final attempt timed out - message already shown by cancel()
          console.log();  // Just add spacing
          break;
      }

      console.log(chalk.gray('  Waiting for hooks...\n'));
    }
  }

  // Stream ended (either user closed or reconnects exhausted)
  if (!userClosed) {
    console.error(chalk.red('\n  Connection lost. Max reconnect attempts reached. Exiting.'));
    process.exit(1);
  }
}

/** Format ISO date string for display */
export function formatDate(isoString: string | undefined): string {
  if (!isoString) return 'Unknown';
  try {
    const date = new Date(isoString);
    return date.toLocaleString();
  } catch {
    return isoString;
  }
}

/** Format data as indented JSON for display */
export function formatJson(data: unknown, indent: string = '  '): string {
  if (!data) return chalk.gray(indent + '(empty)');

  try {
    // If it's already parsed, stringify it nicely
    const obj = typeof data === 'string' ? JSON.parse(data) : data;
    return chalk.gray(
      JSON.stringify(obj, null, 2)
        .split('\n')
        .map(line => indent + line)
        .join('\n')
    );
  } catch {
    // If we can't parse it, just show as-is
    return chalk.gray(indent + String(data));
  }
}

/** Create handler for forward mode - automatically forwards hooks to HTTP endpoint */
export function createForwardHandler(
  stream: Stream,
  forwarder: HttpForwarder,
  verbose: boolean
): (delivery: PosthookDelivery) => Promise<void> {
  return async (delivery: PosthookDelivery) => {
    const timestamp = chalk.gray(new Date().toLocaleTimeString());
    const attempt = delivery.ws?.attempt ?? 1;
    const maxAttempts = delivery.ws?.maxAttempts ?? 1;
    const attemptInfo = chalk.gray(`[${attempt}/${maxAttempts}]`);
    const hookId = chalk.gray(delivery.hookId);

    // Log the incoming hook
    console.log(`  ${chalk.bold('→')} ${delivery.path} ${attemptInfo} ${hookId} ${timestamp}`);

    // Verbose mode: show full headers and body
    if (verbose && delivery.ws?.forwardRequest) {
      const fwd = delivery.ws.forwardRequest;
      console.log(chalk.gray('    Headers:'));
      console.log(chalk.gray('      Content-Type: application/json'));
      if (fwd.signature) {
        console.log(chalk.gray(`      X-Ph-Signature: ${fwd.signature}`));
      }
      if (fwd.authorization) {
        console.log(chalk.gray(`      Authorization: ${fwd.authorization}`));
      }
      if (fwd.posthookId) {
        console.log(chalk.gray(`      Posthook-Id: ${fwd.posthookId}`));
      }
      if (fwd.posthookTimestamp) {
        console.log(chalk.gray(`      Posthook-Timestamp: ${fwd.posthookTimestamp}`));
      }
      if (fwd.posthookSignature) {
        console.log(chalk.gray(`      Posthook-Signature: ${fwd.posthookSignature}`));
      }
      console.log(chalk.gray('    Body:'));
      console.log(formatJson(fwd.body, '      '));
    }

    // Forward to the local endpoint
    const result = await forwarder.forward(delivery);

    switch (result.kind) {
      case 'aborted':
        console.log(`    ${chalk.yellow('⏱')} ${result.error} (${result.duration}ms)`);
        return;

      case 'async_accepted':
        if (!delivery.ackUrl || !delivery.nackUrl) {
          stream.nack(delivery.hookId, 'Forward target returned 202 but async callback URLs are unavailable');
          console.log(`    ${chalk.red('✗')} 202 Async callbacks unavailable (${result.duration}ms)`);
          return;
        }

        stream.accept(delivery.hookId, result.asyncTimeout ?? 0);
        console.log(`    ${chalk.cyan('↻')} 202 accepted for async processing (${result.duration}ms)`);
        return;

      case 'sync_success':
        stream.ack(delivery.hookId);
        console.log(`    ${chalk.green('✓')} ${result.statusCode} (${result.duration}ms)`);
        return;

      case 'failure':
        stream.nack(delivery.hookId, result.error);
        console.log(`    ${chalk.red('✗')} ${result.statusCode ? `${result.statusCode} ` : ''}${result.error} (${result.duration}ms)`);
        return;
    }
  };
}
