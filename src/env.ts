import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import dotenv from 'dotenv'

import { findProjectRoot } from './project.js'

export function loadCliEnv(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const tsCliRoot = path.resolve(here, '..')
  const cwd = process.cwd()
  const projectRoot = findProjectRoot(cwd)

  const candidates = [
    path.join(cwd, '.env'),
    ...(projectRoot ? [path.join(projectRoot, '.env')] : []),
    path.join(tsCliRoot, '.env'),
  ].map((p) => path.resolve(p))

  const seen = new Set<string>()
  for (const envPath of candidates) {
    if (seen.has(envPath)) {
      continue
    }
    seen.add(envPath)

    if (!fs.existsSync(envPath)) {
      continue
    }
    // Match Python CLI behavior (python-dotenv override=True):
    // prefer .env values over pre-existing shell variables.
    dotenv.config({ path: envPath, override: true })
    return [envPath]
  }

  return []
}
