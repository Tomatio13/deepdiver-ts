#!/usr/bin/env bun
import { exec as execCallback } from 'node:child_process'
import readline from 'node:readline/promises'
import { performance } from 'node:perf_hooks'
import { stdin as input, stdout as output } from 'node:process'
import { promisify } from 'node:util'

import {
  createAgentFromRuntime,
  prepareAgentRuntime,
  type AgentRuntime,
  type AgentRuntimeInfo,
} from './agent.js'
import { BeforeToolCallEvent, TextBlock, ToolResultBlock } from '@strands-agents/sdk'
import { listAgents, resetAgent } from './agents.js'
import { loadCliEnv } from './env.js'
import { listSkills, readSkill } from './skills.js'
import { parseSubagentCommand } from './subagent_command.js'
import { listSubagentRuns, runSubagentTask } from './subagent_runtime.js'
import { createSubagent, listSubagents, readSubagentDefinitionByName } from './subagents.js'

interface CliArgs {
  agentId: string
  prompt?: string
  command?: 'list' | 'reset' | 'help' | 'subagents' | 'model' | 'mcp' | 'skills' | 'theme' | 'clear'
  resetSourceAgent?: string
  commandArgs: string[]
}

type ToolMode = 'full' | 'minimal' | 'auto'
type UiMode = 'readline' | 'opentui'

interface AgentCache {
  withTools?: ReturnType<typeof createAgentFromRuntime>
  withoutTools?: ReturnType<typeof createAgentFromRuntime>
}

interface InvokeHooks {
  onThinkingStart?: () => void
  onThinkingStop?: () => void
  onToolStart?: (name: string, input: unknown) => void
  onToolEnd?: (name: string, status: string, output?: unknown) => void
  onToolStream?: (data: unknown) => void
  onToolDenied?: (name: string, input: unknown) => void
  requestToolApproval?: (name: string, input: unknown) => Promise<boolean>
  isAutoApproveEnabled?: () => boolean
}

const exec = promisify(execCallback)
const THEME_NAMES = ['dark', 'white', 'gray', 'mono', 'monokai'] as const
type ThemeName = (typeof THEME_NAMES)[number]
let currentTheme: ThemeName = 'gray'
let runtimeAutoApprove = false

const DEEPDIVER_ASCII = `
 ██████╗  ███████╗ ███████╗ ██████╗      ██████╗  ██╗ ██╗   ██╗ ███████╗ ██████╗
 ██╔══██╗ ██╔════╝ ██╔════╝ ██╔══██╗     ██╔══██╗ ██║ ██║   ██║ ██╔════╝ ██╔══██╗
 ██║  ██║ █████╗   █████╗   ██████╔╝     ██║  ██║ ██║ ██║   ██║ █████╗   ██████╔╝
 ██║  ██║ ██╔══╝   ██╔══╝   ██╔═══╝      ██║  ██║ ██║ ╚██╗ ██╔╝ ██╔══╝   ██╔══██╗
 ██████╔╝ ███████╗ ███████╗ ██║          ██████╔╝ ██║  ╚████╔╝  ███████╗ ██║  ██║
 ╚═════╝  ╚══════╝ ╚══════╝ ╚═╝          ╚═════╝  ╚═╝   ╚═══╝   ╚══════╝ ╚═╝  ╚═╝
`

interface OpenTuiTheme {
  appBg: string
  panelBg: string
  panelBorder: string
  text: string
  muted: string
  accent: string
  headerBg: string
  headerText: string
  inputBg: string
  inputText: string
  inputFocusBg: string
  completionBg: string
  completionSelectedBg: string
  completionSelectedText: string
  completionDescription: string
  userBubbleBg: string
  userBubbleText: string
  userBubbleAccent: string
  assistantMeta: string
}

const OPEN_TUI_THEMES: Record<ThemeName, OpenTuiTheme> = {
  dark: {
    appBg: '#0f1320',
    panelBg: '#1a2137',
    panelBorder: '#3a4466',
    text: '#f2f5ff',
    muted: '#9eaad1',
    accent: '#ff78bf',
    headerBg: '#11172a',
    headerText: '#d7def8',
    inputBg: '#39415e',
    inputText: '#f6f8ff',
    inputFocusBg: '#47507a',
    completionBg: '#202844',
    completionSelectedBg: '#4e5b87',
    completionSelectedText: '#ffffff',
    completionDescription: '#b2bbe0',
    userBubbleBg: '#24304d',
    userBubbleText: '#ffffff',
    userBubbleAccent: '#ff84c9',
    assistantMeta: '#aab5de',
  },
  white: {
    appBg: '#f5f7fb',
    panelBg: '#ffffff',
    panelBorder: '#d6dbe8',
    text: '#1f2432',
    muted: '#65708f',
    accent: '#d13f8a',
    headerBg: '#eef2fb',
    headerText: '#2a3042',
    inputBg: '#f0f3fa',
    inputText: '#1f2432',
    inputFocusBg: '#e8edf9',
    completionBg: '#ffffff',
    completionSelectedBg: '#dfe8ff',
    completionSelectedText: '#1f2432',
    completionDescription: '#5f6b8a',
    userBubbleBg: '#e9effd',
    userBubbleText: '#1f2432',
    userBubbleAccent: '#d13f8a',
    assistantMeta: '#5f6b8a',
  },
  gray: {
    appBg: '#20232a',
    panelBg: '#2a2e36',
    panelBorder: '#434955',
    text: '#eceff4',
    muted: '#a4adbb',
    accent: '#f08f6a',
    headerBg: '#252932',
    headerText: '#e3e7ef',
    inputBg: '#3a3f49',
    inputText: '#f4f6fa',
    inputFocusBg: '#454b57',
    completionBg: '#313641',
    completionSelectedBg: '#596171',
    completionSelectedText: '#ffffff',
    completionDescription: '#b7bfce',
    userBubbleBg: '#3a404b',
    userBubbleText: '#f5f7fb',
    userBubbleAccent: '#f08f6a',
    assistantMeta: '#b8c0ce',
  },
  mono: {
    appBg: '#0e0e0e',
    panelBg: '#151515',
    panelBorder: '#363636',
    text: '#f1f1f1',
    muted: '#a7a7a7',
    accent: '#ffffff',
    headerBg: '#101010',
    headerText: '#e8e8e8',
    inputBg: '#1d1d1d',
    inputText: '#f4f4f4',
    inputFocusBg: '#252525',
    completionBg: '#1a1a1a',
    completionSelectedBg: '#3b3b3b',
    completionSelectedText: '#ffffff',
    completionDescription: '#b4b4b4',
    userBubbleBg: '#2a2a2a',
    userBubbleText: '#ffffff',
    userBubbleAccent: '#ffffff',
    assistantMeta: '#b4b4b4',
  },
  monokai: {
    appBg: '#19181f',
    panelBg: '#22212c',
    panelBorder: '#3d3a4f',
    text: '#f8f8f2',
    muted: '#b5b2c7',
    accent: '#ff79c6',
    headerBg: '#1d1c25',
    headerText: '#f1eef9',
    inputBg: '#2d2b3a',
    inputText: '#f8f8f2',
    inputFocusBg: '#373449',
    completionBg: '#282634',
    completionSelectedBg: '#4a4763',
    completionSelectedText: '#ffffff',
    completionDescription: '#c2bfce',
    userBubbleBg: '#343149',
    userBubbleText: '#f8f8f2',
    userBubbleAccent: '#ff79c6',
    assistantMeta: '#bfb9d7',
  },
}

interface CompletionSuggestion {
  name: string
  description: string
  insertText?: string
}

const SLASH_COMMAND_SUGGESTIONS: CompletionSuggestion[] = [
  { name: '/help', description: 'Show help' },
  { name: '/approve', description: 'Show current tool approval mode' },
  { name: '/approve on', description: 'Enable automatic tool approval' },
  { name: '/approve off', description: 'Disable automatic tool approval' },
  { name: '/model', description: 'Show resolved model configuration' },
  { name: '/mcp', description: 'Show MCP summary' },
  { name: '/mcp list', description: 'Show MCP server details' },
  { name: '/skills', description: 'Show skill list' },
  { name: '/skills <name|number>', description: 'Show selected skill metadata', insertText: '/skills ' },
  { name: '/theme', description: 'Show current theme' },
  { name: '/theme list', description: 'Show available themes' },
  { name: '/clear', description: 'Clear screen' },
  { name: '/subagents', description: 'Show subagent list' },
  { name: '/subagents runs', description: 'Show recent subagent runs' },
  { name: '/subagents <name> <task>', description: 'Run subagent with task', insertText: '/subagents ' },
  { name: '/subagents resume <run_id> <name> <task>', description: 'Resume subagent run' },
  { name: '/exit', description: 'Exit CLI' },
]

