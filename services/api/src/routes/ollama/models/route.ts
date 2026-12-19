

import { getLlmConfig, llmService } from '@/server/services/llmProvider';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = async () => {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const { provider } = getLlmConfig();
    const models = await llmService.listModels(controller.signal);
    return Response.json({ latencyMs: Date.now() - startedAt, models, online: true, provider });
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : 'LLM provider unavailable',
        latencyMs: Date.now() - startedAt,
        models: [],
        online: false,
        provider: process.env.LLM_PROVIDER || 'ollama',
      },
      { status: 503 },
    );
  } finally {
    clearTimeout(timeout);
  }
};
