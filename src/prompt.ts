import fs from 'node:fs/promises'
import path from 'node:path'

import { agentDir, memoriesDir } from './paths.js'
import { findProjectRoot } from './project.js'
import { listSkills, type SkillMetadata } from './skills.js'
import { listSubagents, type SubagentMetadata } from './subagents.js'

const FALLBACK_BASE_INSTRUCTIONS = 'You are Codex, a coding agent based on GPT-5.\n'
const TS_AGENT_FILE_NAME = 'AGENT-TS.md'
const LEGACY_AGENT_FILE_NAME = 'AGENT.md'
const AGENT_LOOP_POLICY_PROMPT = `
## Agent Loop Policy

- Use the Strands agent loop model: reason, call tools, ingest tool results, and continue iterating until the task is actually complete.
- Do not stop after a single tool call unless completion criteria are met or user confirmation is required.
- If any instruction conflicts with this loop policy (for example, "call one tool and wait"), prioritize this loop policy.
`.trim()
const RESPONSE_DEPTH_POLICY_PROMPT = `
## Response Depth Policy

- Be concise by default, but do not enforce a fixed line limit.
- Match answer depth to the user's request and task complexity.
- For debugging, implementation, or root-cause analysis tasks, provide concrete details, not minimal one-liners.
- If any prior instruction forces overly short replies, prioritize this policy.
`.trim()

let cachedBaseInstructions: string | null = null

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

async function loadBaseInstructions(): Promise<string> {
  if (cachedBaseInstructions !== null) {
    return cachedBaseInstructions
  }

  const projectRoot = findProjectRoot()
  if (projectRoot) {
    const candidates = [
      path.join(projectRoot, 'default_agent_prompt.md'),
      path.join(projectRoot, 'deepdiver', 'default_agent_prompt.md'),
    ]
    for (const defaultPromptPath of candidates) {
      if (await pathExists(defaultPromptPath)) {
        cachedBaseInstructions = await fs.readFile(defaultPromptPath, 'utf-8')
        return cachedBaseInstructions
      }
    }
  }

  cachedBaseInstructions = FALLBACK_BASE_INSTRUCTIONS
  return cachedBaseInstructions
}

async function resolveAgentInstructionPath(agentId: string): Promise<string> {
  const dir = agentDir(agentId)
  const tsAgentPath = path.join(dir, TS_AGENT_FILE_NAME)
  if (await pathExists(tsAgentPath)) {
    return tsAgentPath
  }

  const legacyAgentPath = path.join(dir, LEGACY_AGENT_FILE_NAME)
  if (await pathExists(legacyAgentPath)) {
    return legacyAgentPath
  }

  return tsAgentPath
}

function baseCliPrompt(agentId: string): string {
  const cwd = process.cwd()
  const workingDir = `${path.basename(cwd)}/workspace`
  return `### CLI Runtime Context

- Working directory: \`${workingDir}\`
- Agent profile directory: \`${agentDir(agentId)}\`
- Persistent memory directory: \`${memoriesDir(agentId)}\`
- If working directory is not \`${workingDir}\`, create it and use it.
- If working directory is \`${workingDir}\`, use it.
`
}

function runtimeToolsPrompt(): string {
  const available = ['bash', 'file_editor', 'http_request', 'notebook'] as const
  const mode = (process.env.DEEPDIVER_VENDED_TOOLS || 'all').trim().toLowerCase()

  let enabled: string[] = [...available]
  if (mode === 'none' || mode === 'off' || mode === 'false' || mode === '0') {
    enabled = []
  } else if (mode === 'safe') {
    enabled = ['file_editor', 'http_request', 'notebook']
  } else if (mode && !['all', 'on', 'true', '1'].includes(mode)) {
    const custom = mode
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .map((v) => {
        if (v === 'fileeditor') return 'file_editor'
        if (v === 'httprequest') return 'http_request'
        return v
      })
      .filter((v) => available.includes(v as (typeof available)[number]))
    enabled = [...new Set(custom)]
  }

  const enabledText = enabled.length > 0 ? enabled.join(', ') : '(none)'
  return `### Runtime Tools

- Built-in TypeScript tools (enabled): \`${enabledText}\`
- Python community package \`strands-agents-tools\` is not bundled directly in TypeScript runtime.
- If you need tools from https://github.com/strands-agents/tools, connect them via MCP server and \`mcp.json\`.
`
}

function formatDisplayPath(value: string): string {
  const home = process.env.HOME || ''
  if (home && value.startsWith(home)) {
    return value.replace(home, '~')
  }
  return value
}