function getSlashCommandSuggestions(inputText: string): CompletionSuggestion[] {
  const value = inputText.trim()
  if (!value.startsWith('/')) {
    return []
  }
  if (value.includes('\n')) {
    return []
  }

  const normalized = value.toLowerCase()
  const list = SLASH_COMMAND_SUGGESTIONS.filter((item) => item.name.startsWith(normalized))
  if (list.length > 0) {
    return list
  }
  if (normalized === '/') {
    return SLASH_COMMAND_SUGGESTIONS
  }
  return []
}

function parseArgs(argv: string[]): CliArgs {
  let agentId = 'agent'
  let prompt: string | undefined
  let command: CliArgs['command']
  let resetSourceAgent: string | undefined
  const commandArgs: string[] = []

  if (argv[0] === 'list') {
    command = 'list'
  }

  if (argv[0] === 'reset') {
    command = 'reset'
  }

  if (argv[0] === 'help') {
    command = 'help'
  }

  if (argv[0] === 'subagents') {
    command = 'subagents'
  }

  if (argv[0] === 'model') {
    command = 'model'
  }

  if (argv[0] === 'mcp') {
    command = 'mcp'
  }

  if (argv[0] === 'skills') {
    command = 'skills'
  }

  if (argv[0] === 'theme') {
    command = 'theme'
  }

  if (argv[0] === 'clear') {
    command = 'clear'
  }

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (i === 0 && command) {
      continue
    }
    if ((token === '--agent' || token === '-a') && argv[i + 1]) {
      agentId = argv[i + 1]
      i += 1
      continue
    }
    if ((token === '--prompt' || token === '-p') && argv[i + 1]) {
      prompt = argv[i + 1]
      i += 1
      continue
    }
    if (token === '--target' && argv[i + 1]) {
      resetSourceAgent = argv[i + 1]
      i += 1
      continue
    }

    commandArgs.push(token)
  }

  return { agentId, prompt, command, resetSourceAgent, commandArgs }
}

function resolveToolModeFromEnv(): ToolMode {
  const value = (process.env.DEEPDIVER_TOOL_MODE || 'full').trim().toLowerCase()
  if (value === 'full' || value === 'minimal' || value === 'auto') {
    return value
  }
  return 'full'
}

function resolveUiMode(): UiMode {
  const value = (process.env.DEEPDIVER_UI || '').trim().toLowerCase()
  if (value === 'opentui') {
    return 'opentui'
  }
  if (value === 'readline') {
    return 'readline'
  }
  // Prefer OpenTUI by default and fallback later if unavailable.
  return 'opentui'
}

function isLatencyLogEnabled(): boolean {
  const value = (process.env.DEEPDIVER_LATENCY_LOG || '').trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes' || value === 'on'
}

function shouldUseTools(prompt: string, toolMode: ToolMode): boolean {
  if (toolMode === 'full') {
    return true
  }
  if (toolMode === 'minimal') {
    return false
  }

  const text = prompt.trim().toLowerCase()
  if (!text) {
    return false
  }

  const hints = [
    'mcp',
    'tool',
    'tools',
    'search',
    'fetch',
    'file',
    'files',
    'bash',
    'shell',
    'execute',
    'run',
    'subagent',
    'subagents',
    'weather',
    'event',
    'time',
    'today',
    'tomorrow',
    '天気',
    'イベント',
    '検索',
    '調べ',
    '実行',
    'ファイル',
    '時刻',
  ]
  return hints.some((hint) => text.includes(hint))
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') {
    return content
  }
  if (!Array.isArray(content)) {
    return ''
  }

  const parts: string[] = []
  for (const item of content) {
    if (typeof item === 'string') {
      parts.push(item)
      continue
    }
    if (!item || typeof item !== 'object') {
      continue
    }
    const record = item as Record<string, unknown>
    if (typeof record.text === 'string' && record.text.length > 0) {
      parts.push(record.text)
      continue
    }
    if (typeof record.input === 'string' && record.input.length > 0) {
      parts.push(record.input)
    }
  }

  return parts.join('\n')
}

function sanitizeAssistantText(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) {
    return ''
  }

  const lines = trimmed.split('\n')
  if (!lines[0]?.toLowerCase().startsWith('thinking:')) {
    return trimmed
  }

  let start = 1
  while (start < lines.length && lines[start].trim() !== '') {
    start += 1
  }
  while (start < lines.length && lines[start].trim() === '') {
    start += 1
  }

  const withoutThinking = lines.slice(start).join('\n').trim()
  return withoutThinking || trimmed
}

function renderMarkdownToTerminal(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let inCode = false

  for (const raw of lines) {
    const line = raw ?? ''
    if (line.trim().startsWith('```')) {
      inCode = !inCode
      out.push(inCode ? '--- code ---' : '--- /code ---')
      continue
    }

    if (inCode) {
      out.push(`    ${line}`)
      continue
    }

    let s = line
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    s = s.replace(/\*\*([^*]+)\*\*/g, '$1')
    s = s.replace(/__([^_]+)__/g, '$1')
    s = s.replace(/\*([^*]+)\*/g, '$1')
    s = s.replace(/_([^_]+)_/g, '$1')

    const heading = s.match(/^\s{0,3}(#{1,6})\s+(.+)\s*$/)
    if (heading) {
      out.push(`■ ${heading[2]}`)
      continue
    }
    if (/^\s*>\s?/.test(s)) {
      out.push(s.replace(/^\s*>\s?/, '│ '))
      continue
    }
    if (/^\s*[-*+]\s+/.test(s)) {
      out.push(s.replace(/^\s*[-*+]\s+/, '• '))
      continue
    }

    out.push(s)
  }

  return out.join('\n').trim()
}

function summarizeToolInput(input: unknown, maxLength = 120): string {
  try {
    const raw = typeof input === 'string' ? input : JSON.stringify(input)
    const normalized = raw.replace(/\s+/g, ' ').trim()
    if (normalized.length <= maxLength) {
      return normalized
    }
    return `${normalized.slice(0, maxLength - 3)}...`
  } catch {
    return String(input)
  }
}

function resolveAutoApproveFromEnv(): boolean {
  const v = (process.env.DEEPDIVER_AUTO_APPROVE || '').trim().toLowerCase()
  return v === '1' || v === 'true' || v === 'yes' || v === 'on'
}

function formatLogBlock(kind: 'you' | 'assistant' | 'system', body: string): string {
  const title = kind === 'you' ? 'You' : kind === 'assistant' ? 'Assistant' : 'System'
  const marker = kind === 'you' ? '▌' : kind === 'assistant' ? '│' : '·'
  const lines = body.trim().split('\n')
  const formatted = kind === 'system' ? [`${marker} ${title}`] : ['']
  for (const line of lines) {
    formatted.push(`${marker} ${line}`)
  }
  formatted.push('')
  return formatted.join('\n')
}

function formatAssistantBlock(body: string, modelId: string, elapsedMs: number): string {
  const seconds = (elapsedMs / 1000).toFixed(1)
  const lines = body.trim().split('\n')
  const formatted = ['']
  for (const line of lines) {
    formatted.push(`│ ${line}`)
  }
  formatted.push(`▪ Build · ${modelId} · ${seconds}s`)
  formatted.push('')
  return formatted.join('\n')
}

function printHelp(): void {
  console.log('Available commands:')
  console.log('  /help                          Show this help')
  console.log('  /approve                       Show tool approval mode')
  console.log('  /approve on|off                Toggle auto tool approval')
  console.log('  /model                         Show resolved model configuration')
  console.log('  /mcp                           Show MCP summary')
  console.log('  /mcp list                      Show MCP server details')
  console.log('  /skills                        Show skill list')
  console.log('  /skills <name|number>          Show selected skill metadata')
  console.log('  /theme                         Show current theme')
  console.log('  /theme list                    Show available themes')
  console.log('  /theme <name>                  Switch theme (metadata only)')
  console.log('  /clear                         Clear screen')
  console.log('  /subagents                     Show subagent list')
  console.log('  /subagents runs [limit]        Show recent subagent run IDs')
  console.log('  /subagents <name> <task>       Run subagent with task')
  console.log('  /subagents resume <run_id> <name> <task>   Resume subagent run')
  console.log('  /exit                          Exit CLI')
  console.log('')
  console.log('Env:')
  console.log('  DEEPDIVER_UI=readline|opentui            UI mode (default: opentui)')
  console.log('  DEEPDIVER_TOOL_MODE=auto|full|minimal   Control tool attachment mode (default: full)')
  console.log('  DEEPDIVER_VENDED_TOOLS=all|safe|none    Built-in Strands tools (default: all)')
  console.log('  DEEPDIVER_LATENCY_LOG=1                 Print per-request latency')
  console.log('  DEEPDIVER_THEME=dark|white|gray|mono|monokai')
  console.log('  DEEPDIVER_AUTO_APPROVE=1                Auto-approve all tool calls')
  console.log('  DEEPDIVER_BASH_TIMEOUT_MS=120000        Timeout for !<command>')
}

function printThemeInfo(mode?: string): void {
  if (!mode) {
    console.log(`Current theme: ${currentTheme}`)
    return
  }

  if (mode === 'list') {
    console.log(`Available themes: ${THEME_NAMES.join(', ')}`)
    return
  }

  if ((THEME_NAMES as readonly string[]).includes(mode)) {
    currentTheme = mode as ThemeName
    console.log(`Theme changed to: ${currentTheme}`)
    return
  }

  console.log(`Unknown theme: ${mode}`)
  console.log(`Available themes: ${THEME_NAMES.join(', ')}`)
}

function clearScreen(): void {
  process.stdout.write('\x1Bc')
}

function printModel(info: AgentRuntimeInfo): void {
  console.log('Model configuration:')
  console.log(`  provider: ${info.model.provider}`)
  console.log(`  modelId: ${info.model.modelId}`)
  if (info.model.baseUrl) {
    console.log(`  baseUrl: ${info.model.baseUrl}`)
  }
  if (typeof info.model.apiKeyConfigured === 'boolean') {
    console.log(`  apiKeyConfigured: ${info.model.apiKeyConfigured ? 'yes' : 'no'}`)
  }
  if (info.model.region) {
    console.log(`  region: ${info.model.region}`)
  }
  console.log(`  vendedToolsMode: ${info.vendedTools.mode}`)
  console.log(
    `  vendedToolsEnabled: ${info.vendedTools.enabled.length > 0 ? info.vendedTools.enabled.join(', ') : '(none)'}`,
  )
}

function formatError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }

  const messages: string[] = []
  const visited = new Set<unknown>()
  let current: unknown = error
  let depth = 0

  while (current instanceof Error && !visited.has(current) && depth < 5) {
    visited.add(current)
    messages.push(current.message)
    current = (current as { cause?: unknown }).cause
    depth += 1
  }

  return messages.filter((m) => m && m.length > 0).join(' <- ') || error.name
}

