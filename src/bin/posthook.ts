import { Command } from 'commander';
import chalk from 'chalk';
import { listen } from '../commands/listen.js';
import { login } from '../commands/login.js';
import { clearConfig } from '../lib/config.js';

// Injected at build time by tsup
declare const __VERSION__: string;

const program = new Command();

program
  .name('posthook')
  .description('Posthook CLI - Listen for webhook deliveries')
  .version(__VERSION__);

program
  .command('listen')
  .description('Listen for incoming hooks via WebSocket')
  .option('-k, --api-key <key>', 'API key (overrides stored key)')
  .option('-f, --forward <url>', 'Forward hooks to local HTTP endpoint (e.g., http://localhost:3000)')
  .option('-v, --verbose', 'Show full headers and body (forward mode only)')
  .option('--api-host <url>', 'Override API host (local development only)')
  .option('--debug <file>', 'Write debug log to file (e.g., --debug debug.log)')
  .action(listen);

program
  .command('login')
  .description('Store your API key')
  .option('--api-host <url>', 'API host (for development)')
  .action(login);

program
  .command('logout')
  .description('Clear stored credentials')
  .action(() => {
    clearConfig();
    console.log(chalk.green('\n  ✓ Logged out successfully.\n'));
  });

program.parse();
