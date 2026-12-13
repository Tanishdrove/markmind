import { AISettings, Collection, Highlight, PageRecord, StorageSchema } from '../types/index.js';

const DEFAULT_STORAGE: StorageSchema = {
  highlights: {},
  pages: {},
  collections: [
    {
      id: 'default-research',
      name: 'General Research',
      description: 'Default multi-page research collection',
      createdAt: Date.now(),
    },
  ],
  aiSettings: {
    provider: 'gemini',
    apiKey: '',
    model: 'gemini-2.0-flash',
  },
  theme: 'dark',
};

export function normalizeUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function getStorageArea(): chrome.storage.LocalStorageArea {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return chrome.storage.local;
  }
  const g = globalThis as unknown as { browser?: { storage?: { local: chrome.storage.LocalStorageArea } } };
  if (g.browser?.storage?.local) {
    return g.browser.storage.local;
  }
  throw new Error('Extension storage API is unavailable');
}

export async function loadAllData(): Promise<StorageSchema> {
  const area = getStorageArea();
  const result = await area.get(['highlights', 'pages', 'collections', 'aiSettings', 'theme', 'autoCollectionId']);
  return {
    highlights: (result.highlights as StorageSchema['highlights']) ?? {},
    pages: (result.pages as StorageSchema['pages']) ?? {},
    collections: (result.collections as Collection[]) ?? DEFAULT_STORAGE.collections,
    aiSettings: (result.aiSettings as AISettings) ?? DEFAULT_STORAGE.aiSettings,
    theme: (result.theme as StorageSchema['theme']) ?? DEFAULT_STORAGE.theme,
    autoCollectionId: (result.autoCollectionId as string | undefined) ?? undefined,
  };
}

export async function getHighlightsForUrl(rawUrl: string): Promise<Highlight[]> {
  const url = normalizeUrl(rawUrl);
  const data = await loadAllData();
  return data.highlights[url] ?? [];
}

export async function saveHighlight(highlight: Highlight, pageMeta?: Partial<PageRecord>): Promise<void> {
  const url = normalizeUrl(highlight.url);
  const data = await loadAllData();
  const list = data.highlights[url] ?? [];
  const idx = list.findIndex((h) => h.id === highlight.id);
  if (idx >= 0) {
    list[idx] = { ...highlight, url, updatedAt: Date.now() };
  } else {
    list.push({ ...highlight, url });
  }
  data.highlights[url] = list;

  const existingPage = data.pages[url] ?? {
    url,
    title: pageMeta?.title || url,
    favicon: pageMeta?.favicon,
    collectionIds: [],
    headings: pageMeta?.headings ?? [],
    updatedAt: Date.now(),
  };

  const collectionIds = [...existingPage.collectionIds];
  if (data.autoCollectionId && !collectionIds.includes(data.autoCollectionId)) {
    collectionIds.push(data.autoCollectionId);
  }

  data.pages[url] = {
    ...existingPage,
    collectionIds,
    title: pageMeta?.title || existingPage.title,
    favicon: pageMeta?.favicon || existingPage.favicon,
    headings: pageMeta?.headings?.length ? pageMeta.headings : existingPage.headings,
    updatedAt: Date.now(),
  };

  await getStorageArea().set({
    highlights: data.highlights,
    pages: data.pages,
  });
}

export async function deleteHighlight(rawUrl: string, highlightId: string): Promise<void> {
  const url = normalizeUrl(rawUrl);
  const data = await loadAllData();
  const list = (data.highlights[url] ?? []).filter((h) => h.id !== highlightId);
  if (list.length === 0) {
    delete data.highlights[url];
  } else {
    data.highlights[url] = list;
  }
  await getStorageArea().set({ highlights: data.highlights });
}

export async function togglePageCollection(rawUrl: string, collectionId: string, pageTitle?: string): Promise<void> {
  const url = normalizeUrl(rawUrl);
  const data = await loadAllData();
  const page = data.pages[url] ?? {
    url,
    title: pageTitle || url,
    collectionIds: [],
    headings: [],
    updatedAt: Date.now(),
  };

  if (page.collectionIds.includes(collectionId)) {
    page.collectionIds = page.collectionIds.filter((id) => id !== collectionId);
  } else {
    page.collectionIds.push(collectionId);
  }
  page.updatedAt = Date.now();
  data.pages[url] = page;
  await getStorageArea().set({ pages: data.pages });
}

export async function createCollection(name: string, description?: string): Promise<Collection> {
  const data = await loadAllData();
  const col: Collection = {
    id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim(),
    description: description?.trim(),
    createdAt: Date.now(),
  };
  data.collections.push(col);
  await getStorageArea().set({ collections: data.collections });
  return col;
}

export async function deleteCollection(collectionId: string): Promise<void> {
  const data = await loadAllData();
  data.collections = data.collections.filter((c) => c.id !== collectionId);
  for (const url of Object.keys(data.pages)) {
    data.pages[url].collectionIds = data.pages[url].collectionIds.filter((id) => id !== collectionId);
  }
  await getStorageArea().set({ collections: data.collections, pages: data.pages });
}

export async function saveAISettings(aiSettings: AISettings): Promise<void> {
  await getStorageArea().set({ aiSettings });
}

export async function saveTheme(theme: 'dark' | 'light'): Promise<void> {
  await getStorageArea().set({ theme });
}

export async function saveAutoCollection(autoCollectionId: string | undefined): Promise<void> {
  if (autoCollectionId) {
    await getStorageArea().set({ autoCollectionId });
  } else {
    await getStorageArea().remove('autoCollectionId');
  }
}

export async function importBackupData(rawJson: string): Promise<{ pages: number; highlights: number }> {
  const parsed = JSON.parse(rawJson) as Partial<StorageSchema>;
  if (!parsed || typeof parsed !== 'object' || !parsed.highlights || !parsed.pages) {
    throw new Error('Invalid MarkMind backup JSON file.');
  }
  const current = await loadAllData();
  const mergedHighlights = { ...current.highlights, ...parsed.highlights };
  const mergedPages = { ...current.pages, ...parsed.pages };
  const existingIds = new Set(current.collections.map((c) => c.id));
  const mergedCollections = [
    ...current.collections,
    ...(parsed.collections ?? []).filter((c) => !existingIds.has(c.id)),
  ];

  await getStorageArea().set({
    highlights: mergedHighlights,
    pages: mergedPages,
    collections: mergedCollections,
  });

  const highlightCount = Object.values(parsed.highlights).reduce((sum, list) => sum + list.length, 0);
  return { pages: Object.keys(parsed.pages).length, highlights: highlightCount };
}
