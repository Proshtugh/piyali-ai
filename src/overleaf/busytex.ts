import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import { exportProgramToSvg } from '../studio/geometry';
import type { CompileDiagnostic, CompileResult, ProjectFile } from './types';

export interface CompileOptions {
  wasmBaseUrl?: string; // R2 / jsDelivr URL hosting busytex.js, busytex.wasm, texlive.data
}

export function resolveLatexInputs(files: ProjectFile[], mainPath: string): string {
  const map = new Map(files.map((f) => [f.path, f.content]));
  const root = map.get(mainPath) ?? '';
  return root.replace(/\\(?:input|include)\{([^}]+)\}/g, (full, rawTarget: string) => {
    const clean = rawTarget.endsWith('.tex') ? rawTarget : `${rawTarget}.tex`;
    return map.get(clean) ?? map.get(rawTarget) ?? full;
  });
}

export function buildFigureSnippet(dslPath: string, caption: string): string {
  const label = dslPath.replace(/^figures\//, '').replace(/\.dsl$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const imgPath = dslPath.replace(/\.dsl$/, '.pdf');
  return [
    '\\begin{figure}[t]',
    '  \\centering',
    `  \\includegraphics[width=\\linewidth]{${imgPath}}`,
    `  \\caption{${caption}}`,
    `  \\label{fig:${label}}`,
    '\\end{figure}',
  ].join('\n');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderInlineLatex(line: string): string {
  return escapeHtml(line)
    .replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^}]*)\}/g, '<em>$1</em>')
    .replace(/\\texttt\{([^}]*)\}/g, '<code>$1</code>')
    .replace(/\\cite\{([^}]*)\}/g, '<span style="color:#1D4ED8">[$1]</span>')
    .replace(/\\ref\{([^}]*)\}/g, '<span style="color:#0F766E">Ref($1)</span>')
    .replace(/\$([^$]+)\$/g, '<span style="font-family:Georgia,serif;font-style:italic">$1</span>');
}

export function renderTier0Preview(files: ProjectFile[], mainPath: string): CompileResult {
  const start = Date.now();
  const expanded = resolveLatexInputs(files, mainPath);
  const diagnostics: CompileDiagnostic[] = [];
  const dslMap = new Map(
    files.filter((f) => f.kind === 'dsl').map((f) => [f.path.replace(/\.dsl$/, ''), f.content])
  );

  const lines = expanded.split(/\r?\n/);
  const htmlParts: string[] = [];
  let inDoc = !expanded.includes('\\begin{document}');
  let title = '';
  let author = '';
  let openBraces = 0;

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%')) return;

    for (const ch of trimmed) {
      if (ch === '{') openBraces++;
      else if (ch === '}') openBraces--;
    }

    const tMatch = trimmed.match(/^\\title\{(.+)\}$/);
    if (tMatch) {
      title = tMatch[1];
      return;
    }
    const aMatch = trimmed.match(/^\\author\{(.+)\}$/);
    if (aMatch) {
      author = aMatch[1];
      return;
    }
    if (trimmed.includes('\\begin{document}')) {
      inDoc = true;
      return;
    }
    if (trimmed.includes('\\end{document}')) {
      inDoc = false;
      return;
    }
    if (!inDoc) return;

    if (trimmed === '\\maketitle') {
      htmlParts.push(
        `<div data-line="${lineNo}" style="text-align:center;margin-bottom:20px;cursor:pointer">` +
          `<h1 style="font-size:20px;margin:0 0 6px">${renderInlineLatex(title || 'Untitled Manuscript')}</h1>` +
          `<div style="font-size:13px;color:#475569">${renderInlineLatex(author)}</div></div>`
      );
      return;
    }

    const sec = trimmed.match(/^\\(sub)*section\*?\{(.+)\}$/);
    if (sec) {
      const level = (sec[0].match(/sub/g)?.length ?? 0) + 2;
      const tag = `h${Math.min(level, 4)}`;
      htmlParts.push(
        `<${tag} data-line="${lineNo}" style="margin:14px 0 6px;cursor:pointer;border-bottom:1px solid #E2E8F0;padding-bottom:2px">${renderInlineLatex(sec[2])}</${tag}>`
      );
      return;
    }

    const img = trimmed.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/);
    if (img) {
      const base = img[1].replace(/\.(pdf|png|svg|dsl)$/i, '');
      const dslSrc = dslMap.get(base) ?? dslMap.get(`figures/${base}`);
      if (dslSrc) {
        const { program } = parseSdDsl(dslSrc);
        const { boxes } = resolveAndVerify(program);
        const svg = exportProgramToSvg(program, boxes);
        htmlParts.push(
          `<div data-line="${lineNo}" style="margin:12px 0;text-align:center;border:1px solid #CBD5E1;padding:6px;background:#FFF;cursor:pointer">${svg}</div>`
        );
      } else {
        diagnostics.push({
          line: lineNo,
          severity: 'warning',
          message: `Figure asset "${img[1]}" not found in project /figures/`,
        });
        htmlParts.push(
          `<div data-line="${lineNo}" style="margin:10px 0;padding:12px;border:1px dashed #94A3B8;text-align:center;font-size:12px;color:#64748B">[Missing Figure: ${escapeHtml(img[1])}]</div>`
        );
      }
      return;
    }

    const cap = trimmed.match(/^\\caption\{(.+)\}$/);
    if (cap) {
      htmlParts.push(
        `<div data-line="${lineNo}" style="text-align:center;font-size:12px;color:#334155;margin-bottom:12px;cursor:pointer"><strong>Fig.</strong> ${renderInlineLatex(cap[1])}</div>`
      );
      return;
    }

    if (/^\\(?:begin|end|centering|label|bibliographystyle|bibliography)/.test(trimmed)) return;

    const item = trimmed.match(/^\\item\s+(.+)$/);
    if (item) {
      htmlParts.push(
        `<div data-line="${lineNo}" style="margin:4px 0 4px 18px;cursor:pointer">• ${renderInlineLatex(item[1])}</div>`
      );
      return;
    }

    htmlParts.push(
      `<p data-line="${lineNo}" style="margin:0 0 10px;line-height:1.55;text-align:justify;cursor:pointer">${renderInlineLatex(trimmed)}</p>`
    );
  });

  if (openBraces !== 0) {
    diagnostics.push({
      line: lines.length,
      severity: 'error',
      message: `Unbalanced braces detected (net delta: ${openBraces})`,
    });
  }

  return {
    engine: 'tier0-preview',
    ok: diagnostics.every((d) => d.severity !== 'error'),
    previewHtml: htmlParts.join('\n'),
    log: `Tier-0 Preview compiled ${lines.length} lines (${diagnostics.length} diagnostics). Configure R2 BusyTeX WASM URL for native pdfLaTeX PDF output.`,
    diagnostics,
    durationMs: Date.now() - start,
  };
}

