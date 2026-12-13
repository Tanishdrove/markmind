import { Highlight, HighlightColor } from '../types/index.js';
import {
  deleteHighlight,
  getHighlightsForUrl,
  normalizeUrl,
  saveHighlight,
} from '../utils/storage.js';
import {
  applyHighlightToRange,
  COLOR_PALETTE,
  extractContextAroundRange,
  extractPageHeadings,
  extractStructuredSelection,
  findNearestHeading,
  HIGHLIGHT_ATTR,
  removeHighlightFromDOM,
  restoreHighlightsInDOM,
  updateHighlightInDOM,
} from './anchoring.js';

let activeRange: Range | null = null;
let toolbarEl: HTMLDivElement | null = null;
let notePopoverEl: HTMLDivElement | null = null;

function createToolbar(): HTMLDivElement {
  const el = document.createElement('div');
  el.id = 'markmind-toolbar';
  el.style.cssText = `
    position: fixed;
    z-index: 2147483647;
    display: none;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: #18181b;
    color: #fafafa;
    border: 1px solid #3f3f46;
    border-radius: 10px;
    box-shadow: 0 10px 25px rgba(0,0,0,0.35);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
    user-select: none;
  `;

  const colors: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];
  for (const color of colors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = `Highlight (${COLOR_PALETTE[color].label})`;
    btn.style.cssText = `
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid ${COLOR_PALETTE[color].border};
      background: ${COLOR_PALETTE[color].bg};
      cursor: pointer;
      padding: 0;
    `;
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => handleCreateHighlight(color, false));
    el.appendChild(btn);
  }

  const divider = document.createElement('span');
  divider.style.cssText = 'width: 1px; height: 16px; background: #3f3f46; margin: 0 2px;';
  el.appendChild(divider);

  const noteBtn = document.createElement('button');
  noteBtn.type = 'button';
  noteBtn.textContent = '+ Note';
  noteBtn.style.cssText = `
    background: #27272a;
    color: #fafafa;
    border: 1px solid #3f3f46;
    border-radius: 6px;
    padding: 3px 8px;
    font-size: 12px;
    cursor: pointer;
  `;
  noteBtn.addEventListener('mousedown', (e) => e.preventDefault());
  noteBtn.addEventListener('click', () => handleCreateHighlight('yellow', true));
  el.appendChild(noteBtn);

  const copyAiBtn = document.createElement('button');
  copyAiBtn.type = 'button';
  copyAiBtn.textContent = 'Copy AI';
  copyAiBtn.title = 'Copy selection as AI context snippet';
  copyAiBtn.style.cssText = `
    background: #4f46e5;
    color: #ffffff;
    border: none;
    border-radius: 6px;
    padding: 3px 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  `;
  copyAiBtn.addEventListener('mousedown', (e) => e.preventDefault());
  copyAiBtn.addEventListener('click', () => {
    if (!activeRange) return;
    const { text } = extractStructuredSelection(activeRange);
    const snippet = `> ${text}\n> Source: [${document.title}](${window.location.href})`;
    navigator.clipboard.writeText(snippet).catch(() => {});
    hideToolbar();
    window.getSelection()?.removeAllRanges();
  });
  el.appendChild(copyAiBtn);

  const codeBtn = document.createElement('button');
  codeBtn.type = 'button';
  codeBtn.textContent = '</>';
  codeBtn.title = 'Save as formatted Code Block or Markdown Table';
  codeBtn.style.cssText = `
    background: #27272a;
    color: #38bdf8;
    border: 1px solid #3f3f46;
    border-radius: 6px;
    padding: 3px 7px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  `;
  codeBtn.addEventListener('mousedown', (e) => e.preventDefault());
  codeBtn.addEventListener('click', async () => {
    if (!activeRange) return;
    const { text, kind } = extractStructuredSelection(activeRange);
    if (!text) return;
    const id = `mm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const heading = findNearestHeading(activeRange.startContainer);
    applyHighlightToRange(activeRange, id, 'blue');
    await saveHighlight(
      {
        id,
        url: normalizeUrl(window.location.href),
        text,
        color: 'blue',
        tag: 'example',
        heading: heading || (kind === 'table' ? 'Captured Table' : 'Captured Code'),
        prefix: '',
        suffix: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      { title: document.title || window.location.hostname, headings: extractPageHeadings() }
    );
    hideToolbar();
    window.getSelection()?.removeAllRanges();
    activeRange = null;
    notifyPanelUpdate();
  });
  el.appendChild(codeBtn);

  document.documentElement.appendChild(el);
  return el;
}

function hideToolbar(): void {
  if (toolbarEl) toolbarEl.style.display = 'none';
}

function showNotePopover(highlight: Highlight, rect: DOMRect): void {
  if (notePopoverEl) notePopoverEl.remove();

  const pop = document.createElement('div');
  pop.id = 'markmind-note-popover';
  pop.style.cssText = `
    position: fixed;
    z-index: 2147483647;
    top: ${Math.min(window.innerHeight - 210, rect.bottom + 8)}px;
    left: ${Math.min(window.innerWidth - 290, Math.max(12, rect.left))}px;
    width: 270px;
    background: #18181b;
    color: #fafafa;
    border: 1px solid #3f3f46;
    border-radius: 10px;
    padding: 10px;
    box-shadow: 0 12px 28px rgba(0,0,0,0.45);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
  `;

  const header = document.createElement('div');
  header.style.cssText = 'display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;';
  const titleStrong = document.createElement('strong');
  titleStrong.style.fontSize = '12px';
  titleStrong.textContent = 'MarkMind Note';
  header.appendChild(titleStrong);

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '✕';
  closeBtn.style.cssText = 'background:none;border:none;color:#a1a1aa;cursor:pointer;font-size:13px;';
  closeBtn.onclick = () => pop.remove();
  header.appendChild(closeBtn);
  pop.appendChild(header);

  const textarea = document.createElement('textarea');
  textarea.value = highlight.note || '';
  textarea.placeholder = 'Add your thought, summary, or question...';
  textarea.style.cssText = `
    width: 100%;
    height: 74px;
    box-sizing: border-box;
    background: #27272a;
    color: #fafafa;
    border: 1px solid #3f3f46;
    border-radius: 6px;
    padding: 6px;
    font-size: 12px;
    resize: vertical;
    margin-bottom: 8px;
  `;
  pop.appendChild(textarea);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:6px;';

  const delBtn = document.createElement('button');
  delBtn.textContent = 'Delete';
  delBtn.style.cssText = 'background:#7f1d1d;color:#fecaca;border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:11px;';
  delBtn.onclick = async () => {
    await deleteHighlight(highlight.url, highlight.id);
    removeHighlightFromDOM(highlight.id);
    pop.remove();
    notifyPanelUpdate();
  };

  const saveBtn = document.createElement('button');
  saveBtn.textContent = 'Save Note';
  saveBtn.style.cssText = 'background:#4f46e5;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px;font-weight:600;';
  saveBtn.onclick = async () => {
    const updated: Highlight = { ...highlight, note: textarea.value.trim(), updatedAt: Date.now() };
    await saveHighlight(updated);
    updateHighlightInDOM(updated.id, updated.color, updated.note);
    pop.remove();
    notifyPanelUpdate();
  };

  actions.appendChild(delBtn);
  actions.appendChild(saveBtn);
  pop.appendChild(actions);

  document.documentElement.appendChild(pop);
  notePopoverEl = pop;
  textarea.focus();
}

async function handleCreateHighlight(color: HighlightColor, openNote: boolean): Promise<void> {
  if (!activeRange) return;
  const text = activeRange.toString().trim();
  if (!text) return;

  const id = `mm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { prefix, suffix } = extractContextAroundRange(activeRange);
  const heading = findNearestHeading(activeRange.startContainer);
  const rect = activeRange.getBoundingClientRect();

  const ok = applyHighlightToRange(activeRange, id, color);
  if (!ok) return;

  const highlight: Highlight = {
    id,
    url: normalizeUrl(window.location.href),
    text,
    color,
    heading,
    prefix,
    suffix,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  await saveHighlight(highlight, {
    title: document.title || window.location.hostname,
    headings: extractPageHeadings(),
  });

  hideToolbar();
  window.getSelection()?.removeAllRanges();
  activeRange = null;
  notifyPanelUpdate();

  if (openNote) {
    showNotePopover(highlight, rect);
  }
}

function notifyPanelUpdate(): void {
  try {
    chrome.runtime.sendMessage({ type: 'MARKMIND_UPDATED', url: normalizeUrl(window.location.href) });
  } catch {
    // Ignore if sidepanel is closed
  }
}

function init(): void {
  toolbarEl = createToolbar();

  document.addEventListener('mouseup', () => {
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        hideToolbar();
        return;
      }
      const range = sel.getRangeAt(0);
      const text = range.toString().trim();
      if (text.length < 2) {
        hideToolbar();
        return;
      }
      const containerEl =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement;
      if (containerEl?.closest('#markmind-toolbar, #markmind-note-popover')) {
        return;
      }

      activeRange = range.cloneRange();
      const rect = range.getBoundingClientRect();
      if (!toolbarEl) return;
      toolbarEl.style.display = 'flex';
      toolbarEl.style.top = `${Math.max(8, rect.top - 44)}px`;
      toolbarEl.style.left = `${Math.min(window.innerWidth - 260, Math.max(8, rect.left))}px`;
    }, 10);
  });

  document.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('#markmind-toolbar') || target?.closest('#markmind-note-popover')) {
      return;
    }
    hideToolbar();
  });

  document.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement | null;
    const mark = target?.closest(`mark[${HIGHLIGHT_ATTR}]`);
    if (!mark) return;
    const id = mark.getAttribute(HIGHLIGHT_ATTR);
    if (!id) return;
    const list = await getHighlightsForUrl(window.location.href);
    const found = list.find((h) => h.id === id);
    if (found) {
      showNotePopover(found, mark.getBoundingClientRect());
    }
  });

  // Restore existing highlights on load and on dynamic SPA DOM/URL updates
  let lastUrl = normalizeUrl(window.location.href);
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleRestore = () => {
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => {
      getHighlightsForUrl(window.location.href).then((list) => {
        restoreHighlightsInDOM(list);
      });
    }, 350);
  };

  scheduleRestore();

  if (document.body) {
    const observer = new MutationObserver(() => {
      const currentUrl = normalizeUrl(window.location.href);
      if (currentUrl !== lastUrl) {
        lastUrl = currentUrl;
        notifyPanelUpdate();
      }
      scheduleRestore();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // Keyboard shortcuts: Alt+H (highlight), Alt+N (highlight + note), Alt+C (copy AI snippet)
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const key = e.key.toLowerCase();
    if (!['h', 'n', 'c'].includes(key)) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (range.toString().trim().length < 2) return;

    e.preventDefault();
    activeRange = range.cloneRange();
    if (key === 'h') {
      handleCreateHighlight('yellow', false);
    } else if (key === 'n') {
      handleCreateHighlight('yellow', true);
    } else if (key === 'c') {
      const text = activeRange.toString().trim();
      const snippet = `> "${text}"\n> Source: [${document.title}](${window.location.href})`;
      navigator.clipboard.writeText(snippet).catch(() => {});
      sel.removeAllRanges();
    }
  });

  // Listen for requests from side panel
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'MARKMIND_SCROLL_TO' && msg.id) {
      const el = document.querySelector(`mark[${HIGHLIGHT_ATTR}="${CSS.escape(msg.id)}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      sendResponse({ ok: Boolean(el) });
      return true;
    }
    if (msg?.type === 'MARKMIND_REMOVE_DOM' && msg.id) {
      removeHighlightFromDOM(msg.id);
      sendResponse({ ok: true });
      return true;
    }
    if (msg?.type === 'MARKMIND_UPDATE_DOM' && msg.id && msg.color) {
      updateHighlightInDOM(msg.id, msg.color, msg.note);
      sendResponse({ ok: true });
      return true;
    }
    if (msg?.type === 'MARKMIND_GET_YT_TIME') {
      const video = document.querySelector('video');
      sendResponse({
        seconds: video ? Math.floor(video.currentTime) : null,
        title: document.title,
        url: window.location.href,
      });
      return true;
    }
    if (msg?.type === 'MARKMIND_SEEK_YT' && typeof msg.seconds === 'number') {
      const video = document.querySelector('video');
      if (video) {
        video.currentTime = msg.seconds;
        video.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      sendResponse({ ok: Boolean(video) });
      return true;
    }
    if (msg?.type === 'MARKMIND_SNAP_YT_FRAME') {
      const video = document.querySelector('video');
      if (!video || video.videoWidth === 0) {
        sendResponse({ ok: false, error: 'No active video frame available.' });
        return true;
      }
      try {
        const scale = Math.min(1, 480 / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.72);
        sendResponse({
          ok: true,
          imageDataUrl,
          seconds: Math.floor(video.currentTime),
        });
      } catch {
        sendResponse({ ok: false, error: 'Could not capture video frame.' });
      }
      return true;
    }
    if (msg?.type === 'MARKMIND_GET_YT_TRANSCRIPT') {
      (async () => {
        try {
          const segments = Array.from(document.querySelectorAll('ytd-transcript-segment-renderer'));
          if (segments.length > 0) {
            const lines = segments.map((seg) => {
              const t = seg.querySelector('.segment-timestamp')?.textContent?.trim() || '';
              const txt = seg.querySelector('.segment-text')?.textContent?.replace(/\s+/g, ' ').trim() || '';
              return t ? `[${t}] ${txt}` : txt;
            });
            sendResponse({ ok: true, transcript: lines.join('\n') });
            return;
          }

          // Fallback: fetch current video HTML so SPA navigation gets fresh captionTracks
          let html = document.documentElement.innerHTML;
          try {
            const pageRes = await fetch(window.location.href);
            if (pageRes.ok) html = await pageRes.text();
          } catch {
            // Fall back to current DOM HTML
          }
          const match = html.match(/"captionTracks":(\[\{.*?\}\])/);
          if (!match) {
            sendResponse({ ok: false, error: 'Open "Show transcript" on YouTube first, or video has no captions.' });
            return;
          }
          const tracks = JSON.parse(match[1]) as Array<{ baseUrl: string; languageCode?: string }>;
          const track = tracks.find((t) => t.languageCode?.startsWith('en')) || tracks[0];
          if (!track?.baseUrl) {
            sendResponse({ ok: false, error: 'No caption track found.' });
            return;
          }
          const res = await fetch(track.baseUrl);
          const xml = await res.text();
          const doc = new DOMParser().parseFromString(xml, 'text/xml');
          const texts = Array.from(doc.querySelectorAll('text')).map((el) => {
            const start = Math.floor(Number(el.getAttribute('start') || 0));
            const mm = String(Math.floor(start / 60)).padStart(2, '0');
            const ss = String(start % 60).padStart(2, '0');
            const clean = (el.textContent || '').replace(/\s+/g, ' ').trim();
            return `[${mm}:${ss}] ${clean}`;
          });
          sendResponse({ ok: true, transcript: texts.join('\n') });
        } catch {
          sendResponse({ ok: false, error: 'Could not extract transcript. Try opening "Show transcript" on YouTube.' });
        }
      })();
      return true;
    }
    if (msg?.type === 'MARKMIND_EXTRACT_ARTICLE') {
      const root = document.querySelector('article, main, [role="main"]') || document.body;
      const blocks = Array.from(root?.querySelectorAll('h1, h2, h3, p, li') || []);
      const points: { heading: string; text: string }[] = [];
      let currentHeading = document.title || 'Overview';

      for (const el of blocks) {
        if (el.closest('nav, footer, aside, header, #markmind-toolbar, #markmind-note-popover')) continue;
        const txt = el.textContent?.replace(/\s+/g, ' ').trim() || '';
        if (txt.length < 3) continue;
        if (/^H[1-3]$/.test(el.tagName)) {
          currentHeading = txt;
        } else if (txt.length >= 45 && txt.length <= 360) {
          points.push({ heading: currentHeading, text: txt });
        }
        if (points.length >= 12) break;
      }
      sendResponse({ ok: points.length > 0, title: document.title, points });
      return true;
    }
    if (msg?.type === 'MARKMIND_CONTEXT_ACTION') {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        activeRange = sel.getRangeAt(0).cloneRange();
        if (msg.action === 'markmind-highlight') {
          handleCreateHighlight('yellow', false);
        } else if (msg.action === 'markmind-note') {
          handleCreateHighlight('yellow', true);
        } else if (msg.action === 'markmind-copy-ai') {
          const text = activeRange.toString().trim();
          const snippet = `> "${text}"\n> Source: [${document.title}](${window.location.href})`;
          navigator.clipboard.writeText(snippet).catch(() => {});
          sel.removeAllRanges();
        }
      }
      sendResponse({ ok: true });
      return true;
    }
    if (msg?.type === 'MARKMIND_GET_PAGE_INFO') {
      sendResponse({
        url: normalizeUrl(window.location.href),
        title: document.title || window.location.hostname,
        headings: extractPageHeadings(),
      });
      return true;
    }
    return false;
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
