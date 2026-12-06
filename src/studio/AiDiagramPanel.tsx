import { useMemo, useState } from 'react';
import { AIProviderRouter } from '../ai/router';
import { generateDiagramClosedLoop } from '../ai/diagramAgent';
import type { LoopIteration } from '../ai/types';

interface AiDiagramPanelProps {
  currentDsl: string;
  initialExcerpt?: string;
  onApplyDsl: (dsl: string) => void;
}

export function AiDiagramPanel({ currentDsl, initialExcerpt, onApplyDsl }: AiDiagramPanelProps) {
  const [excerpt, setExcerpt] = useState(initialExcerpt ?? '');
  const [mode, setMode] = useState<'new' | 'edit'>('new');
  const [confidential, setConfidential] = useState(false);
  const [byokKey, setByokKey] = useState('');
  const [byokUrl, setByokUrl] = useState('https://api.openai.com/v1/chat/completions');
  const [byokModel, setByokModel] = useState('gpt-4o-mini');
  const [running, setRunning] = useState(false);
  const [trace, setTrace] = useState<LoopIteration[]>([]);
  const [error, setError] = useState<string | null>(null);

  const router = useMemo(
    () =>
      new AIProviderRouter({
        enableLocalSlm: true,
        byok: byokKey
          ? { provider: 'openai_compat', baseUrl: byokUrl, apiKey: byokKey, model: byokModel }
          : null,
      }),
    [byokKey, byokUrl, byokModel]
  );

  const handleRun = async () => {
    if (!excerpt.trim()) return;
    setRunning(true);
    setError(null);
    setTrace([]);
    try {
      const res = await generateDiagramClosedLoop(excerpt, router, {
        existingDsl: mode === 'edit' ? currentDsl : undefined,
        maxIterations: 3,
        confidential,
        onProgress: (it) => {
          setTrace((prev) => [...prev, it]);
          if (it.dsl) onApplyDsl(it.dsl);
        },
      });
      if (res.dsl) onApplyDsl(res.dsl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ padding: 10, borderBottom: '1px solid #334155', background: '#1E293B', fontSize: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong>Closed-Loop AI Generator</strong>
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as 'new' | 'edit')}
          style={{ background: '#0F172A', color: '#E2E8F0', border: '1px solid #475569', borderRadius: 4, fontSize: 11, padding: '2px 4px' }}
        >
          <option value="new">New from Excerpt</option>
          <option value="edit">Patch Current DSL</option>
        </select>
      </div>

      <textarea
        rows={3}
        placeholder="Paste LaTeX methodology excerpt or edit instruction..."
        value={excerpt}
        onChange={(e) => setExcerpt(e.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', background: '#0F172A', color: '#F8FAFC', border: '1px solid #475569', borderRadius: 4, padding: 6, fontSize: 11, resize: 'vertical' }}
      />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, gap: 6 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#CBD5E1' }}>
          <input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
          Confidential (T3 BYOK)
        </label>
        <button
          disabled={running || !excerpt.trim()}
          onClick={handleRun}
          style={{ padding: '4px 10px', fontSize: 11, fontWeight: 600, background: running ? '#475569' : '#2563EB', color: '#FFF', border: 'none', borderRadius: 4, cursor: running ? 'wait' : 'pointer' }}
        >
          {running ? 'Verifying...' : 'Run AI Loop'}
        </button>
      </div>

      {confidential && (
        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <input
            type="password"
            placeholder="BYOK API Key (stays in browser memory)"
            value={byokKey}
            onChange={(e) => setByokKey(e.target.value)}
            style={miniInput}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
            <input value={byokUrl} onChange={(e) => setByokUrl(e.target.value)} placeholder="Endpoint URL" style={miniInput} />
            <input value={byokModel} onChange={(e) => setByokModel(e.target.value)} placeholder="Model ID" style={miniInput} />
          </div>
        </div>
      )}

      {trace.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 11, color: '#94A3B8' }}>
          {trace.map((t) => (
            <div key={t.step}>
              Iter {t.step} ({t.provider}): {t.parseErrors.length} parse, {t.geomIssues.length} geom issues
            </div>
          ))}
        </div>
      )}

      {error && <div style={{ marginTop: 6, color: '#FCA5A5', fontSize: 11 }}>{error}</div>}
    </div>
  );
}

const miniInput: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: '#0F172A',
  color: '#E2E8F0',
  border: '1px solid #475569',
  borderRadius: 4,
  padding: '3px 6px',
  fontSize: 11,
};