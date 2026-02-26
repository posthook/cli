import { Command } from 'commander';
import chalk from 'chalk';
import { listen } from '../commands/listen.js';
import { login } from '../commands/login.js';
import { init } from '../commands/init.js';
import { pull } from '../commands/pull.js';
import { diff } from '../commands/diff.js';
import { apply } from '../commands/apply.js';
import { validate } from '../commands/validate.js';
import { status } from '../commands/status.js';
import { clearConfig } from '../lib/config.js';

// Injected at build time by tsup
declare const __VERSION__: string;

const program = new Command();

program
  .name('posthook')
  .description('Posthook CLI')
  .version(__VERSION__);

program
  .command('init')
  .description('Initialize PostHook in this directory')
  .option('-k, --api-key <key>', 'API key')
  .option('--api-host <url>', 'API host (for development)')
  .option('-c, --config <name>', 'Named config (e.g., dev, staging, cleanup)')
  .action(init);

program
  .command('pull')
  .description('Pull remote config into posthook.toml')
  .option('-k, --api-key <key>', 'API key (overrides stored key)')
  .option('--api-host <url>', 'API host (for development)')
  .option('-c, --config <name>', 'Named config (e.g., dev, staging, cleanup)')
  .option('--non-interactive', 'Skip confirmation prompts')
  .action(pull);

program
  .command('apply')
  .description('Apply posthook.toml to remote')
  .option('-k, --api-key <key>', 'API key (overrides stored key)')
  .option('--api-host <url>', 'API host (for development)')
  .option('-c, --config <name>', 'Named config (e.g., dev, staging, cleanup)')
  .option('--non-interactive', 'Skip confirmation prompts')
  .option('--dry-run', 'Show changes without applying')
  .action(apply);

program
  .command('diff')
  .description('Show differences between local and remote config')
  .option('-k, --api-key <key>', 'API key (overrides stored key)')
  .option('--api-host <url>', 'API host (for development)')
  .option('-c, --config <name>', 'Named config (e.g., dev, staging, cleanup)')
  .action(diff);

program
  .command('validate')
  .description('Validate posthook.toml without making API calls')
  .option('-c, --config <name>', 'Named config (e.g., dev, staging, cleanup)')
  .action(validate);

program
  .command('status')
  .description('Show project info and signing key')
  .option('-c, --config <name>', 'Named config (e.g., dev, staging, cleanup)')
  .action(status);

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
