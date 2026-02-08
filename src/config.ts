import fs from 'node:fs'

import { BedrockModel } from '@strands-agents/sdk'
import { OpenAIModel } from '@strands-agents/sdk/openai'

export type SupportedProvider = 'bedrock' | 'openai'

export interface ModelInfo {
  provider: SupportedProvider
  modelId: string
  region?: string
  baseUrl?: string
  apiKeyConfigured?: boolean
}

export interface ModelBundle {
  model: string | BedrockModel | OpenAIModel
  info: ModelInfo
}

export function isSupportedProvider(provider: string): provider is SupportedProvider {
  return provider === 'bedrock' || provider === 'openai'
}

function parseJsonOrPath(raw: string | undefined): Record<string, unknown> {
  if (!raw || raw.trim().length === 0) {
    return {}
  }

  const value = raw.trim()
  if (value.startsWith('{')) {
    return JSON.parse(value) as Record<string, unknown>
  }

  if (fs.existsSync(value)) {
    const fileContent = fs.readFileSync(value, 'utf-8')
    return JSON.parse(fileContent) as Record<string, unknown>
  }

  return {}
}

function pickString(config: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = config[key]
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed.length > 0) {
        return trimmed
      }
    }
  }
  return undefined
}

function pickNumber(config: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = config[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value
    }
  }
  return undefined
}

function pickRecord(config: Record<string, unknown>, ...keys: string[]): Record<string, unknown> | undefined {
  for (const key of keys) {
    const value = config[key]
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>
    }
  }
  return undefined
}

export function createModelBundleFromEnv(): ModelBundle {
  const providerRaw = (process.env.STRANDS_MODEL_PROVIDER || 'bedrock').trim().toLowerCase()
  if (providerRaw === 'anthropic' || providerRaw === 'ollama' || providerRaw === 'gemini') {
    throw new Error(
      `Provider '${providerRaw}' is not supported in ts-cli yet (sdk@0.1.6 supports bedrock/openai model exports).`,
    )
  }
  const provider: SupportedProvider = isSupportedProvider(providerRaw) ? providerRaw : 'bedrock'

  const config = parseJsonOrPath(process.env.STRANDS_MODEL_CONFIG)

  if (provider === 'openai') {
    const clientArgs = pickRecord(config, 'client_args', 'clientConfig')
    const apiKeyFromConfig = pickString(clientArgs ?? {}, 'api_key', 'apiKey')
    const baseUrlFromConfig = pickString(clientArgs ?? {}, 'base_url', 'baseURL')
    const params = pickRecord(config, 'params')
    const temperature = pickNumber(config, 'temperature')
    const maxTokens = pickNumber(config, 'max_tokens', 'maxTokens')
    const topP = pickNumber(config, 'top_p', 'topP')
    const frequencyPenalty = pickNumber(config, 'frequency_penalty', 'frequencyPenalty')
    const presencePenalty = pickNumber(config, 'presence_penalty', 'presencePenalty')

    const modelId =
      process.env.OPENAI_MODEL_ID?.trim() ||
      process.env.OPENAI_MODEL?.trim() ||
      pickString(config, 'model_id', 'modelId') ||
      'gpt-4o-mini'

    const apiKey = process.env.OPENAI_API_KEY?.trim() || apiKeyFromConfig
    const baseURL = process.env.OPENAI_BASE_URL?.trim() || baseUrlFromConfig

    return {
      model: new OpenAIModel({
        apiKey,
        modelId,
        ...(params ? { params } : {}),
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        ...(topP !== undefined ? { topP } : {}),
        ...(frequencyPenalty !== undefined ? { frequencyPenalty } : {}),
        ...(presencePenalty !== undefined ? { presencePenalty } : {}),
        clientConfig:
          baseURL && baseURL.length > 0
            ? { baseURL }
            : undefined,
      }),
      info: {
        provider,
        modelId,
        baseUrl: baseURL,
        apiKeyConfigured: Boolean(apiKey),
      },
    }
  }

  const modelId =
    process.env.BEDROCK_MODEL_ID?.trim() ||
    process.env.STRANDS_MODEL_ID?.trim() ||
    pickString(config, 'model_id', 'modelId') ||
    'anthropic.claude-sonnet-4-20250514-v1:0'

  const region =
    process.env.BEDROCK_REGION?.trim() ||
    process.env.AWS_REGION?.trim() ||
    pickString(config, 'region_name', 'region')

  return {
    model: new BedrockModel({
      modelId,
      region,
    }),
    info: {
      provider,
      modelId,
      region,
    },
  }
}
