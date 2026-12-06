import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  CheckCircle2,
  ChevronRight,
  FileText,
  FolderUp,
  Lock,
  PenTool,
  Quote,
  Search,
  ShieldAlert,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import { AIProviderRouter } from '../ai/router';
import { BM25Index, chunkDocuments, ingestResearchFile } from './ingest';
import { lintAntiAi, vetSentences } from './vetter';
import { lookupCrossRefDoi, makeBibKey } from './citation';
import {
  assembleSectionLatex,
  deducePaperOutline,
  draftSectionVetted,
  generateTableSchemas,
} from './paperAgent';
import type {
  AgentStage,
  BibEntry,
  GroundTruthTable,
  OutlineSection,
  ResearchDoc,
  SentenceTag,
  VettedSentence,
} from './types';

interface PaperAgentPanelProps {
  existingBib: string;
  onBackToPaper: () => void;
  onAppendSectionToTex: (latex: string) => void;
  onAddBibEntry: (entry: BibEntry) => void;
  onSpawnFigureStub: (stubId: string) => void;
}

const STEPS: Array<{ id: AgentStage; label: string; short: string; icon: typeof FolderUp }> = [
  { id: 'S0_INGEST', label: 'Ingest Folder', short: 'S0', icon: FolderUp },
  { id: 'S1_OUTLINE', label: 'Outline', short: 'S1', icon: FileText },
  { id: 'S2_DATA_HARVEST', label: 'Data Tables', short: 'S2', icon: Table2 },
  { id: 'S3_WRITE_SECTION', label: 'Draft & Vet', short: 'S3', icon: PenTool },
  { id: 'S4_CITE_WIZARD', label: 'Cite & .bib', short: 'S4', icon: Quote },
];