function printMcpSummary(info: AgentRuntimeInfo): void {
  const reports = info.mcp.reports
  const loaded = reports.filter((r) => r.status === 'loaded').length
  const failed = reports.filter((r) => r.status === 'error').length

  console.log('MCP summary:')
  console.log(`  configPath: ${info.mcp.configPath}`)
  console.log(`  configFound: ${info.mcp.configFound ? 'yes' : 'no'}`)
  if (info.mcp.configError) {
    console.log(`  configError: ${info.mcp.configError}`)
  }
  console.log(`  clientsLoaded: ${loaded}`)
  console.log(`  clientsFailed: ${failed}`)
  console.log(`  serversTotal: ${reports.length}`)
}

function printMcpList(info: AgentRuntimeInfo): void {
  printMcpSummary(info)

  if (info.mcp.reports.length === 0) {
    console.log('  (no servers)')
    return
  }

  console.log('MCP servers:')
  for (const report of info.mcp.reports) {
    const detail = report.message ? ` (${report.message})` : ''
    console.log(`  - ${report.name}: ${report.status} [${report.transport}]${detail}`)
  }
}

async function printSkills(agentId: string, maybeSelector?: string): Promise<void> {
  const skills = await listSkills(agentId)

  if (maybeSelector && maybeSelector.length > 0) {
    const asIndex = Number(maybeSelector)
    if (Number.isInteger(asIndex) && asIndex > 0) {
      if (skills.length === 0) {
        console.log('No skills found.')
        return
      }
      if (asIndex > skills.length) {
        console.log(`Skill index out of range: ${asIndex} (1-${skills.length})`)
        return
      }
      const skill = skills[asIndex - 1]
      console.log(`Skill: ${skill.name} [${skill.source}]`)
      console.log(`  description: ${skill.description}`)
      console.log(`  path: ${skill.path}`)
      return
    }

    const skill = await readSkill(agentId, maybeSelector)
    if (!skill) {
      console.log(`Skill not found: ${maybeSelector}`)
      return
    }

    console.log(`Skill: ${skill.name} [${skill.source}]`)
    console.log(`  description: ${skill.description}`)
    console.log(`  path: ${skill.path}`)
    return
  }

  if (skills.length === 0) {
    console.log('No skills found.')
    return
  }

  console.log('Available skills:')
  skills.forEach((skill, index) => {
    console.log(`  ${index + 1}. $${skill.name} [${skill.source}]`)
    console.log(`     ${skill.description}`)
    console.log(`     ${skill.path}`)
  })
}

async function printSubagents(): Promise<void> {
  const subagents = await listSubagents()
  if (subagents.length === 0) {
    console.log('No subagents found.')
    return
  }

  console.log('Available subagents:')
  subagents.forEach((s, index) => {
    console.log(`  ${index + 1}. ${s.name} [${s.source}]`)
    console.log(`     ${s.description}`)
    console.log(`     ${s.path}`)
  })
}

async function printSubagentRuns(limit = 20): Promise<void> {
  const runs = await listSubagentRuns(limit)
  if (runs.length === 0) {
    console.log('No subagent runs found.')
    return
  }

  console.log('Recent subagent runs:')
  for (const run of runs) {
    const date = new Date(run.updatedAt)
    const updatedAtIso = date.toISOString()
    const updatedAtLocal = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(date)
    console.log(`  - ${run.runId}`)
    console.log(`    updatedAtLocal: ${updatedAtLocal}`)
    console.log(`    updatedAtIso: ${updatedAtIso}`)
    if (run.subagentName) {
      console.log(`    subagent: ${run.subagentName}`)
    }
    if (run.lastTask) {
      console.log(`    lastTask: ${run.lastTask}`)
    }
    console.log(`    ${run.path}`)
  }
}

async function handleSlashCommand(
  command: string,
  runtime: AgentRuntime,
  agentId: string,
  hooks?: {
    onThemeChanged?: (theme: ThemeName) => void
  },
): Promise<boolean> {
  const trimmed = command.trim()

  if (trimmed === '/help') {
    printHelp()
    return true
  }

  if (trimmed === '/approve') {
    console.log(`Auto tool approval: ${runtimeAutoApprove ? 'on' : 'off'}`)
    return true
  }

  if (trimmed === '/approve on') {
    runtimeAutoApprove = true
    console.log('Auto tool approval: on')
    return true
  }

  if (trimmed === '/approve off') {
    runtimeAutoApprove = false
    console.log('Auto tool approval: off')
    return true
  }

  if (trimmed.startsWith('/approve ')) {
    console.log('Usage: /approve [on|off]')
    return true
  }

  if (trimmed === '/clear') {
    clearScreen()
    printWelcomeMessage()
    return true
  }

  if (trimmed === '/theme') {
    printThemeInfo()
    return true
  }

  if (trimmed === '/theme list') {
    printThemeInfo('list')
    return true
  }

  if (trimmed.startsWith('/theme ')) {
    const before = currentTheme
    const name = trimmed.replace('/theme ', '').trim().toLowerCase()
    printThemeInfo(name)
    if (before !== currentTheme) {
      hooks?.onThemeChanged?.(currentTheme)
    }
    return true
  }

  if (trimmed === '/model') {
    printModel(runtime.info)
    return true
  }

  if (trimmed === '/mcp') {
    printMcpSummary(runtime.info)
    return true
  }

  if (trimmed === '/mcp list') {
    printMcpList(runtime.info)
    return true
  }

  if (trimmed === '/skills') {
    await printSkills(agentId)
    return true
  }

  if (trimmed.startsWith('/skills ')) {
    const selector = trimmed.replace('/skills ', '').trim()
    await printSkills(agentId, selector)
    return true
  }

  if (trimmed === '/subagents' || trimmed === '/agents') {
    await printSubagents()
    return true
  }

  if (trimmed.startsWith('/subagents ')) {
    const rest = trimmed.replace('/subagents ', '').trim()
    const parsed = parseSubagentCommand(rest)
    if (!parsed) {
      console.log('Usage: /subagents <name> <task>')
      console.log('   or: /subagents runs [limit]')
      console.log('   or: /subagents resume <run_id> <name> <task>')
      return true
    }

    if (parsed.mode === 'runs') {
      await printSubagentRuns(parsed.limit ?? 20)
      return true
    }

    if (!parsed.name || !parsed.task) {
      console.log('Usage: /subagents <name> <task>')
      console.log('   or: /subagents runs [limit]')
      console.log('   or: /subagents resume <run_id> <name> <task>')
      return true
    }

    try {
      const result = await runSubagentTask(runtime, {
        name: parsed.name,
        task: parsed.task,
        resumeFrom: parsed.mode === 'resume' ? parsed.runId : undefined,
      })
      console.log(`Subagent run_id: ${result.runId}`)
      console.log(`Transcript: ${result.transcriptPath}`)
      console.log(result.output)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.log(message)
    }
    return true
  }

  return false
}

