import mammoth from 'mammoth';

export function escapeLatex(text: string): string {
  return text
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function cleanInline(html: string): string {
  let out = html
    .replace(/<(?:strong|b)>([\s\S]*?)<\/(?:strong|b)>/gi, (_, inner) => `\\textbf{${cleanInline(inner)}}`)
    .replace(/<(?:em|i)>([\s\S]*?)<\/(?:em|i)>/gi, (_, inner) => `\\textit{${cleanInline(inner)}}`)
    .replace(/<code>([\s\S]*?)<\/code>/gi, (_, inner) => `\\texttt{${escapeLatex(decodeEntities(inner))}}`)
    .replace(/<br\s*\/?>/gi, ' \\\\\n')
    .replace(/<[^>]+>/g, '');

  // Escape raw text segments outside generated LaTeX commands
  out = decodeEntities(out);
  out = out.replace(/([&%$#_])/g, (m, _g, offset, str) => {
    const prev = offset > 0 ? str[offset - 1] : '';
    return prev === '\\' ? m : `\\${m}`;
  });
  return out.trim();
}

export function htmlToLatex(html: string): string {
  let src = html.replace(/\r\n/g, '\n');

  src = src.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, c) => `\n\\section{${cleanInline(c)}}\n`);
  src = src.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, c) => `\n\\subsection{${cleanInline(c)}}\n`);
  src = src.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, c) => `\n\\subsubsection{${cleanInline(c)}}\n`);

  src = src.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, body) => {
    const items = [...body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(
      (m) => `  \\item ${cleanInline(m[1])}`
    );
    return `\n\\begin{itemize}\n${items.join('\n')}\n\\end{itemize}\n`;
  });

  src = src.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, body) => {
    const items = [...body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(
      (m) => `  \\item ${cleanInline(m[1])}`
    );
    return `\n\\begin{enumerate}\n${items.join('\n')}\n\\end{enumerate}\n`;
  });

  src = src.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, c) => {
    const text = cleanInline(c);
    return text ? `\n${text}\n` : '';
  });

  // Strip any leftover container tags
  src = src.replace(/<\/?(?:div|span|section|article|table|thead|tbody|tr|td|th)[^>]*>/gi, '\n');
  return src.replace(/\n{3,}/g, '\n\n').trim();
}

export async function convertDocxFileToLatex(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer });
  const body = htmlToLatex(html);
  const title = escapeLatex(file.name.replace(/\.docx$/i, ''));
  return [
    '\\documentclass[conference]{IEEEtran}',
    '\\usepackage{graphicx}',
    '\\usepackage{amsmath}',
    `\\title{${title}}`,
    '\\author{Author Name}',
    '\\begin{document}',
    '\\maketitle',
    '',
    body,
    '',
    '\\end{document}',
  ].join('\n');
}