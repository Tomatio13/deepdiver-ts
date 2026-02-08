import { Agent } from '@strands-agents/sdk'

import { createModelBundleFromEnv, type ModelBundle, type ModelInfo } from './config.js'
import { loadMcpClients, type McpLoadResult } from './mcp.js'
import { buildSystemPrompt } from './prompt.js'

export interface CreateAgentOptions {
  agentId: string
}

export interface AgentRuntimeInfo {
  model: ModelInfo
  mcp: McpLoadResult
}

export interface AgentRuntime {
  model: ModelBundle['model']
  systemPrompt: string
  tools: McpLoadResult['clients']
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

  return {
    model,
    systemPrompt,
    tools: [...mcp.clients],
    info: {
      model: modelInfo,
      mcp,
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