async function handleCommandMode(args: CliArgs): Promise<boolean> {
  if (args.command === 'help') {
    printHelp()
    return true
  }

  if (args.command === 'list') {
    const agents = await listAgents()
    if (agents.length === 0) {
      console.log('No agents found.')
      console.log('Agents will be created in ~/.deepdiver/ when first used.')
      return true
    }

    console.log('Available agents:')
    for (const agent of agents) {
      const suffix = agent.complete ? '' : ' (incomplete)'
      console.log(`  - ${agent.name}${suffix}`)
      console.log(`    ${agent.dir}`)
    }
    return true
  }

  if (args.command === 'reset') {
    const action = await resetAgent(args.agentId, args.resetSourceAgent)
    console.log(`Agent '${args.agentId}' reset to ${action}`)
    console.log(`Location: ${process.env.HOME || '~'}/.deepdiver/${args.agentId}`)
    return true
  }

  if (args.command === 'subagents') {
    const raw = args.commandArgs.join(' ').trim()
    if (!raw || raw === 'list') {
      await printSubagents()
      return true
    }

    if (raw.startsWith('create ')) {
      const tokens = raw.split(/\s+/).filter((t) => t.length > 0)
      if (tokens.length < 2) {
        console.log('Usage: subagents create <name> [--project]')
        return true
      }
      const name = tokens[1]
      const project = tokens.includes('--project')
      try {
        const filePath = await createSubagent(name, { project })
        console.log(`Subagent '${name}' created successfully!`)
        console.log(`Location: ${filePath}`)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.log(message)
      }
      return true
    }

    if (raw.startsWith('info ')) {
      const tokens = raw.split(/\s+/).filter((t) => t.length > 0)
      if (tokens.length < 2) {
        console.log('Usage: subagents info <name>')
        return true
      }
      const name = tokens[1]
      const def = await readSubagentDefinitionByName(name)
      if (!def) {
        console.log(`Subagent '${name}' not found.`)
        return true
      }
      console.log(`Subagent: ${def.metadata.name} [${def.metadata.source}]`)
      console.log(`Description: ${def.metadata.description}`)
      console.log(`Location: ${def.metadata.path}`)
      console.log('')
      console.log('Frontmatter:')
      console.log(JSON.stringify(def.frontmatter, null, 2))
      console.log('')
      console.log('Body:')
      console.log(def.body.trim() || '(empty)')
      return true
    }

    const parsed = parseSubagentCommand(raw)
    if (!parsed) {
      console.log('Usage: subagents [list]')
      console.log('   or: subagents runs [limit]')
      console.log('   or: subagents create <name> [--project]')
      console.log('   or: subagents info <name>')
      console.log('   or: subagents run <name> <task>')
      console.log('   or: subagents resume <run_id> <name> <task>')
      return true
    }

    if (parsed.mode === 'runs') {
      await printSubagentRuns(parsed.limit ?? 20)
      return true
    }

    if (!parsed.name || !parsed.task) {
      console.log('Usage: subagents run <name> <task>')
      console.log('   or: subagents resume <run_id> <name> <task>')
      return true
    }

    const runtime = await prepareAgentRuntime({ agentId: args.agentId })
    printMcpWarnings(runtime.info)
    try {
      const result = await runSubagentTask(runtime, {
        name: parsed.name,
        task: parsed.task,
        resumeFrom: parsed.mode === 'resume' ? parsed.runId : undefined,
      })
      console.log(`Subagent run_id: ${result.runId}`)
      console.log(`Transcript: ${result.transcriptPath}`)
      console.log(result.output)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.log(message)
    }
    return true
  }

  if (args.command === 'model') {
    const runtime = await prepareAgentRuntime({ agentId: args.agentId })
    printMcpWarnings(runtime.info)
    printModel(runtime.info)
    return true
  }

  if (args.command === 'mcp') {
    const runtime = await prepareAgentRuntime({ agentId: args.agentId })
    printMcpWarnings(runtime.info)
    const sub = args.commandArgs[0] ?? ''
    if (sub === 'list' || sub === '') {
      printMcpList(runtime.info)
    } else {
      console.log('Usage: mcp [list]')
    }
    return true
  }

  if (args.command === 'skills') {
    const selector = args.commandArgs.join(' ').trim()
    await printSkills(args.agentId, selector || undefined)
    return true
  }

  if (args.command === 'theme') {
    const value = args.commandArgs.join(' ').trim().toLowerCase()
    printThemeInfo(value || undefined)
    return true
  }

  if (args.command === 'clear') {
    clearScreen()
    return true
  }

  return false
}

function printMcpWarnings(info: AgentRuntimeInfo): void {
  const failedMcp = info.mcp.reports.filter((r) => r.status === 'error')
  if (info.mcp.configError) {
    console.warn(`[mcp] config parse error: ${info.mcp.configError}`)
  }
  for (const report of failedMcp) {
    console.warn(`[mcp] ${report.name}: ${report.message ?? 'failed to load'}`)
  }
}

async function invokeAgent(
  runtime: AgentRuntime,
  cache: AgentCache,
  prompt: string,
  toolMode: ToolMode,
  hooks?: InvokeHooks,
): Promise<{ text: string; elapsedMs: number; useTools: boolean }> {
  const useTools = shouldUseTools(prompt, toolMode)
  let agent = useTools ? cache.withTools : cache.withoutTools
  if (!agent) {
    agent = createAgentFromRuntime(runtime, { useTools })
    if (useTools) {
      cache.withTools = agent
    } else {
      cache.withoutTools = agent
    }
  }

  const start = performance.now()
  hooks?.onThinkingStart?.()
  let finalResult: { lastMessage?: { content?: unknown } } | undefined
  const deniedToolUseIds = new Set<string>()
  const patchedTools = new Map<{ stream?: unknown }, unknown>()
  const unregisterBeforeToolHook = agent.hooks.addCallback(BeforeToolCallEvent, async (event) => {
    const toolUseId = event.toolUse?.toolUseId
    const toolName = event.toolUse?.name ?? 'unknown_tool'
    const toolInput = event.toolUse?.input
    if (!toolUseId) {
      return
    }
    if (hooks?.isAutoApproveEnabled?.() ?? runtimeAutoApprove) {
      return
    }
    const ask = hooks?.requestToolApproval
    if (!ask) {
      return
    }
    const approved = await ask(toolName, toolInput)
    if (approved) {
      return
    }
    deniedToolUseIds.add(toolUseId)
    hooks?.onToolDenied?.(toolName, toolInput)

    const toolObj = event.tool as unknown as { stream?: unknown } | undefined
    if (!toolObj || typeof toolObj.stream !== 'function') {
      return
    }
    if (patchedTools.has(toolObj)) {
      return
    }

    const originalStream = toolObj.stream as unknown
    patchedTools.set(toolObj, originalStream)
    toolObj.stream = async function* (ctx: { toolUse?: { toolUseId?: string; name?: string } }) {
      const currentToolUseId = ctx?.toolUse?.toolUseId
      if (currentToolUseId && deniedToolUseIds.has(currentToolUseId)) {
        return new ToolResultBlock({
          toolUseId: currentToolUseId,
          status: 'error',
          content: [new TextBlock(`Tool execution denied by user: ${ctx?.toolUse?.name ?? toolName}`)],
        })
      }
      return yield* (originalStream as (c: unknown) => AsyncGenerator<unknown, unknown, undefined>)(ctx)
    }
  })
  try {
    for await (const event of agent.stream(prompt)) {
      const type = (event as { type?: string })?.type
      if (!type) {
        continue
      }
      if (type === 'beforeToolCallEvent') {
        const e = event as {
          toolUse?: { name?: string; input?: unknown }
        }
        hooks?.onToolStart?.(e.toolUse?.name ?? 'unknown_tool', e.toolUse?.input)
        continue
      }
      if (type === 'afterToolCallEvent') {
        const e = event as {
          toolUse?: { name?: string }
          result?: { status?: string; content?: unknown }
        }
        hooks?.onToolEnd?.(
          e.toolUse?.name ?? 'unknown_tool',
          e.result?.status ?? 'unknown',
          e.result?.content,
        )
        continue
      }
      if (type === 'toolStreamEvent') {
        hooks?.onToolStream?.((event as { data?: unknown }).data)
        continue
      }
      if (type === 'agentResult') {
        finalResult = event as { lastMessage?: { content?: unknown } }
      }
    }
  } finally {
    unregisterBeforeToolHook()
    for (const [toolObj, originalStream] of patchedTools.entries()) {
      toolObj.stream = originalStream
    }
    hooks?.onThinkingStop?.()
  }

  const result =
    finalResult ??
    ({
      lastMessage: agent.messages[agent.messages.length - 1],
    } as { lastMessage?: { content?: unknown } })
  const elapsedMs = Math.round(performance.now() - start)
  if (isLatencyLogEnabled()) {
    console.error(`[latency] ${useTools ? 'tools' : 'no-tools'} ${elapsedMs}ms`)
  }

  const text = extractTextFromContent(result.lastMessage?.content).trim()
  if (text.length > 0) {
    return {
      text: sanitizeAssistantText(text),
      elapsedMs,
      useTools,
    }
  }
  return {
    text: sanitizeAssistantText(String(result.lastMessage?.content ?? '')),
    elapsedMs,
    useTools,
  }
}

