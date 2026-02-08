import os from 'node:os'
import path from 'node:path'

export const AGENT_ROOT = path.join(os.homedir(), '.deepdiver')

export function agentDir(agentId: string): string {
  return path.join(AGENT_ROOT, agentId)
}

export function memoriesDir(agentId: string): string {
  return path.join(agentDir(agentId), 'memories')
}
