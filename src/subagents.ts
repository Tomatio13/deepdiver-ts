import fs from 'node:fs/promises'
import path from 'node:path'

import { findProjectRoot } from './project.js'

export interface SubagentMetadata {
  name: string
  description: string
  path: string
  source: 'user' | 'project'
}

export interface SubagentDefinition {
  metadata: SubagentMetadata
  frontmatter: Record<string, string>
  body: string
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

function stripFrontmatter(content: string): string {
  const match = content.match(FRONTMATTER_RE)
  if (!match) {
    return content
  }
  return content.slice(match[0].length).trimStart()
}

function userSubagentsDir(): string {
  return path.join(process.env.HOME || '', '.deepdiver', 'subagents')
}

function projectSubagentsDir(): string | null {
  const projectRoot = findProjectRoot()
  return projectRoot ? path.join(projectRoot, '.deepdiver', 'subagents') : null
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

async function listFromDir(baseDir: string, source: 'user' | 'project'): Promise<SubagentMetadata[]> {
  try {
    const entries = await fs.readdir(baseDir, { withFileTypes: true })
    const out: SubagentMetadata[] = []

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) {
        continue
      }

      const mdPath = path.join(baseDir, entry.name)
      let content: string
      try {
        content = await fs.readFile(mdPath, 'utf-8')
      } catch {
        continue
      }

      const meta = parseFrontmatter(content)
      if (!meta.name || !meta.description) {
        continue
      }

      out.push({
        name: meta.name,
        description: meta.description,
        path: mdPath,
        source,
      })
    }

    return out
  } catch {
    return []
  }
}

export async function listSubagents(): Promise<SubagentMetadata[]> {
  const userDir = userSubagentsDir()
  const projectDir = projectSubagentsDir()

  const merged = new Map<string, SubagentMetadata>()

  for (const item of await listFromDir(userDir, 'user')) {
    merged.set(item.name, item)
  }

  if (projectDir) {
    for (const item of await listFromDir(projectDir, 'project')) {
      merged.set(item.name, item)
    }
  }

  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function getSubagent(name: string): Promise<SubagentMetadata | null> {
  const subagents = await listSubagents()
  return subagents.find((s) => s.name === name) ?? null
}

export async function getSubagentBody(name: string): Promise<string | null> {
  const subagent = await getSubagent(name)
  if (!subagent) {
    return null
  }

  try {
    const content = await fs.readFile(subagent.path, 'utf-8')
    return stripFrontmatter(content)
  } catch {
    return null
  }
}

export function validateSubagentName(name: string): string | null {
  if (!name || !name.trim()) {
    return 'cannot be empty'
  }
  if (name.includes('..')) {
    return "name cannot contain '..'"
  }
  if (name.startsWith('/') || name.startsWith('\\')) {
    return 'name cannot be an absolute path'
  }
  if (name.includes('/') || name.includes('\\')) {
    return 'name cannot contain path separators'
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    return 'name can only contain letters, numbers, hyphens, and underscores'
  }
  return null
}

export async function createSubagent(name: string, options?: { project?: boolean }): Promise<string> {
  const error = validateSubagentName(name)
  if (error) {
    throw new Error(`Invalid subagent name: ${error}`)
  }

  const project = options?.project === true
  const baseDir = project ? projectSubagentsDir() : userSubagentsDir()
  if (!baseDir) {
    throw new Error('Not in a project directory.')
  }

  await fs.mkdir(baseDir, { recursive: true })

  const filePath = path.join(baseDir, `${name}.md`)
  if (await pathExists(filePath)) {
    throw new Error(`Subagent already exists: ${filePath}`)
  }

  const template = `---\nname: ${name}\ndescription: [Describe when to use this subagent]\n# tools: file_read,file_write\n# enable_skills: true\n---\n\n# ${name}\n\n## Purpose\n\n[What this subagent does]\n\n## When to Use\n\n- [Scenario 1]\n- [Scenario 2]\n\n## Instructions\n\n[Step-by-step guidance, constraints, examples]\n`
  await fs.writeFile(filePath, template, 'utf-8')

  return filePath
}

export async function readSubagentDefinitionByName(name: string): Promise<SubagentDefinition | null> {
  const metadata = await getSubagent(name)
  if (!metadata) {
    return null
  }

  let content: string
  try {
    content = await fs.readFile(metadata.path, 'utf-8')
  } catch {
    return null
  }

  return {
    metadata,
    frontmatter: parseFrontmatter(content),
    body: stripFrontmatter(content),
  }
}
