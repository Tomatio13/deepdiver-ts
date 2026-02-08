import fs from 'node:fs/promises'
import path from 'node:path'

import { AGENT_ROOT, agentDir, memoriesDir } from './paths.js'

const BASE_INSTRUCTIONS = `You are Codex, a coding agent based on GPT-5.\n`

export interface AgentListItem {
  name: string
  dir: string
  complete: boolean
}

async function ensureBaseFiles(agentId: string): Promise<void> {
  await fs.mkdir(agentDir(agentId), { recursive: true })
  await fs.mkdir(memoriesDir(agentId), { recursive: true })

  const agentMd = path.join(agentDir(agentId), 'AGENT.md')
  try {
    await fs.access(agentMd)
  } catch {
    await fs.writeFile(agentMd, BASE_INSTRUCTIONS, 'utf-8')
  }
}

export async function listAgents(): Promise<AgentListItem[]> {
  try {
    const entries = await fs.readdir(AGENT_ROOT, { withFileTypes: true })
    const out: AgentListItem[] = []

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue
      }
      if (entry.name === 'subagents') {
        continue
      }

      const dir = path.join(AGENT_ROOT, entry.name)
      const agentMd = path.join(dir, 'AGENT.md')
      let complete = true
      try {
        await fs.access(agentMd)
      } catch {
        complete = false
      }

      out.push({
        name: entry.name,
        dir,
        complete,
      })
    }

    out.sort((a, b) => a.name.localeCompare(b.name))
    return out
  } catch {
    return []
  }
}

export async function resetAgent(agentId: string, sourceAgent?: string): Promise<string> {
  let prompt = BASE_INSTRUCTIONS
  let action = 'default'

  if (sourceAgent && sourceAgent.trim().length > 0) {
    const sourcePath = path.join(agentDir(sourceAgent), 'AGENT.md')
    prompt = await fs.readFile(sourcePath, 'utf-8')
    action = `contents of agent '${sourceAgent}'`
  }

  await fs.rm(agentDir(agentId), { recursive: true, force: true })
  await ensureBaseFiles(agentId)
  await fs.writeFile(path.join(agentDir(agentId), 'AGENT.md'), prompt, 'utf-8')

  return action
}
