export interface ParsedSubagentCommand {
  mode: 'run' | 'resume' | 'runs'
  name: string
  task: string
  runId?: string
  limit?: number
}

export function parseSubagentCommand(rest: string): ParsedSubagentCommand | null {
  const tokens = rest.trim().split(/\s+/).filter((t) => t.length > 0)
  if (tokens.length < 1) {
    return null
  }

  if (tokens[0] === 'runs') {
    if (tokens.length === 1) {
      return { mode: 'runs', name: '', task: '', limit: 20 }
    }
    if (tokens.length === 2) {
      const n = Number(tokens[1])
      if (Number.isInteger(n) && n > 0) {
        return { mode: 'runs', name: '', task: '', limit: n }
      }
      return null
    }
    return null
  }

  if (tokens[0] === 'run') {
    if (tokens.length < 3) {
      return null
    }
    const [, name, ...taskParts] = tokens
    return {
      mode: 'run',
      name,
      task: taskParts.join(' ').trim(),
    }
  }

  if (tokens[0] === 'resume') {
    if (tokens.length < 4) {
      return null
    }
    const [, runId, name, ...taskParts] = tokens
    return {
      mode: 'resume',
      runId,
      name,
      task: taskParts.join(' ').trim(),
    }
  }

  const [name, ...taskParts] = tokens
  return {
    mode: 'run',
    name,
    task: taskParts.join(' ').trim(),
  }
}
