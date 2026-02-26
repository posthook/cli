import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import { loadConfig, getProjectApiKey, resolveTomlFilename } from '../lib/config.js';
import { loadToml } from '../lib/toml.js';
import type { ConfigCommandOptions } from '../types.js';

export async function status(options: ConfigCommandOptions = {}): Promise<void> {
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

  const config = loadConfig();
  const projectData = config.projects?.[localConfig.project];
  const apiKey = getProjectApiKey(config, localConfig.project);

  console.log();
  console.log(chalk.bold('  Project'));
  console.log(chalk.gray(`    ID:     ${localConfig.project}`));
  console.log(chalk.gray(`    Name:   ${localConfig.name || '(not set)'}`));
  console.log(chalk.gray(`    Domain: ${localConfig.domain || '(not set)'}`));

  console.log();
  console.log(chalk.bold('  Auth'));
  if (apiKey) {
    const masked = apiKey.slice(0, 8) + '...' + apiKey.slice(-4);
    console.log(chalk.gray(`    API key:     ${masked}`));
  } else {
    console.log(chalk.yellow(`    API key:     (not configured)`));
  }

  if (projectData?.signingKey) {
    console.log(chalk.gray(`    Signing key: ${projectData.signingKey}`));
  } else {
    console.log(chalk.yellow(`    Signing key: (not stored — run \`posthook init\` to fetch)`));
  }

  console.log();
}
