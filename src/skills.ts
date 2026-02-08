import fs from 'node:fs/promises'
import path from 'node:path'

import { AGENT_ROOT } from './paths.js'
import { findProjectRoot } from './project.js'

export interface SkillMetadata {
  name: string
  description: string
  path: string
  source: 'user' | 'project'
}

const FRONTMATTER_RE = /^---\s*\n([\s\S]*?)\n---\s*\n/

function parseFrontmatter(content: string): Record<string, string> {
  const match = content.match(FRONTMATTER_RE)
  if (!match) {
    return {}
  }

  const meta: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.+)$/)
    if (!kv) {
      continue
    }
    meta[kv[1]] = kv[2].trim()
  }

  return meta
}

async function listFromDir(baseDir: string, source: 'user' | 'project'): Promise<SkillMetadata[]> {
  try {
    const entries = await fs.readdir(baseDir, { withFileTypes: true })
    const skills: SkillMetadata[] = []

    for (const entry of entries) {
      // Support both real directories and symlinked skill directories.
      if (!entry.isDirectory() && !entry.isSymbolicLink()) {
        continue
      }

      const skillPath = path.join(baseDir, entry.name, 'SKILL.md')
      let content: string
      try {
        content = await fs.readFile(skillPath, 'utf-8')
      } catch {
        continue
      }

      const meta = parseFrontmatter(content)
      if (!meta.name || !meta.description) {
        continue
      }

      skills.push({
        name: meta.name,
        description: meta.description,
        path: skillPath,
        source,
      })
    }

    return skills
  } catch {
    return []
  }
}

export async function listSkills(agentId: string): Promise<SkillMetadata[]> {
  const userDir = path.join(AGENT_ROOT, agentId, 'skills')
  const projectRoot = findProjectRoot()
  const projectDir = projectRoot ? path.join(projectRoot, '.deepdiver', 'skills') : null

  const merged = new Map<string, SkillMetadata>()

  for (const skill of await listFromDir(userDir, 'user')) {
    merged.set(skill.name, skill)
  }

  if (projectDir) {
    for (const skill of await listFromDir(projectDir, 'project')) {
      merged.set(skill.name, skill)
    }
  }

  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function readSkill(agentId: string, name: string): Promise<SkillMetadata | null> {
  const skills = await listSkills(agentId)
  return skills.find((s) => s.name === name) ?? null
}
