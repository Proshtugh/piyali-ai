import { describe, expect, it, vi } from 'vitest';
import { BM25Index, chunkDocuments, ingestPlainText } from '../ingest';
import { lintAntiAi, vetSentences } from '../vetter';
import { lookupCrossRefDoi, mergeBibFile } from '../citation';
import type { GroundTruthTable, VettedSentence } from '../types';

describe('Phase 5: Module C Research Folder-to-Paper Agent', () => {
  it('ingests docs, flags scanned PDFs, harvests DOIs, and ranks chunks with BM25', () => {
    const docA = ingestPlainText(
      'fpga.pdf',
      'AMD Spartan-7 FPGA hardware synthesis achieves 12ms latency for retinal vessel segmentation. DOI: 10.1109/TIM.2026.123456.',
      1
    );
    const docB = ingestPlainText('scan.pdf', 'img', 5);

    expect(docA.isScannedWarning).toBe(false);
    expect(docA.dois).toEqual(['10.1109/TIM.2026.123456']);
    expect(docB.isScannedWarning).toBe(true);

    const index = new BM25Index(chunkDocuments([docA, docB], 50));
    const hits = index.search('Spartan-7 retinal segmentation');
    expect(hits[0]?.chunk.docName).toBe('fpga.pdf');
  });

  it('enforces CLAIM/CITED/GENERIC epistemic gates and blocks raw LLM \\cite{}', () => {
    const tables: GroundTruthTable[] = [
      { id: 'tab_ablation', sectionId: 'sec_res', title: 'Ablation', columns: ['M'], rows: [['1']] },
    ];
    const verified = new Set(['doe2025edge']);
    const sentences: VettedSentence[] = [
      { id: 's1', sentence: 'Prior work \\cite{fake2024} failed.', tag: 'CITED', proofRef: null, citeReq: 'prior' },
      { id: 's2', sentence: 'Our model reduces SRAM by 61%.', tag: 'CLAIM', proofRef: null, citeReq: null },
      { id: 's3', sentence: 'Our model achieves 99% accuracy.', tag: 'GENERIC', proofRef: null, citeReq: null },
      { id: 's4', sentence: 'Quantization cut SRAM by 61%.', tag: 'CLAIM', proofRef: 'GROUND_TRUTH:tab_ablation', citeReq: null },
      { id: 's5', sentence: 'Prior work [[CITE_REQ:edge]] showed limits.', tag: 'CITED', proofRef: null, citeReq: 'edge', resolvedCiteKey: 'doe2025edge' },
    ];

    const issues = vetSentences(sentences, tables, verified);
    expect(issues.some((i) => i.sentenceId === 's1' && i.code === 'RAW_CITE_BANNED')).toBe(true);
    expect(issues.some((i) => i.sentenceId === 's2' && i.code === 'UNBACKED_CLAIM')).toBe(true);
    expect(issues.some((i) => i.sentenceId === 's3' && i.code === 'DISGUISED_CLAIM')).toBe(true);
    expect(issues.some((i) => i.sentenceId === 's4')).toBe(false);
    expect(issues.some((i) => i.sentenceId === 's5')).toBe(false);
  });

  it('flags AI clichés, low burstiness, and 7-gram source overlap', () => {
    const src = ingestPlainText(
      'ref.pdf',
      'The retinal fundus optical path uses a twenty diopter aspheric lens for non-mydriatic capture.',
      1
    );
    const sentences: VettedSentence[] = [
      {
        id: 's1',
        sentence: 'We delve into a pivotal framework where the retinal fundus optical path uses a twenty diopter aspheric lens.',
        tag: 'GENERIC',
        proofRef: null,
        citeReq: null,
      },
    ];
    const report = lintAntiAi(sentences, [src]);
    expect(report.clicheHits.some((h) => h.term === 'delve')).toBe(true);
    expect(report.overlapHits.length).toBeGreaterThan(0);
    expect(report.passed).toBe(false);
  });

  it('fetches CrossRef DOI metadata and deduplicates .bib entries', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          message: {
            type: 'journal-article',
            title: ['Tiny Edge Segmentation'],
            author: [{ given: 'Jane', family: 'Doe' }],
            'container-title': ['IEEE TIM'],
            issued: { 'date-parts': [[2025]] },
            DOI: '10.1109/TIM.2025.001',
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const entry = await lookupCrossRefDoi('10.1109/TIM.2025.001', mockFetch);
    expect(entry.key).toBe('doe2025tiny');
    const bib1 = mergeBibFile('% Bib', entry);
    const bib2 = mergeBibFile(bib1, entry);
    expect(bib1).toContain('@article{doe2025tiny,');
    expect(bib2).toBe(bib1);
  });
});