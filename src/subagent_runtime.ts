import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'

import { Agent } from '@strands-agents/sdk'

import type { AgentRuntime } from './agent.js'
import { getSubagent, getSubagentBody } from './subagents.js'

interface TranscriptEvent {
  ts: number
  role: 'user' | 'assistant'
  content: string
}

interface SubagentRunResult {
  runId: string
  output: string
  transcriptPath: string
}

export interface SubagentRunSummary {
  runId: string
  path: string
  updatedAt: number
  subagentName?: string
  lastTask?: string
}

function runsDir(home: string): string {
  return path.join(home, '.deepdiver', 'subagents', 'runs')
}

function transcriptPath(home: string, runId: string): string {
  return path.join(runsDir(home), `agent-${runId}.jsonl`)
}

function newRunId(): string {
  return crypto.randomBytes(6).toString('hex')
}

async function appendEvent(filePath: string, event: TranscriptEvent): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, 'utf-8')
}

async function readEvents(filePath: string): Promise<TranscriptEvent[]> {
  let raw: string
  try {
    raw = await fs.readFile(filePath, 'utf-8')
  } catch {
    return []
  }

  const events: TranscriptEvent[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) {
      continue
    }
    try {
      const parsed = JSON.parse(line) as TranscriptEvent
      if ((parsed.role === 'user' || parsed.role === 'assistant') && typeof parsed.content === 'string') {
        events.push(parsed)
      }
    } catch {
      // skip malformed line
    }
  }
  return events
}

async function readRunStartSubagent(filePath: string): Promise<string | undefined> {
  let raw: string
  try {
    raw = await fs.readFile(filePath, 'utf-8')
  } catch {
    return undefined
  }

  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) {
      continue
    }
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      if (
        parsed.event === 'run_start' &&
        typeof parsed.subagent === 'string' &&
        parsed.subagent.trim().length > 0
      ) {
        return parsed.subagent.trim()
      }
    } catch {
      // skip malformed line
    }
  }
  return undefined
}

function summarizeTask(text: string, maxLen = 120): string {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  if (lines.length === 0) {
    return ''
  }

  const picked = lines[lines.length - 1]
  if (picked.length <= maxLen) {
    return picked
  }
  return `${picked.slice(0, maxLen - 3)}...`
}

export async function listSubagentRuns(limit = 20): Promise<SubagentRunSummary[]> {
  const home = process.env.HOME || ''
  const dir = runsDir(home)

  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true, encoding: 'utf-8' })
  } catch {
    return []
  }

  const runs: SubagentRunSummary[] = []

  for (const entry of entries) {
    if (!entry.isFile()) {
      continue
    }
    if (!entry.name.startsWith('agent-') || !entry.name.endsWith('.jsonl')) {
      continue
    }

    const runId = entry.name.slice('agent-'.length, -'.jsonl'.length)
    const filePath = path.join(dir, entry.name)
    let stat
    try {
      stat = await fs.stat(filePath)
    } catch {
      continue
    }

    runs.push({
      runId,
      path: filePath,
      updatedAt: stat.mtimeMs,
    })
  }

  runs.sort((a, b) => b.updatedAt - a.updatedAt)
  const sliced = runs.slice(0, limit)

  for (const run of sliced) {
    const events = await readEvents(run.path)

    const runStartSubagent = await readRunStartSubagent(run.path)
    if (runStartSubagent) {
      run.subagentName = runStartSubagent
    }

    const meta = events.find((e) => e.role === 'assistant' && e.content.startsWith('[meta] '))
    if (meta) {
      const m = meta.content.match(/subagent=([^\s]+)/)
      if (m) {
        run.subagentName = m[1]
      }
    }

    const lastUser = [...events].reverse().find((e) => e.role === 'user')
    if (lastUser && lastUser.content.trim().length > 0) {
      run.lastTask = summarizeTask(lastUser.content.trim())
    }
  }

  return sliced
}

function buildPreviousConversation(events: TranscriptEvent[], maxTurns = 8): string {
  const recent = events.slice(-maxTurns)
  const lines = ['<previous_conversation>']
  for (const e of recent) {
    lines.push(`${e.role}: ${e.content}`)
  }
  lines.push('</previous_conversation>')
  return lines.join('\n')
}

function buildSubagentPrompt(runtime: AgentRuntime, subagentBody: string, previous?: string): string {
  const sections = [runtime.systemPrompt, `<subagent_memory>\n${subagentBody.trim()}\n</subagent_memory>`]
  if (previous && previous.trim().length > 0) {
    sections.push(previous)
  }
  return sections.join('\n\n')
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') {
    return content
  }
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (!block || typeof block !== 'object') {
          return ''
        }
        if ('text' in block && typeof (block as { text?: unknown }).text === 'string') {
          return String((block as { text: string }).text)
        }
        return JSON.stringify(block)
      })
      .filter((s) => s.length > 0)
      .join('\n')
  }
  return content == null ? '' : String(content)
}

export async function runSubagentTask(
  runtime: AgentRuntime,
  params: { name: string; task: string; resumeFrom?: string },
): Promise<SubagentRunResult> {
  const subagent = await getSubagent(params.name)
  if (!subagent) {
    throw new Error(`Subagent not found: ${params.name}`)
  }

  const body = await getSubagentBody(params.name)
  if (!body || body.trim().length === 0) {
    throw new Error(`Subagent has empty body: ${params.name}`)
  }

  const home = process.env.HOME || ''
  const runId = params.resumeFrom || newRunId()
  const filePath = transcriptPath(home, runId)

  if (!params.resumeFrom) {
    await appendEvent(filePath, {
      ts: Date.now(),
      role: 'assistant',
      content: `[meta] subagent=${subagent.name}`,
    })
  }

  let previous: string | undefined
  if (params.resumeFrom) {
    const events = await readEvents(filePath)
    if (events.length > 0) {
      previous = buildPreviousConversation(events)
    }
  }

  const systemPrompt = buildSubagentPrompt(runtime, body, previous)
  const subagentAgent = new Agent({
    model: runtime.model,
    tools: runtime.tools,
    systemPrompt,
  })

  await appendEvent(filePath, {
    ts: Date.now(),
    role: 'user',
    content: params.task,
  })

  const result = await subagentAgent.invoke(params.task)
  const output = contentToText(result.lastMessage?.content)

  await appendEvent(filePath, {
    ts: Date.now(),
    role: 'assistant',
    content: output,
  })

  return {
    runId,
    output,
    transcriptPath: filePath,
  }
}
