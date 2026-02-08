import assert from 'node:assert/strict'
import test from 'node:test'

import { parseSubagentCommand } from './subagent_command.js'

test('parseSubagentCommand: runs default', () => {
  const parsed = parseSubagentCommand('runs')
  assert.deepEqual(parsed, { mode: 'runs', name: '', task: '', limit: 20 })
})

test('parseSubagentCommand: runs with limit', () => {
  const parsed = parseSubagentCommand('runs 5')
  assert.deepEqual(parsed, { mode: 'runs', name: '', task: '', limit: 5 })
})

test('parseSubagentCommand: run explicit', () => {
  const parsed = parseSubagentCommand('run weather-forecast tomorrow weather')
  assert.deepEqual(parsed, {
    mode: 'run',
    name: 'weather-forecast',
    task: 'tomorrow weather',
  })
})

test('parseSubagentCommand: run implicit', () => {
  const parsed = parseSubagentCommand('weather-forecast tomorrow weather')
  assert.deepEqual(parsed, {
    mode: 'run',
    name: 'weather-forecast',
    task: 'tomorrow weather',
  })
})

test('parseSubagentCommand: resume', () => {
  const parsed = parseSubagentCommand('resume abc123 weather-forecast tomorrow weather')
  assert.deepEqual(parsed, {
    mode: 'resume',
    runId: 'abc123',
    name: 'weather-forecast',
    task: 'tomorrow weather',
  })
})

test('parseSubagentCommand: invalid', () => {
  assert.equal(parseSubagentCommand('runs abc'), null)
  assert.equal(parseSubagentCommand('run weather-forecast'), null)
  assert.equal(parseSubagentCommand('resume abc123 weather-forecast'), null)
})
