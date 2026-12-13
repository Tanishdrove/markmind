import { AIProvider, Collection, Highlight, HighlightColor, PageRecord, SemanticTag, StorageSchema } from '../types/index.js';
import {
  AIPromptPreset,
  applyAIPromptPreset,
  DEFAULT_PROVIDER_MODELS,
  formatCollectionForAI,
  formatSinglePageForAI,
  generateMermaidMindmap,
  generateOfflineQuiz,
  runBYOKSynthesis,
} from '../utils/aiExport.js';
import {
  buildCollectionMindmap,
  buildSinglePageMindmap,
  MindmapGroupBy,
  renderInteractiveMindmapHTML,
  renderMindmapSVG,
} from '../utils/mindmap.js';
import {
  createCollection,
  deleteHighlight,
  importBackupData,
  loadAllData,
  normalizeUrl,
  saveAISettings,
  saveAutoCollection,
  saveHighlight,
  saveTheme,
  togglePageCollection,
} from '../utils/storage.js';

let state: StorageSchema;
let activeTabUrl = '';
let activeTabTitle = '';
let activeTabId: number | undefined;
let selectedCollectionId = '';
let editingHighlightId: string | null = null;
let searchQuery = '';
let vaultSearchQuery = '';
let colorFilter: HighlightColor | 'all' = 'all';
const collapsedMindmapIds = new Set<string>();
let zoom = 0.85;
let panX = 10;
let panY = 10;
let previewSampleMap = false;

function dom<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showToast(msg: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  setTimeout(() => {
    el.hidden = true;
  }, 2200);
}

async function getActiveTabInfo(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const overrideUrl = params.get('url');
  if (overrideUrl) {
    activeTabUrl = normalizeUrl(overrideUrl);
    activeTabTitle = state?.pages[activeTabUrl]?.title || activeTabUrl;
    return;
  }

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab?.url) return;
  activeTabId = tab.id;
  activeTabUrl = normalizeUrl(tab.url);
  activeTabTitle = tab.title || activeTabUrl;
}

function getCurrentPageRecord(): PageRecord {
  return (
    state.pages[activeTabUrl] ?? {
      url: activeTabUrl,
      title: activeTabTitle || activeTabUrl,
      collectionIds: [],
      headings: [],
      updatedAt: Date.now(),
    }
  );
}

function getCollectionPages(collectionId: string): { page: PageRecord; highlights: Highlight[] }[] {
  return Object.values(state.pages)
    .filter((p) => p.collectionIds.includes(collectionId))
    .map((page) => ({
      page,
      highlights: state.highlights[page.url] ?? [],
    }));
}

