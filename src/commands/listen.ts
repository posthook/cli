import chalk from 'chalk';
import { WebSocketClient } from '../lib/websocket.js';
import { HttpForwarder } from '../lib/forwarder.js';
import { promptHookAction, type HookActionPrompt } from '../prompts/hookAction.js';
import { loadConfig } from '../lib/config.js';
import { initDebugLog, debugLog } from '../lib/debug.js';
import type { ListenOptions, ConnectedMessage, HookMessage, HookAction, QueueState } from '../types.js';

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

  let isProcessing = false;
  let activePrompt: HookActionPrompt | null = null;
  let currentMaxAttempts: number = 0;

  // Create forwarder if in forward mode
  const forwarder = forwardUrl ? new HttpForwarder(forwardUrl) : null;

  // Declare client variable first so handlers can reference it via closure
  let client: WebSocketClient;

  client = new WebSocketClient({
    apiKey,
    apiHost,
    forwardMode: isForwardMode,

    onConnected: (msg: ConnectedMessage) => {
      console.log(`  ${chalk.bold('Project:')} ${msg.projectName || 'Unknown'}`);
      if (isForwardMode) {
        console.log(`  ${chalk.bold('Forward:')} ${forwardUrl}`);
      }
      console.log(`  ${chalk.bold('Status:')}  ${chalk.green('● Connected')}\n`);
      console.log(chalk.gray('  Waiting for hooks... (Ctrl+C to quit)\n'));
    },

    onDisconnected: (_code: number, _reason?: string) => {
      if (!isProcessing) {
        console.log(`\n  ${chalk.bold('Status:')}  ${chalk.yellow('○ Disconnected')}`);
      }
    },

    onQueueChanged: (queueState: QueueState) => {
      // Update the active prompt's queue count display (interactive mode only)
      if (activePrompt) {
        activePrompt.updateQueueCount(queueState.length);
      }
    },

    onAckTimeout: (hookId: string, attempt: number) => {
      if (isForwardMode && forwarder) {
        // Forward mode: abort the pending HTTP request for this specific attempt
        forwarder.abort(hookId, attempt);
      } else if (currentMaxAttempts > 0 && attempt >= currentMaxAttempts) {
        // Interactive mode: check if this was the final attempt
        // Final attempt timed out - hook is exhausted, cancel the prompt
        if (activePrompt) {
          activePrompt.cancel('hook_exhausted');
        }
      }
    },

    onAttemptUpdated: (hook: HookMessage) => {
      // Interactive mode only: update the prompt
      if (activePrompt) {
        activePrompt.updateAttempt(hook.attempt, hook.maxAttempts);
      }
    },

    onHook: isForwardMode
      ? createForwardHandler(() => client, forwarder!, options.verbose ?? false)
      : createInteractiveHandler(
          () => client,
          (prompt) => { activePrompt = prompt; },
          (max) => { currentMaxAttempts = max; },
          (val) => { isProcessing = val; }
        )
  });

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    console.log(chalk.yellow('\n\n  Disconnecting...'));
    client.close();
    setTimeout(() => process.exit(0), 100);
  });

  process.on('SIGTERM', () => {
    client.close();
    setTimeout(() => process.exit(0), 100);
  });

  await client.connect();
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
  getClient: () => WebSocketClient,
  forwarder: HttpForwarder,
  verbose: boolean
): (hook: HookMessage, queueState: QueueState) => Promise<void> {
  return async (hook: HookMessage, _queueState: QueueState) => {
    const timestamp = chalk.gray(new Date().toLocaleTimeString());
    const attemptInfo = chalk.gray(`[${hook.attempt}/${hook.maxAttempts}]`);
    const hookId = chalk.gray(hook.id);

    // Log the incoming hook
    console.log(`  ${chalk.bold('→')} ${hook.path} ${attemptInfo} ${hookId} ${timestamp}`);

    // Verbose mode: show full headers and body
    if (verbose && hook.forwardRequest) {
      console.log(chalk.gray('    Headers:'));
      console.log(chalk.gray('      Content-Type: application/json'));
      if (hook.forwardRequest.signature) {
        console.log(chalk.gray(`      X-Ph-Signature: ${hook.forwardRequest.signature}`));
      }
      if (hook.forwardRequest.authorization) {
        console.log(chalk.gray(`      Authorization: ${hook.forwardRequest.authorization}`));
      }
      if (hook.forwardRequest.posthookId) {
        console.log(chalk.gray(`      Posthook-Id: ${hook.forwardRequest.posthookId}`));
      }
      if (hook.forwardRequest.posthookTimestamp) {
        console.log(chalk.gray(`      Posthook-Timestamp: ${hook.forwardRequest.posthookTimestamp}`));
      }
      if (hook.forwardRequest.posthookSignature) {
        console.log(chalk.gray(`      Posthook-Signature: ${hook.forwardRequest.posthookSignature}`));
      }
      console.log(chalk.gray('    Body:'));
      console.log(formatJson(hook.forwardRequest.body, '      '));
    }

    // Forward to the local endpoint
    const result = await forwarder.forward(hook);

    const client = getClient();
    switch (result.kind) {
      case 'aborted':
        console.log(`    ${chalk.yellow('⏱')} ${result.error} (${result.duration}ms)`);
        return;

      case 'async_accepted':
        if (!hook.ackUrl || !hook.nackUrl) {
          client.sendAck(hook.id, false, 'Forward target returned 202 but async callback URLs are unavailable');
          console.log(`    ${chalk.red('✗')} 202 Async callbacks unavailable (${result.duration}ms)`);
          return;
        }

        client.sendAck(hook.id, true, null, {
          async: true,
          timeout: result.asyncTimeout,
        });
        console.log(`    ${chalk.cyan('↻')} 202 accepted for async processing (${result.duration}ms)`);
        return;

      case 'sync_success':
        client.sendAck(hook.id, true);
        console.log(`    ${chalk.green('✓')} ${result.statusCode} (${result.duration}ms)`);
        return;

      case 'failure':
        client.sendAck(hook.id, false, result.error);
        console.log(`    ${chalk.red('✗')} ${result.statusCode ? `${result.statusCode} ` : ''}${result.error} (${result.duration}ms)`);
        return;
    }
  };
}

