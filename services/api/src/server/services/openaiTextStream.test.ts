import { describe, expect, it, vi } from 'vitest';

import { createOpenAITextStream } from './openaiTextStream';

const encode = (text: string) => new TextEncoder().encode(text);
const source = (chunks: Uint8Array[]) => new ReadableStream<Uint8Array>({
  start(controller) {
    chunks.forEach((chunk) => controller.enqueue(chunk));
    controller.close();
  },
});

describe('OpenAI-compatible SSE text stream lifecycle', () => {
  it('handles arbitrary byte boundaries, Chinese, keepalive comments, CRLF and [DONE] without trailing newline', async () => {
    const payload = [
      ': keep-alive',
      'data: {"choices":[{"delta":{"content":"你好"},"finish_reason":null}]}',
      '',
      'data: {"choices":[{"delta":{"content":"🌟"},"finish_reason":"stop"}]}',
      '',
      'data: [DONE]',
    ].join('\r\n');
    const bytes = encode(payload);
    const onComplete = vi.fn();
    const onError = vi.fn();
    const stream = createOpenAITextStream(
      source(Array.from(bytes, (byte) => new Uint8Array([byte]))),
      { onComplete, onError },
    );
    expect(await new Response(stream).text()).toBe('你好🌟');
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('你好🌟');
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([
    ['missing DONE sentinel', 'data: {"choices":[{"delta":{"content":"部分回复"}}]}\n\n'],
    ['malformed JSON', 'data: not-json\n\n'],
    ['model error string', 'data: {"error":"out of memory"}\n\n'],
    ['model error object', 'data: {"error":{"message":"context length exceeded"}}\n\n'],
    ['empty output', 'data: [DONE]\n\n'],
    ['data after DONE', 'data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\ndata: {}\n\n'],
  ])('rejects %s without committing a successful reply', async (_name, payload) => {
    const onComplete = vi.fn();
    const onError = vi.fn();
    const stream = createOpenAITextStream(source([encode(payload)]), { onComplete, onError });
    await expect(new Response(stream).text()).rejects.toThrow();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('propagates upstream cancellation', async () => {
    const abort = new AbortController();
    const cancel = vi.fn();
    const onError = vi.fn();
    const onComplete = vi.fn();
    const stream = createOpenAITextStream(new ReadableStream<Uint8Array>({ cancel }), {
      onComplete,
      onError,
      signal: abort.signal,
    });
    const result = new Response(stream).text();
    abort.abort();
    await expect(result).rejects.toThrow();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
