import type { Tool } from '@strands-agents/sdk'
import { bash } from '@strands-agents/sdk/vended_tools/bash'
import { fileEditor } from '@strands-agents/sdk/vended_tools/file_editor'
import { httpRequest } from '@strands-agents/sdk/vended_tools/http_request'
import { notebook } from '@strands-agents/sdk/vended_tools/notebook'

type VendedToolKey = 'bash' | 'file_editor' | 'http_request' | 'notebook'

export interface VendedToolsInfo {
  mode: string
  enabled: VendedToolKey[]
  available: VendedToolKey[]
}

const ALL_VENDED_TOOLS: Record<VendedToolKey, Tool> = {
  bash,
  file_editor: fileEditor,
  http_request: httpRequest,
  notebook,
}

const AVAILABLE_KEYS = Object.keys(ALL_VENDED_TOOLS) as VendedToolKey[]

function normalizeKey(raw: string): VendedToolKey | null {
  const value = raw.trim().toLowerCase()
  if (value === 'bash') {
    return 'bash'
  }
  if (value === 'file_editor' || value === 'fileeditor') {
    return 'file_editor'
  }
  if (value === 'http_request' || value === 'httprequest') {
    return 'http_request'
  }
  if (value === 'notebook') {
    return 'notebook'
  }
  return null
}

function resolveEnabledToolKeys(rawMode: string | undefined): { mode: string; enabled: VendedToolKey[] } {
  const mode = (rawMode || 'all').trim().toLowerCase()

  if (mode === 'none' || mode === 'off' || mode === 'false' || mode === '0') {
    return { mode, enabled: [] }
  }
  if (mode === 'safe') {
    return { mode, enabled: ['file_editor', 'http_request', 'notebook'] }
  }
  if (mode === 'all' || mode === 'on' || mode === 'true' || mode === '1' || mode.length === 0) {
    return { mode, enabled: [...AVAILABLE_KEYS] }
  }

  const custom = mode
    .split(',')
    .map(normalizeKey)
    .filter((value): value is VendedToolKey => value !== null)
  const unique = [...new Set(custom)]
  if (unique.length > 0) {
    return { mode, enabled: unique }
  }

  return { mode, enabled: [...AVAILABLE_KEYS] }
}

export function loadVendedToolsFromEnv(): { tools: Tool[]; info: VendedToolsInfo } {
  const { mode, enabled } = resolveEnabledToolKeys(process.env.DEEPDIVER_VENDED_TOOLS)

  return {
    tools: enabled.map((name) => ALL_VENDED_TOOLS[name]),
    info: {
      mode,
      enabled,
      available: [...AVAILABLE_KEYS],
    },
  }
}

