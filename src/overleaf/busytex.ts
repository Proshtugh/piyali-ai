import { parseSdDsl } from '../dsl/parser';
import { resolveAndVerify } from '../dsl/layout';
import { exportProgramToSvg } from '../studio/geometry';
import type { CompileDiagnostic, CompileResult, ProjectFile } from './types';

export interface CompileOptions {
  wasmBaseUrl?: string;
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

function toRoman(num: number): string {
  const map: Array<[number, string]> = [
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = num;
  let out = '';
  for (const [v, sym] of map) {
    while (n >= v) {
      out += sym;
      n -= v;
    }
  }
  return out || 'I';
}

function renderInlineLatex(line: string): string {
  return escapeHtml(line)
    .replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^}]*)\}/g, '<em>$1</em>')
    .replace(/\\texttt\{([^}]*)\}/g, '<code style="font-family:JetBrains Mono,monospace;font-size:8.5pt">$1</code>')
    .replace(/\\cite\{([^}]*)\}/g, '<span class="ieee-cite">[$1]</span>')
    .replace(/\\ref\{([^}]*)\}/g, '<span class="ieee-ref">$1</span>')
    .replace(/\$([^$]+)\$/g, (_, m: string) => {
      const pretty = m
        .replace(/\\times/g, '×')
        .replace(/\\cdot/g, '·')
        .replace(/\\pm/g, '±')
        .replace(/\\le/g, '≤')
        .replace(/\\ge/g, '≥');
      return `<span class="ieee-math">${pretty}</span>`;
    });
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
  let inAbstract = false;
  let inKeywords = false;
  let inTabular = false;
  let abstractBuf: string[] = [];
  let keywordsBuf: string[] = [];
  let tabularRows: string[][] = [];
  let tableCaption = '';

  let title = '';
  let author = '';
  let openBraces = 0;
  let secCount = 0;
  let subSecCount = 0;
  let figCount = 0;
  let tabCount = 0;

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%')) return;

    for (const ch of trimmed) {
      if (ch === '{') openBraces++;
      else if (ch === '}') openBraces--;
    }

    const tMatch = trimmed.match(/^\\title\{(.+)\}$/);
    if (tMatch) { title = tMatch[1]; return; }
    const aMatch = trimmed.match(/^\\author\{(.+)\}$/);
    if (aMatch) { author = aMatch[1]; return; }

    if (trimmed.includes('\\begin{document}')) { inDoc = true; return; }
    if (trimmed.includes('\\end{document}')) { inDoc = false; return; }
    if (!inDoc) return;

    if (trimmed.includes('\\begin{abstract}')) { inAbstract = true; abstractBuf = []; return; }
    if (trimmed.includes('\\end{abstract}')) {
      inAbstract = false;
      htmlParts.push(
        `<div data-line="${lineNo}" class="ieee-abstract"><em>Abstract</em>—${renderInlineLatex(abstractBuf.join(' '))}</div>`
      );
      return;
    }
    if (inAbstract) { abstractBuf.push(trimmed); return; }

    if (trimmed.includes('\\begin{IEEEkeywords}')) { inKeywords = true; keywordsBuf = []; return; }
    if (trimmed.includes('\\end{IEEEkeywords}')) {
      inKeywords = false;
      htmlParts.push(
        `<div data-line="${lineNo}" class="ieee-keywords"><em>Index Terms</em>—${renderInlineLatex(keywordsBuf.join(' '))}</div>`
      );
      return;
    }
    if (inKeywords) { keywordsBuf.push(trimmed); return; }

    if (trimmed.includes('\\begin{tabular}')) { inTabular = true; tabularRows = []; return; }
    if (trimmed.includes('\\end{tabular}')) {
      inTabular = false;
      tabCount++;
      const [head, ...body] = tabularRows;
      const headHtml = head ? `<thead><tr>${head.map((c) => `<th>${renderInlineLatex(c)}</th>`).join('')}</tr></thead>` : '';
      const bodyHtml = `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${renderInlineLatex(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      htmlParts.push(
        `<div data-line="${lineNo}" class="ieee-table-wrap">` +
          `<div class="ieee-table-cap">TABLE ${toRoman(tabCount)}<br/>${renderInlineLatex(tableCaption || 'Results')}</div>` +
          `<table class="ieee-table">${headHtml}${bodyHtml}</table></div>`
      );
      tableCaption = '';
      return;
    }
    if (inTabular) {
      if (trimmed === '\\hline') return;
      const cells = trimmed.replace(/\\\\\s*$/, '').split('&').map((c) => c.trim());
      if (cells.length) tabularRows.push(cells);
      return;
    }

    if (trimmed === '\\maketitle') {
      htmlParts.push(
        `<header data-line="${lineNo}" class="ieee-header" style="cursor:pointer">` +
          `<h1 class="ieee-title">${renderInlineLatex(title || 'Untitled Manuscript')}</h1>` +
          `<div class="ieee-author">${renderInlineLatex(author)}</div></header>`
      );
      return;
    }

    const sec = trimmed.match(/^\\section\*?\{(.+)\}$/);
    if (sec) {
      secCount++;
      subSecCount = 0;
      htmlParts.push(
        `<h2 data-line="${lineNo}" class="ieee-section" style="cursor:pointer">${toRoman(secCount)}. ${renderInlineLatex(sec[1])}</h2>`
      );
      return;
    }

    const sub = trimmed.match(/^\\subsection\*?\{(.+)\}$/);
    if (sub) {
      subSecCount++;
      const letter = String.fromCharCode(64 + subSecCount);
      htmlParts.push(
        `<h3 data-line="${lineNo}" class="ieee-subsection" style="cursor:pointer">${letter}. ${renderInlineLatex(sub[1])}</h3>`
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
        htmlParts.push(`<figure data-line="${lineNo}" class="ieee-figure" style="cursor:pointer">${svg}</figure>`);
      } else {
        diagnostics.push({
          line: lineNo,
          severity: 'warning',
          message: `Figure asset "${img[1]}" not found in project /figures/`,
        });
        htmlParts.push(
          `<div data-line="${lineNo}" class="ieee-figure" style="padding:12px;border:1px dashed #94a3b8;font-size:8.5pt;color:#64748b">[Missing Figure: ${escapeHtml(img[1])}]</div>`
        );
      }
      return;
    }

    const cap = trimmed.match(/^\\caption\{(.+)\}$/);
    if (cap) {
      if (htmlParts.length && htmlParts[htmlParts.length - 1].includes('class="ieee-figure"')) {
        figCount++;
        htmlParts.push(
          `<div data-line="${lineNo}" class="ieee-caption" style="cursor:pointer"><strong>Fig. ${figCount}.</strong> ${renderInlineLatex(cap[1])}</div>`
        );
      } else {
        tableCaption = cap[1];
      }
      return;
    }

    if (/^\\(?:begin|end|centering|label|bibliographystyle|bibliography)/.test(trimmed)) return;

    const item = trimmed.match(/^\\item\s+(.+)$/);
    if (item) {
      htmlParts.push(
        `<div data-line="${lineNo}" style="margin:2px 0 2px 14px;font-size:9.5pt;cursor:pointer">• ${renderInlineLatex(item[1])}</div>`
      );
      return;
    }

    htmlParts.push(`<p data-line="${lineNo}" class="ieee-p" style="cursor:pointer">${renderInlineLatex(trimmed)}</p>`);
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
    log: `IEEEtran Preview compiled ${lines.length} lines (${diagnostics.length} diagnostics).`,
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
        log: `BusyTeX WASM unavailable (${err instanceof Error ? err.message : String(err)}). Using IEEEtran Preview.`,
      };
    }
  }

  return renderTier0Preview(files, mainPath);
}