export function PaperAgentPanel({
  existingBib,
  onBackToPaper,
  onAppendSectionToTex,
  onAddBibEntry,
  onSpawnFigureStub,
}: PaperAgentPanelProps) {
  const [stage, setStage] = useState<AgentStage>('S0_INGEST');
  const [docs, setDocs] = useState<ResearchDoc[]>([]);
  const [outline, setOutline] = useState<OutlineSection[]>([]);
  const [tables, setTables] = useState<GroundTruthTable[]>([]);
  const [activeSecIdx, setActiveSecIdx] = useState(0);
  const [sentences, setSentences] = useState<VettedSentence[]>([]);
  const [verifiedKeys, setVerifiedKeys] = useState<Set<string>>(() => {
    const keys = [...existingBib.matchAll(/@\w+\{([^,]+),/g)].map((m) => m[1].trim());
    return new Set(keys);
  });

  // Citation Wizard (1-by-1 modal state)
  const [citeTargetId, setCiteTargetId] = useState<string | null>(null);
  const [doiInput, setDoiInput] = useState('');
  const [bibDraft, setBibDraft] = useState<BibEntry>({
    key: '',
    type: 'article',
    title: '',
    author: '',
    year: '2026',
    venue: '',
    doi: '',
  });

  const [styleAnchor, setStyleAnchor] = useState('');
  const [confidential, setConfidential] = useState(false);
  const [byokKey, setByokKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const router = useMemo(
    () =>
      new AIProviderRouter({
        enableLocalSlm: true,
        byok: byokKey
          ? {
              provider: 'openai_compat',
              baseUrl: 'https://api.openai.com/v1/chat/completions',
              apiKey: byokKey,
              model: 'gpt-4o-mini',
            }
          : null,
      }),
    [byokKey]
  );

  const bm25 = useMemo(() => new BM25Index(chunkDocuments(docs)), [docs]);
  const allDois = useMemo(() => [...new Set(docs.flatMap((d) => d.dois))], [docs]);
  const epistemicIssues = useMemo(
    () => vetSentences(sentences, tables, verifiedKeys),
    [sentences, tables, verifiedKeys]
  );
  const antiAi = useMemo(() => lintAntiAi(sentences, docs), [sentences, docs]);
  const blockingErrors = epistemicIssues.filter((i) => i.severity === 'error');

  const visualStage: AgentStage = citeTargetId ? 'S4_CITE_WIZARD' : stage;
  const activeStepIdx = STEPS.findIndex((s) => s.id === visualStage);

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list?.length) return;
    setBusy(true);
    setError(null);
    try {
      const ingested: ResearchDoc[] = [];
      for (const f of Array.from(list)) ingested.push(await ingestResearchFile(f));
      setDocs((prev) => [...prev, ...ingested]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleDeduceOutline = async () => {
    setBusy(true);
    setError(null);
    try {
      const secs = await deducePaperOutline(docs, router, confidential);
      setOutline(secs);
      setStage('S1_OUTLINE');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApproveOutline = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const s of outline) {
        if (s.figureStubId) onSpawnFigureStub(s.figureStubId);
      }
      const schemas = await generateTableSchemas(outline, router, confidential);
      setTables(schemas);
      setStage(schemas.length ? 'S2_DATA_HARVEST' : 'S3_WRITE_SECTION');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDraftCurrentSection = async () => {
    const sec = outline[activeSecIdx];
    if (!sec) return;
    setBusy(true);
    setError(null);
    try {
      const drafted = await draftSectionVetted(sec, bm25, tables, router, {
        styleAnchor,
        confidential,
      });
      setSentences(drafted);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDoiAutofill = async (doi: string) => {
    setBusy(true);
    setError(null);
    try {
      const entry = await lookupCrossRefDoi(doi);
      setBibDraft(entry);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCitation = () => {
    if (!citeTargetId || !bibDraft.title.trim()) return;
    const key = bibDraft.key.trim() || makeBibKey(bibDraft.author, bibDraft.year, bibDraft.title);
    const finalized: BibEntry = { ...bibDraft, key };
    onAddBibEntry(finalized);
    setVerifiedKeys((prev) => new Set([...prev, key]));
    setSentences((prev) =>
      prev.map((s) => (s.id === citeTargetId ? { ...s, resolvedCiteKey: key } : s))
    );
    const nextUnresolved = sentences.find(
      (s) => s.id !== citeTargetId && s.tag === 'CITED' && !s.resolvedCiteKey
    );
    setCiteTargetId(nextUnresolved?.id ?? null);
    setDoiInput('');
  };

  const handleApproveSection = () => {
    const sec = outline[activeSecIdx];
    if (!sec || blockingErrors.length > 0) return;
    const latex = assembleSectionLatex(sec, sentences, tables);
    onAppendSectionToTex(latex);
    setOutline((prev) => prev.map((s, i) => (i === activeSecIdx ? { ...s, approved: true } : s)));
    setSentences([]);
    if (activeSecIdx + 1 < outline.length) setActiveSecIdx(activeSecIdx + 1);
  };

  return (
    <div className="flex h-screen flex-col bg-[#07090F] text-slate-100">
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-white/10 bg-[#0D111C]/90 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToPaper}
            className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-cyan-400" />
            Overleaf
          </button>
          <div className="h-4 w-px bg-white/10" />
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-fuchsia-400" />
            <span className="bg-gradient-to-r from-violet-200 via-fuchsia-200 to-cyan-200 bg-clip-text text-sm font-bold text-transparent">
              Research Folder → Paper Agent
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-[#121828] px-2.5 py-1 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={confidential}
              onChange={(e) => setConfidential(e.target.checked)}
              className="accent-violet-500"
            />
            <Lock className="h-3 w-3 text-amber-400" />
            Confidential (T3 BYOK)
          </label>
          <input
            type="password"
            placeholder="Optional BYOK Key"
            value={byokKey}
            onChange={(e) => setByokKey(e.target.value)}
            className="w-44 rounded-md border border-white/10 bg-[#07090F] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-violet-500 focus:outline-none"
          />
        </div>
      </header>

      {/* Visual 5-Stage Progress Stepper */}
      <nav className="border-b border-white/10 bg-[#0B0F1A] px-6 py-3">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          {STEPS.map((step, idx) => {
            const Icon = step.icon;
            const isActive = idx === activeStepIdx;
            const isDone = idx < activeStepIdx;
            const clickable =
              (step.id === 'S0_INGEST') ||
              (step.id === 'S1_OUTLINE' && outline.length > 0) ||
              (step.id === 'S2_DATA_HARVEST' && tables.length > 0) ||
              (step.id === 'S3_WRITE_SECTION' && outline.length > 0);

            return (
              <div key={step.id} className="flex flex-1 items-center last:flex-none">
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && step.id !== 'S4_CITE_WIZARD' && setStage(step.id)}
                  className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-md shadow-violet-500/30'
                      : isDone
                        ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25'
                        : 'bg-white/5 text-slate-500'
                  } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Icon className={`h-3.5 w-3.5 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                  )}
                  <span className="font-mono text-[10px] opacity-80">{step.short}</span>
                  <span>{step.label}</span>
                </button>
                {idx < STEPS.length - 1 && (
                  <div className="mx-2 h-0.5 flex-1 rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isDone ? 'w-full bg-gradient-to-r from-emerald-500 to-cyan-400' : 'w-0'
                      }`}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </nav>

      {error && (
        <div className="flex items-center gap-2 border-b border-rose-500/30 bg-rose-950/70 px-6 py-2 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Stage Content */}
      <main className="flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,_#141B30_0%,_#07090F_65%)] p-6">
        <div className="mx-auto max-w-4xl">
          {/* S0: INGEST */}
          {stage === 'S0_INGEST' && (
            <section className="rounded-xl border border-white/10 bg-[#0D111C]/90 p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">Stage 0: Ingest Research Folder</h2>
                  <p className="text-xs text-slate-400">
                    100% client-side PDF/DOCX/code parsing, DOI harvesting, and local BM25 indexing ($0 tokens).
                  </p>
                </div>
                <span className="rounded-full bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-cyan-300 ring-1 ring-cyan-500/30">
                  {docs.length} files indexed
                </span>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-violet-500/40 bg-[#121828]/80 px-4 py-8 text-center transition hover:border-cyan-400/70 hover:bg-violet-500/10">
                <FolderUp className="mb-2 h-8 w-8 text-violet-400" />
                <span className="text-sm font-semibold text-slate-200">
                  Drop or Select Research Files (.pdf, .docx, .tex, .md, .csv, .py)
                </span>
                <span className="mt-1 text-xs text-slate-400">
                  Parsed locally in your browser — raw files never leave your machine
                </span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.tex,.csv,.py"
                  onChange={handleUploadFiles}
                  className="hidden"
                />
              </label>

              <div className="mt-5">
                <label className="block text-xs font-semibold text-slate-300">
                  Author Voice Sample <span className="font-normal text-slate-500">(optional — grounds phrasing against AI detectors)</span>
                  <textarea
                    rows={3}
                    value={styleAnchor}
                    onChange={(e) => setStyleAnchor(e.target.value)}
                    placeholder="Paste 1–2 paragraphs of your own prior technical writing..."
                    className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#07090F] p-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-violet-500 focus:outline-none"
                  />
                </label>
              </div>

              {docs.length > 0 && (
                <div className="mt-4 flex flex-col gap-2">
                  {docs.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-lg border border-white/10 bg-[#121828] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-cyan-400" />
                        <strong className="text-slate-100">{d.name}</strong>
                        <span className="font-mono text-[11px] text-slate-400">
                          {d.pages}p • {d.dois.length} DOIs • {d.rawRefs.length} refs
                        </span>
                      </div>
                      {d.isScannedWarning && (
                        <span className="flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300 ring-1 ring-amber-500/30">
                          <AlertTriangle className="h-3 w-3" /> Image-only PDF
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-6 flex justify-end">
                <button
                  disabled={!docs.length || busy}
                  onClick={handleDeduceOutline}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-500/25 transition hover:brightness-110 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {busy ? 'Analyzing Folder...' : 'Deduce Paper Outline'}
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          )}

          {/* S1: OUTLINE APPROVAL */}
          {stage === 'S1_OUTLINE' && (
            <section className="rounded-xl border border-white/10 bg-[#0D111C]/90 p-6 shadow-2xl">
              <div className="mb-4">
                <h2 className="text-base font-bold text-white">Stage 1: Review & Approve Deduced Outline</h2>
                <p className="text-xs text-slate-400">
                  Edit section titles or toggle empirical data-table requirements before generating tables.
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                {outline.map((sec, idx) => (
                  <div
                    key={sec.id}
                    className="rounded-lg border border-white/10 bg-[#121828] p-3.5 transition hover:border-violet-500/40"
                  >
                    <div className="mb-2 flex items-center gap-3">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-violet-500/20 font-mono text-xs font-bold text-violet-300">
                        {idx + 1}
                      </span>
                      <input
                        value={sec.title}
                        onChange={(e) =>
                          setOutline((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                          )
                        }
                        className="flex-1 rounded-md border border-white/10 bg-[#07090F] px-2.5 py-1.5 text-xs font-semibold text-white focus:border-violet-500 focus:outline-none"
                      />
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={sec.needsDataTable}
                          onChange={(e) =>
                            setOutline((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, needsDataTable: e.target.checked } : s
                              )
                            )
                          }
                          className="accent-cyan-400"
                        />
                        Needs Data Table
                      </label>
                    </div>
                    <p className="pl-9 text-xs leading-relaxed text-slate-400">
                      {sec.summary}{' '}
                      {sec.figureStubId && (
                        <span className="ml-1 rounded bg-fuchsia-500/15 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-300 ring-1 ring-fuchsia-500/30">
                          spawns figures/{sec.figureStubId}.dsl
                        </span>
                      )}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  disabled={busy}
                  onClick={handleApproveOutline}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 disabled:opacity-40"
                >
                  {busy ? 'Building Tables...' : 'Approve Outline & Generate Data Tables'}
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          )}

          {/* S2: DATA HARVEST */}
          {stage === 'S2_DATA_HARVEST' && (
            <section className="rounded-xl border border-white/10 bg-[#0D111C]/90 p-6 shadow-2xl">
              <div className="mb-4">
                <h2 className="text-base font-bold text-white">Stage 2: Supply Ground-Truth Experimental Data</h2>
                <p className="text-xs text-slate-400">
                  Fill only the data cells. Values lock into <code className="text-cyan-300">GROUND_TRUTH_JSON</code> so the LLM cannot fabricate metrics.
                </p>
              </div>

              <div className="flex flex-col gap-5">
                {tables.map((tab, tIdx) => (
                  <div key={tab.id} className="rounded-lg border border-white/10 bg-[#121828] p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-bold text-white">{tab.title}</span>
                      <span className="rounded bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                        {tab.id}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#07090F] text-slate-300">
                            {tab.columns.map((c, ci) => (
                              <th key={ci} className="border border-white/10 px-2.5 py-2 text-left font-semibold">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {tab.rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="border border-white/10 p-1">
                                  <input
                                    value={cell}
                                    onChange={(e) =>
                                      setTables((prev) =>
                                        prev.map((t, ti) =>
                                          ti !== tIdx
                                            ? t
                                            : {
                                                ...t,
                                                rows: t.rows.map((r, ri) =>
                                                  ri !== rIdx
                                                    ? r
                                                    : r.map((v, ci) =>
                                                        ci === cIdx ? e.target.value : v
                                                      )
                                                ),
                                              }
                                        )
                                      )
                                    }
                                    className="w-full rounded bg-[#07090F] px-2 py-1 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-violet-500"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  onClick={() => setStage('S3_WRITE_SECTION')}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110"
                >
                  Lock GROUND_TRUTH_JSON & Start Writing
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          )}

          {/* S3: SECTION-BY-SECTION WRITING & EPISTEMIC VETTING */}
          {stage === 'S3_WRITE_SECTION' && outline[activeSecIdx] && (
            <section className="rounded-xl border border-white/10 bg-[#0D111C]/90 p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <span className="font-mono text-[11px] font-semibold text-violet-400">
                    SECTION {activeSecIdx + 1} OF {outline.length}
                  </span>
                  <h2 className="text-base font-bold text-white">{outline[activeSecIdx].title}</h2>
                </div>
                <button
                  disabled={busy}
                  onClick={handleDraftCurrentSection}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-500/25 transition hover:brightness-110 disabled:opacity-40"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  {busy ? 'Drafting...' : 'Draft Section'}
                </button>
              </div>

              {/* Section progress pills */}
              <div className="mb-4 flex flex-wrap gap-1.5">
                {outline.map((sec, idx) => (
                  <button
                    key={sec.id}
                    onClick={() => {
                      setActiveSecIdx(idx);
                      setSentences([]);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      idx === activeSecIdx
                        ? 'bg-violet-600/30 text-violet-200 ring-1 ring-violet-400/50'
                        : sec.approved
                          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                          : 'bg-white/5 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sec.approved ? '✓ ' : ''}
                    {idx + 1}. {sec.title}
                  </button>
                ))}
              </div>

              {sentences.length > 0 && (
                <>
                  {/* Anti-AI Telemetry Strip */}
                  <div
                    className={`mb-4 flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs ${
                      antiAi.passed
                        ? 'border-emerald-500/30 bg-emerald-950/40 text-emerald-300'
                        : 'border-amber-500/30 bg-amber-950/40 text-amber-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <ShieldAlert className="h-4 w-4" />
                      Anti-AI Linter: {antiAi.passed ? 'Passed' : 'Attention Recommended'}
                    </span>
                    <span className="font-mono text-[11px]">
                      Clichés: {antiAi.clicheHits.length} • Burstiness σ: {antiAi.burstinessStdDev} • 7-gram overlaps: {antiAi.overlapHits.length}
                    </span>
                  </div>

                  {/* Line-by-Line Vetted Sentences */}
                  <div className="flex flex-col gap-3">
                    {sentences.map((s) => {
                      const sIssues = epistemicIssues.filter((i) => i.sentenceId === s.id);
                      const hasErr = sIssues.some((i) => i.severity === 'error');
                      const tagColor =
                        s.tag === 'CLAIM'
                          ? 'bg-fuchsia-500/20 text-fuchsia-300 ring-fuchsia-500/40'
                          : s.tag === 'CITED'
                            ? 'bg-amber-500/20 text-amber-300 ring-amber-500/40'
                            : 'bg-cyan-500/20 text-cyan-300 ring-cyan-500/40';

                      return (
                        <div
                          key={s.id}
                          className={`rounded-lg border bg-[#121828] p-3 transition ${
                            hasErr ? 'border-rose-500/50' : 'border-emerald-500/30'
                          }`}
                        >
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <select
                              value={s.tag}
                              onChange={(e) =>
                                setSentences((prev) =>
                                  prev.map((x) =>
                                    x.id === s.id ? { ...x, tag: e.target.value as SentenceTag } : x
                                  )
                                )
                              }
                              className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ring-1 focus:outline-none ${tagColor}`}
                            >
                              <option value="CLAIM" className="bg-[#0D111C] text-white">CLAIM</option>
                              <option value="CITED" className="bg-[#0D111C] text-white">CITED</option>
                              <option value="GENERIC" className="bg-[#0D111C] text-white">GENERIC</option>
                            </select>

                            {s.tag === 'CLAIM' && (
                              <input
                                placeholder="Proof anchor: \\ref{tab:...} or GROUND_TRUTH:tab_1"
                                value={s.proofRef ?? ''}
                                onChange={(e) =>
                                  setSentences((prev) =>
                                    prev.map((x) =>
                                      x.id === s.id ? { ...x, proofRef: e.target.value } : x
                                    )
                                  )
                                }
                                className="flex-1 rounded-md border border-white/10 bg-[#07090F] px-2.5 py-1 font-mono text-[11px] text-slate-200 focus:border-violet-500 focus:outline-none"
                              />
                            )}

                            {s.tag === 'CITED' && (
                              <button
                                onClick={() => setCiteTargetId(s.id)}
                                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-white transition ${
                                  s.resolvedCiteKey
                                    ? 'bg-teal-600 hover:bg-teal-500'
                                    : 'bg-amber-600 shadow-sm shadow-amber-500/30 hover:bg-amber-500'
                                }`}
                              >
                                <Quote className="h-3 w-3" />
                                {s.resolvedCiteKey
                                  ? `Cited: ${s.resolvedCiteKey}`
                                  : 'Resolve Citation (UI Wizard)'}
                              </button>
                            )}
                          </div>

                          <textarea
                            rows={2}
                            value={s.sentence}
                            onChange={(e) =>
                              setSentences((prev) =>
                                prev.map((x) =>
                                  x.id === s.id ? { ...x, sentence: e.target.value } : x
                                )
                              )
                            }
                            className="w-full rounded-md border border-white/10 bg-[#07090F] p-2 text-xs leading-relaxed text-slate-100 focus:border-violet-500 focus:outline-none"
                          />

                          {sIssues.map((iss, idx) => (
                            <div
                              key={idx}
                              className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${
                                iss.severity === 'error' ? 'text-rose-300' : 'text-amber-300'
                              }`}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                <strong>[{iss.code}]</strong> {iss.message}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-5 flex justify-end">
                    <button
                      disabled={blockingErrors.length > 0}
                      onClick={handleApproveSection}
                      className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                        blockingErrors.length > 0
                          ? 'cursor-not-allowed bg-slate-800 text-slate-400'
                          : 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110'
                      }`}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {blockingErrors.length > 0
                        ? `Resolve ${blockingErrors.length} Epistemic Blockers to Approve`
                        : 'Approve Section & Append to main.tex'}
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </main>

      {/* S4: 1-BY-1 CITATION WIZARD MODAL */}
      {citeTargetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-violet-500/30 bg-[#0D111C] p-6 shadow-2xl shadow-violet-950/50">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Quote className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-bold text-white">Stage 4: 1-by-1 Citation & .bib Wizard</h3>
              </div>
              <button
                onClick={() => setCiteTargetId(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 rounded-lg border border-white/10 bg-[#121828] p-3 text-xs leading-relaxed text-slate-300">
              {sentences.find((s) => s.id === citeTargetId)?.sentence}
            </div>

            <div className="mb-3 flex gap-2">
              <input
                value={doiInput}
                onChange={(e) => setDoiInput(e.target.value)}
                placeholder="Paste DOI (e.g. 10.1109/...) for CrossRef autofill"
                className="flex-1 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                disabled={!doiInput.trim() || busy}
                onClick={() => void handleDoiAutofill(doiInput)}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-40"
              >
                <Search className="h-3.5 w-3.5" />
                CrossRef
              </button>
            </div>

            {allDois.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                <span>Harvested DOIs:</span>
                {allDois.slice(0, 6).map((d) => (
                  <button
                    key={d}
                    onClick={() => {
                      setDoiInput(d);
                      void handleDoiAutofill(d);
                    }}
                    className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-500/15"
                  >
                    {d}
                  </button>
                ))}
              </div>
            )}

            <div className="mb-5 grid grid-cols-2 gap-2.5">
              {(['key', 'author', 'title', 'venue', 'year', 'doi'] as const).map((field) => (
                <input
                  key={field}
                  placeholder={field.toUpperCase()}
                  value={bibDraft[field] ?? ''}
                  onChange={(e) => setBibDraft((prev) => ({ ...prev, [field]: e.target.value }))}
                  className="rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-500 focus:outline-none"
                />
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCiteTargetId(null)}
                className="rounded-lg border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveCitation}
                className="flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-md shadow-emerald-500/25 hover:brightness-110"
              >
                Save to .bib & Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}