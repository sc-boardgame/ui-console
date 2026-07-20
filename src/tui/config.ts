// Connection config persistence (plan FR-1.1/1.2): `sc-console.json` in the CWD wins,
// then `~/.config/sc-console/config.json`. Tokens are secrets — files are written 0600.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export interface SeatConfig {
  player: string
  token: string
}

export interface ConsoleConfig {
  baseUrl?: string
  seats?: SeatConfig[]
  adminToken?: string
}

export function configCandidates(cwd: string): string[] {
  return [join(cwd, 'sc-console.json'), join(homedir(), '.config', 'sc-console', 'config.json')]
}

export function loadConfig(explicitPath?: string, cwd = process.cwd()): {
  config: ConsoleConfig
  path: string | undefined
} {
  const candidates = explicitPath ? [explicitPath] : configCandidates(cwd)
  for (const path of candidates) {
    if (!existsSync(path)) continue
    try {
      const config = JSON.parse(readFileSync(path, 'utf8')) as ConsoleConfig
      return { config, path }
    } catch {
      // unreadable/corrupt config is ignored, not fatal
    }
  }
  return { config: {}, path: undefined }
}

export function saveConfig(config: ConsoleConfig, explicitPath?: string, cwd = process.cwd()): string {
  const path = explicitPath ?? configCandidates(cwd)[1]!
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  return path
}
