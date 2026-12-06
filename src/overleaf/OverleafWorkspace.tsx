import { PaperAgentPanel } from '../agent/PaperAgentPanel';
import { mergeBibFile } from '../agent/citation';
import type { BibEntry } from '../agent/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import { exportProgramToSvg } from '../studio/geometry';
import { DiagramStudio } from '../studio/DiagramStudio';
import { heuristicDiagramCandidates } from '../ai/diagramAgent';
import { LatexEditor, type LatexEditorHandle } from './LatexEditor';
import { buildFigureSnippet, compileLatexProject } from './busytex';
import { convertDocxFileToLatex } from './docxImport';
import type { CompileResult, FileKind, ProjectFile } from './types';

const DEFAULT_FILES: ProjectFile[] = [
  {
    path: 'main.tex',
    kind: 'tex',
    updatedAt: Date.now(),
    content: [
      '\\documentclass[conference]{IEEEtran}',
      '\\usepackage{graphicx}',
      '\\usepackage{amsmath}',
      '\\title{Hardware-Aware Edge AI Pipeline for Retinal Analysis}',
      '\\author{Piyali-AI Workspace}',
      '\\begin{document}',
      '\\maketitle',
      '',
      '\\section{Methodology}',
      'The proposed dual-stream encoder pipeline processes $512 \\times 512$ input frames through a quantized 3x3 convolution block and an INT8 latent bottleneck backed by weight SRAM.',
      '',
      '\\begin{figure}[t]',
      '  \\centering',
      '  \\includegraphics[width=\\linewidth]{figures/pipeline.pdf}',
      '  \\caption{Encoder-Decoder Hardware Pipeline.}',
      '  \\label{fig:pipeline}',
      '\\end{figure}',
      '',
      '\\section{Conclusion}',
      'Highlight any methodology paragraph and click Generate Diagram to spawn a live editable figure.',
      '\\end{document}',
    ].join('\n'),
  },
  {
    path: 'references.bib',
    kind: 'bib',
    updatedAt: Date.now(),
    content: '% Verified BibTeX entries generated via Citation Wizard (Phase 5)\n',
  },
  {
    path: 'figures/pipeline.dsl',
    kind: 'dsl',
    updatedAt: Date.now(),
    content: [
      'S IEEE_CLEAN 800 320',
      'G g1 20,20 760,280 g0 "Encoder-Decoder Pipeline"',
      'B n1 60,120 140,60 c1 "Input\\n$512 \\\\times 512$"',
      'P n2 @n1.r+50,@n1.y 110,70 c2 "Conv Block\\n3x3"',
      'B n3 @n2.r+50,@n1.y 130,60 c3 "Latent\\nBottleneck"',
      'C n4 @n3.r+50,@n1.y 110,65 c5 "Weight\\nSRAM"',
      'E e1 n1.r->n2.l solid "stride 2"',
      'E e2 n2.r->n3.l ortho "INT8"',
      'E e3 n3.r->n4.l dash "DMA"',
    ].join('\n'),
  },
];

function inferKind(path: string): FileKind {
  if (path.endsWith('.tex')) return 'tex';
  if (path.endsWith('.bib')) return 'bib';
  if (path.endsWith('.dsl')) return 'dsl';
  if (path.endsWith('.cls') || path.endsWith('.sty')) return 'cls';
  return 'other';
}