export async function compileLatexProject(
  files: ProjectFile[],
  mainPath: string,
  options?: CompileOptions
): Promise<CompileResult> {
  const start = Date.now();
  const baseUrl = options?.wasmBaseUrl?.trim();

  if (baseUrl && typeof Worker !== 'undefined') {
    try {
      // Dynamic BusyTeX WASM worker protocol (TeXlyre / BusyTeX bundle hosted on Cloudflare R2)
      const worker = new Worker(`${baseUrl.replace(/\/$/, '')}/busytex_worker.js`);
      const pdfBytes = await new Promise<Uint8Array>((resolve, reject) => {
        const timer = setTimeout(() => {
          worker.terminate();
          reject(new Error('BusyTeX WASM compile timeout (30s)'));
        }, 30_000);

        worker.onmessage = (e: MessageEvent<{ pdf?: Uint8Array; error?: string }>) => {
          clearTimeout(timer);
          worker.terminate();
          if (e.data.pdf) resolve(e.data.pdf);
          else reject(new Error(e.data.error ?? 'BusyTeX returned no PDF'));
        };
        worker.onerror = (err) => {
          clearTimeout(timer);
          worker.terminate();
          reject(new Error(err.message || 'BusyTeX worker load failed'));
        };

        worker.postMessage({
          cmd: 'compile',
          mainFile: mainPath,
          files: files.map((f) => ({ path: f.path, content: f.content })),
          baseUrl,
        });
      });

      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      return {
        engine: 'busytex-wasm',
        ok: true,
        pdfUrl: URL.createObjectURL(blob),
        log: `BusyTeX WASM compiled ${mainPath} successfully.`,
        diagnostics: [],
        durationMs: Date.now() - start,
      };
    } catch (err) {
      const fallback = renderTier0Preview(files, mainPath);
      return {
        ...fallback,
        log: `BusyTeX WASM unavailable (${err instanceof Error ? err.message : String(err)}). Fell back to Tier-0 preview.`,
      };
    }
  }

  return renderTier0Preview(files, mainPath);
}