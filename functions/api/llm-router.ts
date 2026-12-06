interface Env {
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GEMINI_API_KEY?: string;
  AI?: { run: (model: string, input: unknown) => Promise<{ response?: string }> };
}

interface RouterBody {
  provider: 'groq' | 'cf_ai' | 'openrouter' | 'gemini_free' | 'byok';
  system: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  byok?: {
    provider: 'openai_compat' | 'gemini';
    baseUrl: string;
    apiKey: string;
    model: string;
  };
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

async function callOpenAICompat(
  url: string,
  apiKey: string,
  model: string,
  body: RouterBody
): Promise<Response> {
  const upstream = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: body.temperature ?? 0.2,
      max_tokens: body.maxTokens ?? 1024,
      messages: [
        { role: 'system', content: body.system },
        { role: 'user', content: body.prompt },
      ],
    }),
  });

  if (upstream.status === 429) {
    return json(
      { error: 'Rate limited' },
      429,
      { 'Retry-After': upstream.headers.get('Retry-After') ?? '60' }
    );
  }
  if (!upstream.ok) {
    return json({ error: await upstream.text() }, upstream.status);
  }

  const data = (await upstream.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json({ text: data.choices?.[0]?.message?.content ?? '' });
}

async function callGemini(apiKey: string, model: string, body: RouterBody): Promise<Response> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const upstream = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: body.system }] },
      contents: [{ role: 'user', parts: [{ text: body.prompt }] }],
      generationConfig: {
        temperature: body.temperature ?? 0.2,
        maxOutputTokens: body.maxTokens ?? 1024,
      },
    }),
  });

  if (upstream.status === 429) return json({ error: 'Rate limited' }, 429, { 'Retry-After': '60' });
  if (!upstream.ok) return json({ error: await upstream.text() }, upstream.status);

  const data = (await upstream.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return json({ text: data.candidates?.[0]?.content?.parts?.[0]?.text ?? '' });
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const body = (await context.request.json()) as RouterBody;
  const { env } = context;

  if (body.provider === 'byok') {
    if (!body.byok?.apiKey) return json({ error: 'Missing BYOK apiKey' }, 400);
    if (body.byok.provider === 'gemini') {
      return callGemini(body.byok.apiKey, body.byok.model || 'gemini-2.5-flash', body);
    }
    return callOpenAICompat(
      body.byok.baseUrl || 'https://api.openai.com/v1/chat/completions',
      body.byok.apiKey,
      body.byok.model || 'gpt-4o-mini',
      body
    );
  }

  if (body.provider === 'groq') {
    if (!env.GROQ_API_KEY) return json({ error: 'GROQ_API_KEY not configured' }, 503);
    return callOpenAICompat(
      'https://api.groq.com/openai/v1/chat/completions',
      env.GROQ_API_KEY,
      'llama-3.3-70b-versatile',
      body
    );
  }

  if (body.provider === 'cf_ai') {
    if (!env.AI) return json({ error: 'CF Workers AI binding missing' }, 503);
    const out = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
      messages: [
        { role: 'system', content: body.system },
        { role: 'user', content: body.prompt },
      ],
      max_tokens: body.maxTokens ?? 1024,
    });
    return json({ text: out.response ?? '' });
  }

  if (body.provider === 'openrouter') {
    if (!env.OPENROUTER_API_KEY) return json({ error: 'OPENROUTER_API_KEY not configured' }, 503);
    return callOpenAICompat(
      'https://openrouter.ai/api/v1/chat/completions',
      env.OPENROUTER_API_KEY,
      'meta-llama/llama-3.3-70b-instruct:free',
      body
    );
  }

  if (body.provider === 'gemini_free') {
    if (!env.GEMINI_API_KEY) return json({ error: 'GEMINI_API_KEY not configured' }, 503);
    return callGemini(env.GEMINI_API_KEY, 'gemini-2.5-flash-lite', body);
  }

  return json({ error: `Unknown provider: ${body.provider}` }, 400);
}