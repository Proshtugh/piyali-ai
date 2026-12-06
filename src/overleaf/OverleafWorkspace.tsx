import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  FileCode2,
  FilePlus2,
  LayoutGrid,
  Play,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  FileText,
} from 'lucide-react';
import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import { exportProgramToSvg } from '../studio/geometry';
import { DiagramStudio } from '../studio/DiagramStudio';
import { heuristicDiagramCandidates } from '../ai/diagramAgent';
import { PaperAgentPanel } from '../agent/PaperAgentPanel';
import { mergeBibFile } from '../agent/citation';
import type { BibEntry } from '../agent/types';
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
      '\\documentclass[journal]{IEEEtran}',
      '\\usepackage{graphicx}',
      '\\usepackage{amsmath}',
      '\\title{Hardware-Aware Edge AI Pipeline for Ultra-Low-Power Retinal Analysis}',
      '\\author{Piyali-AI Authoring Studio}',
      '\\begin{document}',
      '\\maketitle',
      '',
      '\\begin{abstract}',
      'Deploying deep segmentation models on bare-metal microcontrollers and mid-range FPGAs requires tight memory budgeting. This manuscript demonstrates a quantized encoder-decoder architecture paired with live vector schematic synthesis.',
      '\\end{abstract}',
      '',
      '\\begin{IEEEkeywords}',
      'Edge AI, FPGA synthesis, quantized neural networks, retinal vessel segmentation.',
      '\\end{IEEEkeywords}',
      '',
      '\\section{Introduction}',
      'Point-of-care retinal screening in resource-constrained clinics demands deterministic latency and sub-watt power envelopes. Traditional cloud pipelines fail under intermittent connectivity, motivating on-device bare-metal inference.',
      '',
      '\\section{Methodology}',
      '\\subsection{Quantized Encoder-Decoder Architecture}',
      'The proposed dual-stream encoder pipeline processes $512 \\times 512$ input frames through a quantized 3x3 convolution block and an INT8 latent bottleneck backed by on-chip weight SRAM.',
      '',
      '\\begin{figure}[t]',
      '  \\centering',
      '  \\includegraphics[width=\\linewidth]{figures/pipeline.pdf}',
      '  \\caption{Hardware-aware encoder-decoder pipeline with INT8 quantization and DMA weight transfer.}',
      '  \\label{fig:pipeline}',
      '\\end{figure}',
      '',
      '\\section{Experimental Results}',
      'Highlight any methodology paragraph and click Generate Diagram to spawn a live editable figure, or open Paper Agent to draft sections directly from a research folder.',
      '\\end{document}',
    ].join('\n'),
  },
  {
    path: 'references.bib',
    kind: 'bib',
    updatedAt: Date.now(),
    content: '% Verified BibTeX entries generated via Citation Wizard\n',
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
  const [files, setFiles] = useState<ProjectFile[]>(DEFAULT_FILES);
  const [activePath, setActivePath] = useState<string>('main.tex');
  const [rightTab, setRightTab] = useState<'preview' | 'diagrams'>('preview');
  const [agentOpen, setAgentOpen] = useState(false);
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
    setFiles((prev) => [
      ...prev,
      {
        path,
        kind: 'dsl',
        content: 'S IEEE_CLEAN 800 400\nB n1 60,150 160,60 c1 "Click Run AI Loop"',
        updatedAt: Date.now(),
      },
    ]);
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
    <div className="flex h-screen flex-col bg-[#07090F] text-slate-100">
      {/* Vibrant Top Bar */}
      <header className="flex items-center justify-between border-b border-white/10 bg-[#0D111C]/90 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 text-xs font-bold text-white shadow-lg shadow-violet-500/30">
              P
            </span>
            <span className="bg-gradient-to-r from-white via-violet-200 to-cyan-200 bg-clip-text text-sm font-bold tracking-tight text-transparent">
              Piyali-AI Studio
            </span>
          </div>

          <div className="h-4 w-px bg-white/10" />

          <button
            onClick={() => docxInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200"
          >
            <Upload className="h-3.5 w-3.5 text-cyan-400" />
            Import .docx
          </button>
          <input ref={docxInputRef} type="file" accept=".docx" onChange={handleDocxUpload} className="hidden" />

          <button
            onClick={() => setAgentOpen(true)}
            className="flex items-center gap-1.5 rounded-md bg-gradient-to-r from-cyan-500 to-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-cyan-500/25 transition hover:brightness-110"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Paper Agent
          </button>

          <input
            value={wasmUrl}
            onChange={(e) => setWasmUrl(e.target.value)}
            placeholder="BusyTeX R2 URL (optional)"
            className="w-44 rounded-md border border-white/10 bg-[#07090F] px-2.5 py-1.5 text-xs text-slate-300 placeholder:text-slate-500 focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2.5">
          {selectedText.length > 10 && (
            <button
              onClick={() => handleSpawnDiagram(selectedText)}
              className="flex items-center gap-1.5 rounded-md bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg shadow-fuchsia-500/30 transition hover:brightness-110"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Generate Diagram
            </button>
          )}
          <button
            onClick={() => void runCompile()}
            disabled={compiling}
            className="flex items-center gap-1.5 rounded-md bg-gradient-to-r from-emerald-500 to-teal-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 shadow-md shadow-emerald-500/25 transition hover:brightness-110 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {compiling ? 'Compiling...' : 'Recompile'}
          </button>
        </div>
      </header>

      {/* Main 3-Pane IDE */}
      <div className="grid min-h-0 flex-1 grid-cols-[230px_1fr_1.15fr]">
        {/* Left Rail */}
        <aside className="flex flex-col gap-5 overflow-y-auto border-r border-white/10 bg-[#0B0F1A] p-3">
          <section>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                Project Tree
              </span>
              <button
                onClick={handleAddFile}
                className="flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition hover:border-violet-400/50 hover:text-white"
              >
                <FilePlus2 className="h-3 w-3 text-violet-400" />
                New
              </button>
            </div>
            <div className="flex flex-col gap-1">
              {files.map((f) => {
                const active = activePath === f.path;
                return (
                  <div
                    key={f.path}
                    onClick={() => setActivePath(f.path)}
                    className={`group flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition ${
                      active
                        ? 'bg-gradient-to-r from-violet-600/30 to-cyan-500/20 font-medium text-white ring-1 ring-violet-400/40'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      {f.kind === 'dsl' ? (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
                      ) : (
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                      )}
                      <span className="truncate">{f.path}</span>
                    </span>
                    {f.path !== 'main.tex' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteFile(f.path);
                        }}
                        className="opacity-0 transition group-hover:opacity-100 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="border-t border-white/10 pt-4">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              Diagram Regions ({diagramCandidates.length})
            </div>
            <div className="flex flex-col gap-2">
              {diagramCandidates.map((cand, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-white/10 bg-[#121828] p-2.5 text-[11px] text-slate-300 transition hover:border-violet-500/40"
                >
                  <p className="mb-2 line-clamp-3 leading-relaxed text-slate-400">{cand}</p>
                  <button
                    onClick={() => handleSpawnDiagram(cand)}
                    className="w-full rounded-md bg-violet-600/20 py-1 text-[11px] font-semibold text-violet-300 ring-1 ring-violet-500/40 transition hover:bg-violet-600 hover:text-white"
                  >
                    Create Figure
                  </button>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Center Pane: CodeMirror 6 */}
        <section className="flex min-h-0 flex-col border-r border-white/10 bg-[#0D111C]">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#111726] px-3 py-1.5 text-[11px] text-slate-400">
            <span className="font-mono text-cyan-300">{activeFile.path}</span>
            <span>
              {selectedText
                ? `${selectedText.length} chars selected — ready for AI diagram`
                : 'Select any methodology span to generate a diagram'}
            </span>
          </div>
          <div className="min-h-0 flex-1">
            <LatexEditor
              ref={editorRef}
              value={activeFile.content}
              onChange={(next) => updateFileContent(activeFile.path, next)}
              onSelectionChange={setSelectedText}
            />
          </div>
        </section>

        {/* Right Pane: IEEEtran Paper Desk + Diagrams Gallery */}
        <section className="flex min-h-0 flex-col bg-[#090D16]">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#111726] px-3 py-1.5">
            <div className="flex gap-1.5">
              <button
                onClick={() => setRightTab('preview')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  rightTab === 'preview'
                    ? 'bg-violet-600 text-white shadow-sm shadow-violet-500/30'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                IEEEtran Preview
              </button>
              <button
                onClick={() => setRightTab('diagrams')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  rightTab === 'diagrams'
                    ? 'bg-fuchsia-600 text-white shadow-sm shadow-fuchsia-500/30'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Diagrams ({dslFiles.length})
              </button>
            </div>
            {compileRes && (
              <span className="font-mono text-[11px] text-emerald-400">
                {compileRes.engine} • {compileRes.durationMs}ms
              </span>
            )}
          </div>

          {rightTab === 'preview' ? (
            <div className="flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,_#171E35_0%,_#080B13_70%)] p-6">
              {compileRes?.pdfUrl ? (
                <iframe src={compileRes.pdfUrl} title="Compiled PDF" className="h-full w-full rounded border border-white/10" />
              ) : (
                <article
                  className="ieee-paper"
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
            <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4">
              {dslFiles.map((df) => {
                const { program } = parseSdDsl(df.content);
                const { boxes } = resolveAndVerify(program);
                const svg = exportProgramToSvg(program, boxes);
                return (
                  <div
                    key={df.path}
                    className="rounded-xl border border-white/10 bg-[#111726] p-3.5 shadow-lg"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-fuchsia-300">{df.path}</span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setActivePath(df.path)}
                          className="rounded-md bg-violet-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-violet-500"
                        >
                          Edit in Studio
                        </button>
                        <button
                          onClick={() => handleInsertIntoTex(df.path, df.path)}
                          className="rounded-md bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-500"
                        >
                          Insert \includegraphics
                        </button>
                      </div>
                    </div>
                    <div
                      className="overflow-hidden rounded-lg border border-white/10 bg-white"
                      dangerouslySetInnerHTML={{ __html: svg }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {compileRes && (
            <div
              className={`border-t border-white/10 px-3 py-1.5 text-[11px] ${
                compileRes.ok ? 'bg-emerald-950/50 text-emerald-300' : 'bg-rose-950/60 text-rose-300'
              }`}
            >
              {compileRes.log}
              {compileRes.diagnostics.map((d, i) => (
                <span key={i} className="ml-3 text-amber-300">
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