function formatSkillsLocations(userSkillsDir: string, projectSkillsDir: string | null): string {
  const locations = [`**User Skills**: \`${formatDisplayPath(userSkillsDir)}\``]
  if (projectSkillsDir) {
    locations.push(
      `**Project Skills**: \`${formatDisplayPath(projectSkillsDir)}\` (overrides user skills)`,
    )
  }
  return locations.join('\n')
}

function formatSkillsList(
  skills: SkillMetadata[],
  userSkillsDir: string,
  projectSkillsDir: string | null,
): string {
  if (skills.length === 0) {
    const locations = [formatDisplayPath(userSkillsDir)]
    if (projectSkillsDir) {
      locations.push(formatDisplayPath(projectSkillsDir))
    }
    return `(No skills available yet. You can create skills in ${locations.join(' or ')})`
  }

  const userSkills = skills.filter((s) => s.source === 'user')
  const projectSkills = skills.filter((s) => s.source === 'project')

  const lines: string[] = []
  if (userSkills.length > 0) {
    lines.push('**User Skills:**')
    for (const skill of userSkills) {
      lines.push(`- **${skill.name}**: ${skill.description}`)
      lines.push(`  → Read \`${skill.path}\` for full instructions`)
    }
    lines.push('')
  }

  if (projectSkills.length > 0) {
    lines.push('**Project Skills:**')
    for (const skill of projectSkills) {
      lines.push(`- **${skill.name}**: ${skill.description}`)
      lines.push(`  → Read \`${skill.path}\` for full instructions`)
    }
  }

  return lines.join('\n')
}

async function buildSkillsPrompt(skills: SkillMetadata[], agentId: string): Promise<string | null> {
  const userSkillsDir = path.join(agentDir(agentId), 'skills')
  const projectRoot = findProjectRoot()
  const projectSkillsDir = projectRoot ? path.join(projectRoot, '.deepdiver', 'skills') : null

  const userExists = await pathExists(userSkillsDir)
  const projectExists = projectSkillsDir ? await pathExists(projectSkillsDir) : false
  if (skills.length === 0 && !userExists && !projectExists) {
    return null
  }

  const skillsLocations = formatSkillsLocations(userSkillsDir, projectSkillsDir)
  const skillsList = formatSkillsList(skills, userSkillsDir, projectSkillsDir)

  return `
## Skills System

You have access to a skills library that provides specialized capabilities and domain knowledge.

${skillsLocations}

**Available Skills:**

${skillsList}

**How to Use Skills (Progressive Disclosure):**

Skills follow a **progressive disclosure** pattern - you know they exist (name + description above), but you only read the full instructions when needed:

1. **Recognize when a skill applies**: Check if the user's task matches any skill's description
2. **Read the skill's full instructions**: The skill list above shows the exact path to use with read_file
3. **Follow the skill's instructions**: SKILL.md contains step-by-step workflows, best practices, and examples
4. **Access supporting files**: Skills may include Python scripts, configs, or reference docs - use absolute paths

**When to Use Skills:**
- When the user's request matches a skill's domain (e.g., "research X" → web-research skill)
- When you need specialized knowledge or structured workflows
- When a skill provides proven patterns for complex tasks

**Skills are Self-Documenting:**
- Each SKILL.md tells you exactly what the skill does and how to use it
- The skill list above shows the full path for each skill's SKILL.md file

**Executing Skill Scripts:**
Skills may contain Python scripts or other executable files. Always use absolute paths from the skill list.

**Example Workflow:**

User: "Can you research the latest developments in quantum computing?"

1. Check available skills above → See "web-research" skill with its full path
2. Read the skill using the path shown in the list
3. Follow the skill's research workflow (search → organize → synthesize)
4. Use any helper scripts with absolute paths

Remember: Skills are tools to make you more capable and consistent. When in doubt, check if a skill exists for the task!
`.trim()
}

function formatSubagentsLocations(userSubagentsDir: string, projectSubagentsDir: string | null): string {
  const locations = [`**User Subagents**: \`${formatDisplayPath(userSubagentsDir)}\``]
  if (projectSubagentsDir) {
    locations.push(
      `**Project Subagents**: \`${formatDisplayPath(projectSubagentsDir)}\` (overrides user subagents)`,
    )
  }
  return locations.join('\n')
}

