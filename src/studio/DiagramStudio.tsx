import { useCallback, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, ArrowDown, Download, Layers, Plus, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import type { DslNode, ShapeOp } from '../dsl/types';
import { KonvaCanvas, type KonvaCanvasHandle } from './KonvaCanvas';
import { AiDiagramPanel } from './AiDiagramPanel';
import { exportProgramToSvg } from './geometry';
import {
  addSymbolNode,
  deleteNodeById,
  moveLayer,
  updateNodeFields,
  updateNodeGeometry,
  updateSceneTheme,
} from './mutations';
import { THEMES } from './palettes';

const INITIAL_DSL = [
  'S DARK_TECH 800 400',
  'G g1 20,20 760,360 g0 "Encoder-Decoder Pipeline"',
  'B n1 60,150 140,60 c1 "Input\\n$512 \\\\times 512$"',
  'P n2 @n1.r+50,@n1.y 110,70 c2 "Conv Block\\n3x3"',
  'B n3 @n2.r+50,@n1.y 130,60 c3 "Latent\\nBottleneck"',
  'C n4 @n3.r+50,@n1.y 110,65 c5 "Weight\\nSRAM"',
  'E e1 n1.r->n2.l solid "stride 2"',
  'E e2 n2.r->n3.l ortho "INT8"',
  'E e3 n3.r->n4.l dash "DMA"',
].join('\n');

const PALETTE_BUTTONS: Array<{ op: ShapeOp | 'T'; label: string }> = [
  { op: 'B', label: 'Box' },
  { op: 'P', label: '3D Prism' },
  { op: 'C', label: 'Cylinder' },
  { op: 'O', label: 'Circle' },
  { op: 'D', label: 'Diamond' },
  { op: 'G', label: 'Group' },
  { op: 'T', label: 'Text' },
];

const COLOR_TOKENS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'g0', 'g1', 'g2', 'g3'];

