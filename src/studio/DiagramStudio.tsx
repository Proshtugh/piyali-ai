import { AiDiagramPanel } from './AiDiagramPanel';
import { useCallback, useMemo, useRef, useState } from 'react';
import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import type { DslNode, ShapeOp } from '../dsl/types';
import { KonvaCanvas, type KonvaCanvasHandle } from './KonvaCanvas';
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
  'S IEEE_CLEAN 800 400',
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
  { op: 'B', label: '+ Box' },
  { op: 'P', label: '+ 3D Prism' },
  { op: 'C', label: '+ Cylinder' },
  { op: 'O', label: '+ Circle' },
  { op: 'D', label: '+ Diamond' },
  { op: 'G', label: '+ Group' },
  { op: 'T', label: '+ Text' },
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
    [program]
  );

  const handleExportPng = (dpi: 300 | 600) => {
    const ratio = dpi / 96;
    const url = canvasRef.current?.exportPngDataUrl(ratio);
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
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', fontFamily: 'Inter, system-ui, sans-serif', background: '#F1F5F9', color: '#0F172A' }}>
      {/* Top Toolbar */}
      {/* Top Toolbar */}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 16px', background: '#0F172A', color: '#F8FAFC', fontSize: 13 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {props.onBackToPaper && (
            <button onClick={props.onBackToPaper} style={btnStyle('#334155')}>
              ← Paper
            </button>
          )}
          <strong>{props.fileName ? `Studio: ${props.fileName}` : 'Piyali-AI Diagram Studio'}</strong>
          <select
            value={program.scene.theme}
            onChange={(e) => setDsl(updateSceneTheme(program, e.target.value))}
            style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC' }}
          >
            {Object.keys(THEMES).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            Grid:
            <select
              value={gridSize}
              onChange={(e) => setGridSize(Number(e.target.value))}
              style={{ padding: '4px 6px', borderRadius: 4, border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC' }}
            >
              <option value={1}>Off</option>
              <option value={10}>10px</option>
              <option value={20}>20px</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            Zoom:
            <select
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              style={{ padding: '4px 6px', borderRadius: 4, border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC' }}
            >
              <option value={0.75}>75%</option>
              <option value={1}>100%</option>
              <option value={1.25}>125%</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {props.onInsertIntoTex && (
            <button
              onClick={() => {
                const group = program.nodes.find((n) => n.op === 'G');
                const caption =
                  group && 'label' in group ? group.label : 'System architecture';
                props.onInsertIntoTex?.(caption);
              }}
              style={btnStyle('#7C3AED')}
            >
              Insert into .tex
            </button>
          )}
          <button onClick={() => handleExportPng(300)} style={btnStyle('#2563EB')}>Export PNG 300 DPI</button>
          <button onClick={() => handleExportPng(600)} style={btnStyle('#1D4ED8')}>Export PNG 600 DPI</button>
          <button onClick={handleExportSvg} style={btnStyle('#0F766E')}>Export SVG</button>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr 340px', flex: 1, minHeight: 0 }}>
        {/* Left Panel: Symbols, Layers, Inspector */}
        <aside style={{ background: '#FFFFFF', borderRight: '1px solid #CBD5E1', padding: 12, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section>
            <div style={sectionTitle}>Symbols (PowerPoint Layers)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {PALETTE_BUTTONS.map((b) => (
                <button
                  key={b.op}
                  onClick={() => setDsl(addSymbolNode(program, b.op))}
                  style={toolBtnStyle}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </section>

          {selectedNode && (
            <section style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
              <div style={sectionTitle}>Inspector ({selectedNode.id})</div>
              <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>
                Label:
                <textarea
                  rows={2}
                  value={selectedNode.label}
                  onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { label: e.target.value }))}
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: 4, padding: 6, fontSize: 12, borderRadius: 4, border: '1px solid #CBD5E1' }}
                />
              </label>
              {'color' in selectedNode && (
                <label style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>
                  Color Token:
                  <select
                    value={selectedNode.color}
                    onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { color: e.target.value }))}
                    style={{ width: '100%', marginTop: 4, padding: 4, fontSize: 12, borderRadius: 4, border: '1px solid #CBD5E1' }}
                  >
                    {COLOR_TOKENS.map((tok) => (
                      <option key={tok} value={tok}>{tok}</option>
                    ))}
                  </select>
                </label>
              )}
              {'w' in selectedNode && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12 }}>
                  <label>
                    W:
                    <input
                      type="number"
                      value={selectedNode.w}
                      onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { w: Number(e.target.value) }))}
                      style={{ width: '100%', boxSizing: 'border-box', padding: 4, border: '1px solid #CBD5E1', borderRadius: 4 }}
                    />
                  </label>
                  <label>
                    H:
                    <input
                      type="number"
                      value={selectedNode.h}
                      onChange={(e) => setDsl(updateNodeFields(program, selectedNode.id, { h: Number(e.target.value) }))}
                      style={{ width: '100%', boxSizing: 'border-box', padding: 4, border: '1px solid #CBD5E1', borderRadius: 4 }}
                    />
                  </label>
                </div>
              )}
            </section>
          )}

          <section style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
            <div style={sectionTitle}>Layers ({layerNodes.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {layerNodes.map((n) => (
                <div
                  key={n.id}
                  onClick={() => setSelectedId(n.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '4px 6px',
                    borderRadius: 4,
                    fontSize: 12,
                    cursor: 'pointer',
                    background: selectedId === n.id ? '#DBEAFE' : '#F8FAFC',
                    border: selectedId === n.id ? '1px solid #3B82F6' : '1px solid #E2E8F0',
                  }}
                >
                  <span><strong>{n.op}</strong> {n.id}</span>
                  <span style={{ display: 'flex', gap: 3 }}>
                    <button title="Move Up" onClick={(e) => { e.stopPropagation(); setDsl(moveLayer(program, n.id, -1)); }} style={miniBtn}>↑</button>
                    <button title="Move Down" onClick={(e) => { e.stopPropagation(); setDsl(moveLayer(program, n.id, 1)); }} style={miniBtn}>↓</button>
                    <button title="Delete" onClick={(e) => { e.stopPropagation(); setDsl(deleteNodeById(program, n.id)); if (selectedId === n.id) setSelectedId(null); }} style={miniBtn}>×</button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Center Pane: Interactive Konva Canvas + Tier-0 Geometric Audit Bar */}
        <main style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ flex: 1, overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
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

          <div style={{ padding: '8px 14px', background: issues.length ? '#FEF2F2' : '#ECFDF5', borderTop: '1px solid #CBD5E1', fontSize: 12 }}>
            {issues.length === 0 ? (
              <span style={{ color: '#065F46', fontWeight: 600 }}>
                Tier-0 Geometry OK: 0 overlaps, 0 out-of-bounds, 0 text overflows.
              </span>
            ) : (
              <div style={{ color: '#991B1B' }}>
                <strong>Geometric Issues ({issues.length}):</strong>{' '}
                {issues.map((iss, i) => (
                  <span key={i} style={{ marginRight: 12 }}>[{iss.code}] {iss.message}</span>
                ))}
              </div>
            )}
          </div>
        </main>

        {/* Right Pane: Bidirectional Live SD-DSL Editor */}
        <section style={{ display: 'flex', flexDirection: 'column', background: '#0F172A', color: '#E2E8F0', borderLeft: '1px solid #334155' }}>
          <div style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, borderBottom: '1px solid #1E293B', display: 'flex', justifyContent: 'space-between' }}>
            <AiDiagramPanel currentDsl={dsl} onApplyDsl={setDsl} />
            <span>SD-DSL Live Source</span>
            <span style={{ color: '#94A3B8' }}>{dsl.split('\n').length} lines</span>
          </div>
          <textarea
            value={dsl}
            onChange={(e) => setDsl(e.target.value)}
            spellCheck={false}
            style={{
              flex: 1,
              width: '100%',
              boxSizing: 'border-box',
              background: '#0F172A',
              color: '#E2E8F0',
              border: 'none',
              outline: 'none',
              padding: 12,
              fontFamily: 'Consolas, Menlo, monospace',
              fontSize: 12,
              lineHeight: 1.55,
              resize: 'none',
            }}
          />
          {errors.length > 0 && (
            <div style={{ padding: 8, background: '#7F1D1D', color: '#FEE2E2', fontSize: 11 }}>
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

const sectionTitle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: '#64748B',
  marginBottom: 8,
};

const toolBtnStyle: React.CSSProperties = {
  padding: '6px 8px',
  fontSize: 12,
  borderRadius: 4,
  border: '1px solid #CBD5E1',
  background: '#F8FAFC',
  cursor: 'pointer',
  textAlign: 'left',
};

const miniBtn: React.CSSProperties = {
  padding: '1px 5px',
  fontSize: 11,
  borderRadius: 3,
  border: '1px solid #CBD5E1',
  background: '#FFFFFF',
  cursor: 'pointer',
};

function btnStyle(bg: string): React.CSSProperties {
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