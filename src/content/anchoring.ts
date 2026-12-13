import { Highlight, HighlightColor } from '../types/index.js';

export const HIGHLIGHT_ATTR = 'data-markmind-id';
export const HIGHLIGHT_CLASS = 'markmind-highlight';

export const COLOR_PALETTE: Record<HighlightColor, { bg: string; border: string; label: string }> = {
  yellow: { bg: 'rgba(253, 224, 71, 0.45)', border: '#eab308', label: 'Key Idea' },
  green: { bg: 'rgba(134, 239, 172, 0.45)', border: '#22c55e', label: 'Action / Useful' },
  blue: { bg: 'rgba(147, 197, 253, 0.45)', border: '#3b82f6', label: 'Reference' },
  pink: { bg: 'rgba(249, 168, 212, 0.45)', border: '#ec4899', label: 'Question' },
};

export function extractContextAroundRange(range: Range, chars = 32): { prefix: string; suffix: string } {
  try {
    const bodyText = document.body?.innerText || '';
    const selected = range.toString();
    const idx = bodyText.indexOf(selected);
    if (idx === -1) return { prefix: '', suffix: '' };
    return {
      prefix: bodyText.slice(Math.max(0, idx - chars), idx).replace(/\s+/g, ' ').trim(),
      suffix: bodyText.slice(idx + selected.length, idx + selected.length + chars).replace(/\s+/g, ' ').trim(),
    };
  } catch {
    return { prefix: '', suffix: '' };
  }
}

export function findNearestHeading(node: Node | null): string | undefined {
  let current: Node | null = node;
  while (current && current !== document.body) {
    if (current instanceof HTMLElement) {
      let prev: Element | null = current.previousElementSibling;
      while (prev) {
        if (/^H[1-4]$/.test(prev.tagName)) {
          return prev.textContent?.trim();
        }
        const nested = prev.querySelectorAll('h1, h2, h3, h4');
        if (nested.length > 0) {
          return nested[nested.length - 1].textContent?.trim();
        }
        prev = prev.previousElementSibling;
      }
    }
    current = current.parentNode;
  }
  const firstH1 = document.querySelector('h1');
  return firstH1?.textContent?.trim();
}

export function extractStructuredSelection(range: Range): { text: string; kind: 'code' | 'table' | 'text' } {
  const container =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;

  const table = container?.closest('table');
  if (table) {
    const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        (cell.textContent || '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')
      )
    );
    const nonEmpty = rows.filter((r) => r.length > 0);
    if (nonEmpty.length > 0) {
      const header = `| ${nonEmpty[0].join(' | ')} |`;
      const sep = `| ${nonEmpty[0].map(() => '---').join(' | ')} |`;
      const body = nonEmpty.slice(1).map((r) => `| ${r.join(' | ')} |`).join('\n');
      return { text: body ? `${header}\n${sep}\n${body}` : `${header}\n${sep}`, kind: 'table' };
    }
  }

  const pre = container?.closest('pre');
  if (pre) {
    const codeEl = pre.querySelector('code');
    const langClass = Array.from(codeEl?.classList || []).find((c) => c.startsWith('language-'));
    const lang = langClass ? langClass.replace('language-', '') : '';
    const codeText = (pre.textContent || range.toString()).trimEnd();
    return { text: `\`\`\`${lang}\n${codeText}\n\`\`\``, kind: 'code' };
  }

  return { text: range.toString().trim(), kind: 'text' };
}

export function extractPageHeadings(): string[] {
  const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
    .map((el) => el.textContent?.replace(/\s+/g, ' ').trim() || '')
    .filter((t) => t.length > 1 && t.length < 140);
  return Array.from(new Set(headings)).slice(0, 40);
}

function getTextNodesInRange(range: Range): Text[] {
  const root = range.commonAncestorContainer;
  if (root.nodeType === Node.TEXT_NODE) {
    return [root as Text];
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT'].includes(parent.tagName)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest('#markmind-toolbar, #markmind-note-popover')) {
        return NodeFilter.FILTER_REJECT;
      }
      return range.intersectsNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });

  const nodes: Text[] = [];
  let n = walker.nextNode();
  while (n) {
    nodes.push(n as Text);
    n = walker.nextNode();
  }
  return nodes;
}

