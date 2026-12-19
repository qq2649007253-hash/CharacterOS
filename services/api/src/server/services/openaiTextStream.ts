import { z } from 'zod';

const sseFrameSchema = z.object({
  choices: z.array(z.object({
    delta: z.object({
      content: z.string().nullable().optional(),
    }).optional(),
    finish_reason: z.string().nullable().optional(),
  })).optional(),
  error: z.union([
    z.string(),
    z.object({ message: z.string().optional() }),
  ]).optional(),
});

interface StreamLifecycle {
  onComplete: (content: string) => void | Promise<void>;
  onError: (error: unknown) => void;
  signal?: AbortSignal;
}

/** Completion is committed only after a valid [DONE] sentinel and clean EOF. */
export function createOpenAITextStream(upstream: ReadableStream<Uint8Array>, lifecycle: StreamLifecycle) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const encoder = new TextEncoder();
  let pending = '';
  let content = '';
  let completed = false;

  const consumeLine = (rawLine: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    const line = rawLine.replace(/\r$/, '');
    if (!line.trim() || line.startsWith(':')) return;
    if (!line.startsWith('data:')) return;

    const payload = line.slice(5).trim();
    if (!payload) return;
    if (completed) throw new Error('模型在完成标记后仍返回数据');
    if (payload === '[DONE]') {
      completed = true;
      return;
    }

    const frame = sseFrameSchema.parse(JSON.parse(payload));
    if (frame.error !== undefined) {
      const detail = typeof frame.error === 'string'
        ? frame.error
        : frame.error.message || 'unknown error';
      throw new Error(`模型流错误：${detail}`);
    }

    const delta = frame.choices?.[0]?.delta?.content;
    if (delta) {
      content += delta;
      controller.enqueue(encoder.encode(delta));
    }
  };

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() || '';
      for (const line of lines) consumeLine(line, controller);
    },
    async flush(controller) {
      pending += decoder.decode();
      consumeLine(pending, controller);
      if (!completed) throw new Error('模型回复中断：未收到完成标记');
      if (!content.trim()) throw new Error('模型未返回有效回复');
      await lifecycle.onComplete(content);
    },
  });

  // pipeTo observes transport errors and downstream cancellation as well as parsing errors.
  void upstream.pipeTo(transform.writable, { signal: lifecycle.signal }).catch((error: unknown) => {
    lifecycle.onError(error);
  }).catch((error: unknown) => {
    console.error('Failed to record chat stream error:', error);
  });

  return transform.readable;
}
