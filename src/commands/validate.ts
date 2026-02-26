import path from 'path';
import fs from 'fs';
import chalk from 'chalk';
import { loadToml } from '../lib/toml.js';
import { resolveTomlFilename } from '../lib/config.js';
import type { ConfigCommandOptions } from '../types.js';

export function validate(options: ConfigCommandOptions = {}): void {
  const tomlFilename = resolveTomlFilename(options.config);
  const tomlPath = path.resolve(tomlFilename);

  if (!fs.existsSync(tomlPath)) {
    console.error(chalk.red(`\n  ✗ ${tomlFilename} not found.\n`));
    process.exitCode = 1;
    return;
  }

  try {
    loadToml(tomlPath);
    console.log(chalk.green(`\n  ✓ ${tomlFilename} is valid.\n`));
  } catch (err) {
    const error = err as Error;
    console.error(chalk.red(`\n  ✗ ${tomlFilename}: ${error.message}\n`));
    process.exitCode = 1;
  }
}