async function runShellCommand(line: string): Promise<void> {
  const command = line.trim().replace(/^!+/, '').trim()
  if (!command) {
    console.log('Usage: !<shell-command>')
    return
  }

  try {
    const { stdout, stderr } = await exec(command, {
      timeout: Number(process.env.DEEPDIVER_BASH_TIMEOUT_MS || 120000),
      maxBuffer: 1024 * 1024 * 8,
      shell: process.env.SHELL || '/bin/sh',
    })
    if (stdout && stdout.length > 0) {
      process.stdout.write(stdout)
      if (!stdout.endsWith('\n')) {
        process.stdout.write('\n')
      }
    }
    if (stderr && stderr.length > 0) {
      process.stderr.write(stderr)
      if (!stderr.endsWith('\n')) {
        process.stderr.write('\n')
      }
    }
  } catch (error) {
    const message = formatError(error)
    console.error(`shell failed: ${message}`)
  }
}

function formatConsoleArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === 'string') {
        return arg
      }
      try {
        return JSON.stringify(arg, null, 2)
      } catch {
        return String(arg)
      }
    })
    .join(' ')
}

async function captureConsoleOutput<T>(fn: () => Promise<T> | T): Promise<{ result: T; output: string }> {
  const chunks: string[] = []
  const originalLog = console.log
  const originalWarn = console.warn
  const originalError = console.error

  console.log = (...args: unknown[]) => {
    chunks.push(formatConsoleArgs(args))
  }
  console.warn = (...args: unknown[]) => {
    chunks.push(formatConsoleArgs(args))
  }
  console.error = (...args: unknown[]) => {
    chunks.push(formatConsoleArgs(args))
  }

  try {
    const result = await fn()
    return { result, output: chunks.join('\n') }
  } finally {
    console.log = originalLog
    console.warn = originalWarn
    console.error = originalError
  }
}

