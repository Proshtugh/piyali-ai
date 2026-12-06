import type { BibEntry } from './types';

export function makeBibKey(author: string, year: string, title: string): string {
  const firstAuthor = (author.split(/\s+and\s+|,/i)[0] ?? 'ref')
    .trim()
    .split(/\s+/)
    .pop()
    ?.toLowerCase()
    .replace(/[^a-z]/g, '') || 'ref';
  const firstWord = (title.split(/\s+/).find((w) => w.length > 3) ?? 'paper')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const cleanYear = year.replace(/[^0-9]/g, '') || '2026';
  return `${firstAuthor}${cleanYear}${firstWord}`;
}

export function formatBibEntry(entry: BibEntry): string {
  const fields: Array<[string, string | undefined]> = [
    ['author', entry.author],
    ['title', `{${entry.title}}`],
    [entry.type === 'inproceedings' ? 'booktitle' : 'journal', entry.venue],
    ['year', entry.year],
    ['volume', entry.volume],
    ['pages', entry.pages],
    ['doi', entry.doi],
  ];
  const body = fields
    .filter(([, v]) => v && v.trim().length > 0)
    .map(([k, v]) => `  ${k} = {${v}}`)
    .join(',\n');

  return `@${entry.type}{${entry.key},\n${body}\n}`;
}

export function mergeBibFile(existingBib: string, entry: BibEntry): string {
  if (existingBib.includes(`{${entry.key},`)) return existingBib;
  if (entry.doi && existingBib.toLowerCase().includes(`doi = {${entry.doi.toLowerCase()}}`)) {
    return existingBib;
  }
  const block = formatBibEntry(entry);
  return `${existingBib.trim()}\n\n${block}\n`;
}

export async function lookupCrossRefDoi(
  rawDoi: string,
  fetchImpl: typeof fetch = fetch
): Promise<BibEntry> {
  const doi = rawDoi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`CrossRef lookup failed (HTTP ${res.status})`);

  const payload = (await res.json()) as {
    message?: {
      type?: string;
      title?: string[];
      author?: Array<{ given?: string; family?: string }>;
      'container-title'?: string[];
      published?: { 'date-parts'?: number[][] };
      issued?: { 'date-parts'?: number[][] };
      volume?: string;
      page?: string;
      DOI?: string;
    };
  };

  const m = payload.message;
  if (!m) throw new Error('Empty CrossRef metadata');

  const title = m.title?.[0] ?? 'Untitled';
  const author =
    m.author?.map((a) => [a.family, a.given].filter(Boolean).join(', ')).join(' and ') ||
    'Unknown Author';
  const year = String(
    m.issued?.['date-parts']?.[0]?.[0] ?? m.published?.['date-parts']?.[0]?.[0] ?? '2026'
  );
  const venue = m['container-title']?.[0] ?? '';
  const type: BibEntry['type'] =
    m.type === 'proceedings-article'
      ? 'inproceedings'
      : m.type === 'journal-article'
        ? 'article'
        : 'misc';

  return {
    key: makeBibKey(author, year, title),
    type,
    title,
    author,
    year,
    venue,
    doi: m.DOI ?? doi,
    volume: m.volume,
    pages: m.page,
  };
}