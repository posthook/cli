import readline from 'readline';
import chalk from 'chalk';
import type { HookAction } from '../types.js';

interface Choice {
  key: string;
  label: string;
  desc: string;
  value: HookAction;
}

export interface HookActionPrompt {
  promise: Promise<HookAction>;
  updateQueueCount: (count: number) => void;
  updateAttempt: (attempt: number, maxAttempts?: number) => void;
  cancel: (reason?: HookAction) => void;
}

export function promptHookAction(initialAttempt: number = 1, initialQueueCount: number = 0, initialMaxAttempts: number = 0): HookActionPrompt {
  let queueCount = initialQueueCount;
  let attemptHistory: number[] = [initialAttempt]; // Track all attempts
  let maxAttempts = initialMaxAttempts; // Track max attempts for "Final" indicator
  let blinkOn = true; // Current blink state - start on
  let blinkIntervalId: ReturnType<typeof setInterval> | null = null;
  let renderFn: (() => void) | null = null;
  let cancelFn: ((reason: HookAction) => void) | null = null;

  const promise = new Promise<HookAction>((resolve) => {
    let selectedIndex = 0;
    const choices: Choice[] = [
      { key: 'a', label: 'Accept', desc: 'Mark as delivered', value: 'accept' },
      { key: 'f', label: 'Fail', desc: 'Mark as failed (will retry)', value: 'fail' },
      { key: 's', label: 'Skip', desc: 'Skip (server will retry)', value: 'skip' }
    ];

    let rendered = false;

    // Total lines rendered: Attempt + empty + question + choices = choices.length + 3
    const totalLines = choices.length + 3;

    const render = (): void => {
      // Clear previous render if we've rendered before
      if (rendered) {
        process.stdout.write('\x1B[2K\x1B[1A'.repeat(totalLines));
      }
      rendered = true;

      // Build attempt display with history
      const currentAttempt = attemptHistory[attemptHistory.length - 1];
      const isFinalAttempt = maxAttempts > 0 && currentAttempt === maxAttempts;
      let attemptDisplay: string;
      if (attemptHistory.length > 1) {
        // Show history: gray previous attempts, highlight current (blink when new)
        const previousAttempts = attemptHistory.slice(0, -1).join(' → ');
        const current = blinkOn
          ? chalk.yellow.bold(String(currentAttempt))
          : String(currentAttempt);
        attemptDisplay = `${chalk.gray(previousAttempts + ' →')} ${current}`;
      } else {
        attemptDisplay = blinkOn
          ? chalk.yellow.bold(String(currentAttempt))
          : String(currentAttempt);
      }
      // Add "Final" indicator when on final attempt
      if (isFinalAttempt) {
        attemptDisplay += chalk.red.bold(' (Final)');
      }

      // Build queue indicator
      const queueIndicator = queueCount > 0
        ? chalk.cyan(` [${queueCount} waiting]`)
        : '';

      // Render attempt header line
      console.log(`  ${chalk.bold('Attempt:')}   ${attemptDisplay}`);
      console.log();

      console.log(chalk.cyan('  ? How do you want to respond?') + queueIndicator + chalk.gray(' (↑↓/A/F/S)'));
      choices.forEach((choice, i) => {
        const prefix = i === selectedIndex ? chalk.cyan('  ❯ ') : '    ';
        const label = i === selectedIndex ? chalk.cyan(choice.label) : choice.label;
        console.log(`${prefix}${label} ${chalk.gray('- ' + choice.desc)}`);
      });
    };

    // Store render function so we can call it from outside
    renderFn = render;

    readline.emitKeypressEvents(process.stdin);
    const wasRaw = process.stdin.isRaw;
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }

    const cleanup = (): void => {
      renderFn = null; // Disable external updates after cleanup
      cancelFn = null; // Disable external cancel after cleanup
      if (blinkIntervalId) {
        clearInterval(blinkIntervalId);
        blinkIntervalId = null;
      }
      if (process.stdin.isTTY) {
        process.stdin.setRawMode(wasRaw ?? false);
      }
      process.stdin.removeListener('keypress', onKeypress);
    };

    // Store cancel function for external cancellation (server timeout or hook exhausted)
    cancelFn = (reason: HookAction) => {
      cleanup();
      // Clear the prompt
      process.stdout.write('\x1B[2K\x1B[1A'.repeat(totalLines));

      // Build final attempt display with history
      const currentAttempt = attemptHistory[attemptHistory.length - 1];
      let attemptDisplay: string;
      if (attemptHistory.length > 1) {
        const previousAttempts = attemptHistory.slice(0, -1).join(' → ');
        attemptDisplay = `${chalk.gray(previousAttempts + ' →')} ${currentAttempt}`;
      } else {
        attemptDisplay = String(currentAttempt);
      }

      // Re-render attempt line and cancellation message
      console.log(`  ${chalk.bold('Attempt:')}   ${attemptDisplay}`);
      console.log();

      if (reason === 'hook_exhausted') {
        console.log(chalk.red('  ✗ Hook exhausted — All attempts failed'));
      } else {
        console.log(chalk.yellow('  ⏱ Server timed out'));
      }

      resolve(reason);
    };

    const submit = (value: HookAction): void => {
      cleanup();
      // Clear the prompt
      process.stdout.write('\x1B[2K\x1B[1A'.repeat(totalLines));
      const selected = choices.find(c => c.value === value)!;

      // Build final attempt display with history
      const currentAttempt = attemptHistory[attemptHistory.length - 1];
      let attemptDisplay: string;
      if (attemptHistory.length > 1) {
        const previousAttempts = attemptHistory.slice(0, -1).join(' → ');
        attemptDisplay = `${chalk.gray(previousAttempts + ' →')} ${currentAttempt}`;
      } else {
        attemptDisplay = String(currentAttempt);
      }

      // Show final state with queue count if any
      const queueIndicator = queueCount > 0
        ? chalk.cyan(` [${queueCount} waiting]`)
        : '';

      // Re-render attempt line and final answer
      console.log(`  ${chalk.bold('Attempt:')}   ${attemptDisplay}`);
      console.log();
      console.log(chalk.cyan('  ? How do you want to respond?') + chalk.gray(` ${selected.label}`) + queueIndicator);
      resolve(value);
    };

    const onKeypress = (str: string | undefined, key: readline.Key | undefined): void => {
      if (!key) return;

      // Handle Ctrl+C
      if (key.ctrl && key.name === 'c') {
        cleanup();
        console.log(chalk.yellow('\n\n  Cancelled.'));
        process.exit(0);
      }

      // Arrow keys
      if (key.name === 'up') {
        selectedIndex = (selectedIndex - 1 + choices.length) % choices.length;
        render();
        return;
      }

      if (key.name === 'down') {
        selectedIndex = (selectedIndex + 1) % choices.length;
        render();
        return;
      }

      if (key.name === 'return') {
        submit(choices[selectedIndex].value);
        return;
      }

      // Hotkeys (case insensitive)
      const hotkey = str?.toLowerCase();
      const match = choices.find(c => c.key === hotkey);
      if (match) {
        submit(match.value);
      }
    };

    process.stdin.on('keypress', onKeypress);
    render();

    // Start continuous blink - always blink the current attempt
    blinkIntervalId = setInterval(() => {
      blinkOn = !blinkOn;
      if (renderFn) {
        renderFn();
      }
    }, 400);
  });

  return {
    promise,
    updateQueueCount: (count: number) => {
      if (count !== queueCount) {
        queueCount = count;
        // Re-render if prompt is still active
        if (renderFn) {
          renderFn();
        }
      }
    },
    updateAttempt: (attempt: number, newMaxAttempts?: number) => {
      const currentAttempt = attemptHistory[attemptHistory.length - 1];
      // Update maxAttempts if provided (may come with new hook message)
      if (newMaxAttempts !== undefined && newMaxAttempts > 0) {
        maxAttempts = newMaxAttempts;
      }
      if (attempt !== currentAttempt) {
        attemptHistory.push(attempt);
        // Blink continues automatically - just re-render to show new attempt
        if (renderFn) {
          renderFn();
        }
      }
    },
    cancel: (reason: HookAction = 'server_timeout') => {
      if (cancelFn) {
        cancelFn(reason);
      }
    }
  };
}
