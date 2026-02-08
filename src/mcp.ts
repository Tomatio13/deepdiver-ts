import fs from 'node:fs/promises'
import path from 'node:path'

import { McpClient } from '@strands-agents/sdk'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

import { agentDir } from './paths.js'

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[]
interface JsonObject {
  [key: string]: JsonValue
}

interface McpServerConfig {
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
  disabled?: boolean
}

export interface McpServerReport {
  name: string
  transport: 'stdio' | 'sse' | 'http' | 'unknown'
  status: 'loaded' | 'disabled' | 'skipped' | 'error'
  message?: string
}

export interface McpLoadResult {
  clients: McpClient[]
  reports: McpServerReport[]
  configPath: string
  configFound: boolean
  configError?: string
}

function resolveTransport(config: McpServerConfig): McpServerReport['transport'] {
  if (config.command) {
    return 'stdio'
  }

  if (config.url) {
    try {
      const url = new URL(config.url)
      return url.pathname.endsWith('/sse') || url.pathname.includes('/sse') ? 'sse' : 'http'
    } catch {
      return 'unknown'
    }
  }

  return 'unknown'
}

export async function loadMcpClients(agentId: string): Promise<McpLoadResult> {
  const configPath = path.join(agentDir(agentId), 'mcp.json')

  let raw: string
  try {
    raw = await fs.readFile(configPath, 'utf-8')
  } catch {
    return {
      clients: [],
      reports: [],
      configPath,
      configFound: false,
    }
  }

  let parsed: JsonObject
  try {
    parsed = JSON.parse(raw) as JsonObject
  } catch (error) {
    return {
      clients: [],
      reports: [],
      configPath,
      configFound: true,
      configError: error instanceof Error ? error.message : String(error),
    }
  }

  const servers = (parsed.mcpServers ?? {}) as Record<string, McpServerConfig>
  const clients: McpClient[] = []
  const reports: McpServerReport[] = []

  for (const [serverName, server] of Object.entries(servers)) {
    const transport = resolveTransport(server)

    if (server.disabled) {
      reports.push({
        name: serverName,
        transport,
        status: 'disabled',
      })
      continue
    }

    try {
      if (server.url) {
        const url = new URL(server.url)

        if (transport === 'sse') {
          clients.push(new McpClient({ transport: new SSEClientTransport(url) }))
        } else {
          clients.push(
            new McpClient({
              transport: new StreamableHTTPClientTransport(url, {
                requestInit: server.headers ? { headers: server.headers } : undefined,
              }),
            }),
          )
        }

        reports.push({
          name: serverName,
          transport,
          status: 'loaded',
        })
        continue
      }

      if (server.command) {
        clients.push(
          new McpClient({
            transport: new StdioClientTransport({
              command: server.command,
              args: server.args ?? [],
              env: server.env,
            }),
          }),
        )

        reports.push({
          name: serverName,
          transport,
          status: 'loaded',
        })
        continue
      }

      reports.push({
        name: serverName,
        transport,
        status: 'skipped',
        message: 'Missing both url and command',
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      reports.push({
        name: serverName,
        transport,
        status: 'error',
        message,
      })
    }
  }

  return {
    clients,
    reports,
    configPath,
    configFound: true,
  }
}
