import type { AIProviderRouter } from '../ai/router';
import { BM25Index } from './ingest';
import type { GroundTruthTable, OutlineSection, ResearchDoc, VettedSentence } from './types';

function extractJsonBlock<T>(raw: string): T {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.search(/[\[{]/);
  const end = Math.max(candidate.lastIndexOf(']'), candidate.lastIndexOf('}'));
  if (start === -1 || end === -1) throw new Error('LLM did not return valid JSON');
  return JSON.parse(candidate.slice(start, end + 1)) as T;
}

export async function deducePaperOutline(
  docs: ResearchDoc[],
  router: AIProviderRouter,
  confidential = false
): Promise<OutlineSection[]> {
  const digest = docs
    .map((d) => `FILE: ${d.name}\nEXCERPT: ${d.text.slice(0, 700)}`)
    .join('\n---\n');

  const res = await router.complete({
    tier: confidential ? 'T3_BYOK_HEAVY' : 'T2_FREE_CLOUD',
    confidential,
    maxTokens: 1000,
    system: `Return ONLY a JSON array of manuscript sections deduced from the research folder.
Schema: [{"id":"sec_intro","title":"Introduction","summary":"...","needsDataTable":false,"tablePrompt":"","figureStubId":"fig_arch"}]
Mark needsDataTable=true wherever experimental results, hardware specs, or ablation numbers must be supplied by the user.`,
    prompt: `Deduce an IEEE/Springer research paper outline from these files:\n\n${digest}`,
  });

  const parsed = extractJsonBlock<Array<Omit<OutlineSection, 'approved'>>>(res.text);
  return parsed.map((s, i) => ({
    id: s.id || `sec_${i + 1}`,
    title: s.title || `Section ${i + 1}`,
    summary: s.summary || '',
    needsDataTable: Boolean(s.needsDataTable),
    tablePrompt: s.tablePrompt || '',
    figureStubId: s.figureStubId || undefined,
    approved: false,
  }));
}

export async function generateTableSchemas(
  sections: OutlineSection[],
  router: AIProviderRouter,
  confidential = false
): Promise<GroundTruthTable[]> {
  const targetSections = sections.filter((s) => s.needsDataTable);
  if (!targetSections.length) return [];

  const res = await router.complete({
    tier: confidential ? 'T3_BYOK_HEAVY' : 'T2_FREE_CLOUD',
    confidential,
    maxTokens: 800,
    system: `Return ONLY a JSON array of empty data-entry tables for the user to fill.
Schema: [{"id":"tab_1","sectionId":"sec_results","title":"Baseline Comparison","columns":["Method","Metric 1","Latency (ms)"],"rows":[["Proposed","",""],["Baseline 1","",""]]}]`,
    prompt: `Generate empty result tables for these sections:\n${JSON.stringify(targetSections)}`,
  });

  return extractJsonBlock<GroundTruthTable[]>(res.text);
}

export async function draftSectionVetted(
  section: OutlineSection,
  bm25: BM25Index,
  groundTruthTables: GroundTruthTable[],
  router: AIProviderRouter,
  opts?: { styleAnchor?: string; confidential?: boolean }
): Promise<VettedSentence[]> {
  const topChunks = bm25.search(`${section.title} ${section.summary}`, 5);
  const context = topChunks.map((c) => `[${c.chunk.docName}] ${c.chunk.text}`).join('\n\n');
  const gtJson = JSON.stringify(groundTruthTables);

  const res = await router.complete({
    tier: 'T3_BYOK_HEAVY',
    confidential: opts?.confidential,
    maxTokens: 1400,
    temperature: 0.35,
    system: `You are an academic writer emitting ONLY a JSON array of sentence objects.
Schema: [{"id":"s1","sentence":"...","tag":"CLAIM|CITED|GENERIC","proofRef":null,"citeReq":null}]
STRICT RULES:
1. NEVER write raw \\cite{...}. For CITED sentences, put [[CITE_REQ:topic]] in the sentence and set citeReq="topic".
2. Every CLAIM must set proofRef to "\\ref{tab:...}", "\\ref{fig:...}", "\\ref{eq:...}", or "GROUND_TRUTH:<tableId>".
3. Never invent numbers outside GROUND_TRUTH_JSON.
4. Vary sentence lengths (mix concise 8-word statements with 22-word technical clauses). Avoid AI clichés (delve, pivotal, tapestry, underscores, seamless, comprehensive framework).`,
    prompt: [
      `Write section "${section.title}" (${section.summary}).`,
      opts?.styleAnchor ? `AUTHOR STYLE SAMPLE:\n${opts.styleAnchor.slice(0, 600)}` : '',
      `GROUND_TRUTH_JSON:\n${gtJson}`,
      `RETRIEVED RESEARCH CONTEXT:\n${context}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  });

  const parsed = extractJsonBlock<VettedSentence[]>(res.text);
  return parsed.map((s, idx) => ({
    id: s.id || `${section.id}_s${idx + 1}`,
    sentence: s.sentence,
    tag: s.tag,
    proofRef: s.proofRef ?? null,
    citeReq: s.citeReq ?? null,
  }));
}

export function renderTableToLatex(table: GroundTruthTable): string {
  const cols = 'l' + 'c'.repeat(Math.max(0, table.columns.length - 1));
  const header = table.columns.join(' & ') + ' \\\\';
  const body = table.rows.map((r) => r.join(' & ') + ' \\\\').join('\n    ');
  return [
    '\\begin{table}[t]',
    '  \\centering',
    `  \\caption{${table.title}}`,
    `  \\label{tab:${table.id}}`,
    `  \\begin{tabular}{${cols}}`,
    '    \\hline',
    `    ${header}`,
    '    \\hline',
    `    ${body}`,
    '    \\hline',
    '  \\end{tabular}',
    '\\end{table}',
  ].join('\n');
}

export function assembleSectionLatex(
  section: OutlineSection,
  sentences: VettedSentence[],
  tables: GroundTruthTable[]
): string {
  const prose = sentences
    .map((s) => {
      if (s.resolvedCiteKey) {
        return s.sentence.replace(/\[\[CITE_REQ:[^\]]*\]\]/g, `\\cite{${s.resolvedCiteKey}}`);
      }
      return s.sentence;
    })
    .join(' ');

  const secTables = tables
    .filter((t) => t.sectionId === section.id)
    .map(renderTableToLatex)
    .join('\n\n');

  return [`\\section{${section.title}}`, prose, secTables].filter(Boolean).join('\n\n');
}