import fs from 'fs';
import path from 'path';
import os from 'os';
import type { Config } from '../types.js';

// Honor XDG_CONFIG_HOME if set, otherwise use ~/.posthook
function getConfigDir(): string {
  const xdgConfigHome = process.env.XDG_CONFIG_HOME;
  if (xdgConfigHome) {
    return path.join(xdgConfigHome, 'posthook');
  }
  return path.join(os.homedir(), '.posthook');
}

const CONFIG_DIR = getConfigDir();
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export function loadConfig(): Config {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) as Config;
    }
  } catch {
    // Ignore errors, return empty config
  }
  return {};
}

export function saveConfig(config: Partial<Config>): void {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }

  const existing = loadConfig();
  const merged = { ...existing, ...config };

  fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2), {
    mode: 0o600 // Only owner can read/write
  });
}

export function clearConfig(): void {
  if (fs.existsSync(CONFIG_FILE)) {
    fs.unlinkSync(CONFIG_FILE);
  }
}

/** Resolve API key for a project UUID. Checks projects map first, then legacy fallback. */
export function getProjectApiKey(config: Config, projectId: string): string | undefined {
  return config.projects?.[projectId]?.apiKey ?? config.apiKey;
}

/** Store API key + signing key + name for a project UUID */
export function saveProjectAuth(projectId: string, apiKey: string, name: string, signingKey?: string, apiHost?: string): void {
  const config = loadConfig();

  if (!config.projects) {
    config.projects = {};
  }

  config.projects[projectId] = {
    apiKey,
    name,
    ...(signingKey ? { signingKey } : {}),
    ...(apiHost ? { apiHost } : {}),
  };

  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }

  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), {
    mode: 0o600
  });
}

/** Resolve API key using precedence: CLI flag > env var > project-specific > legacy */
export function resolveApiKey(options: { apiKey?: string }, projectId?: string): string | undefined {
  // 1. Explicit CLI flag (highest priority — intentional override)
  if (options.apiKey) {
    return options.apiKey;
  }
  // 2. Environment variable
  if (process.env.POSTHOOK_API_KEY) {
    return process.env.POSTHOOK_API_KEY;
  }
  // 3. Project-specific from config
  const config = loadConfig();
  if (projectId) {
    const projectKey = getProjectApiKey(config, projectId);
    if (projectKey) return projectKey;
  }
  // 4. Legacy fallback
  return config.apiKey;
}

/** Resolve TOML filename based on config name. No name = posthook.toml, with name = posthook.<name>.toml */
export function resolveTomlFilename(config?: string): string {
  return config ? `posthook.${config}.toml` : 'posthook.toml';
}

/** Resolve API host from options, project config, or default */
export function resolveApiHost(options: { apiHost?: string }, projectId?: string): string {
  if (options.apiHost) return options.apiHost;
  if (projectId) {
    const config = loadConfig();
    if (config.projects?.[projectId]?.apiHost) {
      return config.projects[projectId].apiHost!;
    }
  }
  return 'https://api.posthook.io';
}