/** Create handler for interactive mode - prompts user for each hook */
function createInteractiveHandler(
  getClient: () => WebSocketClient,
  setActivePrompt: (prompt: HookActionPrompt | null) => void,
  setCurrentMaxAttempts: (max: number) => void,
  setIsProcessing: (val: boolean) => void
): (hook: HookMessage, queueState: QueueState) => Promise<void> {
  return async (hook: HookMessage, queueState: QueueState) => {
    setIsProcessing(true);
    setCurrentMaxAttempts(hook.maxAttempts);

    // Display hook header with queue status
    console.log(chalk.gray('  ' + '─'.repeat(45)));
    const queueInfo = queueState.length > 0
      ? chalk.cyan(` [${queueState.length} waiting]`)
      : '';
    console.log(chalk.bold('  INCOMING HOOK') + queueInfo + chalk.gray(`        ${new Date().toLocaleTimeString()}`));
    console.log(chalk.gray('  ' + '─'.repeat(45)));
    console.log();

    // Display hook details (Attempt is shown in the prompt and updates live)
    console.log(`  ${chalk.bold('Hook ID:')}    ${chalk.gray(hook.id)}`);
    console.log(`  ${chalk.bold('Path:')}        ${hook.path || '/'}`);
    console.log(`  ${chalk.bold('Created:')}    ${formatDate(hook.createdAt)}`);
    console.log(`  ${chalk.bold('Scheduled:')}  ${formatDate(hook.scheduledAt)}`);
    console.log();

    // Display payload data
    console.log(`  ${chalk.bold('Data:')}`);
    console.log(formatJson(hook.data, '    '));
    console.log();

    // Prompt for action with live attempt and queue count updates
    const activePrompt = promptHookAction(hook.attempt, queueState.length, hook.maxAttempts);
    setActivePrompt(activePrompt);
    const action: HookAction = await activePrompt.promise;
    setActivePrompt(null);

    const client = getClient();

    // Get the current hook (may have been updated with a new attempt)
    const currentHook = client.getCurrentHook();
    const hookId = currentHook?.id || hook.id;

    switch (action) {
      case 'accept':
        client.sendAck(hookId, true);
        console.log(chalk.green('\n  ✓ Accepted — Hook marked as delivered\n'));
        break;

      case 'fail':
        client.sendAck(hookId, false, 'Manually rejected');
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

    // Show status based on queue state
    const currentQueueState = client.getQueueState();
    if (currentQueueState.length > 0) {
      console.log(chalk.cyan(`  Processing next hook... (${currentQueueState.length} remaining)\n`));
    } else {
      console.log(chalk.gray('  Waiting for hooks...\n'));
      setIsProcessing(false);
    }
  };
}
