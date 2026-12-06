/// <reference lib="webworker" />
import { pipeline, env } from '@huggingface/transformers';

// Restrict to browser cache & single-threaded WASM fallback if WebGPU unavailable
env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'onnx-community/gemma-3-270m-it-ONNX';

type TextGenPipe = Awaited<ReturnType<typeof pipeline<'text-generation'>>>;
let generator: TextGenPipe | null = null;

interface WorkerInMsg {
  id: string;
  type: 'GENERATE' | 'UNLOAD';
  system?: string;
  prompt?: string;
  maxTokens?: number;
}

async function ensureModel(): Promise<TextGenPipe> {
  if (generator) return generator;
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  generator = await pipeline('text-generation', MODEL_ID, {
    dtype: 'q4',
    device: hasWebGpu ? 'webgpu' : 'wasm',
  });
  return generator;
}

self.onmessage = async (e: MessageEvent<WorkerInMsg>) => {
  const { id, type, system = '', prompt = '', maxTokens = 256 } = e.data;

  if (type === 'UNLOAD') {
    if (generator && 'dispose' in generator && typeof generator.dispose === 'function') {
      await generator.dispose();
    }
    generator = null;
    self.postMessage({ id, ok: true, text: '' });
    return;
  }

  try {
    const pipe = await ensureModel();
    const messages = [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: prompt },
    ];
    const out = await pipe(messages, {
      max_new_tokens: Math.min(maxTokens, 384),
      do_sample: false,
      return_full_text: false,
    });

    const first = Array.isArray(out) ? out[0] : out;
    const generated =
      typeof first === 'object' && first && 'generated_text' in first
        ? first.generated_text
        : '';

    const text = Array.isArray(generated)
      ? String(generated[generated.length - 1]?.content ?? '')
      : String(generated ?? '');

    self.postMessage({ id, ok: true, text: text.trim() });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};