export type AITier = 'T0_LOCAL_CODE' | 'T1_LOCAL_SLM' | 'T2_FREE_CLOUD' | 'T3_BYOK_HEAVY';

export type CloudProvider = 'groq' | 'cf_ai' | 'openrouter' | 'gemini_free' | 'byok';

export interface BYOKConfig {
  provider: 'openai_compat' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface RouterConfig {
  endpoint?: string; // Default: /api/llm-router
  allowGeminiFree?: boolean; // Opt-in due to free-tier training policy
  enableLocalSlm?: boolean;
  slmIdleMs?: number; // Auto-terminate worker to reclaim <500MB RAM
  byok?: BYOKConfig | null;
}

export interface AIRequest {
  tier: Exclude<AITier, 'T0_LOCAL_CODE'>;
  system: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  confidential?: boolean; // Forces T1 or T3; blocks free cloud
}

export interface AIResponse {
  text: string;
  tierUsed: AITier;
  provider: CloudProvider | 'local_slm';
  latencyMs: number;
}

export interface LoopIteration {
  step: number;
  dsl: string;
  parseErrors: string[];
  geomIssues: string[];
  provider: string;
}

export interface DiagramLoopResult {
  dsl: string;
  converged: boolean;
  iterations: LoopIteration[];
}