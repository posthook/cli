import prompts from 'prompts';
import chalk from 'chalk';
import { saveConfig } from '../lib/config.js';
import { validateApiKey } from '../lib/api.js';
import type { LoginOptions } from '../types.js';

/** Validate API key format (legacy 32 hex chars or new phk_ prefix) */
export function validateApiKeyFormat(value: string): string | true {
  if (!value) {
    return 'API key is required';
  }
  // Legacy format: 32 hex characters
  if (/^[0-9a-f]{32}$/i.test(value)) return true;
  // New format: phk_<3 alphanumeric prefix>_<24 base62 chars>
  if (/^phk_[a-z0-9]{3}_[A-Za-z0-9]{24}$/.test(value)) return true;
  return 'Invalid API key format';
}

export async function login(options: LoginOptions = {}): Promise<void> {
  console.log(chalk.cyan('\n  Posthook Login\n'));

  const response = await prompts({
    type: 'password',
    name: 'apiKey',
    message: 'Enter your API key:',
    validate: validateApiKeyFormat
  });

  if (!response.apiKey) {
    console.log(chalk.yellow('\n  Login cancelled.\n'));
    return;
  }

  console.log(chalk.gray('\n  Validating API key...'));

  try {
    const apiHost = options.apiHost || 'https://api.posthook.io';
    const result = await validateApiKey(response.apiKey, apiHost);

    // Save config with API key and host if custom
    const config: { apiKey: string; apiHost?: string } = { apiKey: response.apiKey };
    if (options.apiHost) {
      config.apiHost = options.apiHost;
    }
    saveConfig(config);

    console.log(chalk.green(`\n  ✓ Logged in successfully!`));
    if (result.projectName) {
      console.log(chalk.gray(`    Project: ${result.projectName}\n`));
    } else {
      console.log();
    }
  } catch (err) {
    const error = err as Error;
    console.error(chalk.red(`\n  ✗ Login failed: ${error.message}\n`));
    process.exit(1);
  }
}
