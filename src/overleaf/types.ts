export type FileKind = 'tex' | 'bib' | 'dsl' | 'cls' | 'other';

export interface ProjectFile {
  path: string; // e.g. "main.tex", "references.bib", "figures/fig1.dsl"
  kind: FileKind;
  content: string;
  updatedAt: number;
}

export interface CompileDiagnostic {
  line: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface CompileResult {
  engine: 'busytex-wasm' | 'tier0-preview';
  ok: boolean;
  pdfUrl?: string;
  previewHtml?: string;
  log: string;
  diagnostics: CompileDiagnostic[];
  durationMs: number;
}