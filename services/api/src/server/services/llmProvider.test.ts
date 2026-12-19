import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Character } from '@characteros/contracts/character';

import { getLlmConfig, llmService, normalizeOpenAiBaseUrl } from './llmProvider';

const character: Character = {
  avatarUrl: '',
  coverUrl: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  description: '',
  greeting: '你好',
  id: 'character-1',
  lore: '背景资料',
  model: 'qwen3.8:27b',
  name: '苏晚',
  systemPrompt: '你是苏晚',
  updatedAt: '2026-01-01T00:00:00.000Z',
  voiceId: '',
  voiceProfile: 'neutral',
};

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.unstubAllGlobals();
});

describe('llmProvider configuration and OpenAI-compatible routing', () => {
  it('defaults to Ollama provider for backward compatibility', () => {
    delete process.env.LLM_PROVIDER;
    delete process.env.LLM_BASE_URL;
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434/';
    const config = getLlmConfig();
    expect(config.provider).toBe('ollama');
    expect(config.baseUrl).toBe('http://127.0.0.1:11434');
  });

  it('normalizes OpenAI-compatible base URLs', () => {
    expect(normalizeOpenAiBaseUrl('http://127.0.0.1:8000')).toBe('http://127.0.0.1:8000/v1');
    expect(normalizeOpenAiBaseUrl('http://127.0.0.1:8000/v1/')).toBe('http://127.0.0.1:8000/v1');
    expect(normalizeOpenAiBaseUrl('http://127.0.0.1:8000/v1/chat/completions')).toBe('http://127.0.0.1:8000/v1');
    expect(normalizeOpenAiBaseUrl('https://dashscope.aliyuncs.com/compatible-mode/v1')).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1');
  });

  it('throws on unsupported LLM_PROVIDER', () => {
    process.env.LLM_PROVIDER = 'unknown';
    expect(() => getLlmConfig()).toThrow('Unsupported LLM_PROVIDER');
  });

  it('lists models, completes JSON (with 400 fallback), embeds sorted vectors, and streams via OpenAI-compatible API', async () => {
    process.env.LLM_PROVIDER = 'openai';
    process.env.LLM_BASE_URL = 'http://127.0.0.1:8000';
    process.env.LLM_API_KEY = 'secret-key';
    process.env.LLM_MODEL = 'Qwen/Qwen3-8B';

    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:8000/v1/models') {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer secret-key');
        return Response.json({ data: [{ created: 1700000000, id: 'Qwen/Qwen3-8B', owned_by: 'vllm' }] });
      }
      if (url === 'http://127.0.0.1:8000/v1/chat/completions') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.model).toBe('Qwen/Qwen3-8B');
        if (body.stream === true) {
          return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n', {
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        if (body.response_format) {
          return new Response('response_format unsupported', { status: 400 });
        }
        return Response.json({ choices: [{ message: { content: '{"memories":[]}' } }] });
      }
      if (url === 'http://127.0.0.1:8000/v1/embeddings') {
        return Response.json({
          data: [
            { embedding: [0.3, 0.4], index: 1 },
            { embedding: [0.1, 0.2], index: 0 },
          ],
          model: 'bge-m3',
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const models = await llmService.listModels();
    expect(models).toEqual([{
      details: { family: 'vllm' },
      modified_at: new Date(1700000000 * 1000).toISOString(),
      name: 'Qwen/Qwen3-8B',
    }]);

    const jsonReply = await llmService.complete(character.model, [{ content: 'hi', role: 'user' }]);
    expect(jsonReply).toBe('{"memories":[]}');

    const embedded = await llmService.embed(['a', 'b'], 'bge-m3');
    expect(embedded).toEqual({ embeddings: [[0.1, 0.2], [0.3, 0.4]], model: 'bge-m3' });

    const streamed = await llmService.streamChat(character, {
      history: [{ content: '你好', role: 'user' }],
      knowledge: [],
      memories: [],
    });
    expect(streamed.provider).toBe('openai');
    expect(await new Response(streamed.stream).text()).toContain('data: [DONE]');
  });
});