async function runOpenTuiSession(
  runtime: AgentRuntime,
  args: CliArgs,
  toolMode: ToolMode,
  cache: AgentCache,
): Promise<void> {
  let opentui: any
  try {
    opentui = await import('@opentui/core')
  } catch (error) {
    console.error(`opentui unavailable: ${formatError(error)}`)
    console.error('Falling back to readline UI. For OpenTUI, run with Bun runtime.')
    await runReadlineSession(runtime, args, toolMode, cache)
    return
  }

  const renderer = await opentui.createCliRenderer({
    exitOnCtrlC: true,
    useMouse: true,
    debounceDelay: 24,
    targetFps: 12,
    maxFps: 20,
  })
  try {
    renderer.setCursorStyle('line', false)
  } catch {
    // noop: older runtimes may not expose this API
  }
  // Some terminals keep blinking cursor despite renderer settings.
  // Force steady bar cursor while TUI is active.
  try {
    output.write('\u001b[?12l\u001b[6 q')
  } catch {
    // ignore terminal capability issues
  }

  const root = renderer.root
  const container = new opentui.BoxRenderable(renderer, {
    width: '100%',
    height: '100%',
    flexDirection: 'column',
    padding: 0,
    gap: 0,
    border: false,
  })
  const headerBar = new opentui.BoxRenderable(renderer, {
    width: '100%',
    height: 2,
    minHeight: 2,
    maxHeight: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingLeft: 1,
    paddingRight: 1,
    border: false,
  })
  const headerTitleText = new opentui.TextRenderable(renderer, {
    content: 'DEEP DIVER',
  })
  const headerClockText = new opentui.TextRenderable(renderer, {
    content: '--:--:--',
  })
  const outputPanel = new opentui.BoxRenderable(renderer, {
    width: '100%',
    flexGrow: 1,
    minHeight: 10,
    buffered: true,
    paddingLeft: 0,
    paddingRight: 0,
    paddingTop: 0,
    paddingBottom: 0,
    border: false,
    overflow: 'hidden',
  })
  const historyScroll = new opentui.ScrollBoxRenderable(renderer, {
    width: '100%',
    height: '100%',
    flexGrow: 1,
    buffered: true,
    scrollY: true,
    scrollX: false,
    stickyScroll: true,
    stickyStart: 'bottom',
    viewportCulling: true,
    rootOptions: {
      width: '100%',
      height: '100%',
      border: false,
    },
    contentOptions: {
      width: '100%',
      flexDirection: 'column',
      paddingLeft: 1,
      paddingRight: 1,
      paddingTop: 1,
      paddingBottom: 1,
      gap: 0,
    },
  })
  let outputPinnedToBottom = false
  const scrollOutput = (delta: number): void => {
    historyScroll.scrollBy(delta, 'step')
    const bottom = historyScroll.scrollHeight - historyScroll.height
    outputPinnedToBottom = historyScroll.scrollTop >= Math.max(0, bottom - 1)
  }
  const completionView = new opentui.BoxRenderable(renderer, {
    width: '100%',
    height: 14,
    minHeight: 8,
    maxHeight: 18,
    flexDirection: 'column',
    paddingLeft: 1,
    paddingRight: 1,
    paddingTop: 1,
    paddingBottom: 1,
    border: true,
    borderStyle: 'single',
    title: 'Command suggestions',
    titleAlignment: 'left',
    visible: false,
  })
  const completionHintView = new opentui.TextRenderable(renderer, {
    width: '100%',
    content: 'Up/Down: move  Tab/Enter: apply  Esc: close',
  })
  const completionListView = new opentui.TextRenderable(renderer, {
    width: '100%',
    flexGrow: 1,
    wrapMode: 'none',
    content: '',
  })
  const approvalView = new opentui.BoxRenderable(renderer, {
    width: '100%',
    minHeight: 4,
    maxHeight: 6,
    paddingLeft: 1,
    paddingRight: 1,
    paddingTop: 0,
    paddingBottom: 0,
    border: true,
    borderStyle: 'single',
    title: 'Tool approval',
    titleAlignment: 'left',
    visible: false,
  })
  const approvalTextView = new opentui.TextRenderable(renderer, {
    width: '100%',
    wrapMode: 'word',
    content: '',
  })
  let completionSuggestions: CompletionSuggestion[] = []
  let completionIndex = 0
  let completionRequestId = 0
  let pendingToolApprovalResolve: ((approved: boolean) => void) | null = null
  let skillCache: Awaited<ReturnType<typeof listSkills>> | null = null
  const loadSkillsForCompletion = async (): Promise<Awaited<ReturnType<typeof listSkills>>> => {
    if (skillCache) {
      return skillCache
    }
    try {
      skillCache = await listSkills(args.agentId)
      return skillCache
    } catch {
      skillCache = []
      return skillCache
    }
  }
  const renderCompletionPanel = (): void => {
    if (completionSuggestions.length === 0) {
      completionListView.content = ''
      return
    }
    const maxRows = 16
    const rows = completionSuggestions.slice(0, maxRows)
    const nameWidth = Math.max(8, ...rows.map((x) => x.name.length)) + 2
    const lines = rows.map((item, idx) => {
      const marker = idx === completionIndex ? '> ' : '  '
      const left = item.name.padEnd(nameWidth, ' ')
      return `${marker}${left}${item.description}`
    })
    completionListView.content = lines.join('\n')
  }
  const moveCompletion = (delta: number): void => {
    if (completionSuggestions.length === 0) {
      return
    }
    const size = completionSuggestions.length
    completionIndex = (completionIndex + delta + size) % size
    renderCompletionPanel()
  }
  const getSelectedCompletion = (): string => {
    if (completionSuggestions.length === 0) {
      return ''
    }
    const selected = completionSuggestions[completionIndex]
    return selected?.insertText ?? selected?.name ?? ''
  }
  const composerBox = new opentui.BoxRenderable(renderer, {
    width: '100%',
    minHeight: 4,
    maxHeight: 10,
    paddingLeft: 1,
    paddingRight: 1,
    paddingTop: 0,
    paddingBottom: 0,
    border: true,
    borderStyle: 'single',
    titleAlignment: 'left',
    title: 'Input',
  })
  let inputView: any
  inputView = new opentui.TextareaRenderable(renderer, {
    width: '100%',
    height: 4,
    minHeight: 3,
    maxHeight: 8,
    wrapMode: 'word',
    placeholder:
      'Type message, slash command, or !shell command\nEnter: send | Ctrl+J: newline | Tab: apply command',
    keyBindings: [
      { name: 'return', action: 'submit' },
      { name: 'linefeed', action: 'newline' },
      { name: 'return', shift: true, action: 'newline' },
      { name: 'linefeed', shift: true, action: 'newline' },
      { name: 'return', alt: true, action: 'newline' },
      { name: 'linefeed', alt: true, action: 'newline' },
    ],
    cursorStyle: { style: 'line', blinking: false },
    onKeyDown: (key: any) => {
      const keyName = String(key.name || '').toLowerCase()
      const ctrlPressed = Boolean(key.ctrl || key.control)
      if (pendingToolApprovalResolve) {
        const k = keyName
        const approve = k === 'y' || k === 'return' || k === 'linefeed'
        const deny = k === 'n' || k === 'escape'
        if (approve || deny) {
          const resolver = pendingToolApprovalResolve
          pendingToolApprovalResolve = null
          approvalView.visible = false
          resolver(approve)
          inputView.focus()
          key.preventDefault()
          return
        }
        key.preventDefault()
        return
      }
      if (keyName === 'pageup' || keyName === 'prior') {
        scrollOutput(-Math.max(4, Math.floor(Math.max(10, historyScroll.height) * 0.8)))
        key.preventDefault()
        return
      }
      if (keyName === 'pagedown' || keyName === 'next') {
        scrollOutput(Math.max(4, Math.floor(Math.max(10, historyScroll.height) * 0.8)))
        key.preventDefault()
        return
      }
      if (ctrlPressed && keyName === 'up') {
        scrollOutput(-3)
        key.preventDefault()
        return
      }
      if (ctrlPressed && keyName === 'down') {
        scrollOutput(3)
        key.preventDefault()
        return
      }

      if (ctrlPressed && (keyName === 'j' || keyName === 'linefeed')) {
        inputView.newLine()
        key.preventDefault()
        return
      }

      if (completionView.visible) {
        if (
          (key.name === 'return' || key.name === 'linefeed') &&
          !key.alt &&
          !key.option &&
          !key.meta &&
          !key.shift &&
          !ctrlPressed
        ) {
          applySelectedCompletion()
          key.preventDefault()
          return
        }

        if (
          (key.name === 'up' || key.name === 'down') &&
          !key.alt &&
          !key.option &&
          !key.meta &&
          !key.shift &&
          !ctrlPressed
        ) {
          if (key.name === 'up') {
            moveCompletion(-1)
          } else {
            moveCompletion(1)
          }
          key.preventDefault()
          return
        }

        if (key.name === 'tab') {
          applySelectedCompletion()
          key.preventDefault()
          return
        }

        if (key.name === 'escape') {
          completionView.visible = false
          key.preventDefault()
          return
        }
      }

      if (key.name === 'return' || key.name === 'linefeed') {
        const multiline = Boolean(key.alt || key.option || key.meta || key.shift)
        if (multiline) {
          inputView.newLine()
        } else {
          outputPinnedToBottom = true
          inputView.submit()
        }
        key.preventDefault()
        return
      }

      // Textarea has no value-change event, so update completion after key processing.
      scheduleCompletionUpdate()
    },
  })
  const footerBar = new opentui.BoxRenderable(renderer, {
    width: '100%',
    height: 1,
    minHeight: 1,
    maxHeight: 1,
    paddingLeft: 1,
    paddingRight: 1,
    border: false,
  })
  const footerText = new opentui.TextRenderable(renderer, {
    width: '100%',
    content: '',
  })

  const modelId = runtime.info.model.modelId || 'unknown'
  let processing = false
  interface HistoryEntry {
    kind: 'you' | 'assistant' | 'system' | 'banner' | 'welcome'
    body: string
    elapsedMs?: number
  }
  let activeTheme = OPEN_TUI_THEMES[currentTheme]
  const updateHeaderClock = (): void => {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    const ss = String(now.getSeconds()).padStart(2, '0')
    headerClockText.content = `${hh}:${mm}:${ss}`
  }
  let headerClockTimer: ReturnType<typeof setInterval> | undefined
  let footerStatus = 'idle'
  const updateFooter = (): void => {
    footerText.content = `Build ${modelId} | theme:${currentTheme} | ${footerStatus} | esc interrupt`
  }
  const setThinking = (active: boolean): void => {
    if (!active) {
      footerStatus = 'idle'
      updateFooter()
      scheduleRenderHistory()
      return
    }
    footerStatus = 'Thinking...'
    updateFooter()
    scheduleRenderHistory()
  }
  const applyTheme = (themeName: ThemeName): void => {
    const theme = OPEN_TUI_THEMES[themeName]
    activeTheme = theme
    container.backgroundColor = theme.appBg
    headerBar.backgroundColor = theme.headerBg
    headerTitleText.backgroundColor = theme.headerBg
    headerTitleText.textColor = theme.headerText
    headerClockText.backgroundColor = theme.headerBg
    headerClockText.textColor = theme.headerText
    outputPanel.backgroundColor = theme.panelBg
    historyScroll.backgroundColor = theme.panelBg
    historyScroll.content.backgroundColor = theme.panelBg

    completionView.backgroundColor = theme.completionBg
    completionView.borderColor = theme.panelBorder
    completionView.focusedBorderColor = theme.accent
    completionHintView.backgroundColor = theme.completionBg
    completionHintView.textColor = theme.muted
    completionListView.backgroundColor = theme.completionBg
    completionListView.textColor = theme.text

    approvalView.backgroundColor = theme.completionBg
    approvalView.borderColor = theme.panelBorder
    approvalView.focusedBorderColor = theme.accent
    approvalTextView.backgroundColor = theme.completionBg
    approvalTextView.textColor = theme.text

    composerBox.backgroundColor = theme.inputBg
    composerBox.borderColor = theme.panelBorder
    composerBox.focusedBorderColor = theme.accent
    inputView.backgroundColor = theme.inputBg
    inputView.textColor = theme.inputText
    inputView.focusedBackgroundColor = theme.inputBg
    inputView.focusedTextColor = theme.inputText
    inputView.placeholderColor = theme.muted

    footerBar.backgroundColor = theme.headerBg
    footerText.backgroundColor = theme.headerBg
    footerText.textColor = theme.muted
    updateFooter()
  }

  root.add(container)
  container.add(headerBar)
  headerBar.add(headerTitleText)
  headerBar.add(headerClockText)
  container.add(outputPanel)
  outputPanel.add(historyScroll)
  container.add(completionView)
  completionView.add(completionHintView)
  completionView.add(completionListView)
  container.add(approvalView)
  approvalView.add(approvalTextView)
  container.add(composerBox)
  composerBox.add(inputView)
  container.add(footerBar)
  footerBar.add(footerText)
  updateHeaderClock()
  headerClockTimer = setInterval(updateHeaderClock, 1000)
  applyTheme(currentTheme)
  inputView.focus()

  const history: HistoryEntry[] = [
    { kind: 'banner', body: DEEPDIVER_ASCII.trimEnd() },
    {
      kind: 'welcome',
      body: `... Ready to Innovation! What would you like to create?\nWorking directory: ${process.cwd()}\nTheme: ${currentTheme}`,
    },
  ]
  const MAX_HISTORY_ENTRIES = 60
  const MAX_VISIBLE_HISTORY_ENTRIES = 12
  const MAX_ASSISTANT_RENDER_LINES = 80
  const MAX_ASSISTANT_RENDER_CHARS = 3000
  let renderedHistoryCount = 0
  let renderedHistoryStart = 0
  const clearHistoryNodes = (): void => {
    for (const child of [...historyScroll.getChildren()]) {
      historyScroll.remove(child.id)
    }
    renderedHistoryCount = 0
    renderedHistoryStart = 0
  }
  const addText = (
    parent: any,
    content: string,
    opts?: { fg?: string; bg?: string; marginTop?: number; marginBottom?: number },
  ): void => {
    parent.add(
      new opentui.TextRenderable(renderer, {
        width: '100%',
        wrapMode: 'word',
        content,
        fg: opts?.fg ?? activeTheme.text,
        bg: opts?.bg,
        marginTop: opts?.marginTop,
        marginBottom: opts?.marginBottom,
      }),
    )
  }
  const addHistoryEntry = (entry: HistoryEntry): void => {
    if (entry.kind === 'you') {
      const outer = new opentui.BoxRenderable(renderer, {
        width: '100%',
        marginTop: 1,
        border: ['left'],
        borderColor: activeTheme.userBubbleAccent,
      })
      const body = new opentui.BoxRenderable(renderer, {
        width: '100%',
        paddingLeft: 1,
        paddingRight: 1,
        paddingTop: 0,
        paddingBottom: 0,
        backgroundColor: activeTheme.userBubbleBg,
      })
      addText(body, entry.body, { fg: activeTheme.userBubbleText, bg: activeTheme.userBubbleBg })
      outer.add(body)
      historyScroll.add(outer)
      return
    }

    if (entry.kind === 'assistant') {
      const outer = new opentui.BoxRenderable(renderer, {
        width: '100%',
        marginTop: 1,
        border: ['left'],
        borderColor: activeTheme.muted,
        paddingLeft: 1,
      })
      const lines = markdownToStyledLines(entry.body)
      // Keep node count low: render assistant body as a single text node.
      const normalizedLines = lines.map((line) => line.text)
      const clippedByLine =
        normalizedLines.length > MAX_ASSISTANT_RENDER_LINES
          ? normalizedLines.slice(0, MAX_ASSISTANT_RENDER_LINES)
          : normalizedLines
      let normalized = clippedByLine.join('\n')
      let clipped = clippedByLine.length < normalizedLines.length
      if (normalized.length > MAX_ASSISTANT_RENDER_CHARS) {
        normalized = normalized.slice(0, MAX_ASSISTANT_RENDER_CHARS)
        clipped = true
      }
      if (clipped) {
        normalized += '\n\n… (truncated in TUI for performance)'
      }
      addText(outer, normalized, { fg: activeTheme.text })
      const seconds = ((entry.elapsedMs ?? 0) / 1000).toFixed(1)
      addText(outer, `▪ Build · ${modelId} · ${seconds}s`, {
        fg: activeTheme.assistantMeta,
        marginTop: 1,
      })
      historyScroll.add(outer)
      return
    }

    if (entry.kind === 'banner') {
      const outer = new opentui.BoxRenderable(renderer, {
        width: '100%',
        marginTop: 1,
      })
      addText(outer, entry.body, { fg: activeTheme.accent })
      historyScroll.add(outer)
      return
    }

    if (entry.kind === 'welcome') {
      const outer = new opentui.BoxRenderable(renderer, {
        width: '100%',
        marginTop: 1,
        flexDirection: 'column',
      })
      const lines = entry.body.split('\n')
      if (lines.length > 0) {
        addText(outer, lines[0], { fg: activeTheme.accent })
      }
      for (let i = 1; i < lines.length; i++) {
        addText(outer, lines[i], { fg: activeTheme.muted })
      }
      historyScroll.add(outer)
      return
    }

    const outer = new opentui.BoxRenderable(renderer, {
      width: '100%',
      marginTop: 0,
    })
    const lines = entry.body
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0)
    const normalized =
      lines.length >= 4
        ? lines.join('\n')
        : lines.map((line) => line.trim()).filter((line) => line.length > 0).join(' / ')
    addText(outer, normalized, { fg: activeTheme.muted })
    historyScroll.add(outer)
  }
  type MarkdownStyledLine = { text: string; kind: 'normal' | 'heading' | 'list' | 'quote' | 'code' | 'meta' }
  const markdownToStyledLines = (markdown: string): MarkdownStyledLine[] => {
    const maxLines = 240
    const out: MarkdownStyledLine[] = []
    const pushLine = (text: string, kind: MarkdownStyledLine['kind']): void => {
      if (out.length >= maxLines) {
        return
      }
      out.push({ text, kind })
    }

    const normalized = renderMarkdownToTerminal(markdown)
    let inCode = false
    for (const line of normalized.split('\n')) {
      if (line.startsWith('--- code')) {
        inCode = true
        pushLine(line, 'meta')
        continue
      }
      if (line.startsWith('--- /code')) {
        inCode = false
        pushLine(line, 'meta')
        continue
      }
      if (inCode) {
        pushLine(line, 'code')
        continue
      }
      if (line.startsWith('■ ')) {
        pushLine(line, 'heading')
        continue
      }
      if (line.startsWith('• ')) {
        pushLine(line, 'list')
        continue
      }
      if (line.startsWith('│ ')) {
        pushLine(line, 'quote')
        continue
      }
      pushLine(line, 'normal')
    }

    return out
  }
  let renderHistoryTimer: ReturnType<typeof setTimeout> | undefined
  const scheduleRenderHistory = (immediate = false): void => {
    if (immediate) {
      if (renderHistoryTimer) {
        clearTimeout(renderHistoryTimer)
        renderHistoryTimer = undefined
      }
      renderHistory()
      return
    }
    if (renderHistoryTimer) {
      return
    }
    renderHistoryTimer = setTimeout(() => {
      renderHistoryTimer = undefined
      renderHistory()
    }, 16)
  }
  let completionTimer: ReturnType<typeof setTimeout> | undefined
  const scheduleCompletionUpdate = (): void => {
    const value = inputView.plainText
    const trimmedStart = value.trimStart()
    const isSlashSelectorOnly = trimmedStart === '/'
    const isSkillSelectorOnly = trimmedStart === '$'
    if (!isSlashSelectorOnly && !isSkillSelectorOnly) {
      if (completionView.visible) {
        completionView.visible = false
        completionSuggestions = []
        completionIndex = 0
        completionListView.content = ''
      }
      return
    }
    if (completionTimer) {
      clearTimeout(completionTimer)
      completionTimer = undefined
    }
    void updateCompletion()
  }
  const renderHistory = (): void => {
    const startIndex = Math.max(0, history.length - MAX_VISIBLE_HISTORY_ENTRIES)
    if (renderedHistoryCount > history.length || renderedHistoryStart !== startIndex) {
      clearHistoryNodes()
      renderedHistoryStart = startIndex
      renderedHistoryCount = startIndex
    }
    const hasHiddenEntries = startIndex > 0
    if (hasHiddenEntries && !historyScroll.getRenderable('history-hidden-note')) {
      const noteBox = new opentui.BoxRenderable(renderer, {
        id: 'history-hidden-note',
        width: '100%',
        marginTop: 1,
      })
      addText(noteBox, `· ${startIndex} earlier messages hidden for performance`, { fg: activeTheme.muted })
      historyScroll.add(noteBox)
    } else if (!hasHiddenEntries && historyScroll.getRenderable('history-hidden-note')) {
      historyScroll.remove('history-hidden-note')
    }
    while (renderedHistoryCount < history.length) {
      if (renderedHistoryCount >= startIndex) {
        addHistoryEntry(history[renderedHistoryCount] as HistoryEntry)
      }
      renderedHistoryCount += 1
    }
    const existingThinking = historyScroll.getRenderable('thinking-status')
    if (existingThinking) {
      historyScroll.remove('thinking-status')
    }
    if (outputPinnedToBottom) {
      historyScroll.scrollTo({ x: 0, y: historyScroll.scrollHeight })
    } else if (historyScroll.scrollTop > historyScroll.scrollHeight - historyScroll.height) {
      historyScroll.scrollTo({ x: 0, y: historyScroll.scrollHeight })
    }
  }
  const push = (entry: HistoryEntry): void => {
    if (history.length >= MAX_HISTORY_ENTRIES) {
      history.splice(0, history.length - MAX_HISTORY_ENTRIES + 1)
      clearHistoryNodes()
    }
    history.push(entry)
    scheduleRenderHistory()
  }
  scheduleRenderHistory(true)
  const applySelectedCompletion = (): void => {
    const command = getSelectedCompletion().trim()
    if (!command) {
      return
    }
    inputView.clear()
    inputView.insertText(`${command} `)
    completionView.visible = false
    inputView.focus()
  }
  const updateCompletion = async (): Promise<void> => {
    const requestId = ++completionRequestId
    const value = inputView.plainText
    const trimmedStart = value.trimStart()
    let suggestions: CompletionSuggestion[] = []
    if (trimmedStart === '/') {
      suggestions = SLASH_COMMAND_SUGGESTIONS
    } else if (trimmedStart === '$') {
      const skills = await loadSkillsForCompletion()
      if (requestId !== completionRequestId) {
        return
      }
      suggestions = skills
        .map((skill) => ({
          name: `$${skill.name}`,
          description: skill.description,
          insertText: `$${skill.name}`,
        }))
    }
    if (suggestions.length === 0) {
      completionView.visible = false
      completionSuggestions = []
      completionIndex = 0
      completionListView.content = ''
      return
    }
    const currentSelected = getSelectedCompletion()
    completionSuggestions = suggestions.map((item) => ({ name: item.name, description: item.description }))
    const nextIndex = completionSuggestions.findIndex((item) => item.name === currentSelected)
    completionIndex = nextIndex >= 0 ? nextIndex : 0
    renderCompletionPanel()
    completionView.visible = true
  }

  let resolved = false

  const finish = (): void => {
    if (resolved) {
      return
    }
    resolved = true
    renderer.destroy()
  }

  inputView.onSubmit = async () => {
    if (processing) {
      return
    }
    const raw = inputView.plainText
    inputView.clear()
    const line = raw.trim()
    if (!line) {
      void updateCompletion()
      return
    }
    if (line === '/exit' || line === '/quit') {
      finish()
      return
    }

    processing = true
    try {
      push({ kind: 'you', body: line })

      if (line.startsWith('/clear')) {
        history.length = 0
        history.push({ kind: 'banner', body: DEEPDIVER_ASCII.trimEnd() })
        history.push({
          kind: 'welcome',
          body: `... Ready to Innovation! What would you like to create?\nWorking directory: ${process.cwd()}\nTheme: ${currentTheme}`,
        })
        scheduleRenderHistory(true)
        completionView.visible = false
        return
      }

      if (line.startsWith('/')) {
        const { result: handled, output } = await captureConsoleOutput(() =>
          handleSlashCommand(line, runtime, args.agentId, {
            onThemeChanged: (theme) => {
              applyTheme(theme)
              clearHistoryNodes()
              scheduleRenderHistory(true)
            },
          }),
        )
        completionView.visible = false
        if (output.trim().length > 0) {
          push({ kind: 'system', body: output.trim() })
        } else if (!handled) {
          push({ kind: 'system', body: `Unknown command: ${line}` })
        }
        return
      }

      if (line.startsWith('!')) {
        const { output } = await captureConsoleOutput(() => runShellCommand(line))
        completionView.visible = false
        if (output.trim().length > 0) {
          push({ kind: 'system', body: output.trim() })
        }
        return
      }

      const reply = await invokeAgent(runtime, cache, line, toolMode, {
        onThinkingStart: () => {
          setThinking(true)
        },
        onThinkingStop: () => {
          setThinking(false)
        },
        onToolStart: (name, input) => {
          footerStatus = 'Thinking...'
          updateFooter()
          push({
            kind: 'system',
            body: `tool start: ${name}${input !== undefined ? ` (${summarizeToolInput(input)})` : ''}`,
          })
        },
        onToolEnd: (name, status) => {
          footerStatus = 'Thinking...'
          updateFooter()
        },
        onToolDenied: (name, toolInput) => {
          push({
            kind: 'system',
            body: `tool denied: ${name}${toolInput !== undefined ? ` (${summarizeToolInput(toolInput)})` : ''}`,
          })
        },
        requestToolApproval: async (name, toolInput) => {
          const summary = summarizeToolInput(toolInput, 200)
          const question = `Keys: y/Enter allow, n/Esc deny\nExecute tool "${name}"${summary ? ` (${summary})` : ''}?`
          footerStatus = `Approve: ${name} | y/Enter allow, n/Esc deny`
          updateFooter()
          approvalTextView.content = question
          approvalView.visible = true
          completionView.visible = false
          return await new Promise<boolean>((resolve) => {
            pendingToolApprovalResolve = (approved: boolean) => {
              footerStatus = 'Thinking...'
              updateFooter()
              resolve(approved)
            }
          })
        },
        isAutoApproveEnabled: () => runtimeAutoApprove,
      })
      completionView.visible = false
      push({
        kind: 'assistant',
        body: reply.text.trim().length > 0 ? reply.text : '(empty response)',
        elapsedMs: reply.elapsedMs,
      })
    } catch (error) {
      setThinking(false)
      push({ kind: 'system', body: `invoke failed: ${formatError(error)}` })
    } finally {
      processing = false
      setThinking(false)
      inputView.focus()
    }
  }

  renderer.on('destroy', () => {
    resolved = true
    if (headerClockTimer) {
      clearInterval(headerClockTimer)
      headerClockTimer = undefined
    }
    // Restore terminal cursor mode.
    try {
      output.write('\u001b[0 q\u001b[?12h')
    } catch {
      // ignore terminal capability issues
    }
  })

  renderer.start()

  await new Promise<void>((resolve) => {
    const check = (): void => {
      if (resolved || renderer.isDestroyed) {
        resolve()
        return
      }
      setTimeout(check, 30)
    }
    check()
  })
}

