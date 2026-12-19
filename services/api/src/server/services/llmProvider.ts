import type { Character } from '@characteros/contracts/character';
import type { PersistedMessage } from '@characteros/contracts/conversation';
import type { RetrievedKnowledge } from '@characteros/contracts/knowledge';

import { buildOllamaMessages, ollamaService } from './ollamaService';

export type LlmProviderName = 'ollama' | 'openai';

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  defaultModel: string;
  embedApiKey: string;
  embedBaseUrl: string;
  embedModel: string;
  provider: LlmProviderName;
}

interface PromptContext {
  history: Pick<PersistedMessage, 'content' | 'role'>[];
  knowledge: RetrievedKnowledge[];
  memories: Array<{ content: string; kind: string }>;
  toolResults?: Array<{ name: string; result: unknown }>;
}

interface ModelListItem {
  details?: { family?: string; parameter_size?: string; quantization_level?: string };
  modified_at?: string;
  name: string;
  size?: number;
}

export function normalizeOpenAiBaseUrl(rawUrl: string) {
  const cleaned = rawUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
  try {
    const parsed = new URL(cleaned);
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${cleaned}/v1`;
    }
    return cleaned;
  } catch {
    return cleaned;
  }
}

export function getLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const rawProvider = (env.LLM_PROVIDER || 'ollama').trim().toLowerCase();
  if (rawProvider !== 'ollama' && rawProvider !== 'openai') {
    throw new Error(`Unsupported LLM_PROVIDER: ${env.LLM_PROVIDER}. Use "ollama" or "openai".`);
  }
  const provider: LlmProviderName = rawProvider;
  const baseUrl = provider === 'openai'
    ? normalizeOpenAiBaseUrl(env.LLM_BASE_URL || 'http://127.0.0.1:8000/v1')
    : (env.LLM_BASE_URL || env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');
  const apiKey = (env.LLM_API_KEY || '').trim();
  const defaultModel = (env.LLM_MODEL || '').trim();
  const embedModel = (env.LLM_EMBED_MODEL || env.OLLAMA_EMBED_MODEL || 'embeddinggemma').trim();
  const embedBaseUrl = env.LLM_EMBED_BASE_URL
    ? normalizeOpenAiBaseUrl(env.LLM_EMBED_BASE_URL)
    : baseUrl;
  const embedApiKey = (env.LLM_EMBED_API_KEY || apiKey).trim();

  return { apiKey, baseUrl, defaultModel, embedApiKey, embedBaseUrl, embedModel, provider };
}

function resolveModel(requestedModel: string, config: LlmConfig) {
  if (config.provider === 'openai' && config.defaultModel) return config.defaultModel;
  return requestedModel;
}

function authHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

async function postOpenAiChat(
  config: LlmConfig,
  body: Record<string, unknown>,
  signal?: AbortSignal,
) {
  return fetch(`${config.baseUrl}/chat/completions`, {
    body: JSON.stringify(body),
    headers: authHeaders(config.apiKey),
    method: 'POST',
    signal,
  });
}

export const llmService = {
  async embed(inputs: string[], model?: string, signal?: AbortSignal) {
    const config = getLlmConfig();
    if (config.provider === 'ollama') {
      return ollamaService.embed(inputs, model || config.embedModel, signal);
    }

    const selectedModel = model || config.embedModel;
    const response = await fetch(`${config.embedBaseUrl}/embeddings`, {
      body: JSON.stringify({ input: inputs, model: selectedModel }),
      headers: authHeaders(config.embedApiKey),
      method: 'POST',
      signal,
    });
    if (!response.ok) throw new Error(`OpenAI-compatible embedding failed with HTTP ${response.status}`);
    const result = (await response.json()) as {
      data?: Array<{ embedding?: number[]; index?: number }>;
      model?: string;
    };
    const rows = (result.data || []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (rows.length !== inputs.length || rows.some((row) => !Array.isArray(row.embedding))) {
      throw new Error('OpenAI-compatible embedding response is incomplete');
    }
    return {
      embeddings: rows.map((row) => row.embedding!),
      model: result.model || selectedModel,
    };
  },

  async complete(model: string, messages: Array<{ content: string; role: string }>, signal?: AbortSignal) {
    const config = getLlmConfig();
    if (config.provider === 'ollama') {
      return ollamaService.complete(model, messages, signal);
    }

    const selectedModel = resolveModel(model, config);
    const payload: Record<string, unknown> = {
      messages,
      model: selectedModel,
      response_format: { type: 'json_object' },
      stream: false,
    };
    let response = await postOpenAiChat(config, payload, signal);
    // Some local OpenAI-compatible servers (e.g. lightweight edge runtimes) reject response_format.
    if (response.status === 400) {
      delete payload.response_format;
      response = await postOpenAiChat(config, payload, signal);
    }
    if (!response.ok) throw new Error(`OpenAI-compatible completion failed with HTTP ${response.status}`);
    const result = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return result.choices?.[0]?.message?.content || '';
  },

  async completeText(model: string, messages: Array<{ content: string; role: string }>, signal?: AbortSignal) {
    const config = getLlmConfig();
    if (config.provider === 'ollama') {
      return ollamaService.completeText(model, messages, signal);
    }

    const response = await postOpenAiChat(
      config,
      { messages, model: resolveModel(model, config), stream: false },
      signal,
    );
    if (!response.ok) throw new Error(`OpenAI-compatible completion failed with HTTP ${response.status}`);
    const result = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return result.choices?.[0]?.message?.content || '';
  },

  async listModels(signal?: AbortSignal): Promise<ModelListItem[]> {
    const config = getLlmConfig();
    if (config.provider === 'ollama') {
      return ollamaService.listModels(signal);
    }

    const headers: Record<string, string> = {};
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const response = await fetch(`${config.baseUrl}/models`, { cache: 'no-store', headers, signal });
    if (!response.ok) throw new Error(`OpenAI-compatible server returned HTTP ${response.status}`);
    const data = (await response.json()) as {
      data?: Array<{ created?: number; id?: string; owned_by?: string }>;
    };
    return (data.data || [])
      .filter((item): item is { created?: number; id: string; owned_by?: string } => Boolean(item.id))
      .map((item) => ({
        details: item.owned_by ? { family: item.owned_by } : undefined,
        modified_at: typeof item.created === 'number' ? new Date(item.created * 1000).toISOString() : undefined,
        name: item.id,
      }));
  },

  async streamChat(character: Character, context: PromptContext, signal?: AbortSignal) {
    const config = getLlmConfig();
    if (config.provider === 'ollama') {
      return {
        provider: 'ollama' as const,
        stream: await ollamaService.streamChat(character, context, signal),
      };
    }

    const response = await postOpenAiChat(
      config,
      {
        messages: buildOllamaMessages(character, context),
        model: resolveModel(character.model, config),
        stream: true,
      },
      signal,
    );
    if (!response.ok || !response.body) {
      throw new Error(`OpenAI-compatible chat failed with HTTP ${response.status}`);
    }
    return {
      provider: 'openai' as const,
      stream: response.body,
    };
  },
};
