import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import type { AIProviderRouter } from './router';
import type { DiagramLoopResult, LoopIteration } from './types';

const SD_DSL_SYSTEM = `You are a scientific diagram compiler emitting ONLY valid SD-DSL lines. No prose, no markdown fences.
Grammar (1 line = 1 layer, z-ordered bottom to top):
S <IEEE_CLEAN|NATURE_MUTED|DARK_TECH> <W> <H>
G <id> <x,y> <w,h> g0 "<Group Title>"
B|P|C|O|D <id> <x,y> <w,h> <c1..c8|g0..g3> "<Label with \\n>"
T <id> <x,y> <color> "<Text>"
E <id> <src.t|r|b|l|c>-><dst.t|r|b|l|c> <solid|dash|dot|ortho|curve> ["<label>"]
Relative coords allowed: @prevId.r+50,@prevId.y (props: l,r,t,b,x,y,cx,cy).
Rules: Keep all nodes inside canvas W x H. Never overlap non-G shapes. Size boxes wide enough for labels.`;

const VALID_LINE_RE = /^(?:S|G|B|P|C|O|D|T|E|#)\s+/;

export function extractCleanDsl(raw: string): string {
  const unfenced = raw.replace(/```[a-zA-Z0-9_-]*\n?/g, '').replace(/```/g, '');
  return unfenced
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => VALID_LINE_RE.test(l))
    .join('\n');
}

export async function generateDiagramClosedLoop(
  excerpt: string,
  router: AIProviderRouter,
  opts?: {
    existingDsl?: string;
    maxIterations?: number;
    confidential?: boolean;
    onProgress?: (iter: LoopIteration) => void;
  }
): Promise<DiagramLoopResult> {
  const maxIter = opts?.maxIterations ?? 3;
  const iterations: LoopIteration[] = [];

  let currentDsl = opts?.existingDsl ?? '';
  let prompt = currentDsl
    ? `Modify this SD-DSL diagram per request.\nRequest: ${excerpt}\n\nCurrent SD-DSL:\n${currentDsl}`
    : `Convert this scientific excerpt into a clean IEEE_CLEAN 800x400 SD-DSL diagram:\n${excerpt}`;

  for (let step = 1; step <= maxIter; step++) {
    // Use T1 local SLM only for minor 1-issue repair patches when not confidential-BYOK
    const useT1 = step > 1 && iterations[iterations.length - 1]?.geomIssues.length === 1 && !opts?.confidential;

    const res = await router.complete({
      tier: opts?.confidential ? 'T3_BYOK_HEAVY' : useT1 ? 'T1_LOCAL_SLM' : 'T2_FREE_CLOUD',
      system: SD_DSL_SYSTEM,
      prompt,
      maxTokens: 900,
      temperature: step === 1 ? 0.2 : 0.1,
      confidential: opts?.confidential,
    });

    currentDsl = extractCleanDsl(res.text);
    const { program, errors } = parseSdDsl(currentDsl);
    const { issues } = resolveAndVerify(program);

    const parseErrors = errors.map((e) => e.message);
    const geomIssues = issues.map((i) => `[${i.code}] L${i.line}: ${i.message}`);

    const iter: LoopIteration = {
      step,
      dsl: currentDsl,
      parseErrors,
      geomIssues,
      provider: res.provider,
    };
    iterations.push(iter);
    opts?.onProgress?.(iter);

    if (currentDsl.length > 0 && parseErrors.length === 0 && geomIssues.length === 0) {
      return { dsl: currentDsl, converged: true, iterations };
    }

    const feedback = [
      ...parseErrors.map((e) => `- PARSE: ${e}`),
      ...geomIssues.map((g) => `- GEOM: ${g}`),
    ].join('\n');

    prompt = [
      `Fix ONLY the violations below and return the complete corrected SD-DSL:`,
      feedback || '- Output was empty; emit valid SD-DSL lines.',
      `\nPrevious SD-DSL:\n${currentDsl}`,
    ].join('\n');
  }

  return { dsl: currentDsl, converged: false, iterations };
}

export function heuristicDiagramCandidates(latex: string): string[] {
  const blocks = latex.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const kw = /\b(architecture|pipeline|workflow|encoder|decoder|module|block|stage|sensor|fpga|flow|system)\b/i;
  return blocks.filter((b) => b.length >= 60 && kw.test(b)).slice(0, 6);
}