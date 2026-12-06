export type AgentStage =
  | 'S0_INGEST'
  | 'S1_OUTLINE'
  | 'S2_DATA_HARVEST'
  | 'S3_WRITE_SECTION'
  | 'S4_CITE_WIZARD';

export type SentenceTag = 'CLAIM' | 'CITED' | 'GENERIC';

export interface ResearchDoc {
  id: string;
  name: string;
  text: string;
  pages: number;
  isScannedWarning: boolean;
  dois: string[];
  rawRefs: string[];
}

export interface DocChunk {
  id: string;
  docId: string;
  docName: string;
  text: string;
  tokens: string[];
}

export interface OutlineSection {
  id: string;
  title: string;
  summary: string;
  needsDataTable: boolean;
  tablePrompt?: string;
  figureStubId?: string;
  approved: boolean;
}

export interface GroundTruthTable {
  id: string;
  sectionId: string;
  title: string;
  columns: string[];
  rows: string[][];
}

export interface VettedSentence {
  id: string;
  sentence: string;
  tag: SentenceTag;
  proofRef: string | null;
  citeReq: string | null;
  resolvedCiteKey?: string;
}

export interface EpistemicIssue {
  sentenceId: string;
  severity: 'error' | 'warning';
  code: 'RAW_CITE_BANNED' | 'UNRESOLVED_CITE' | 'UNBACKED_CLAIM' | 'DISGUISED_CLAIM';
  message: string;
}

export interface AntiAiReport {
  clicheHits: Array<{ term: string; sentenceId: string }>;
  burstinessStdDev: number;
  lowBurstinessWarning: boolean;
  overlapHits: Array<{ sentenceId: string; docName: string; overlapRatio: number }>;
  passed: boolean;
}

export interface BibEntry {
  key: string;
  type: 'article' | 'inproceedings' | 'misc';
  title: string;
  author: string;
  year: string;
  venue: string;
  doi?: string;
  volume?: string;
  pages?: string;
}