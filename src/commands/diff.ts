import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import { getCLIConfig, AuthenticationError } from '../lib/api.js';
import { resolveApiKey, resolveApiHost, resolveTomlFilename } from '../lib/config.js';
import { loadToml, apiResponseToToml } from '../lib/toml.js';
import { hasDiff, formatDiff } from '../lib/diff.js';
import type { ConfigCommandOptions } from '../types.js';

export async function diff(options: ConfigCommandOptions = {}): Promise<void> {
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

  console.log(chalk.gray('\n  Comparing local and remote config...'));

  try {
    const remoteResp = await getCLIConfig(apiHost, apiKey);

    if (remoteResp.id !== localConfig.project) {
      console.error(chalk.red(`\n  ✗ Project mismatch: ${tomlFilename} is for project ${localConfig.project}, but the API key belongs to project ${remoteResp.id} ("${remoteResp.name}").\n`));
      process.exitCode = 1;
      return;
    }

    const remoteConfig = apiResponseToToml(remoteResp);

    if (!hasDiff(localConfig, remoteConfig)) {
      console.log(chalk.green('  ✓ Already in sync.\n'));
      return;
    }

    // Show diff (local changes relative to remote)
    console.log();
    console.log(chalk.cyan('  Local changes (will be applied):'));
    console.log();
    console.log(formatDiff(localConfig, remoteConfig, remoteResp.sequences));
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