function renderTabs(): void {
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${target}`)?.classList.add('active');
      if (target === 'mindmap') renderMindmap();
    });
  });
}

function switchTab(name: string): void {
  const btn = document.querySelector<HTMLButtonElement>(`.tab-btn[data-tab="${name}"]`);
  btn?.click();
}

function formatTimestamp(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function renderCurrentPage(): void {
  const titleEl = document.getElementById('current-page-title');
  const urlEl = document.getElementById('current-page-url');
  const selectEl = document.getElementById('page-collection-select') as HTMLSelectElement | null;
  const listEl = document.getElementById('page-highlights-list');
  const ytBar = document.getElementById('yt-bar');
  if (!titleEl || !urlEl || !selectEl || !listEl) return;

  if (ytBar) {
    ytBar.hidden = !activeTabUrl.includes('youtube.com/watch');
  }

  const page = getCurrentPageRecord();
  const allHighlights = state.highlights[activeTabUrl] ?? [];
  const q = searchQuery.toLowerCase().trim();
  const highlights = allHighlights.filter((h) => {
    if (colorFilter !== 'all' && h.color !== colorFilter) return false;
    if (!q) return true;
    return (
      h.text.toLowerCase().includes(q) ||
      (h.note || '').toLowerCase().includes(q) ||
      (h.heading || '').toLowerCase().includes(q)
    );
  });

  titleEl.textContent = page.title || 'No active webpage';
  urlEl.textContent = page.url || '';

  const defaultOpt = dom('option', undefined, '-- Assign to Collection --');
  defaultOpt.value = '';
  selectEl.replaceChildren(defaultOpt);
  for (const col of state.collections) {
    const opt = dom('option', undefined, page.collectionIds.includes(col.id) ? `✓ ${col.name}` : col.name);
    opt.value = col.id;
    selectEl.appendChild(opt);
  }

  if (highlights.length === 0) {
    if (allHighlights.length === 0) {
      const box = dom('div', 'empty-state');
      box.appendChild(dom('strong', undefined, 'Quick Start'));
      box.appendChild(document.createElement('br'));
      box.append('1. Select any text on the page (Alt+H or Alt+N)');
      box.appendChild(document.createElement('br'));
      box.append('2. Or click Quick Extract above to pull key points');
      box.appendChild(document.createElement('br'));
      box.append('3. Switch to Mindmap to visualize, quiz, or export');
      box.appendChild(document.createElement('br'));
      box.appendChild(document.createElement('br'));
      const sampleBtn = dom('button', 'btn small primary', 'Try Sample Mindmap →');
      sampleBtn.id = 'btn-try-sample-map';
      sampleBtn.addEventListener('click', () => {
        previewSampleMap = true;
        switchTab('mindmap');
      });
      box.appendChild(sampleBtn);
      listEl.replaceChildren(box);
    } else {
      listEl.replaceChildren(dom('div', 'empty-state', 'No highlights match your current search/color filter.'));
    }
    return;
  }

  listEl.replaceChildren();
  for (const h of highlights) {
    const card = dom('div', 'highlight-card');
    card.dataset.color = h.color;
    const isEditing = editingHighlightId === h.id;

    const meta = dom('div', 'highlight-meta');
    meta.appendChild(dom('span', undefined, h.heading || 'Page Highlight'));
    const dots = dom('div', 'color-dots');
    const colorDefs: [HighlightColor, string][] = [
      ['yellow', 'Key Idea'],
      ['green', 'Action'],
      ['blue', 'Reference'],
      ['pink', 'Question'],
    ];
    for (const [c, title] of colorDefs) {
      const dot = dom('button', `color-dot ${c}`);
      dot.title = title;
      dot.addEventListener('click', async () => {
        await saveHighlight({ ...h, color: c });
        if (activeTabId !== undefined) {
          chrome.tabs
            .sendMessage(activeTabId, { type: 'MARKMIND_UPDATE_DOM', id: h.id, color: c, note: h.note })
            .catch(() => {});
        }
        await refresh();
      });
      dots.appendChild(dot);
    }
    meta.appendChild(dots);
    card.appendChild(meta);

    card.appendChild(dom('div', 'highlight-text', `"${h.text}"`));
    if (h.imageDataUrl) {
      const img = dom('img', 'highlight-thumb');
      img.src = h.imageDataUrl;
      img.alt = 'Video frame capture';
      card.appendChild(img);
    }
    if (h.note && !isEditing) {
      card.appendChild(dom('div', 'highlight-note', `📝 ${h.note}`));
    }

    if (isEditing) {
      const editor = dom('div', 'inline-editor');
      const textarea = dom('textarea');
      textarea.placeholder = 'Write your note...';
      textarea.value = h.note || '';
      editor.appendChild(textarea);

      const actions = dom('div', 'highlight-actions');
      const cancelBtn = dom('button', 'link-btn', 'Cancel');
      cancelBtn.addEventListener('click', () => {
        editingHighlightId = null;
        renderCurrentPage();
      });
      const saveBtn = dom('button', 'btn small primary', 'Save');
      saveBtn.addEventListener('click', async () => {
        const note = textarea.value.trim();
        await saveHighlight({ ...h, note });
        if (activeTabId !== undefined) {
          chrome.tabs
            .sendMessage(activeTabId, { type: 'MARKMIND_UPDATE_DOM', id: h.id, color: h.color, note })
            .catch(() => {});
        }
        editingHighlightId = null;
        await refresh();
        showToast('Note saved');
      });
      actions.append(cancelBtn, saveBtn);
      editor.appendChild(actions);
      card.appendChild(editor);
    } else {
      const actions = dom('div', 'highlight-actions');
      const tagSel = dom('select', 'tag-select');
      tagSel.style.cssText = 'padding:2px 4px;font-size:11px;flex:0 0 auto;';
      for (const [val, label] of [
        ['', 'Tag...'],
        ['claim', 'Claim'],
        ['evidence', 'Evidence'],
        ['counter', 'Counter'],
        ['example', 'Example'],
      ]) {
        const o = dom('option', undefined, label);
        o.value = val;
        if ((h.tag || '') === val) o.selected = true;
        tagSel.appendChild(o);
      }
      tagSel.addEventListener('change', async () => {
        const tag = (tagSel.value || undefined) as SemanticTag | undefined;
        await saveHighlight({ ...h, tag });
        await refresh();
      });

      const editBtn = dom('button', 'link-btn', h.note ? 'Edit Note' : '+ Note');
      editBtn.addEventListener('click', () => {
        editingHighlightId = h.id;
        renderCurrentPage();
      });

      const jumpBtn = dom('button', 'link-btn', 'Jump');
      jumpBtn.addEventListener('click', () => {
        if (activeTabId === undefined) return;
        const tMatch = h.note?.match(/[?&]t=(\d+)s?/) || h.text.match(/^\[(?:(\d+):)?(\d+):(\d+)\]/);
        if (tMatch && activeTabUrl.includes('youtube.com/watch')) {
          const secs =
            tMatch.length === 2
              ? Number(tMatch[1])
              : Number(tMatch[1] || 0) * 3600 + Number(tMatch[2] || 0) * 60 + Number(tMatch[3] || 0);
          chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_SEEK_YT', seconds: secs }).catch(() => {});
          return;
        }
        chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_SCROLL_TO', id: h.id }).catch(() => {});
      });

      const delBtn = dom('button', 'link-btn danger', 'Delete');
      delBtn.addEventListener('click', async () => {
        await deleteHighlight(activeTabUrl, h.id);
        if (activeTabId !== undefined) {
          chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_REMOVE_DOM', id: h.id }).catch(() => {});
        }
        await refresh();
      });

      actions.append(tagSel, editBtn, jumpBtn, delBtn);
      card.appendChild(actions);
    }

    listEl.appendChild(card);
  }
}

function renderCollections(): void {
  const selectEl = document.getElementById('active-collection-select') as HTMLSelectElement | null;
  const listEl = document.getElementById('collection-pages-list');
  if (!selectEl || !listEl) return;

  if (!selectedCollectionId && state.collections.length > 0) {
    selectedCollectionId = state.collections[0].id;
  }

  selectEl.replaceChildren();
  for (const col of state.collections) {
    const opt = dom('option', undefined, col.name);
    opt.value = col.id;
    if (col.id === selectedCollectionId) opt.selected = true;
    selectEl.appendChild(opt);
  }

  const autoChk = document.getElementById('chk-auto-collect') as HTMLInputElement | null;
  if (autoChk) {
    autoChk.checked = Boolean(state.autoCollectionId && state.autoCollectionId === selectedCollectionId);
  }

  const vq = vaultSearchQuery.toLowerCase().trim();
  if (vq) {
    const matches: { page: PageRecord; h: Highlight }[] = [];
    for (const [url, list] of Object.entries(state.highlights)) {
      const page = state.pages[url] ?? { url, title: url, collectionIds: [], headings: [], updatedAt: Date.now() };
      for (const h of list) {
        if (
          h.text.toLowerCase().includes(vq) ||
          (h.note || '').toLowerCase().includes(vq) ||
          page.title.toLowerCase().includes(vq)
        ) {
          matches.push({ page, h });
        }
      }
    }

    if (matches.length === 0) {
      listEl.replaceChildren(
        dom('div', 'empty-state', `No highlights across any saved pages match "${vaultSearchQuery}".`)
      );
      return;
    }

    listEl.replaceChildren();
    for (const { page, h } of matches) {
      const card = dom('div', 'highlight-card');
      card.dataset.color = h.color;
      const meta = dom('div', 'highlight-meta');
      meta.appendChild(dom('span', undefined, page.title.slice(0, 34)));
      const openBtn = dom('button', 'link-btn', 'Open ↗');
      openBtn.addEventListener('click', () => chrome.tabs.create({ url: page.url }));
      meta.appendChild(openBtn);
      card.appendChild(meta);
      card.appendChild(dom('div', 'highlight-text', `"${h.text}"`));
      if (h.note) card.appendChild(dom('div', 'highlight-note', `📝 ${h.note}`));
      listEl.appendChild(card);
    }
    return;
  }

  const pages = getCollectionPages(selectedCollectionId);
  if (pages.length === 0) {
    listEl.replaceChildren(
      dom(
        'div',
        'empty-state',
        'No pages assigned to this collection yet. Use the "Collection" dropdown in the Page tab to group multiple articles together.'
      )
    );
    return;
  }

  listEl.replaceChildren();
  for (const { page, highlights } of pages) {
    const card = dom('div', 'highlight-card');
    card.dataset.color = 'blue';
    const meta = dom('div', 'highlight-meta');
    meta.appendChild(dom('span', undefined, `${highlights.length} highlight${highlights.length === 1 ? '' : 's'}`));
    const openBtn = dom('button', 'link-btn', 'Open ↗');
    openBtn.addEventListener('click', () => chrome.tabs.create({ url: page.url }));
    meta.appendChild(openBtn);
    card.appendChild(meta);

    const titleWrap = dom('div', 'highlight-text');
    titleWrap.appendChild(dom('strong', undefined, page.title));
    card.appendChild(titleWrap);
    card.appendChild(dom('div', 'page-url', page.url));
    listEl.appendChild(card);
  }
}

function getCurrentMindmapTree() {
  const scopeEl = document.getElementById('mindmap-scope') as HTMLSelectElement | null;
  const groupEl = document.getElementById('mindmap-groupby') as HTMLSelectElement | null;
  const scope = scopeEl?.value || 'page';
  const groupBy = (groupEl?.value || 'structure') as MindmapGroupBy;

  if (previewSampleMap && (state.highlights[activeTabUrl]?.length ?? 0) === 0 && scope === 'page') {
    previewSampleMap = false;
    const samplePage: PageRecord = {
      url: 'https://example.com/sample',
      title: 'Sample: How MarkMind Works',
      collectionIds: [],
      headings: ['Capture', 'Synthesize'],
      updatedAt: Date.now(),
    };
    const sampleItems: Highlight[] = [
      { id: 's1', url: samplePage.url, text: 'Highlight quotes, code blocks, or tables on any webpage', color: 'yellow', heading: '1. Capture', prefix: '', suffix: '', createdAt: Date.now(), updatedAt: Date.now() },
      { id: 's2', url: samplePage.url, text: 'Save YouTube [MM:SS] timestamps & snap video frames', color: 'blue', heading: '1. Capture', prefix: '', suffix: '', createdAt: Date.now(), updatedAt: Date.now() },
      { id: 's3', url: samplePage.url, text: 'Group multiple tabs into one AI Context Pack', color: 'green', heading: '2. Synthesize', prefix: '', suffix: '', createdAt: Date.now(), updatedAt: Date.now() },
      { id: 's4', url: samplePage.url, text: 'Chat with highlights, Quiz Me flashcards, or export HTML/PNG', color: 'pink', heading: '2. Synthesize', prefix: '', suffix: '', createdAt: Date.now(), updatedAt: Date.now() },
    ];
    return buildSinglePageMindmap(samplePage, sampleItems, groupBy);
  }

  if (scope === 'collection') {
    const col: Collection =
      state.collections.find((c) => c.id === selectedCollectionId) ?? {
        id: 'empty',
        name: 'Collection',
        createdAt: Date.now(),
      };
    return buildCollectionMindmap(col, getCollectionPages(col.id), groupBy);
  }

  return buildSinglePageMindmap(getCurrentPageRecord(), state.highlights[activeTabUrl] ?? [], groupBy);
}

function applyTransform(): void {
  const canvas = document.getElementById('mindmap-canvas');
  if (canvas) {
    canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }
}

function renderMindmap(): void {
  const canvas = document.getElementById('mindmap-canvas');
  if (!canvas) return;
  const tree = getCurrentMindmapTree();
  const svgDoc = new DOMParser().parseFromString(renderMindmapSVG(tree, collapsedMindmapIds, true), 'image/svg+xml');
  const svgEl = document.importNode(svgDoc.documentElement, true);
  canvas.replaceChildren(svgEl);
  applyTransform();

  canvas.querySelectorAll<SVGGElement>('.mm-node').forEach((nodeEl) => {
    nodeEl.addEventListener('click', () => {
      const id = nodeEl.getAttribute('data-node-id');
      const nodeUrl = nodeEl.getAttribute('data-node-url');
      if (!id || id === 'root') return;

      if (id.startsWith('branch-') || id.startsWith('page-') || id.startsWith('color-') || id.startsWith('tag-')) {
        if (collapsedMindmapIds.has(id)) {
          collapsedMindmapIds.delete(id);
        } else {
          collapsedMindmapIds.add(id);
        }
        renderMindmap();
        return;
      }

      if (nodeUrl && normalizeUrl(nodeUrl) === activeTabUrl && activeTabId !== undefined) {
        chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_SCROLL_TO', id }).catch(() => {});
        showToast('Jumped to highlight');
      } else if (nodeUrl) {
        chrome.tabs.create({ url: nodeUrl });
      }
    });
  });
}

function setupPanAndZoom(): void {
  const viewport = document.getElementById('mindmap-viewport');
  if (!viewport) return;

  let dragging = false;
  let startX = 0;
  let startY = 0;

  viewport.addEventListener('mousedown', (e) => {
    if ((e.target as Element)?.closest('.mm-node')) return;
    dragging = true;
    startX = e.clientX - panX;
    startY = e.clientY - panY;
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    panX = e.clientX - startX;
    panY = e.clientY - startY;
    applyTransform();
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      zoom = Math.min(2.4, Math.max(0.35, zoom + delta));
      applyTransform();
    },
    { passive: false }
  );

  document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
    zoom = Math.min(2.4, zoom + 0.15);
    applyTransform();
  });
  document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
    zoom = Math.max(0.35, zoom - 0.15);
    applyTransform();
  });
  document.getElementById('btn-zoom-fit')?.addEventListener('click', () => {
    const svg = document.querySelector<SVGSVGElement>('#mindmap-canvas svg');
    if (!svg) return;
    const svgW = Number(svg.getAttribute('width')) || 600;
    const svgH = Number(svg.getAttribute('height')) || 400;
    const vw = viewport.clientWidth || 340;
    const vh = viewport.clientHeight || 260;
    zoom = Math.min(1.4, Math.max(0.25, Math.min((vw - 16) / svgW, (vh - 16) / svgH)));
    panX = Math.max(8, (vw - svgW * zoom) / 2);
    panY = Math.max(8, (vh - svgH * zoom) / 2);
    applyTransform();
  });
}

function renderSettings(): void {
  const providerEl = document.getElementById('ai-provider') as HTMLSelectElement | null;
  const modelEl = document.getElementById('ai-model') as HTMLInputElement | null;
  const keyEl = document.getElementById('ai-key') as HTMLInputElement | null;
  const themeEl = document.getElementById('theme-select') as HTMLSelectElement | null;
  if (!providerEl || !modelEl || !keyEl) return;

  providerEl.value = state.aiSettings.provider;
  modelEl.value = state.aiSettings.model;
  keyEl.value = state.aiSettings.apiKey;

  document.body.dataset.theme = state.theme || 'dark';
  if (themeEl) themeEl.value = state.theme || 'dark';

  const storageEl = document.getElementById('storage-usage-text');
  if (storageEl && chrome.storage?.local?.getBytesInUse) {
    chrome.storage.local.getBytesInUse(null, (bytes) => {
      const kb = (bytes / 1024).toFixed(1);
      const pageCount = Object.keys(state.pages).length;
      const hlCount = Object.values(state.highlights).reduce((s, list) => s + list.length, 0);
      storageEl.textContent = `Storage used: ${kb} KB (${hlCount} highlights across ${pageCount} pages)`;
    });
  }
}

async function copyText(text: string, message: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  showToast(message);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildTreeMermaid(): string {
  const tree = getCurrentMindmapTree();
  const branches = tree.children.map((c) => ({
    title: c.label,
    items: c.children.map((leaf) => leaf.label),
  }));
  return generateMermaidMindmap(tree.label, branches);
}

function bindEvents(): void {
  document.getElementById('page-collection-select')?.addEventListener('change', async (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (!val || !activeTabUrl) return;
    await togglePageCollection(activeTabUrl, val, activeTabTitle);
    await refresh();
    showToast('Updated page collection');
  });

  document.getElementById('page-search-input')?.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    renderCurrentPage();
  });

  document.getElementById('page-color-filter')?.addEventListener('change', (e) => {
    colorFilter = (e.target as HTMLSelectElement).value as HighlightColor | 'all';
    renderCurrentPage();
  });

  document.getElementById('btn-yt-timestamp')?.addEventListener('click', async () => {
    if (activeTabId === undefined) return;
    const noteInput = document.getElementById('yt-note-input') as HTMLInputElement | null;
    try {
      const res = (await chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_GET_YT_TIME' })) as {
        seconds: number | null;
      };
      const secs = res?.seconds ?? 0;
      const stamp = formatTimestamp(secs);
      const userNote = noteInput?.value.trim() || 'Video bookmark';
      const id = `mm-yt-${Date.now()}`;
      await saveHighlight(
        {
          id,
          url: activeTabUrl,
          text: `[${stamp}] ${userNote}`,
          note: `${activeTabUrl}&t=${secs}s`,
          color: 'blue',
          heading: 'YouTube Timestamps',
          prefix: '',
          suffix: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        { title: activeTabTitle }
      );
      if (noteInput) noteInput.value = '';
      await refresh();
      showToast(`Saved timestamp [${stamp}]`);
    } catch {
      showToast('Refresh YouTube tab to capture timestamp');
    }
  });

  document.getElementById('btn-yt-snap')?.addEventListener('click', async () => {
    if (activeTabId === undefined) return;
    const noteInput = document.getElementById('yt-note-input') as HTMLInputElement | null;
    try {
      const res = (await chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_SNAP_YT_FRAME' })) as {
        ok: boolean;
        imageDataUrl?: string;
        seconds?: number;
        error?: string;
      };
      if (!res?.ok || !res.imageDataUrl) {
        showToast(res?.error || 'Could not snap video frame');
        return;
      }
      const secs = res.seconds ?? 0;
      const stamp = formatTimestamp(secs);
      const userNote = noteInput?.value.trim() || 'Video frame';
      await saveHighlight(
        {
          id: `mm-snap-${Date.now()}`,
          url: activeTabUrl,
          text: `[${stamp}] ${userNote}`,
          note: `${activeTabUrl}&t=${secs}s`,
          imageDataUrl: res.imageDataUrl,
          color: 'blue',
          heading: 'YouTube Snapshots',
          prefix: '',
          suffix: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        { title: activeTabTitle }
      );
      if (noteInput) noteInput.value = '';
      await refresh();
      showToast(`Captured frame at [${stamp}]`);
    } catch {
      showToast('Refresh YouTube tab to snap frame');
    }
  });

  document.getElementById('btn-yt-transcript')?.addEventListener('click', async () => {
    if (activeTabId === undefined) return;
    showToast('Extracting transcript...');
    try {
      const res = (await chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_GET_YT_TRANSCRIPT' })) as {
        ok: boolean;
        transcript?: string;
        error?: string;
      };
      if (!res?.ok || !res.transcript) {
        showToast(res?.error || 'Transcript unavailable');
        return;
      }
      const md = `# ${activeTabTitle}\nSource: ${activeTabUrl}\n\n## Transcript\n${res.transcript}`;
      await navigator.clipboard.writeText(md);
      showToast('Transcript copied! Running AI...');
      if (state.aiSettings.apiKey.trim()) {
        switchTab('mindmap');
        const outEl = document.getElementById('ai-output');
        if (outEl) {
          outEl.hidden = false;
          outEl.textContent = 'Summarizing YouTube transcript...';
          const summary = await runBYOKSynthesis(state.aiSettings, md.slice(0, 14000), 'summary');
          outEl.textContent = summary;
        }
      }
    } catch {
      showToast('Refresh YouTube tab to grab transcript');
    }
  });

  document.getElementById('active-collection-select')?.addEventListener('change', (e) => {
    selectedCollectionId = (e.target as HTMLSelectElement).value;
    renderCollections();
  });

  document.getElementById('btn-create-collection')?.addEventListener('click', async () => {
    const input = document.getElementById('new-collection-name') as HTMLInputElement | null;
    if (!input || !input.value.trim()) return;
    const col = await createCollection(input.value.trim());
    input.value = '';
    selectedCollectionId = col.id;
    await refresh();
    showToast(`Created "${col.name}"`);
  });

  document.getElementById('vault-search-input')?.addEventListener('input', (e) => {
    vaultSearchQuery = (e.target as HTMLInputElement).value;
    renderCollections();
  });

  document.getElementById('btn-quick-capture')?.addEventListener('click', async () => {
    const input = document.getElementById('quick-capture-input') as HTMLInputElement | null;
    const text = input?.value.trim();
    if (!text || !activeTabUrl) return;
    await saveHighlight(
      {
        id: `mm-cap-${Date.now()}`,
        url: activeTabUrl,
        text,
        color: 'yellow',
        heading: activeTabUrl.toLowerCase().endsWith('.pdf') ? 'PDF Excerpt' : 'Quick Capture',
        prefix: '',
        suffix: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      { title: activeTabTitle }
    );
    if (input) input.value = '';
    await refresh();
    showToast('Saved excerpt');
  });

  document.getElementById('btn-extract-page')?.addEventListener('click', async () => {
    if (activeTabId === undefined || !activeTabUrl) return;
    try {
      const res = (await chrome.tabs.sendMessage(activeTabId, { type: 'MARKMIND_EXTRACT_ARTICLE' })) as {
        ok: boolean;
        title?: string;
        points?: { heading: string; text: string }[];
      };
      if (!res?.ok || !res.points?.length) {
        showToast('No article paragraphs found on this page');
        return;
      }
      for (const pt of res.points) {
        await saveHighlight(
          {
            id: `mm-ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            url: activeTabUrl,
            text: pt.text,
            color: 'yellow',
            heading: pt.heading,
            prefix: '',
            suffix: '',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
          { title: res.title || activeTabTitle }
        );
      }
      await refresh();
      showToast(`Extracted ${res.points.length} key points!`);
    } catch {
      showToast('Refresh this webpage tab first to extract key points');
    }
  });

  document.getElementById('chk-auto-collect')?.addEventListener('change', async (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    await saveAutoCollection(checked ? selectedCollectionId : undefined);
    await refresh();
    showToast(checked ? 'Auto-collect enabled for this collection' : 'Auto-collect turned off');
  });

  const AI_LAUNCH_URLS: Record<string, string> = {
    chatgpt: 'https://chatgpt.com/',
    claude: 'https://claude.ai/new',
    gemini: 'https://gemini.google.com/app',
    perplexity: 'https://www.perplexity.ai/',
  };

  document.querySelectorAll<HTMLButtonElement>('[data-launch-ai]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.launchAi || 'chatgpt';
      const scope = btn.dataset.launchScope || 'page';
      let promptText = '';
      if (scope === 'collection') {
        const col = state.collections.find((c) => c.id === selectedCollectionId);
        if (!col) return;
        const preset = ((document.getElementById('col-ai-preset') as HTMLSelectElement)?.value || 'raw') as AIPromptPreset;
        const md = formatCollectionForAI(col, getCollectionPages(col.id), 'markdown');
        promptText = applyAIPromptPreset(md, preset, { title: col.name });
      } else {
        const page = getCurrentPageRecord();
        const preset = ((document.getElementById('page-ai-preset') as HTMLSelectElement)?.value || 'raw') as AIPromptPreset;
        const md = formatSinglePageForAI(page, state.highlights[activeTabUrl] ?? [], 'markdown');
        promptText = applyAIPromptPreset(md, preset, { title: page.title, url: page.url });
      }
      await navigator.clipboard.writeText(promptText);
      showToast('Copied prompt — paste (Ctrl+V) in opened tab!');
      chrome.tabs.create({ url: AI_LAUNCH_URLS[target] || 'https://chatgpt.com/' });
    });
  });

  document.getElementById('btn-copy-page-md')?.addEventListener('click', () => {
    const preset = ((document.getElementById('page-ai-preset') as HTMLSelectElement)?.value || 'raw') as AIPromptPreset;
    const page = getCurrentPageRecord();
    const md = formatSinglePageForAI(page, state.highlights[activeTabUrl] ?? [], 'markdown');
    const output = applyAIPromptPreset(md, preset, {
      title: page.title,
      url: page.url,
      mermaid: preset === 'obsidian' ? buildTreeMermaid() : undefined,
    });
    copyText(output, `Copied (${preset}) for AI!`);
  });

  document.getElementById('btn-copy-page-xml')?.addEventListener('click', () => {
    const xml = formatSinglePageForAI(getCurrentPageRecord(), state.highlights[activeTabUrl] ?? [], 'xml');
    copyText(xml, 'Copied XML AI Context Pack!');
  });

  document.getElementById('btn-page-mindmap')?.addEventListener('click', () => {
    const scope = document.getElementById('mindmap-scope') as HTMLSelectElement | null;
    if (scope) scope.value = 'page';
    switchTab('mindmap');
  });

  document.getElementById('btn-copy-col-md')?.addEventListener('click', () => {
    const col = state.collections.find((c) => c.id === selectedCollectionId);
    if (!col) return;
    const preset = ((document.getElementById('col-ai-preset') as HTMLSelectElement)?.value || 'raw') as AIPromptPreset;
    const md = formatCollectionForAI(col, getCollectionPages(col.id), 'markdown');
    const output = applyAIPromptPreset(md, preset, {
      title: col.name,
      mermaid: preset === 'obsidian' ? buildTreeMermaid() : undefined,
    });
    copyText(output, `Copied Collection (${preset}) for AI!`);
  });

  document.getElementById('btn-copy-col-xml')?.addEventListener('click', () => {
    const col = state.collections.find((c) => c.id === selectedCollectionId);
    if (!col) return;
    const xml = formatCollectionForAI(col, getCollectionPages(col.id), 'xml');
    copyText(xml, 'Copied Collection XML for AI!');
  });

  document.getElementById('btn-col-mindmap')?.addEventListener('click', () => {
    const scope = document.getElementById('mindmap-scope') as HTMLSelectElement | null;
    if (scope) scope.value = 'collection';
    switchTab('mindmap');
  });

  document.getElementById('mindmap-scope')?.addEventListener('change', renderMindmap);
  document.getElementById('mindmap-groupby')?.addEventListener('change', renderMindmap);

  document.getElementById('btn-expand-mindmap')?.addEventListener('click', () => {
    const scope = (document.getElementById('mindmap-scope') as HTMLSelectElement)?.value || 'page';
    const groupBy = (document.getElementById('mindmap-groupby') as HTMLSelectElement)?.value || 'structure';
    const url = chrome.runtime.getURL(
      `src/sidepanel/index.html?view=mindmap&scope=${encodeURIComponent(scope)}&groupBy=${encodeURIComponent(groupBy)}&collectionId=${encodeURIComponent(selectedCollectionId)}&url=${encodeURIComponent(activeTabUrl)}`
    );
    chrome.tabs.create({ url });
  });

  document.getElementById('btn-export-svg')?.addEventListener('click', () => {
    const svg = renderMindmapSVG(getCurrentMindmapTree());
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), 'markmind-map.svg');
    showToast('Exported SVG');
  });

  document.getElementById('btn-export-png')?.addEventListener('click', () => {
    const svgStr = renderMindmapSVG(getCurrentMindmapTree());
    const img = new Image();
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((png) => {
          if (png) downloadBlob(png, 'markmind-map.png');
          URL.revokeObjectURL(url);
          showToast('Exported PNG');
        });
      }
    };
    img.src = url;
  });

  document.getElementById('btn-export-html')?.addEventListener('click', () => {
    const html = renderInteractiveMindmapHTML(getCurrentMindmapTree(), true);
    downloadBlob(new Blob([html], { type: 'text/html' }), 'markmind-interactive-map.html');
    showToast('Exported interactive HTML map');
  });

  document.getElementById('btn-copy-mermaid')?.addEventListener('click', () => {
    copyText(buildTreeMermaid(), 'Copied Mermaid.js syntax!');
  });

  const parseFlashcards = (raw: string): { q: string; a: string }[] => {
    const blocks = raw.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
    const cards: { q: string; a: string }[] = [];
    for (const block of blocks) {
      const qMatch = block.match(/Q\d*:\s*([\s\S]*?)\n+(?:A|Answer):\s*([\s\S]*)/i);
      if (qMatch) {
        cards.push({ q: qMatch[1].trim(), a: qMatch[2].trim() });
      }
    }
    return cards;
  };

  const renderFlashcards = (cards: { q: string; a: string }[]) => {
    const box = document.getElementById('flashcard-box');
    const outEl = document.getElementById('ai-output');
    if (!box) return;
    if (cards.length === 0) {
      box.hidden = true;
      return;
    }
    if (outEl) outEl.hidden = true;
    box.hidden = false;
    let idx = 0;
    let revealed = false;

    const draw = () => {
      const c = cards[idx];
      const qEl = dom('div', 'flashcard-q', `Q${idx + 1}: ${c.q}`);
      const nodes: HTMLElement[] = [qEl];
      if (revealed) {
        nodes.push(dom('div', 'flashcard-a', c.a));
      }
      const nav = dom('div', 'flashcard-nav');
      const prevBtn = dom('button', 'btn small secondary', '← Prev');
      prevBtn.addEventListener('click', () => {
        idx = (idx - 1 + cards.length) % cards.length;
        revealed = false;
        draw();
      });
      const toggleBtn = dom('button', 'btn small primary', revealed ? 'Hide' : 'Show Answer');
      toggleBtn.addEventListener('click', () => {
        revealed = !revealed;
        draw();
      });
      const counter = dom('span', undefined, `${idx + 1} / ${cards.length}`);
      const nextBtn = dom('button', 'btn small secondary', 'Next →');
      nextBtn.addEventListener('click', () => {
        idx = (idx + 1) % cards.length;
        revealed = false;
        draw();
      });
      nav.append(prevBtn, toggleBtn, counter, nextBtn);
      nodes.push(nav);
      box.replaceChildren(...nodes);
    };
    draw();
  };

  const handleAI = async (mode: 'summary' | 'mermaid' | 'quiz' | 'chat', question?: string) => {
    const outEl = document.getElementById('ai-output');
    const fcBox = document.getElementById('flashcard-box');
    if (!outEl) return;
    if (fcBox) fcBox.hidden = true;
    outEl.hidden = false;
    outEl.textContent = 'Thinking...';
    try {
      const scope = (document.getElementById('mindmap-scope') as HTMLSelectElement | null)?.value || 'page';
      const activeHighlights =
        scope === 'collection'
          ? getCollectionPages(selectedCollectionId).flatMap((p) => p.highlights)
          : state.highlights[activeTabUrl] ?? [];

      if (mode === 'quiz' && !state.aiSettings.apiKey.trim()) {
        const offline = generateOfflineQuiz(activeHighlights);
        const cards = parseFlashcards(offline);
        if (cards.length > 0) {
          renderFlashcards(cards);
        } else {
          outEl.textContent = offline;
        }
        return;
      }

      const context =
        scope === 'collection'
          ? formatCollectionForAI(
              state.collections.find((c) => c.id === selectedCollectionId)!,
              getCollectionPages(selectedCollectionId),
              'markdown'
            )
          : formatSinglePageForAI(getCurrentPageRecord(), state.highlights[activeTabUrl] ?? [], 'markdown');

      const result = await runBYOKSynthesis(state.aiSettings, context, mode, question);
      if (mode === 'quiz') {
        const cards = parseFlashcards(result);
        if (cards.length > 0) {
          renderFlashcards(cards);
          return;
        }
      }
      outEl.textContent = result;
    } catch (err) {
      outEl.textContent = err instanceof Error ? err.message : 'AI request failed.';
    }
  };

  document.getElementById('btn-ai-summary')?.addEventListener('click', () => handleAI('summary'));
  document.getElementById('btn-ai-quiz')?.addEventListener('click', () => handleAI('quiz'));
  document.getElementById('btn-ai-mermaid')?.addEventListener('click', () => handleAI('mermaid'));
  document.getElementById('btn-ai-chat')?.addEventListener('click', () => {
    const input = document.getElementById('ai-chat-input') as HTMLInputElement | null;
    const q = input?.value.trim();
    if (!q) return;
    handleAI('chat', q);
  });

  document.getElementById('ai-provider')?.addEventListener('change', (e) => {
    const provider = (e.target as HTMLSelectElement).value as AIProvider;
    const modelInput = document.getElementById('ai-model') as HTMLInputElement | null;
    if (!modelInput) return;
    const defaultModel = DEFAULT_PROVIDER_MODELS[provider];
    modelInput.placeholder = defaultModel;
    const knownDefaults = Object.values(DEFAULT_PROVIDER_MODELS);
    if (!modelInput.value.trim() || knownDefaults.includes(modelInput.value.trim())) {
      modelInput.value = defaultModel;
    }
  });

  document.getElementById('btn-save-settings')?.addEventListener('click', async () => {
    const provider = (document.getElementById('ai-provider') as HTMLSelectElement).value as AIProvider;
    const modelInput = (document.getElementById('ai-model') as HTMLInputElement).value.trim();
    const model = modelInput || DEFAULT_PROVIDER_MODELS[provider];
    const apiKey = (document.getElementById('ai-key') as HTMLInputElement).value.trim();
    await saveAISettings({ provider, model, apiKey });
    await refresh();
    showToast('AI settings saved locally');
  });

  document.getElementById('theme-select')?.addEventListener('change', async (e) => {
    const theme = (e.target as HTMLSelectElement).value as 'dark' | 'light';
    await saveTheme(theme);
    document.body.dataset.theme = theme;
    showToast(`Switched to ${theme} mode`);
  });

  document.getElementById('btn-export-backup')?.addEventListener('click', () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      highlights: state.highlights,
      pages: state.pages,
      collections: state.collections,
    };
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), `markmind-backup-${date}.json`);
    showToast('Exported JSON backup');
  });

  document.getElementById('btn-import-backup')?.addEventListener('click', () => {
    document.getElementById('import-backup-file')?.click();
  });

  document.getElementById('import-backup-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const stats = await importBackupData(text);
      await refresh();
      showToast(`Imported ${stats.pages} pages & ${stats.highlights} highlights`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import backup');
    }
  });

  document.getElementById('btn-clear-data')?.addEventListener('click', async () => {
    if (!confirm('Delete all MarkMind highlights, notes, and collections? (Export a backup first if needed.)')) {
      return;
    }
    await chrome.storage.local.clear();
    await refresh();
    showToast('Cleared all local data');
  });

  const bindEnter = (inputId: string, buttonId: string) => {
    document.getElementById(inputId)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById(buttonId)?.click();
      }
    });
  };
  bindEnter('yt-note-input', 'btn-yt-timestamp');
  bindEnter('quick-capture-input', 'btn-quick-capture');
  bindEnter('new-collection-name', 'btn-create-collection');
  bindEnter('ai-chat-input', 'btn-ai-chat');
}

async function refresh(): Promise<void> {
  state = await loadAllData();
  await getActiveTabInfo();
  renderCurrentPage();
  renderCollections();
  renderSettings();
  if (document.getElementById('tab-mindmap')?.classList.contains('active')) {
    renderMindmap();
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function bootstrap(): Promise<void> {
  renderTabs();
  setupPanAndZoom();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const colParam = params.get('collectionId');
  if (colParam) selectedCollectionId = colParam;

  await refresh();

  if (params.get('view') === 'mindmap') {
    const scopeEl = document.getElementById('mindmap-scope') as HTMLSelectElement | null;
    const groupEl = document.getElementById('mindmap-groupby') as HTMLSelectElement | null;
    if (scopeEl && params.get('scope')) scopeEl.value = params.get('scope')!;
    if (groupEl && params.get('groupBy')) groupEl.value = params.get('groupBy')!;
    switchTab('mindmap');
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'MARKMIND_UPDATED') {
      refresh();
    }
  });

  chrome.tabs.onActivated.addListener(() => {
    refresh();
  });

  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (tab.active && (changeInfo.status === 'complete' || changeInfo.url)) {
      refresh();
    }
  });
}

bootstrap();
