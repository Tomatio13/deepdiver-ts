import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'deepdiver-home-'))
const originalHome = process.env.HOME
process.env.HOME = tmpHome

test.after(() => {
  if (originalHome !== undefined) {
    process.env.HOME = originalHome
  } else {
    delete process.env.HOME
  }
})

test('buildSystemPrompt injects skills and subagents sections', { concurrency: false }, async () => {
  const agentSkillsDir = path.join(tmpHome, '.deepdiver', 'agent', 'skills', 'test-skill')
  await fs.mkdir(agentSkillsDir, { recursive: true })
  await fs.writeFile(
    path.join(agentSkillsDir, 'SKILL.md'),
    `---
name: test-skill
description: test skill description
---

# Test Skill
`,
    'utf-8',
  )

  const subagentsDir = path.join(tmpHome, '.deepdiver', 'subagents')
  await fs.mkdir(subagentsDir, { recursive: true })
  await fs.writeFile(
    path.join(subagentsDir, 'weather-test.md'),
    `---
name: weather-test
description: weather helper
---

# Weather
`,
    'utf-8',
  )

  const promptModule = await import('./prompt.js')
  const prompt = await promptModule.buildSystemPrompt('agent')

  assert.ok(prompt.includes('## Skills System'))
  assert.ok(prompt.includes('test-skill'))
  assert.ok(prompt.includes('## Subagents System'))
  assert.ok(prompt.includes('weather-test'))
})

test('buildSystemPrompt prefers AGENT-TS.md over legacy AGENT.md', { concurrency: false }, async () => {
  const agentDir = path.join(tmpHome, '.deepdiver', 'agent')
  await fs.mkdir(agentDir, { recursive: true })
  await fs.writeFile(path.join(agentDir, 'AGENT-TS.md'), '# ts-marker\n', 'utf-8')
  await fs.writeFile(path.join(agentDir, 'AGENT.md'), '# legacy-marker\n', 'utf-8')

  const promptModule = await import('./prompt.js')
  const prompt = await promptModule.buildSystemPrompt('agent')

  assert.ok(prompt.includes('ts-marker'))
  assert.equal(prompt.includes('legacy-marker'), false)
})
