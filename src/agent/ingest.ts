import mammoth from 'mammoth';
import type { DocChunk, ResearchDoc } from './types';

const DOI_RE = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/gi;
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'our', 'their', 'into',
  'using', 'based', 'also', 'which', 'than', 'then', 'when', 'where', 'such',
]);

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

export function harvestDoisAndRefs(text: string): { dois: string[]; rawRefs: string[] } {
  const doiMatches = text.match(DOI_RE) ?? [];
  const dois = [...new Set(doiMatches.map((d) => d.replace(/[.,;)\]]+$/, '')))];

  const refBlockMatch = text.match(/(?:^|\n)\s*(?:References|REFERENCES|Bibliography)\s*\n([\s\S]+)$/);
  const rawRefs: string[] = [];
  if (refBlockMatch) {
    const lines = refBlockMatch[1]
      .split(/\n(?=\[\d+\]|\d+\.\s)/)
      .map((r) => r.replace(/\s+/g, ' ').trim())
      .filter((r) => r.length >= 25);
    rawRefs.push(...lines.slice(0, 60));
  }
  return { dois, rawRefs };
}

export function ingestPlainText(name: string, text: string, pages = 1): ResearchDoc {
  const { dois, rawRefs } = harvestDoisAndRefs(text);
  const charsPerPage = pages > 0 ? text.trim().length / pages : text.trim().length;
  return {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    text,
    pages,
    isScannedWarning: pages > 0 && charsPerPage < 50,
    dois,
    rawRefs,
  };
}

export async function ingestResearchFile(file: File): Promise<ResearchDoc> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist');
    if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
    }
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    const pageTexts: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const str = content.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pageTexts.push(str);
    }
    return ingestPlainText(file.name, pageTexts.join('\n\n'), pdf.numPages);
  }

  if (lower.endsWith('.docx')) {
    const arrayBuffer = await file.arrayBuffer();
    const { value } = await mammoth.extractRawText({ arrayBuffer });
    return ingestPlainText(file.name, value, Math.max(1, Math.ceil(value.length / 2500)));
  }

  const text = await file.text();
  return ingestPlainText(file.name, text, Math.max(1, Math.ceil(text.length / 2500)));
}

export function chunkDocuments(docs: ResearchDoc[], maxWords = 180): DocChunk[] {
  const chunks: DocChunk[] = [];
  for (const doc of docs) {
    const words = doc.text.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += maxWords) {
      const slice = words.slice(i, i + maxWords).join(' ');
      if (slice.length < 20) continue;
      chunks.push({
        id: `${doc.id}_c${Math.floor(i / maxWords)}`,
        docId: doc.id,
        docName: doc.name,
        text: slice,
        tokens: tokenizeText(slice),
      });
    }
  }
  return chunks;
}

export class BM25Index {
  private chunks: DocChunk[];
  private avgLen: number;
  private df = new Map<string, number>();

  constructor(chunks: DocChunk[]) {
    this.chunks = chunks;
    const totalLen = chunks.reduce((acc, c) => acc + c.tokens.length, 0);
    this.avgLen = chunks.length > 0 ? totalLen / chunks.length : 1;

    for (const c of chunks) {
      const uniq = new Set(c.tokens);
      for (const t of uniq) {
        this.df.set(t, (this.df.get(t) ?? 0) + 1);
      }
    }
  }

  search(query: string, topK = 5): Array<{ chunk: DocChunk; score: number }> {
    const qTokens = tokenizeText(query);
    if (!qTokens.length || !this.chunks.length) return [];

    const N = this.chunks.length;
    const k1 = 1.5;
    const b = 0.75;

    const scored = this.chunks.map((chunk) => {
      const tfMap = new Map<string, number>();
      for (const tok of chunk.tokens) tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);

      let score = 0;
      for (const qt of qTokens) {
        const tf = tfMap.get(qt) ?? 0;
        if (tf === 0) continue;
        const df = this.df.get(qt) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const denom = tf + k1 * (1 - b + (b * chunk.tokens.length) / this.avgLen);
        score += idf * ((tf * (k1 + 1)) / denom);
      }
      return { chunk, score };
    });

    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}