import { describe, expect, it } from 'vitest';
import { htmlToLatex } from '../docxImport';
import { buildFigureSnippet, renderTier0Preview, resolveLatexInputs } from '../busytex';
import type { ProjectFile } from '../types';

describe('Phase 4: Overleaf Workspace, .docx Import & BusyTeX Wrapper', () => {
  it('converts Mammoth HTML into escaped LaTeX sections, formatting, and lists', () => {
    const html =
      '<h1>Introduction</h1><p>Accuracy improved by 5% using <strong>INT8</strong> &amp; <em>pruning</em>.</p><ul><li>Low SRAM</li><li>Fast FPGA</li></ul>';
    const tex = htmlToLatex(html);
    expect(tex).toContain('\\section{Introduction}');
    expect(tex).toContain('5\\%');
    expect(tex).toContain('\\textbf{INT8}');
    expect(tex).toContain('\\textit{pruning}');
    expect(tex).toContain('\\begin{itemize}');
    expect(tex).toContain('\\item Low SRAM');
  });

  it('resolves multi-file \\input{} includes across virtual project tree', () => {
    const files: ProjectFile[] = [
      { path: 'main.tex', kind: 'tex', content: '\\input{sections/intro}', updatedAt: 0 },
      { path: 'sections/intro.tex', kind: 'tex', content: '\\section{Intro} Hello', updatedAt: 0 },
    ];
    expect(resolveLatexInputs(files, 'main.tex')).toBe('\\section{Intro} Hello');
  });

  it('embeds live SD-DSL SVG figures in Tier-0 preview and flags missing figures', () => {
    const files: ProjectFile[] = [
      {
        path: 'main.tex',
        kind: 'tex',
        updatedAt: 0,
        content: [
          '\\begin{document}',
          '\\includegraphics{figures/fig1.pdf}',
          '\\includegraphics{figures/missing.pdf}',
          '\\end{document}',
        ].join('\n'),
      },
      {
        path: 'figures/fig1.dsl',
        kind: 'dsl',
        updatedAt: 0,
        content: 'S IEEE_CLEAN 400 200\nB n1 20,20 120,60 c1 "Block"',
      },
    ];
    const res = renderTier0Preview(files, 'main.tex');
    expect(res.previewHtml).toContain('<svg ');
    expect(res.diagnostics.some((d) => d.message.includes('missing.pdf'))).toBe(true);
  });

  it('generates valid IEEE \\begin{figure} snippet from a .dsl path', () => {
    const snip = buildFigureSnippet('figures/arch_v2.dsl', 'System overview');
    expect(snip).toContain('\\includegraphics[width=\\linewidth]{figures/arch_v2.pdf}');
    expect(snip).toContain('\\label{fig:arch_v2}');
  });
});