function printWelcomeMessage(): void {
  console.log(DEEPDIVER_ASCII)
  console.log('... Ready to Innovation! What would you like to create?')
  console.log(`  Working directory: ${process.cwd()}`)
  console.log(`  Theme: ${currentTheme}`)
  console.log('')
}

async function runReadlineSession(
  runtime: AgentRuntime,
  args: CliArgs,
  toolMode: ToolMode,
  cache: AgentCache,
): Promise<void> {
  const rl = readline.createInterface({ input, output })

  printWelcomeMessage()
  console.log('Deepdiver TS CLI (Phase 2.5). Type /help for commands.')

  try {
    while (true) {
      const line = (await rl.question('> ')).trim()
      if (!line) {
        continue
      }
      if (line === '/exit' || line === '/quit') {
        break
      }

      if (line.startsWith('/') && (await handleSlashCommand(line, runtime, args.agentId))) {
        continue
      }

      if (line.startsWith('!')) {
        await runShellCommand(line)
        continue
      }

      try {
        const reply = await invokeAgent(runtime, cache, line, toolMode, {
          onThinkingStart: () => {
            console.log('Thinking...')
          },
          onToolStart: (name, input) => {
            console.log(`tool start: ${name}${input !== undefined ? ` (${summarizeToolInput(input)})` : ''}`)
          },
          onToolEnd: (name, status) => {
            console.log(`tool done: ${name} [${status}]`)
          },
          onToolDenied: (name, toolInput) => {
            console.log(`tool denied: ${name}${toolInput !== undefined ? ` (${summarizeToolInput(toolInput)})` : ''}`)
          },
          requestToolApproval: async (name, toolInput) => {
            const summary = summarizeToolInput(toolInput, 200)
            const answer = (
              await rl.question(`Execute tool "${name}"${summary ? ` (${summary})` : ''}? [y/N] `)
            )
              .trim()
              .toLowerCase()
            return answer === 'y' || answer === 'yes'
          },
          isAutoApproveEnabled: () => runtimeAutoApprove,
        })
        console.log(renderMarkdownToTerminal(reply.text))
      } catch (error) {
        console.error(`invoke failed: ${formatError(error)}`)
      }
    }
  } finally {
    rl.close()
  }
}

