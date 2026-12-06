import type { AntiAiReport, EpistemicIssue, GroundTruthTable, ResearchDoc, VettedSentence } from './types';

const AI_CLICHES = [
  'delve', 'pivotal', 'tapestry', 'underscores', 'in the realm of',
  'comprehensive framework', 'testament to', 'game-changer', 'seamlessly',
  'leverage the power', 'it is worth noting', 'not only', 'furthermore, it is crucial',
  'ever-evolving', 'holistic approach', 'multifaceted',
];

const DISGUISED_CLAIM_RE =
  /\b\d+(?:\.\d+)?%|\b(?:\d+(?:\.\d+)?x|outperforms?|superior|state-of-the-art|sota|significantly|first to|novel|reduces? by|improves? by)\b/i;
const RAW_CITE_RE = /\\cite[a-z]*\{[^}]+\}/i;

export function vetSentences(
  sentences: VettedSentence[],
  groundTruthTables: GroundTruthTable[],
  verifiedBibKeys: Set<string>
): EpistemicIssue[] {
  const issues: EpistemicIssue[] = [];
  const validTableIds = new Set(groundTruthTables.map((t) => t.id));

  for (const s of sentences) {
    if (RAW_CITE_RE.test(s.sentence)) {
      issues.push({
        sentenceId: s.id,
        severity: 'error',
        code: 'RAW_CITE_BANNED',
        message: 'Raw \\cite{} emitted by LLM is forbidden. Use [[CITE_REQ:...]] and Citation UI Wizard.',
      });
    }

    if (s.tag === 'CITED') {
      const hasValidKey = s.resolvedCiteKey && verifiedBibKeys.has(s.resolvedCiteKey);
      if (!hasValidKey) {
        issues.push({
          sentenceId: s.id,
          severity: 'error',
          code: 'UNRESOLVED_CITE',
          message: `Citation required (${s.citeReq ?? 'unspecified source'}). Resolve in Citation Wizard.`,
        });
      }
    }

    if (s.tag === 'CLAIM') {
      const ref = s.proofRef?.trim() ?? '';
      const validLatexRef = /^\\ref\{(?:tab|fig|eq):[A-Za-z0-9_:-]+\}$/.test(ref);
      const gtMatch = ref.match(/^GROUND_TRUTH:([A-Za-z0-9_-]+)/);
      const validGtRef = gtMatch ? validTableIds.has(gtMatch[1]) : false;

      if (!validLatexRef && !validGtRef) {
        issues.push({
          sentenceId: s.id,
          severity: 'error',
          code: 'UNBACKED_CLAIM',
          message: 'CLAIM lacks a verified proof anchor (\\ref{tab/fig/eq:...} or GROUND_TRUTH:<tableId>).',
        });
      }
    }

    if (s.tag === 'GENERIC' && DISGUISED_CLAIM_RE.test(s.sentence)) {
      issues.push({
        sentenceId: s.id,
        severity: 'warning',
        code: 'DISGUISED_CLAIM',
        message: 'GENERIC line contains quantitative/superlative wording; reclassify as CLAIM or CITED.',
      });
    }
  }

  return issues;
}

function buildNGrams(text: string, n = 7): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const grams = new Set<string>();
  for (let i = 0; i <= words.length - n; i++) {
    grams.add(words.slice(i, i + n).join(' '));
  }
  return grams;
}

export function lintAntiAi(sentences: VettedSentence[], corpusDocs: ResearchDoc[]): AntiAiReport {
  const clicheHits: AntiAiReport['clicheHits'] = [];
  const wordCounts: number[] = [];
  const overlapHits: AntiAiReport['overlapHits'] = [];

  const docGrams = corpusDocs.map((d) => ({ name: d.name, grams: buildNGrams(d.text, 7) }));

  for (const s of sentences) {
    const lower = s.sentence.toLowerCase();
    for (const term of AI_CLICHES) {
      if (lower.includes(term)) {
        clicheHits.push({ term, sentenceId: s.id });
      }
    }

    const words = s.sentence.trim().split(/\s+/).filter(Boolean);
    wordCounts.push(words.length);

    const sGrams = buildNGrams(s.sentence, 7);
    if (sGrams.size > 0) {
      for (const dg of docGrams) {
        let shared = 0;
        for (const g of sGrams) {
          if (dg.grams.has(g)) shared++;
        }
        const ratio = shared / sGrams.size;
        if (ratio >= 0.25) {
          overlapHits.push({
            sentenceId: s.id,
            docName: dg.name,
            overlapRatio: Math.round(ratio * 100) / 100,
          });
        }
      }
    }
  }

  const mean = wordCounts.length
    ? wordCounts.reduce((a, b) => a + b, 0) / wordCounts.length
    : 0;
  const variance = wordCounts.length
    ? wordCounts.reduce((acc, w) => acc + (w - mean) ** 2, 0) / wordCounts.length
    : 0;
  const burstinessStdDev = Math.round(Math.sqrt(variance) * 100) / 100;
  const lowBurstinessWarning = wordCounts.length >= 4 && burstinessStdDev < 4.5;

  return {
    clicheHits,
    burstinessStdDev,
    lowBurstinessWarning,
    overlapHits,
    passed: clicheHits.length === 0 && overlapHits.length === 0 && !lowBurstinessWarning,
  };
}