function downloadFile(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export interface DiagramStudioProps {
  dsl?: string;
  onDslChange?: (next: string) => void;
  fileName?: string;
  initialExcerpt?: string;
  onBackToPaper?: () => void;
  onInsertIntoTex?: (caption: string) => void;
}

export function DiagramStudio(props: DiagramStudioProps = {}) {
  const [internalDsl, setInternalDsl] = useState(INITIAL_DSL);
  const dsl = props.dsl ?? internalDsl;
  const setDsl = useCallback(
    (next: string) => {
      if (props.onDslChange) props.onDslChange(next);
      else setInternalDsl(next);
    },
    [props.onDslChange]
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gridSize, setGridSize] = useState(10);
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<KonvaCanvasHandle | null>(null);

  const { program, errors } = useMemo(() => parseSdDsl(dsl), [dsl]);
  const { boxes, issues } = useMemo(() => resolveAndVerify(program), [program]);

  const layerNodes = useMemo(
    () =>
      program.nodes.filter(
        (n): n is Exclude<DslNode, { op: 'S' | '#' }> => n.op !== 'S' && n.op !== '#'
      ),
    [program]
  );

  const selectedNode = useMemo(
    () => layerNodes.find((n) => n.id === selectedId) ?? null,
    [layerNodes, selectedId]
  );

  const handleMoveResize = useCallback(
    (id: string, x: number, y: number, w?: number, h?: number) => {
      setDsl(updateNodeGeometry(program, id, x, y, w, h));
    },
    [program, setDsl]
  );

  const handleExportPng = (dpi: 300 | 600) => {
    const url = canvasRef.current?.exportPngDataUrl(dpi / 96);
    if (url) downloadFile(url, `diagram-${dpi}dpi.png`);
  };

  const handleExportSvg = () => {
    const svg = exportProgramToSvg(program, boxes);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    downloadFile(url, 'diagram.svg');
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-screen flex-col bg-[#07090F] text-slate-100">
      <header className="flex items-center justify-between border-b border-white/10 bg-[#0D111C] px-4 py-2.5 text-xs">
        <div className="flex items-center gap-3">
          {props.onBackToPaper && (
            <button
              onClick={props.onBackToPaper}
              className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 font-medium text-slate-200 transition hover:border-cyan-400/50 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-cyan-400" />
              Paper
            </button>
          )}
          <strong className="bg-gradient-to-r from-violet-300 to-cyan-300 bg-clip-text text-sm font-bold text-transparent">
            {props.fileName ? `Studio: ${props.fileName}` : 'Piyali-AI Diagram Studio'}
          </strong>

          <select
            value={program.scene.theme}
            onChange={(e) => setDsl(updateSceneTheme(program, e.target.value))}
            className="rounded-md border border-white/10 bg-[#151C2E] px-2 py-1 text-xs text-slate-200 focus:border-violet-500 focus:outline-none"
          >
            {Object.keys(THEMES).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          <select
            value={gridSize}
            onChange={(e) => setGridSize(Number(e.target.value))}
            className="rounded-md border border-white/10 bg-[#151C2E] px-2 py-1 text-xs text-slate-200"
          >
            <option value={1}>Grid: Off</option>
            <option value={10}>Grid: 10px</option>
            <option value={20}>Grid: 20px</option>
          </select>

          <select
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="rounded-md border border-white/10 bg-[#151C2E] px-2 py-1 text-xs text-slate-200"
          >
            <option value={0.75}>75%</option>
            <option value={1}>100%</option>
            <option value={1.25}>125%</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {props.onInsertIntoTex && (
            <button
              onClick={() => {
                const group = program.nodes.find((n) => n.op === 'G');
                const caption = group && 'label' in group ? group.label : 'System architecture';
                props.onInsertIntoTex?.(caption);
              }}
              className="rounded-md bg-gradient-to-r from-fuchsia-600 to-violet-600 px-3 py-1.5 font-semibold text-white shadow-md shadow-fuchsia-500/25 hover:brightness-110"
            >
              Insert into .tex
            </button>
          )}
          <button onClick={() => handleExportPng(300)} className="flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-500">
            <Download className="h-3.5 w-3.5" /> PNG 300
          </button>
          <button onClick={() => handleExportPng(600)} className="flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 font-semibold text-white hover:bg-indigo-500">
            <Download className="h-3.5 w-3.5" /> PNG 600
          </button>
          <button onClick={handleExportSvg} className="flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1.5 font-semibold text-white hover:bg-teal-500">
            <Download className="h-3.5 w-3.5" /> SVG
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[240px_1fr_360px]">
        {/* Left Sidebar */}
        <aside className="flex flex-col gap-5 overflow-y-auto border-r border-white/10 bg-[#0B0F1A] p-3">
          <section>
            <div className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">Symbols</div>
            <div className="grid grid-cols-2 gap-1.5">
              {PALETTE_BUTTONS.map((b) => (
                <button
                  key={b.op}
                  onClick={() => setDsl(addSymbolNode(program, b.op))}
                  className="flex items-center gap-1 rounded-md border border-white/10 bg-[#121828] px-2 py-1.5 text-xs font-medium text-slate-200 transition hover:border-violet-500/60 hover:bg-violet-500/15 hover:text-white"
                >
                  <Plus className="h-3 w-3 text-cyan-400" />
                  {b.label}
                </button>
              ))}
            </div>
          </section>

          {selectedNode && (
            <section className="border-t border-white/10 pt-3">
              <div className="mb-2 text-[11px] font-bold tracking-wider text-cyan-400 uppercase">
                Inspector ({selectedNode.id})
              </div>
              <label className="mb-2 block text-[11px] text-slate-400">
                Label
                <textarea
                  rows={2}
                  value={selectedNode.label}
                  onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { label: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-white/10 bg-[#121828] p-1.5 text-xs text-slate-100 focus:border-violet-500 focus:outline-none"
                />
              </label>
              {'color' in selectedNode && (
                <label className="mb-2 block text-[11px] text-slate-400">
                  Color Token
                  <select
                    value={selectedNode.color}
                    onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { color: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-white/10 bg-[#121828] p-1.5 text-xs text-slate-100"
                  >
                    {COLOR_TOKENS.map((tok) => (
                      <option key={tok} value={tok}>{tok}</option>
                    ))}
                  </select>
                </label>
              )}
              {'w' in selectedNode && (
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                  <label>
                    Width
                    <input
                      type="number"
                      value={selectedNode.w}
                      onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { w: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-md border border-white/10 bg-[#121828] p-1 text-xs text-slate-100"
                    />
                  </label>
                  <label>
                    Height
                    <input
                      type="number"
                      value={selectedNode.h}
                      onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { h: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-md border border-white/10 bg-[#121828] p-1 text-xs text-slate-100"
                    />
                  </label>
                </div>
              )}
            </section>
          )}

          <section className="border-t border-white/10 pt-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              <Layers className="h-3.5 w-3.5 text-violet-400" />
              Layers ({layerNodes.length})
            </div>
            <div className="flex flex-col gap-1">
              {layerNodes.map((n) => (
                <div
                  key={n.id}
                  onClick={() => setSelectedId(n.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md px-2 py-1 text-xs transition ${
                    selectedId === n.id
                      ? 'bg-violet-600/30 text-white ring-1 ring-violet-400/50'
                      : 'bg-[#121828] text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span>
                    <strong className="mr-1 text-cyan-400">{n.op}</strong>
                    {n.id}
                  </span>
                  <span className="flex gap-1">
                    <button onClick={(e) => { e.stopPropagation(); setDsl(moveLayer(program, n.id, -1)); }} className="rounded p-0.5 hover:bg-white/10"><ArrowUp className="h-3 w-3" /></button>
                    <button onClick={(e) => { e.stopPropagation(); setDsl(moveLayer(program, n.id, 1)); }} className="rounded p-0.5 hover:bg-white/10"><ArrowDown className="h-3 w-3" /></button>
                    <button onClick={(e) => { e.stopPropagation(); setDsl(deleteNodeById(program, n.id)); if (selectedId === n.id) setSelectedId(null); }} className="rounded p-0.5 hover:text-rose-400"><Trash2 className="h-3 w-3" /></button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Center Canvas */}
        <main className="flex flex-col overflow-hidden bg-[radial-gradient(circle_at_center,_#131A2D_0%,_#07090F_75%)]">
          <div className="flex flex-1 items-center justify-center overflow-auto p-6">
            <KonvaCanvas
              ref={canvasRef}
              program={program}
              boxes={boxes}
              selectedId={selectedId}
              gridSize={gridSize}
              zoom={zoom}
              onSelect={setSelectedId}
              onNodeMoveResize={handleMoveResize}
            />
          </div>

          <div
            className={`flex items-center gap-2 border-t border-white/10 px-4 py-2 text-xs ${
              issues.length === 0 ? 'bg-emerald-950/40 text-emerald-300' : 'bg-rose-950/50 text-rose-300'
            }`}
          >
            {issues.length === 0 ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>Tier-0 Geometry Verified: 0 overlaps, 0 out-of-bounds, 0 text overflows.</span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <div className="truncate">
                  <strong>Issues ({issues.length}):</strong>{' '}
                  {issues.map((iss, i) => (
                    <span key={i} className="mr-3">[{iss.code}] {iss.message}</span>
                  ))}
                </div>
              </>
            )}
          </div>
        </main>

        {/* Right Pane */}
        <section className="flex flex-col border-l border-white/10 bg-[#0B0F1A]">
          <AiDiagramPanel currentDsl={dsl} initialExcerpt={props.initialExcerpt} onApplyDsl={setDsl} />
          <div className="flex items-center justify-between border-b border-white/10 bg-[#111726] px-3 py-1.5 text-xs font-semibold text-slate-300">
            <span>SD-DSL Live Source</span>
            <span className="font-mono text-[11px] text-cyan-400">{dsl.split('\n').length} layers</span>
          </div>
          <textarea
            value={dsl}
            onChange={(e) => setDsl(e.target.value)}
            spellCheck={false}
            className="flex-1 resize-none bg-[#07090F] p-3 font-mono text-xs leading-relaxed text-emerald-200 focus:outline-none"
          />
          {errors.length > 0 && (
            <div className="border-t border-rose-500/30 bg-rose-950/70 p-2 text-[11px] text-rose-200">
              {errors.map((e, i) => (
                <div key={i}>{e.message}</div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}