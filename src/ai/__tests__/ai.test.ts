import { describe, expect, it, vi } from 'vitest';
import { AIProviderRouter } from '../router';
import { generateDiagramClosedLoop, heuristicDiagramCandidates } from '../diagramAgent';

describe('Phase 3: 4-Tier AIProviderRouter & Closed-Loop Agent', () => {
  it('rotates T2 free-tier providers automatically on HTTP 429 cooldown', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { provider: string };
      calls.push(body.provider);
      if (body.provider === 'groq') {
        return new Response('rate limit', { status: 429, headers: { 'Retry-After': '45' } });
      }
      return new Response(JSON.stringify({ text: 'OK_FROM_CF_AI' }), { status: 200 });
    }) as unknown as typeof fetch;

    const router = new AIProviderRouter({ enableLocalSlm: false }, { fetchImpl: mockFetch });
    const res = await router.complete({ tier: 'T2_FREE_CLOUD', system: 's', prompt: 'p' });

    expect(calls).toEqual(['groq', 'cf_ai']);
    expect(res.provider).toBe('cf_ai');
    expect(res.text).toBe('OK_FROM_CF_AI');
    expect(router.getCooldowns().groq).toBeGreaterThan(0);
  });

  it('blocks free cloud tiers when confidential=true and routes strictly to BYOK', async () => {
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { provider: string };
      expect(body.provider).toBe('byok');
      return new Response(JSON.stringify({ text: 'PRIVATE_OUT' }), { status: 200 });
    }) as unknown as typeof fetch;

    const router = new AIProviderRouter(
      {
        enableLocalSlm: false,
        byok: { provider: 'openai_compat', baseUrl: 'https://x', apiKey: 'sk-test', model: 'm' },
      },
      { fetchImpl: mockFetch }
    );

    const res = await router.complete({
      tier: 'T3_BYOK_HEAVY',
      system: 's',
      prompt: 'secret draft',
      confidential: true,
    });
    expect(res.provider).toBe('byok');
  });

  it('detects AABB overlap in iteration 1 and converges to 0 issues in iteration 2', async () => {
    let attempt = 0;
    const mockFetch = vi.fn(async () => {
      attempt++;
      const dsl =
        attempt === 1
          ? [
              'S IEEE_CLEAN 600 300',
              'B n1 40,100 120,60 c1 "Input"',
              'B n2 80,100 120,60 c2 "Overlap"',
            ].join('\n')
          : [
              'S IEEE_CLEAN 600 300',
              'B n1 40,100 120,60 c1 "Input"',
              'B n2 @n1.r+50,@n1.y 120,60 c2 "Fixed"',
              'E e1 n1.r->n2.l solid',
            ].join('\n');
      return new Response(JSON.stringify({ text: dsl }), { status: 200 });
    }) as unknown as typeof fetch;

    const router = new AIProviderRouter({ enableLocalSlm: false }, { fetchImpl: mockFetch });
    const result = await generateDiagramClosedLoop('Encoder feeds fixed block', router, {
      maxIterations: 3,
    });

    expect(result.converged).toBe(true);
    expect(result.iterations).toHaveLength(2);
    expect(result.iterations[0].geomIssues.some((g) => g.includes('OVERLAP'))).toBe(true);
    expect(result.iterations[1].geomIssues).toEqual([]);
  });

  it('extracts candidate diagram passages from LaTeX heuristically at Tier 0', () => {
    const tex = `Intro text short.\n\nThe proposed dual-stream encoder pipeline processes 512x512 retinal images through an FPGA module before latent quantization.`;
    const hits = heuristicDiagramCandidates(tex);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('dual-stream encoder pipeline');
  });
});