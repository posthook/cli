import fs from 'fs';
import path from 'path';
import prompts from 'prompts';
import chalk from 'chalk';
import { getCLIConfig, AuthenticationError } from '../lib/api.js';
import { resolveApiHost, resolveTomlFilename, saveProjectAuth } from '../lib/config.js';
import { apiResponseToToml, loadTomlLenient, saveToml } from '../lib/toml.js';
import { validateApiKeyFormat } from './login.js';
import type { ConfigCommandOptions } from '../types.js';
import type { ProjectConfig } from '../lib/toml.js';

export async function init(options: ConfigCommandOptions = {}): Promise<void> {
  const tomlFilename = resolveTomlFilename(options.config);
  const tomlPath = path.resolve(tomlFilename);

  // Check if toml file already exists — merge or overwrite
  let existingConfig: Partial<ProjectConfig> | null = null;
  if (fs.existsSync(tomlPath)) {
    existingConfig = loadTomlLenient(tomlPath);

    if (existingConfig) {
      // Valid config found — offer merge (preserves local settings)
      const response = await prompts({
        type: 'select',
        name: 'action',
        message: `${tomlFilename} already exists.`,
        choices: [
          { title: 'Merge — inject project identity, keep local config', value: 'merge' },
          { title: 'Overwrite — replace entire file with remote config', value: 'overwrite' },
          { title: 'Cancel', value: 'cancel' },
        ],
        initial: 0,
      });

      if (!response.action || response.action === 'cancel') {
        console.log(chalk.yellow('\n  Cancelled.\n'));
        return;
      }

      if (response.action === 'overwrite') {
        existingConfig = null;
      }
    } else {
      // File exists but couldn't be parsed — confirm overwrite
      const response = await prompts({
        type: 'confirm',
        name: 'overwrite',
        message: `${tomlFilename} exists but could not be parsed. Overwrite?`,
        initial: false,
      });

      if (!response.overwrite) {
        console.log(chalk.yellow('\n  Cancelled.\n'));
        return;
      }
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

    // Build config: inject project identity, preserve local settings
    const remoteConfig = apiResponseToToml(configResp);

    let finalConfig: ProjectConfig;
    if (existingConfig) {
      // Merge: inject project UUID + name + domain from remote, keep everything else local
      finalConfig = {
        ...remoteConfig,              // start with remote as base (has project UUID)
        ...existingConfig,            // overlay local settings (retry, notifications, etc.)
        project: remoteConfig.project, // always use remote project UUID
        name: remoteConfig.name,       // project name comes from remote
        domain: remoteConfig.domain,   // domain comes from remote (requires verification)
      } as ProjectConfig;
      console.log(chalk.green(`  ✓ Merged — injected project identity, kept local config`));
    } else {
      finalConfig = remoteConfig;
    }

    saveToml(tomlPath, finalConfig);

    console.log(chalk.green(`  ✓ Created ${tomlFilename}`));
    if (configResp.signingKey) {
      console.log(chalk.gray(`    Signing key stored in ~/.posthook/config.json`));
    }
    console.log();
    console.log(chalk.gray('  Next steps:'));
    if (existingConfig) {
      console.log(chalk.gray('    - Run `posthook diff` to preview what will change on the remote'));
      console.log(chalk.gray('    - Run `posthook apply` to push your config to Posthook'));
    } else {
      console.log(chalk.gray(`    - Edit ${tomlFilename} to configure your project`));
      console.log(chalk.gray('    - Run `posthook diff` to see pending changes'));
      console.log(chalk.gray('    - Run `posthook apply` to apply changes'));
    }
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
