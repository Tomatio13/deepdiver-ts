import { Agent, type McpClient, type Tool } from '@strands-agents/sdk'

import { createModelBundleFromEnv, type ModelBundle, type ModelInfo } from './config.js'
import { loadMcpClients, type McpLoadResult } from './mcp.js'
import { buildSystemPrompt } from './prompt.js'
import { loadVendedToolsFromEnv, type VendedToolsInfo } from './vended_tools.js'

export interface CreateAgentOptions {
  agentId: string
}

export interface AgentRuntimeInfo {
  model: ModelInfo
  mcp: McpLoadResult
  vendedTools: VendedToolsInfo
}

export interface AgentRuntime {
  model: ModelBundle['model']
  systemPrompt: string
  tools: Array<Tool | McpClient>
  info: AgentRuntimeInfo
}

export interface AgentBundle {
  agent: Agent
  info: AgentRuntimeInfo
}

export async function prepareAgentRuntime(options: CreateAgentOptions): Promise<AgentRuntime> {
  const { model, info: modelInfo } = createModelBundleFromEnv()
  const systemPrompt = await buildSystemPrompt(options.agentId)
  const mcp = await loadMcpClients(options.agentId)
  const vended = loadVendedToolsFromEnv()

  return {
    model,
    systemPrompt,
    tools: [...vended.tools, ...mcp.clients],
    info: {
      model: modelInfo,
      mcp,
      vendedTools: vended.info,
    },
  }
}

export function createAgentFromRuntime(
  runtime: AgentRuntime,
  options?: { useTools?: boolean },
): Agent {
  return new Agent({
    model: runtime.model,
    systemPrompt: runtime.systemPrompt,
    tools: options?.useTools === false ? [] : runtime.tools,
  })
}

export async function createAgentWithConfig(options: CreateAgentOptions): Promise<AgentBundle> {
  const runtime = await prepareAgentRuntime(options)
  return {
    agent: createAgentFromRuntime(runtime),
    info: runtime.info,
  }
}