function formatSubagentsList(
  subagents: SubagentMetadata[],
  userSubagentsDir: string,
  projectSubagentsDir: string | null,
): string {
  if (subagents.length === 0) {
    const locations = [formatDisplayPath(userSubagentsDir)]
    if (projectSubagentsDir) {
      locations.push(formatDisplayPath(projectSubagentsDir))
    }
    return `(No subagents available yet. You can create subagents in ${locations.join(' or ')})`
  }

  const userSubagents = subagents.filter((s) => s.source === 'user')
  const projectSubagents = subagents.filter((s) => s.source === 'project')

  const lines: string[] = []
  if (userSubagents.length > 0) {
    lines.push('**User Subagents:**')
    for (const subagent of userSubagents) {
      lines.push(`- **${subagent.name}**: ${subagent.description}`)
      lines.push(`  → Read \`${subagent.path}\` for full definition`)
    }
    lines.push('')
  }

  if (projectSubagents.length > 0) {
    lines.push('**Project Subagents:**')
    for (const subagent of projectSubagents) {
      lines.push(`- **${subagent.name}**: ${subagent.description}`)
      lines.push(`  → Read \`${subagent.path}\` for full definition`)
    }
  }

  return lines.join('\n')
}

async function buildSubagentsPrompt(subagents: SubagentMetadata[]): Promise<string | null> {
  const userSubagentsDir = path.join(process.env.HOME || '', '.deepdiver', 'subagents')
  const projectRoot = findProjectRoot()
  const projectSubagentsDir = projectRoot ? path.join(projectRoot, '.deepdiver', 'subagents') : null

  const userExists = await pathExists(userSubagentsDir)
  const projectExists = projectSubagentsDir ? await pathExists(projectSubagentsDir) : false
  if (subagents.length === 0 && !userExists && !projectExists) {
    return null
  }

  const subagentsLocations = formatSubagentsLocations(userSubagentsDir, projectSubagentsDir)
  const subagentsList = formatSubagentsList(subagents, userSubagentsDir, projectSubagentsDir)

  return `
## Subagents System

You have access to a subagents library that provides specialized agent personas.

${subagentsLocations}

**Available Subagents:**

${subagentsList}

**How to Use Subagents:**

Subagents follow a **progressive disclosure** pattern:
1. Recognize when a subagent applies based on its description
2. Delegate with the \`delegate_to_subagent\` tool (preferred)
   - If you have multiple independent subtasks, use \`delegate_to_subagents_parallel\` to run them concurrently.
3. If needed, read the subagent definition file for details

**Delegation:**
- Use \`delegate_to_subagent(name=..., task=...)\` when a subagent is a better fit than the main agent.
- Use \`delegate_to_subagents_parallel(requests=[...])\` when you want to run multiple subagents concurrently.
- Subagents run with an isolated context and may have restricted tools.
`.trim()
}

export async function ensureAgentFiles(agentId: string): Promise<void> {
  const dir = agentDir(agentId)
  await fs.mkdir(dir, { recursive: true })
  await fs.mkdir(memoriesDir(agentId), { recursive: true })

  const agentMdPath = path.join(dir, TS_AGENT_FILE_NAME)
  const baseInstructions = await loadBaseInstructions()
  try {
    await fs.access(agentMdPath)
    const existing = (await fs.readFile(agentMdPath, 'utf-8')).trim()
    if (existing === FALLBACK_BASE_INSTRUCTIONS.trim()) {
      await fs.writeFile(agentMdPath, baseInstructions, 'utf-8')
    }
  } catch {
    await fs.writeFile(agentMdPath, baseInstructions, 'utf-8')
  }
}

export async function buildSystemPrompt(agentId: string): Promise<string> {
  await ensureAgentFiles(agentId)

  const baseInstructions = (await loadBaseInstructions()).trim()
  const agentMdPath = await resolveAgentInstructionPath(agentId)
  const agentMd = (await fs.readFile(agentMdPath, 'utf-8')).trim()

  const [skills, subagents] = await Promise.all([listSkills(agentId), listSubagents()])
  const sections: string[] = [baseCliPrompt(agentId), runtimeToolsPrompt()]

  if (baseInstructions.length > 0) {
    sections.push(`<base_instructions>\n${baseInstructions}\n</base_instructions>`)
  }

  const skillsPrompt = await buildSkillsPrompt(skills, agentId)
  if (skillsPrompt) {
    sections.push(skillsPrompt)
  }

  const subagentsPrompt = await buildSubagentsPrompt(subagents)
  if (subagentsPrompt) {
    sections.push(subagentsPrompt)
  }

  if (agentMd.length > 0 && agentMd !== baseInstructions) {
    sections.push(`<agent_memory>\n${agentMd}\n</agent_memory>`)
  }
  sections.push(RESPONSE_DEPTH_POLICY_PROMPT)
  sections.push(AGENT_LOOP_POLICY_PROMPT)

  return sections.join('\n\n')
}
