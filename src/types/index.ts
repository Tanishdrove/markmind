export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type SemanticTag = 'claim' | 'evidence' | 'counter' | 'example';

export interface Highlight {
  id: string;
  url: string;
  text: string;
  note?: string;
  imageDataUrl?: string;
  color: HighlightColor;
  tag?: SemanticTag;
  heading?: string;
  prefix: string;
  suffix: string;
  createdAt: number;
  updatedAt: number;
}

export interface PageRecord {
  url: string;
  title: string;
  favicon?: string;
  collectionIds: string[];
  headings: string[];
  updatedAt: number;
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
}

export type AIProvider = 'gemini' | 'openai' | 'claude' | 'deepseek' | 'nvidia';

export interface AISettings {
  provider: AIProvider;
  apiKey: string;
  model: string;
}

export interface MindmapNode {
  id: string;
  label: string;
  sublabel?: string;
  url?: string;
  color?: HighlightColor | 'root' | 'page' | 'heading';
  children: MindmapNode[];
}

export interface LicenseInfo {
  key: string;
  status: 'free' | 'pro';
  validatedAt?: number;
}

export interface StorageSchema {
  highlights: Record<string, Highlight[]>; // keyed by normalized URL
  pages: Record<string, PageRecord>; // keyed by normalized URL
  collections: Collection[];
  aiSettings: AISettings;
  theme: 'dark' | 'light';
  license: LicenseInfo;
}
