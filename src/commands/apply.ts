import fs from 'fs';
import path from 'path';
import prompts from 'prompts';
import chalk from 'chalk';
import { getCLIConfig, updateCLIConfig, AuthenticationError, ValidationError } from '../lib/api.js';
import { resolveApiKey, resolveApiHost, resolveTomlFilename } from '../lib/config.js';
import { loadToml, tomlToApiRequest, apiResponseToToml } from '../lib/toml.js';
import { hasDiff, formatDiff, computeSequenceDiff } from '../lib/diff.js';
import type { ConfigCommandOptions } from '../types.js';

export async function apply(options: ConfigCommandOptions = {}): Promise<void> {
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
    // Fetch remote state
    const remoteResp = await getCLIConfig(apiHost, apiKey);

    // Guard: verify API key matches the project in posthook.toml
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

    // Show diff
    console.log();
    console.log(chalk.cyan('  Changes to apply:'));
    console.log();
    console.log(formatDiff(localConfig, remoteConfig, remoteResp.sequences));

    // Dry run stops here
    if (options.dryRun) {
      console.log(chalk.gray('  (dry run — no changes applied)\n'));
      return;
    }

    // Confirm unless non-interactive
    if (!options.nonInteractive) {
      const response = await prompts({
        type: 'confirm',
        name: 'confirm',
        message: 'Apply these changes?',
        initial: true,
      });

      if (!response.confirm) {
        console.log(chalk.yellow('\n  Cancelled.\n'));
        return;
      }
    }

    // Build update request
    const updateReq = tomlToApiRequest(localConfig);

    // Retention decrease requires explicit confirmation (permanently deletes data)
    const localDays = localConfig.retention?.days;
    const remoteDays = remoteResp.retention?.days;
    if (localDays !== undefined && remoteDays !== undefined && localDays < remoteDays) {
      if (!options.nonInteractive) {
        const retentionResponse = await prompts({
          type: 'confirm',
          name: 'confirm',
          message: `Reducing retention from ${remoteDays} to ${localDays} days will permanently delete older data. Continue?`,
          initial: false,
        });

        if (!retentionResponse.confirm) {
          console.log(chalk.yellow('\n  Cancelled.\n'));
          return;
        }
      }
      updateReq.retention = { ...updateReq.retention!, confirm: true };
    }

    // Sequence deletion confirmation
    const seqDiff = computeSequenceDiff(localConfig.sequences || [], remoteConfig.sequences || []);
    if (seqDiff.removed.length > 0 && !options.nonInteractive) {
      const names = seqDiff.removed.map(s => s.name).join(', ');
      const seqResponse = await prompts({
        type: 'confirm',
        name: 'confirm',
        message: `This will delete ${seqDiff.removed.length} sequence(s): ${names}. Continue?`,
        initial: false,
      });

      if (!seqResponse.confirm) {
        console.log(chalk.yellow('\n  Cancelled.\n'));
        return;
      }
    }

    // Apply
    console.log(chalk.gray('  Applying...'));
    await updateCLIConfig(apiHost, apiKey, updateReq);

    console.log(chalk.green('  ✓ Changes applied successfully.\n'));
  } catch (err) {
    if (err instanceof AuthenticationError) {
      console.error(chalk.red(`\n  ✗ ${err.message}\n`));
      process.exitCode = 1;
      return;
    }
    if (err instanceof ValidationError) {
      console.error(chalk.red(`\n  ✗ Validation failed:\n    ${err.message}\n`));
      process.exitCode = 1;
      return;
    }
    const error = err as Error;
    console.error(chalk.red(`\n  ✗ Failed: ${error.message}\n`));
    process.exitCode = 1;
  }
}