export function applyHighlightToRange(range: Range, id: string, color: HighlightColor, note?: string): boolean {
  const textNodes = getTextNodesInRange(range);
  if (textNodes.length === 0) return false;

  const palette = COLOR_PALETTE[color];

  for (const textNode of textNodes) {
    const startOffset = textNode === range.startContainer ? range.startOffset : 0;
    const endOffset = textNode === range.endContainer ? range.endOffset : textNode.length;
    if (startOffset >= endOffset) continue;

    let targetNode = textNode;
    if (startOffset > 0) {
      targetNode = targetNode.splitText(startOffset);
    }
    if (endOffset - startOffset < targetNode.length) {
      targetNode.splitText(endOffset - startOffset);
    }

    const mark = document.createElement('mark');
    mark.className = HIGHLIGHT_CLASS;
    mark.setAttribute(HIGHLIGHT_ATTR, id);
    mark.style.backgroundColor = palette.bg;
    mark.style.borderBottom = `2px solid ${palette.border}`;
    mark.style.borderRadius = '2px';
    mark.style.padding = '0 1px';
    mark.style.cursor = 'pointer';
    mark.style.color = 'inherit';
    if (note) {
      mark.title = `Note: ${note}`;
      mark.setAttribute('data-markmind-has-note', 'true');
    }

    targetNode.parentNode?.insertBefore(mark, targetNode);
    mark.appendChild(targetNode);
  }
  return true;
}

export function removeHighlightFromDOM(id: string): void {
  const marks = document.querySelectorAll(`mark[${HIGHLIGHT_ATTR}="${CSS.escape(id)}"]`);
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    parent.normalize();
  });
}

export function updateHighlightInDOM(id: string, color: HighlightColor, note?: string): void {
  const palette = COLOR_PALETTE[color];
  const marks = document.querySelectorAll<HTMLElement>(`mark[${HIGHLIGHT_ATTR}="${CSS.escape(id)}"]`);
  marks.forEach((mark) => {
    mark.style.backgroundColor = palette.bg;
    mark.style.borderBottom = `2px solid ${palette.border}`;
    if (note) {
      mark.title = `Note: ${note}`;
      mark.setAttribute('data-markmind-has-note', 'true');
    } else {
      mark.removeAttribute('title');
      mark.removeAttribute('data-markmind-has-note');
    }
  });
}

export function restoreHighlightsInDOM(highlights: Highlight[]): void {
  if (!document.body || highlights.length === 0) return;

  for (const h of highlights) {
    if (document.querySelector(`mark[${HIGHLIGHT_ATTR}="${CSS.escape(h.id)}"]`)) {
      continue;
    }
    const range = findTextRangeInDocument(h.text, h.prefix, h.suffix);
    if (range) {
      applyHighlightToRange(range, h.id, h.color, h.note);
    }
  }
}

function findTextRangeInDocument(exact: string, prefix: string, suffix: string): Range | null {
  if (!exact || !document.body) return null;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'MARK'].includes(parent.tagName)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const nodes: { node: Text; start: number; end: number }[] = [];
  let fullText = '';
  let current = walker.nextNode();
  while (current) {
    const t = current as Text;
    const len = t.nodeValue?.length ?? 0;
    if (len > 0) {
      nodes.push({ node: t, start: fullText.length, end: fullText.length + len });
      fullText += t.nodeValue;
    }
    current = walker.nextNode();
  }

  let matchIndex = -1;
  if (prefix) {
    let searchFrom = 0;
    while (searchFrom < fullText.length) {
      const idx = fullText.indexOf(exact, searchFrom);
      if (idx === -1) break;
      const before = fullText.slice(Math.max(0, idx - prefix.length - 12), idx).replace(/\s+/g, ' ');
      const after = fullText.slice(idx + exact.length, idx + exact.length + (suffix?.length || 0) + 12).replace(/\s+/g, ' ');
      if (before.includes(prefix.slice(-12)) || (suffix && after.includes(suffix.slice(0, 12)))) {
        matchIndex = idx;
        break;
      }
      searchFrom = idx + 1;
    }
  }

  if (matchIndex === -1) {
    matchIndex = fullText.indexOf(exact);
  }
  if (matchIndex === -1) return null;

  const matchEnd = matchIndex + exact.length;
  const startEntry = nodes.find((n) => matchIndex >= n.start && matchIndex < n.end);
  const endEntry = nodes.find((n) => matchEnd > n.start && matchEnd <= n.end);
  if (!startEntry || !endEntry) return null;

  const range = document.createRange();
  range.setStart(startEntry.node, matchIndex - startEntry.start);
  range.setEnd(endEntry.node, matchEnd - endEntry.start);
  return range;
}
