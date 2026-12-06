import type { AIRequest, AIResponse, CloudProvider, RouterConfig } from './types';

interface CooldownEntry {
  until: number;
  reason: string;
}

type FetchFn = typeof fetch;
type WorkerFactory = () => Worker;

export class AIProviderRouter {
  private config: Required<Omit<RouterConfig, 'byok'>> & { byok: RouterConfig['byok'] };
  private cooldowns = new Map<CloudProvider, CooldownEntry>();
  private worker: Worker | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private fetchImpl: FetchFn;
  private workerFactory: WorkerFactory;

  constructor(
    config: RouterConfig = {},
    deps?: { fetchImpl?: FetchFn; workerFactory?: WorkerFactory }
  ) {
    this.config = {
      endpoint: config.endpoint ?? '/api/llm-router',
      allowGeminiFree: config.allowGeminiFree ?? false,
      enableLocalSlm: config.enableLocalSlm ?? true,
      slmIdleMs: config.slmIdleMs ?? 45_000,
      byok: config.byok ?? null,
    };
    this.fetchImpl = deps?.fetchImpl ?? fetch.bind(globalThis);
    this.workerFactory =
      deps?.workerFactory ??
      (() => new Worker(new URL('./slm.worker.ts', import.meta.url), { type: 'module' }));
  }

  updateConfig(patch: Partial<RouterConfig>) {
    this.config = { ...this.config, ...patch };
  }

  getCooldowns(): Record<string, number> {
    const now = Date.now();
    const active: Record<string, number> = {};
    for (const [prov, entry] of this.cooldowns.entries()) {
      if (entry.until > now) active[prov] = Math.ceil((entry.until - now) / 1000);
    }
    return active;
  }

  private isCoolingDown(provider: CloudProvider): boolean {
    const entry = this.cooldowns.get(provider);
    if (!entry) return false;
    if (Date.now() >= entry.until) {
      this.cooldowns.delete(provider);
      return false;
    }
    return true;
  }

  private markCooldown(provider: CloudProvider, seconds: number, reason: string) {
    this.cooldowns.set(provider, { until: Date.now() + seconds * 1000, reason });
  }

  unloadLocalSlm() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.worker) {
      this.worker.terminate(); // Hard-reclaims WASM/WebGPU heap under 500MB cap
      this.worker = null;
    }
  }

  private runLocalSlm(req: AIRequest): Promise<string> {
    if (!this.config.enableLocalSlm) {
      return Promise.reject(new Error('Local SLM disabled'));
    }
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (!this.worker) this.worker = this.workerFactory();

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return new Promise<string>((resolve, reject) => {
      const worker = this.worker!;
      const onMsg = (e: MessageEvent<{ id: string; ok: boolean; text?: string; error?: string }>) => {
        if (e.data.id !== id) return;
        worker.removeEventListener('message', onMsg);
        this.idleTimer = setTimeout(() => this.unloadLocalSlm(), this.config.slmIdleMs);
        if (e.data.ok) resolve(e.data.text ?? '');
        else reject(new Error(e.data.error ?? 'SLM worker error'));
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage({
        id,
        type: 'GENERATE',
        system: req.system,
        prompt: req.prompt,
        maxTokens: req.maxTokens ?? 256,
      });
    });
  }

  private async callCloud(provider: CloudProvider, req: AIRequest): Promise<string> {
    const res = await this.fetchImpl(this.config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        system: req.system,
        prompt: req.prompt,
        maxTokens: req.maxTokens ?? 1024,
        temperature: req.temperature ?? 0.2,
        byok: provider === 'byok' ? this.config.byok : undefined,
      }),
    });

    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('Retry-After')) || 60;
      this.markCooldown(provider, retryAfter, 'rate_limited');
      throw new Error(`${provider} rate limited (${retryAfter}s)`);
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      if (res.status >= 500) this.markCooldown(provider, 30, `http_${res.status}`);
      throw new Error(`${provider} HTTP ${res.status}: ${body.slice(0, 120)}`);
    }

    const data = (await res.json()) as { text?: string; error?: string };
    if (data.error || typeof data.text !== 'string') {
      throw new Error(data.error ?? `${provider} returned empty payload`);
    }
    return data.text;
  }

  async complete(req: AIRequest): Promise<AIResponse> {
    const start = Date.now();

    // 1. Confidential guard: never touch free cloud tiers
    if (req.confidential) {
      if (req.tier === 'T1_LOCAL_SLM' && this.config.enableLocalSlm) {
        const text = await this.runLocalSlm(req);
        return { text, tierUsed: 'T1_LOCAL_SLM', provider: 'local_slm', latencyMs: Date.now() - start };
      }
      if (this.config.byok?.apiKey) {
        const text = await this.callCloud('byok', req);
        return { text, tierUsed: 'T3_BYOK_HEAVY', provider: 'byok', latencyMs: Date.now() - start };
      }
      throw new Error('Confidential mode requires Local SLM (T1) or a BYOK API key (T3).');
    }

    // 2. Tier 1: Local SLM with optional fallback to T2
    if (req.tier === 'T1_LOCAL_SLM') {
      try {
        const text = await this.runLocalSlm(req);
        return { text, tierUsed: 'T1_LOCAL_SLM', provider: 'local_slm', latencyMs: Date.now() - start };
      } catch {
        // Fall through to T2 free cloud if browser cannot run ONNX/WebGPU
      }
    }

    // 3. Tier 3: Explicit BYOK
    if (req.tier === 'T3_BYOK_HEAVY') {
      if (this.config.byok?.apiKey) {
        const text = await this.callCloud('byok', req);
        return { text, tierUsed: 'T3_BYOK_HEAVY', provider: 'byok', latencyMs: Date.now() - start };
      }
      // Fall back to T2 if user has not configured BYOK yet
    }

    // 4. Tier 2: Free-tier failover queue
    const order: CloudProvider[] = ['groq', 'cf_ai', 'openrouter'];
    if (this.config.allowGeminiFree) order.push('gemini_free');

    const errors: string[] = [];
    for (const provider of order) {
      if (this.isCoolingDown(provider)) {
        errors.push(`${provider}: cooling down`);
        continue;
      }
      try {
        const text = await this.callCloud(provider, req);
        return { text, tierUsed: 'T2_FREE_CLOUD', provider, latencyMs: Date.now() - start };
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    // Final safety net: try BYOK if configured
    if (this.config.byok?.apiKey) {
      const text = await this.callCloud('byok', req);
      return { text, tierUsed: 'T3_BYOK_HEAVY', provider: 'byok', latencyMs: Date.now() - start };
    }

    throw new Error(`All AI providers exhausted: ${errors.join(' | ')}`);
  }
}