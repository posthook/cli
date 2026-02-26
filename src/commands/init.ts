import fs from 'fs';
import path from 'path';
import prompts from 'prompts';
import chalk from 'chalk';
import { getCLIConfig, AuthenticationError } from '../lib/api.js';
import { resolveApiHost, resolveTomlFilename, saveProjectAuth } from '../lib/config.js';
import { apiResponseToToml, saveToml } from '../lib/toml.js';
import { validateApiKeyFormat } from './login.js';
import type { ConfigCommandOptions } from '../types.js';

export async function init(options: ConfigCommandOptions = {}): Promise<void> {
  const tomlFilename = resolveTomlFilename(options.config);
  const tomlPath = path.resolve(tomlFilename);

  // Check if toml file already exists
  if (fs.existsSync(tomlPath)) {
    const response = await prompts({
      type: 'confirm',
      name: 'overwrite',
      message: `${tomlFilename} already exists. Overwrite?`,
      initial: false,
    });

    if (!response.overwrite) {
      console.log(chalk.yellow('\n  Cancelled.\n'));
      return;
    }
  }

  // Get API key: from flag or prompt
  let apiKey = options.apiKey || process.env.POSTHOOK_API_KEY;

  if (!apiKey) {
    const response = await prompts({
      type: 'password',
      name: 'apiKey',
      message: 'Enter your API key:',
      validate: validateApiKeyFormat,
    });

    if (!response.apiKey) {
      console.log(chalk.yellow('\n  Cancelled.\n'));
      return;
    }

    apiKey = response.apiKey as string;
  }

  const resolvedKey = apiKey as string;
  const apiHost = resolveApiHost(options);

  console.log(chalk.gray('\n  Fetching project config...'));

  try {
    const configResp = await getCLIConfig(apiHost, resolvedKey);

    console.log(chalk.green(`  ✓ Authenticated — project '${configResp.name}' (${configResp.id})`));

    // Save API key + signing key to ~/.posthook/config.json under project UUID
    saveProjectAuth(
      configResp.id,
      resolvedKey,
      configResp.name,
      configResp.signingKey || undefined,
      options.apiHost,
    );

    // Convert API response to TOML and write
    const tomlConfig = apiResponseToToml(configResp);
    saveToml(tomlPath, tomlConfig);

    console.log(chalk.green(`  ✓ Created ${tomlFilename}`));
    if (configResp.signingKey) {
      console.log(chalk.gray(`    Signing key stored in ~/.posthook/config.json`));
    }
    console.log();
    console.log(chalk.gray('  Next steps:'));
    console.log(chalk.gray(`    - Edit ${tomlFilename} to configure your project`));
    console.log(chalk.gray('    - Run `posthook diff` to see pending changes'));
    console.log(chalk.gray('    - Run `posthook apply` to apply changes'));
    console.log();
  } catch (err) {
    if (err instanceof AuthenticationError) {
      console.error(chalk.red(`\n  ✗ ${err.message}\n`));
      process.exitCode = 1;
      return;
    }
    const error = err as Error;
    console.error(chalk.red(`\n  ✗ Failed: ${error.message}\n`));
    process.exitCode = 1;
  }
}