async function run(): Promise<void> {
  loadCliEnv()
  runtimeAutoApprove = resolveAutoApproveFromEnv()
  const args = parseArgs(process.argv.slice(2))
  const toolMode = resolveToolModeFromEnv()
  const uiMode = resolveUiMode()
  const envTheme = (process.env.DEEPDIVER_THEME || '').trim().toLowerCase()
  if ((THEME_NAMES as readonly string[]).includes(envTheme)) {
    currentTheme = envTheme as ThemeName
  }

  if (await handleCommandMode(args)) {
    return
  }

  const runtime = await prepareAgentRuntime({ agentId: args.agentId })
  printMcpWarnings(runtime.info)
  const cache: AgentCache = {}

  if (args.prompt && args.prompt.trim().length > 0) {
    if (args.prompt.trim().startsWith('!')) {
      await runShellCommand(args.prompt)
      return
    }

    if (args.prompt.startsWith('/') && (await handleSlashCommand(args.prompt, runtime, args.agentId))) {
      return
    }

    let promptRl: readline.Interface | undefined
    try {
      promptRl = readline.createInterface({ input, output })
      const reply = await invokeAgent(runtime, cache, args.prompt, toolMode, {
        onThinkingStart: () => {
          console.log('Thinking...')
        },
        onToolStart: (name, toolInput) => {
          console.log(`tool start: ${name}${toolInput !== undefined ? ` (${summarizeToolInput(toolInput)})` : ''}`)
        },
        onToolEnd: (name, status) => {
          console.log(`tool done: ${name} [${status}]`)
        },
        onToolDenied: (name, toolInput) => {
          console.log(`tool denied: ${name}${toolInput !== undefined ? ` (${summarizeToolInput(toolInput)})` : ''}`)
        },
        requestToolApproval: async (name, toolInput) => {
          const summary = summarizeToolInput(toolInput, 200)
          const answer = (
            await promptRl!.question(`Execute tool "${name}"${summary ? ` (${summary})` : ''}? [y/N] `)
          )
            .trim()
            .toLowerCase()
          return answer === 'y' || answer === 'yes'
        },
        isAutoApproveEnabled: () => runtimeAutoApprove,
      })
      console.log(renderMarkdownToTerminal(reply.text))
    } catch (error) {
      console.error(`invoke failed: ${formatError(error)}`)
      process.exitCode = 1
    } finally {
      promptRl?.close()
    }
    return
  }
  if (uiMode === 'opentui') {
    await runOpenTuiSession(runtime, args, toolMode, cache)
    return
  }
  await runReadlineSession(runtime, args, toolMode, cache)
}

run().catch((error: unknown) => {
  const message = formatError(error)
  console.error(`fatal: ${message}`)
  process.exitCode = 1
})