export function OverleafWorkspace() {
    const [agentOpen, setAgentOpen] = useState(false);
  const [files, setFiles] = useState<ProjectFile[]>(DEFAULT_FILES);
  const [activePath, setActivePath] = useState<string>('main.tex');
  const [rightTab, setRightTab] = useState<'preview' | 'diagrams'>('preview');
  const [selectedText, setSelectedText] = useState('');
  const [pendingExcerpt, setPendingExcerpt] = useState<string | undefined>(undefined);
  const [wasmUrl, setWasmUrl] = useState('');
  const [compileRes, setCompileRes] = useState<CompileResult | null>(null);
  const [compiling, setCompiling] = useState(false);

  const editorRef = useRef<LatexEditorHandle | null>(null);
  const docxInputRef = useRef<HTMLInputElement | null>(null);

  const activeFile = useMemo(
    () => files.find((f) => f.path === activePath) ?? files[0],
    [files, activePath]
  );

  const dslFiles = useMemo(() => files.filter((f) => f.kind === 'dsl'), [files]);

  const diagramCandidates = useMemo(() => {
    const main = files.find((f) => f.path === 'main.tex');
    return main ? heuristicDiagramCandidates(main.content) : [];
  }, [files]);

  const runCompile = async (currentFiles = files) => {
    setCompiling(true);
    const res = await compileLatexProject(currentFiles, 'main.tex', {
      wasmBaseUrl: wasmUrl || undefined,
    });
    setCompileRes((prev) => {
      if (prev?.pdfUrl) URL.revokeObjectURL(prev.pdfUrl);
      return res;
    });
    setCompiling(false);
  };

  useEffect(() => {
    void runCompile(files);
  }, []);

  const updateFileContent = (path: string, content: string) => {
    setFiles((prev) =>
      prev.map((f) => (f.path === path ? { ...f, content, updatedAt: Date.now() } : f))
    );
  };

  const handleAddFile = () => {
    const name = window.prompt('New file path (e.g. sections/intro.tex or figures/fig2.dsl):');
    if (!name?.trim()) return;
    const clean = name.trim();
    if (files.some((f) => f.path === clean)) return;
    const kind = inferKind(clean);
    const starter =
      kind === 'dsl'
        ? 'S IEEE_CLEAN 800 400\nB n1 80,150 140,60 c1 "Module A"'
        : `% ${clean}\n`;
    setFiles((prev) => [...prev, { path: clean, kind, content: starter, updatedAt: Date.now() }]);
    setActivePath(clean);
  };

  const handleDeleteFile = (path: string) => {
    if (path === 'main.tex') return;
    setFiles((prev) => prev.filter((f) => f.path !== path));
    if (activePath === path) setActivePath('main.tex');
  };

  const handleSpawnDiagram = (excerpt: string) => {
    let idx = dslFiles.length + 1;
    while (files.some((f) => f.path === `figures/fig${idx}.dsl`)) idx++;
    const path = `figures/fig${idx}.dsl`;
    const newFile: ProjectFile = {
      path,
      kind: 'dsl',
      content: 'S IEEE_CLEAN 800 400\nB n1 60,150 160,60 c1 "Click Run AI Loop"',
      updatedAt: Date.now(),
    };
    setFiles((prev) => [...prev, newFile]);
    setPendingExcerpt(excerpt);
    setActivePath(path);
  };

  const handleDocxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const latex = await convertDocxFileToLatex(file);
    const updated = files.map((f) =>
      f.path === 'main.tex' ? { ...f, content: latex, updatedAt: Date.now() } : f
    );
    setFiles(updated);
    setActivePath('main.tex');
    void runCompile(updated);
    e.target.value = '';
  };

  const handleInsertIntoTex = (dslPath: string, caption: string) => {
    const snippet = buildFigureSnippet(dslPath, caption);
    const updated = files.map((f) => {
      if (f.path !== 'main.tex') return f;
      const idx = f.content.lastIndexOf('\\end{document}');
      const next =
        idx !== -1
          ? `${f.content.slice(0, idx)}\n${snippet}\n\n${f.content.slice(idx)}`
          : `${f.content}\n\n${snippet}`;
      return { ...f, content: next, updatedAt: Date.now() };
    });
    setFiles(updated);
    setActivePath('main.tex');
    setRightTab('preview');
    void runCompile(updated);
  };

  if (agentOpen) {
    const bibFile = files.find((f) => f.path === 'references.bib');
    return (
        <PaperAgentPanel
        existingBib={bibFile?.content ?? ''}
        onBackToPaper={() => {
            setAgentOpen(false);
            void runCompile(files);
        }}
        onAppendSectionToTex={(latex) => {
            setFiles((prev) =>
            prev.map((f) => {
                if (f.path !== 'main.tex') return f;
                const idx = f.content.lastIndexOf('\\end{document}');
                const next =
                idx !== -1
                    ? `${f.content.slice(0, idx)}\n${latex}\n\n${f.content.slice(idx)}`
                    : `${f.content}\n\n${latex}`;
                return { ...f, content: next, updatedAt: Date.now() };
            })
            );
        }}
        onAddBibEntry={(entry: BibEntry) => {
            setFiles((prev) =>
            prev.map((f) =>
                f.path === 'references.bib'
                ? { ...f, content: mergeBibFile(f.content, entry), updatedAt: Date.now() }
                : f
            )
            );
        }}
        onSpawnFigureStub={(stubId) => {
            const path = `figures/${stubId}.dsl`;
            setFiles((prev) =>
            prev.some((f) => f.path === path)
                ? prev
                : [
                    ...prev,
                    {
                    path,
                    kind: 'dsl',
                    content: `S IEEE_CLEAN 800 400\nB n1 80,150 160,60 c1 "${stubId}"`,
                    updatedAt: Date.now(),
                    },
                ]
            );
        }}
        />
    );
    }
  // Full Diagram Studio mode when editing a .dsl file
  if (activeFile.kind === 'dsl') {
    return (
      <DiagramStudio
        dsl={activeFile.content}
        onDslChange={(next) => updateFileContent(activeFile.path, next)}
        fileName={activeFile.path}
        initialExcerpt={pendingExcerpt}
        onBackToPaper={() => {
          setPendingExcerpt(undefined);
          setActivePath('main.tex');
          void runCompile(files);
        }}
        onInsertIntoTex={(caption) => handleInsertIntoTex(activeFile.path, caption)}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', fontFamily: 'Inter, system-ui, sans-serif', background: '#0F172A', color: '#F8FAFC' }}>
      {/* Top Workspace Bar */}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', borderBottom: '1px solid #1E293B', fontSize: 13 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong>Piyali-AI Overleaf Studio</strong>
          <button onClick={() => docxInputRef.current?.click()} style={topBtn('#334155')}>
            Import .docx
          </button>
            <button onClick={() => setAgentOpen(true)} style={topBtn('#0284C7')}>
                Paper Agent
            </button>
          <input ref={docxInputRef} type="file" accept=".docx" onChange={handleDocxUpload} style={{ display: 'none' }} />
          <input
            value={wasmUrl}
            onChange={(e) => setWasmUrl(e.target.value)}
            placeholder="Optional BusyTeX R2 URL"
            style={{ background: '#1E293B', color: '#CBD5E1', border: '1px solid #334155', borderRadius: 4, padding: '4px 8px', fontSize: 11, width: 185 }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {selectedText.length > 10 && (
            <button onClick={() => handleSpawnDiagram(selectedText)} style={topBtn('#7C3AED')}>
              Generate Diagram from Selection
            </button>
          )}
          <button onClick={() => void runCompile()} disabled={compiling} style={topBtn('#16A34A')}>
            {compiling ? 'Compiling...' : 'Recompile'}
          </button>
        </div>
      </header>

      {/* 3-Pane Split Workspace */}
      <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr 1fr', flex: 1, minHeight: 0 }}>
        {/* Left Rail: Multi-File Tree + Auto-Detected Diagram Regions */}
        <aside style={{ background: '#111827', borderRight: '1px solid #1E293B', padding: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={railLabel}>Project Files</span>
              <button onClick={handleAddFile} style={{ ...topBtn('#1E293B'), padding: '2px 7px', fontSize: 11 }}>+ File</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {files.map((f) => (
                <div
                  key={f.path}
                  onClick={() => setActivePath(f.path)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '5px 8px',
                    borderRadius: 4,
                    fontSize: 12,
                    cursor: 'pointer',
                    background: activePath === f.path ? '#1D4ED8' : 'transparent',
                    color: activePath === f.path ? '#FFF' : '#CBD5E1',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {f.kind === 'dsl' ? '◇ ' : '▤ '}
                    {f.path}
                  </span>
                  {f.path !== 'main.tex' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteFile(f.path);
                      }}
                      style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: 12 }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section style={{ borderTop: '1px solid #1E293B', paddingTop: 10 }}>
            <div style={railLabel}>Suggested Diagrams ({diagramCandidates.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
              {diagramCandidates.map((cand, i) => (
                <div key={i} style={{ background: '#1E293B', padding: 8, borderRadius: 4, fontSize: 11, color: '#CBD5E1' }}>
                  <div style={{ marginBottom: 6 }}>{cand.slice(0, 95)}...</div>
                  <button onClick={() => handleSpawnDiagram(cand)} style={{ ...topBtn('#2563EB'), width: '100%', fontSize: 11 }}>
                    Create Figure
                  </button>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Center Pane: CodeMirror 6 LaTeX Editor */}
        <section style={{ display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: '1px solid #1E293B' }}>
          <div style={{ padding: '6px 12px', background: '#1E293B', fontSize: 11, color: '#94A3B8', display: 'flex', justifyContent: 'space-between' }}>
            <span>{activeFile.path}</span>
            <span>{selectedText ? `${selectedText.length} chars selected` : 'Highlight text to generate diagram'}</span>
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>
            <LatexEditor
              ref={editorRef}
              value={activeFile.content}
              onChange={(next) => updateFileContent(activeFile.path, next)}
              onSelectionChange={setSelectedText}
            />
          </div>
        </section>

        {/* Right Pane: Tabbed Live PDF/Preview + Diagrams Gallery */}
        <section style={{ display: 'flex', flexDirection: 'column', minHeight: 0, background: '#F8FAFC', color: '#0F172A' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 12px', background: '#E2E8F0', borderBottom: '1px solid #CBD5E1', fontSize: 12 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={() => setRightTab('preview')} style={tabBtn(rightTab === 'preview')}>
                PDF / Live Preview
              </button>
              <button onClick={() => setRightTab('diagrams')} style={tabBtn(rightTab === 'diagrams')}>
                Diagrams ({dslFiles.length})
              </button>
            </div>
            {compileRes && (
              <span style={{ fontSize: 11, color: '#475569' }}>
                {compileRes.engine} • {compileRes.durationMs}ms
              </span>
            )}
          </div>

          {rightTab === 'preview' ? (
            <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
              {compileRes?.pdfUrl ? (
                <iframe src={compileRes.pdfUrl} title="Compiled PDF" style={{ width: '100%', height: '100%', border: 'none' }} />
              ) : (
                <div
                  style={{ maxWidth: 680, margin: '0 auto', background: '#FFFFFF', padding: 32, boxShadow: '0 2px 12px rgba(15,23,42,0.08)', borderRadius: 4, fontFamily: 'Georgia, serif', fontSize: 14 }}
                  onClick={(e) => {
                    const target = (e.target as HTMLElement).closest('[data-line]');
                    const line = Number(target?.getAttribute('data-line'));
                    if (line > 0) editorRef.current?.jumpToLine(line);
                  }}
                  dangerouslySetInnerHTML={{ __html: compileRes?.previewHtml ?? '' }}
                />
              )}
            </div>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gridTemplateColumns: '1fr', gap: 14 }}>
              {dslFiles.map((df) => {
                const { program } = parseSdDsl(df.content);
                const { boxes } = resolveAndVerify(program);
                const svg = exportProgramToSvg(program, boxes);
                return (
                  <div key={df.path} style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: 6, padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <strong style={{ fontSize: 13 }}>{df.path}</strong>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button onClick={() => setActivePath(df.path)} style={topBtn('#2563EB')}>Edit in Studio</button>
                        <button onClick={() => handleInsertIntoTex(df.path, df.path)} style={topBtn('#0F766E')}>Insert \includegraphics</button>
                      </div>
                    </div>
                    <div style={{ border: '1px solid #E2E8F0', overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: svg }} />
                  </div>
                );
              })}
            </div>
          )}

          {compileRes && (
            <div style={{ padding: '6px 12px', background: compileRes.ok ? '#ECFDF5' : '#FEF2F2', borderTop: '1px solid #CBD5E1', fontSize: 11, color: compileRes.ok ? '#065F46' : '#991B1B' }}>
              {compileRes.log}
              {compileRes.diagnostics.map((d, i) => (
                <span key={i} style={{ marginLeft: 10 }}>
                  [L{d.line} {d.severity}] {d.message}
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

const railLabel: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: '#94A3B8',
};

function topBtn(bg: string): React.CSSProperties {
  return {
    padding: '5px 10px',
    fontSize: 12,
    fontWeight: 600,
    color: '#FFFFFF',
    background: bg,
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
  };
}

function tabBtn(active: boolean): React.CSSProperties {
  return {
    padding: '4px 10px',
    fontSize: 12,
    fontWeight: 600,
    borderRadius: 4,
    border: '1px solid #CBD5E1',
    background: active ? '#0F172A' : '#FFFFFF',
    color: active ? '#FFFFFF' : '#0F172A',
    cursor: 'pointer',
  };
}