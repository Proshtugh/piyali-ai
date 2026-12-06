import { useMemo, useState } from 'react';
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
    // Advance to next unresolved CITED sentence automatically (1-by-1 flow)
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
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', fontFamily: 'Inter, system-ui, sans-serif', background: '#0F172A', color: '#F8FAFC' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 16px', borderBottom: '1px solid #1E293B', fontSize: 13 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button onClick={onBackToPaper} style={btn('#334155')}>← Overleaf</button>
          <strong>Module C: Research Folder → Paper Agent</strong>
          <span style={{ color: '#94A3B8', fontSize: 11 }}>Stage: {stage}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <label style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
            Confidential (T3 BYOK)
          </label>
          <input
            type="password"
            placeholder="Optional BYOK Key"
            value={byokKey}
            onChange={(e) => setByokKey(e.target.value)}
            style={{ background: '#1E293B', color: '#FFF', border: '1px solid #334155', borderRadius: 4, padding: '4px 8px', fontSize: 11, width: 150 }}
          />
        </div>
      </header>

      {error && (
        <div style={{ padding: '8px 16px', background: '#7F1D1D', color: '#FEE2E2', fontSize: 12 }}>
          {error}
        </div>
      )}

      <main style={{ flex: 1, overflowY: 'auto', padding: 20, maxWidth: 980, width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
        {/* S0: INGEST */}
        {stage === 'S0_INGEST' && (
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Stage 0: Ingest Research Folder (Client-Side BM25)</h3>
            <input type="file" multiple accept=".pdf,.docx,.txt,.md,.tex,.csv,.py" onChange={handleUploadFiles} />
            <div style={{ marginTop: 12 }}>
              <label style={{ fontSize: 12, color: '#CBD5E1' }}>
                Optional Author Voice Sample (grounds phrasing against AI detectors):
                <textarea
                  rows={3}
                  value={styleAnchor}
                  onChange={(e) => setStyleAnchor(e.target.value)}
                  placeholder="Paste 1-2 paragraphs of your own previous technical writing..."
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: 4, background: '#0F172A', color: '#F8FAFC', border: '1px solid #334155', borderRadius: 4, padding: 8, fontSize: 12 }}
                />
              </label>
            </div>
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {docs.map((d) => (
                <div key={d.id} style={{ padding: 8, background: '#0F172A', borderRadius: 4, fontSize: 12, display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    <strong>{d.name}</strong> ({d.pages}p, {d.dois.length} DOIs, {d.rawRefs.length} refs)
                  </span>
                  {d.isScannedWarning && <span style={{ color: '#FBBF24' }}>⚠ Image-only PDF detected</span>}
                </div>
              ))}
            </div>
            <button disabled={!docs.length || busy} onClick={handleDeduceOutline} style={{ ...btn('#2563EB'), marginTop: 14 }}>
              {busy ? 'Analyzing Folder...' : 'Deduce Paper Outline →'}
            </button>
          </section>
        )}

        {/* S1: OUTLINE APPROVAL */}
        {stage === 'S1_OUTLINE' && (
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Stage 1: Review & Approve Deduced Outline</h3>
            {outline.map((sec, idx) => (
              <div key={sec.id} style={{ padding: 10, background: '#0F172A', borderRadius: 4, marginBottom: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                  <input
                    value={sec.title}
                    onChange={(e) =>
                      setOutline((prev) => prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)))
                    }
                    style={{ flex: 1, background: '#1E293B', color: '#FFF', border: '1px solid #334155', borderRadius: 4, padding: 4 }}
                  />
                  <label style={{ fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={sec.needsDataTable}
                      onChange={(e) =>
                        setOutline((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, needsDataTable: e.target.checked } : s))
                        )
                      }
                    />{' '}
                    Needs Data Table
                  </label>
                </div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>
                  {sec.summary} {sec.figureStubId ? `[Spawns figures/${sec.figureStubId}.dsl]` : ''}
                </div>
              </div>
            ))}
            <button disabled={busy} onClick={handleApproveOutline} style={btn('#16A34A')}>
              {busy ? 'Building Tables...' : 'Approve Outline & Generate Data Tables →'}
            </button>
          </section>
        )}

        {/* S2: DATA HARVEST */}
        {stage === 'S2_DATA_HARVEST' && (
          <section style={card}>
            <h3 style={{ marginTop: 0 }}>Stage 2: Supply Ground-Truth Experimental Data</h3>
            {tables.map((tab, tIdx) => (
              <div key={tab.id} style={{ marginBottom: 16, padding: 10, background: '#0F172A', borderRadius: 4 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                  {tab.title} (ID: <code>{tab.id}</code>)
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr>
                      {tab.columns.map((c, ci) => (
                        <th key={ci} style={{ border: '1px solid #334155', padding: 6, textAlign: 'left' }}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tab.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} style={{ border: '1px solid #334155', padding: 4 }}>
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
                                              : r.map((v, ci) => (ci === cIdx ? e.target.value : v))
                                          ),
                                        }
                                  )
                                )
                              }
                              style={{ width: '100%', boxSizing: 'border-box', background: '#1E293B', color: '#FFF', border: 'none', padding: 4 }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            <button onClick={() => setStage('S3_WRITE_SECTION')} style={btn('#16A34A')}>
              Lock GROUND_TRUTH_JSON & Start Writing →
            </button>
          </section>
        )}

        {/* S3: SECTION-BY-SECTION WRITING & EPISTEMIC VETTING */}
        {stage === 'S3_WRITE_SECTION' && outline[activeSecIdx] && (
          <section style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>
                Stage 3: Section {activeSecIdx + 1}/{outline.length} — {outline[activeSecIdx].title}
              </h3>
              <button disabled={busy} onClick={handleDraftCurrentSection} style={btn('#2563EB')}>
                {busy ? 'Drafting...' : 'Draft Section'}
              </button>
            </div>

            {sentences.length > 0 && (
              <>
                <div style={{ padding: 8, marginBottom: 10, borderRadius: 4, fontSize: 12, background: antiAi.passed ? '#064E3B' : '#78350F' }}>
                  Anti-AI Linter: Clichés={antiAi.clicheHits.length} | Burstiness σ={antiAi.burstinessStdDev} | 7-gram overlaps={antiAi.overlapHits.length}
                </div>

                {sentences.map((s) => {
                  const sIssues = epistemicIssues.filter((i) => i.sentenceId === s.id);
                  return (
                    <div key={s.id} style={{ padding: 10, marginBottom: 8, background: '#0F172A', borderRadius: 4, borderLeft: `4px solid ${sIssues.some((i) => i.severity === 'error') ? '#EF4444' : '#22C55E'}` }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6, fontSize: 11 }}>
                        <select
                          value={s.tag}
                          onChange={(e) =>
                            setSentences((prev) =>
                              prev.map((x) => (x.id === s.id ? { ...x, tag: e.target.value as SentenceTag } : x))
                            )
                          }
                          style={{ background: '#1E293B', color: '#FFF', border: '1px solid #334155', borderRadius: 4, padding: '2px 4px' }}
                        >
                          <option value="CLAIM">CLAIM</option>
                          <option value="CITED">CITED</option>
                          <option value="GENERIC">GENERIC</option>
                        </select>
                        {s.tag === 'CLAIM' && (
                          <input
                            placeholder="Proof anchor: \\ref{tab:...} or GROUND_TRUTH:tab_1"
                            value={s.proofRef ?? ''}
                            onChange={(e) =>
                              setSentences((prev) =>
                                prev.map((x) => (x.id === s.id ? { ...x, proofRef: e.target.value } : x))
                              )
                            }
                            style={{ flex: 1, background: '#1E293B', color: '#FFF', border: '1px solid #334155', borderRadius: 4, padding: '2px 6px', fontSize: 11 }}
                          />
                        )}
                        {s.tag === 'CITED' && (
                          <button onClick={() => setCiteTargetId(s.id)} style={btn(s.resolvedCiteKey ? '#0F766E' : '#D97706')}>
                            {s.resolvedCiteKey ? `Cited: ${s.resolvedCiteKey}` : 'Resolve Citation (UI Wizard)'}
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={2}
                        value={s.sentence}
                        onChange={(e) =>
                          setSentences((prev) =>
                            prev.map((x) => (x.id === s.id ? { ...x, sentence: e.target.value } : x))
                          )
                        }
                        style={{ width: '100%', boxSizing: 'border-box', background: '#1E293B', color: '#F8FAFC', border: '1px solid #334155', borderRadius: 4, padding: 6, fontSize: 12 }}
                      />
                      {sIssues.map((iss, idx) => (
                        <div key={idx} style={{ fontSize: 11, color: iss.severity === 'error' ? '#FCA5A5' : '#FDE68A', marginTop: 4 }}>
                          [{iss.code}] {iss.message}
                        </div>
                      ))}
                    </div>
                  );
                })}

                <button
                  disabled={blockingErrors.length > 0}
                  onClick={handleApproveSection}
                  style={{ ...btn(blockingErrors.length > 0 ? '#475569' : '#16A34A'), marginTop: 10 }}
                >
                  {blockingErrors.length > 0
                    ? `Resolve ${blockingErrors.length} Epistemic Blockers to Approve`
                    : 'Approve Section & Append to main.tex →'}
                </button>
              </>
            )}
          </section>
        )}

        {/* S4: 1-BY-1 CITATION WIZARD MODAL */}
        {citeTargetId && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
            <div style={{ ...card, maxWidth: 560, width: '100%' }}>
              <h3 style={{ marginTop: 0 }}>Stage 4: 1-by-1 Citation & .bib Wizard</h3>
              <div style={{ fontSize: 12, color: '#CBD5E1', marginBottom: 10 }}>
                Sentence: {sentences.find((s) => s.id === citeTargetId)?.sentence}
              </div>

              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                <input
                  value={doiInput}
                  onChange={(e) => setDoiInput(e.target.value)}
                  placeholder="Paste DOI (e.g. 10.1109/...) for CrossRef autofill"
                  style={{ flex: 1, background: '#0F172A', color: '#FFF', border: '1px solid #334155', borderRadius: 4, padding: 6, fontSize: 12 }}
                />
                <button disabled={!doiInput.trim() || busy} onClick={() => handleDoiAutofill(doiInput)} style={btn('#2563EB')}>
                  CrossRef Lookup
                </button>
              </div>

              {allDois.length > 0 && (
                <div style={{ fontSize: 11, marginBottom: 10, color: '#94A3B8' }}>
                  Harvested DOIs:{' '}
                  {allDois.slice(0, 6).map((d) => (
                    <button key={d} onClick={() => { setDoiInput(d); void handleDoiAutofill(d); }} style={{ ...btn('#334155'), marginRight: 4, marginTop: 4, fontSize: 10, padding: '2px 6px' }}>
                      {d}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                {(['key', 'author', 'title', 'venue', 'year', 'doi'] as const).map((field) => (
                  <input
                    key={field}
                    placeholder={field.toUpperCase()}
                    value={bibDraft[field] ?? ''}
                    onChange={(e) => setBibDraft((prev) => ({ ...prev, [field]: e.target.value }))}
                    style={{ background: '#0F172A', color: '#FFF', border: '1px solid #334155', borderRadius: 4, padding: 6, fontSize: 12 }}
                  />
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button onClick={() => setCiteTargetId(null)} style={btn('#475569')}>Cancel</button>
                <button onClick={handleSaveCitation} style={btn('#16A34A')}>Save to .bib & Next →</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

const card: React.CSSProperties = {
  background: '#1E293B',
  border: '1px solid #334155',
  borderRadius: 8,
  padding: 16,
};

function btn(bg: string): React.CSSProperties {
  return {
    padding: '6px 12px',
    fontSize: 12,
    fontWeight: 600,
    color: '#FFFFFF',
    background: bg,
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
  };
}