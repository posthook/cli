import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import prompts from 'prompts';
import { getCLIConfig, AuthenticationError } from '../lib/api.js';
import { resolveApiKey, resolveApiHost, resolveTomlFilename } from '../lib/config.js';
import { loadToml, saveToml, apiResponseToToml } from '../lib/toml.js';
import { hasDiff, formatDiff } from '../lib/diff.js';
import type { ConfigCommandOptions } from '../types.js';

export async function pull(options: ConfigCommandOptions = {}): Promise<void> {
  const tomlFilename = resolveTomlFilename(options.config);
  const tomlPath = path.resolve(tomlFilename);

  if (!fs.existsSync(tomlPath)) {
    console.error(chalk.red(`\n  ✗ ${tomlFilename} not found. Run \`posthook init\` first.\n`));
    process.exitCode = 1;
    return;
  }

  let localConfig;
  try {
    localConfig = loadToml(tomlPath);
  } catch (err) {
    const error = err as Error;
    console.error(chalk.red(`\n  ✗ Failed to parse ${tomlFilename}: ${error.message}\n`));
    process.exitCode = 1;
    return;
  }

  const apiKey = resolveApiKey(options, localConfig.project);
  if (!apiKey) {
    console.error(chalk.red('\n  ✗ No API key found. Use --api-key or run `posthook init`.\n'));
    process.exitCode = 1;
    return;
  }

  const apiHost = resolveApiHost(options, localConfig.project);

  console.log(chalk.gray('\n  Fetching remote config...'));

  try {
    const remoteResp = await getCLIConfig(apiHost, apiKey);

    if (remoteResp.id !== localConfig.project) {
      console.error(chalk.red(`\n  ✗ Project mismatch: ${tomlFilename} is for project ${localConfig.project}, but the API key belongs to project ${remoteResp.id} ("${remoteResp.name}").\n`));
      process.exitCode = 1;
      return;
    }

    const remoteConfig = apiResponseToToml(remoteResp);

    if (!hasDiff(remoteConfig, localConfig)) {
      console.log(chalk.green('  ✓ Already up to date.\n'));
      return;
    }

    // Show diff (remote changes relative to local)
    console.log();
    console.log(chalk.cyan('  Changes from remote:'));
    console.log();
    console.log(formatDiff(remoteConfig, localConfig));

    // Confirm before overwriting local changes
    if (!options.nonInteractive) {
      const { confirmed } = await prompts({
        type: 'confirm',
        name: 'confirmed',
        message: 'Overwrite local changes with remote?',
        initial: true,
      });
      if (!confirmed) {
        console.log(chalk.gray('  Cancelled.\n'));
        return;
      }
    }

    // Overwrite local TOML with remote state
    saveToml(tomlPath, remoteConfig);
    console.log(chalk.green(`  ✓ Updated ${tomlFilename}\n`));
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
