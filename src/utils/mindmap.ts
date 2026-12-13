import { Collection, Highlight, HighlightColor, MindmapNode, PageRecord, SemanticTag } from '../types/index.js';
import { ExportPageInput } from './aiExport.js';

export type MindmapGroupBy = 'structure' | 'color' | 'tag';

const COLOR_LABELS: Record<HighlightColor, string> = {
  yellow: 'Key Ideas',
  green: 'Actions & Useful',
  blue: 'References',
  pink: 'Questions',
};

const TAG_LABELS: Record<SemanticTag | 'untagged', string> = {
  claim: 'Claims',
  evidence: 'Evidence',
  counter: 'Counterarguments',
  example: 'Examples & Code',
  untagged: 'General',
};

export interface PositionedNode {
  node: MindmapNode;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId?: string;
}

function groupHighlightsByColor(highlights: Highlight[]): MindmapNode[] {
  const byColor = new Map<HighlightColor, Highlight[]>();
  for (const h of highlights) {
    const list = byColor.get(h.color) ?? [];
    list.push(h);
    byColor.set(h.color, list);
  }
  return Array.from(byColor.entries()).map(([color, items]) => ({
    id: `color-${color}`,
    label: COLOR_LABELS[color],
    color,
    children: items.map((h) => ({
      id: h.id,
      label: truncate(h.text, 44),
      sublabel: h.note ? truncate(h.note, 36) : undefined,
      url: h.url,
      color: h.color,
      children: [],
    })),
  }));
}

function groupHighlightsByTag(highlights: Highlight[]): MindmapNode[] {
  const byTag = new Map<SemanticTag | 'untagged', Highlight[]>();
  for (const h of highlights) {
    const key = h.tag ?? 'untagged';
    const list = byTag.get(key) ?? [];
    list.push(h);
    byTag.set(key, list);
  }
  return Array.from(byTag.entries()).map(([tag, items]) => ({
    id: `tag-${tag}`,
    label: TAG_LABELS[tag],
    color: tag === 'claim' ? 'yellow' : tag === 'evidence' ? 'green' : tag === 'counter' ? 'pink' : 'blue',
    children: items.map((h) => ({
      id: h.id,
      label: truncate(h.text, 44),
      sublabel: h.note ? truncate(h.note, 36) : undefined,
      url: h.url,
      color: h.color,
      children: [],
    })),
  }));
}

export function buildSinglePageMindmap(
  page: PageRecord,
  highlights: Highlight[],
  groupBy: MindmapGroupBy = 'structure'
): MindmapNode {
  let children: MindmapNode[];

  if (groupBy === 'color') {
    children = groupHighlightsByColor(highlights);
  } else if (groupBy === 'tag') {
    children = groupHighlightsByTag(highlights);
  } else {
    const groups = new Map<string, Highlight[]>();
    for (const h of highlights) {
      const key = h.heading?.trim() || 'General Highlights';
      const list = groups.get(key) ?? [];
      list.push(h);
      groups.set(key, list);
    }

    children = Array.from(groups.entries()).map(([heading, items], idx) => ({
      id: `branch-${idx}`,
      label: truncate(heading, 34),
      color: 'heading',
      children: items.map((h) => ({
        id: h.id,
        label: truncate(h.text, 44),
        sublabel: h.note ? truncate(h.note, 36) : undefined,
        url: h.url,
        color: h.color,
        children: [],
      })),
    }));
  }

  return {
    id: 'root',
    label: truncate(page.title || 'Current Page', 32),
    sublabel: `${highlights.length} highlight${highlights.length === 1 ? '' : 's'}`,
    url: page.url,
    color: 'root',
    children,
  };
}

export function buildCollectionMindmap(
  collection: Collection,
  pages: ExportPageInput[],
  groupBy: MindmapGroupBy = 'structure'
): MindmapNode {
  const nonEmpty = pages.filter((p) => p.highlights.length > 0);
  const children: MindmapNode[] =
    groupBy === 'color'
      ? groupHighlightsByColor(nonEmpty.flatMap((p) => p.highlights))
      : groupBy === 'tag'
        ? groupHighlightsByTag(nonEmpty.flatMap((p) => p.highlights))
        : nonEmpty.map(({ page, highlights }, idx) => ({
          id: `page-${idx}`,
          label: truncate(page.title || page.url, 32),
          sublabel: `${highlights.length} highlight${highlights.length === 1 ? '' : 's'}`,
          url: page.url,
          color: 'page',
          children: highlights.map((h) => ({
            id: h.id,
            label: truncate(h.text, 44),
            sublabel: h.note ? truncate(h.note, 36) : undefined,
            url: h.url,
            color: h.color,
            children: [],
          })),
        }));

  return {
    id: 'root',
    label: truncate(collection.name, 32),
    sublabel: `${nonEmpty.length} page${nonEmpty.length === 1 ? '' : 's'}`,
    color: 'root',
    children,
  };
}

export function computeMindmapLayout(root: MindmapNode): {
  nodes: PositionedNode[];
  width: number;
  height: number;
} {
  const X_GAP = 225;
  const Y_GAP = 64;
  const NODE_W = 185;
  const NODE_H = 44;

  const nodes: PositionedNode[] = [];
  let leafCursor = 0;

  function traverse(node: MindmapNode, depth: number, parentId?: string): number {
    const x = 32 + depth * X_GAP;
    if (node.children.length === 0) {
      const y = 36 + leafCursor * Y_GAP;
      leafCursor += 1;
      nodes.push({ node, x, y, width: NODE_W, height: NODE_H, parentId });
      return y;
    }

    const childYs = node.children.map((child) => traverse(child, depth + 1, node.id));
    const minY = Math.min(...childYs);
    const maxY = Math.max(...childYs);
    const y = (minY + maxY) / 2;
    nodes.push({ node, x, y, width: NODE_W, height: NODE_H, parentId });
    return y;
  }

  traverse(root, 0);

  const maxX = Math.max(420, ...nodes.map((n) => n.x + n.width + 40));
  const maxY = Math.max(260, ...nodes.map((n) => n.y + n.height + 40));

  return { nodes, width: maxX, height: maxY };
}

const NODE_STYLE: Record<HighlightColor | 'root' | 'page' | 'heading', { fill: string; stroke: string; text: string }> = {
  root: { fill: '#4f46e5', stroke: '#818cf8', text: '#ffffff' },
  page: { fill: '#0f172a', stroke: '#38bdf8', text: '#e0f2fe' },
  heading: { fill: '#27272a', stroke: '#a1a1aa', text: '#f4f4f5' },
  yellow: { fill: '#422006', stroke: '#eab308', text: '#fef08a' },
  green: { fill: '#052e16', stroke: '#22c55e', text: '#bbf7d0' },
  blue: { fill: '#172554', stroke: '#3b82f6', text: '#bfdbfe' },
  pink: { fill: '#500724', stroke: '#ec4899', text: '#fbcfe8' },
};

function pruneCollapsed(node: MindmapNode, collapsedIds: Set<string>): MindmapNode {
  if (collapsedIds.has(node.id) && node.children.length > 0) {
    return {
      ...node,
      sublabel: `+${node.children.length} collapsed`,
      children: [],
    };
  }
  return {
    ...node,
    children: node.children.map((c) => pruneCollapsed(c, collapsedIds)),
  };
}

export function renderMindmapSVG(
  root: MindmapNode,
  collapsedIds: Set<string> = new Set(),
  showWatermark = true
): string {
  const effectiveRoot = collapsedIds.size > 0 ? pruneCollapsed(root, collapsedIds) : root;
  const { nodes, width, height } = computeMindmapLayout(effectiveRoot);
  const byId = new Map(nodes.map((n) => [n.node.id, n]));

  const edgesSvg = nodes
    .filter((n) => n.parentId && byId.has(n.parentId))
    .map((n) => {
      const parent = byId.get(n.parentId!)!;
      const x1 = parent.x + parent.width;
      const y1 = parent.y + parent.height / 2;
      const x2 = n.x;
      const y2 = n.y + n.height / 2;
      const cx = (x1 + x2) / 2;
      return `<path d="M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}" fill="none" stroke="#52525b" stroke-width="1.8" />`;
    })
    .join('\n');

  const nodesSvg = nodes
    .map((item) => {
      const style = NODE_STYLE[item.node.color || 'heading'];
      const label = escapeSvg(item.node.label);
      const sub = item.node.sublabel ? escapeSvg(item.node.sublabel) : '';
      const textY = sub ? item.y + 18 : item.y + 26;
      const subEl = sub
        ? `<text x="${item.x + 10}" y="${item.y + 33}" font-size="10" fill="#a1a1aa" font-family="system-ui, sans-serif">${sub}</text>`
        : '';

      const urlAttr = item.node.url ? ` data-node-url="${escapeSvg(item.node.url)}"` : '';
      return `
        <g class="mm-node" data-node-id="${escapeSvg(item.node.id)}"${urlAttr} style="cursor:pointer;">
          <rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}" rx="8" ry="8"
            fill="${style.fill}" stroke="${style.stroke}" stroke-width="1.6" />
          <text x="${item.x + 10}" y="${textY}" font-size="11.5" font-weight="600" fill="${style.text}" font-family="system-ui, sans-serif">${label}</text>
          ${subEl}
        </g>
      `;
    })
    .join('\n');

  const watermark = showWatermark
    ? `<text x="${width - 14}" y="${height - 10}" text-anchor="end" font-size="10" fill="#52525b" font-family="system-ui, sans-serif">Mapped with MarkMind</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background:#09090b;">
    ${edgesSvg}
    ${nodesSvg}
    ${watermark}
  </svg>`;
}

export function renderInteractiveMindmapHTML(root: MindmapNode, showWatermark = true): string {
  const svg = renderMindmapSVG(root, new Set(), showWatermark);
  const title = escapeSvg(root.label);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — MarkMind Interactive Map</title>
  <style>
    body { margin: 0; background: #09090b; color: #fafafa; font-family: system-ui, sans-serif; overflow: hidden; height: 100vh; display: flex; flex-direction: column; }
    header { padding: 10px 16px; background: #18181b; border-bottom: 1px solid #27272a; display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
    .hint { color: #a1a1aa; font-size: 12px; }
    #stage { flex: 1; overflow: hidden; cursor: grab; position: relative; }
    #stage:active { cursor: grabbing; }
    #wrap { transform-origin: 0 0; display: inline-block; }
  </style>
</head>
<body>
  <header>
    <strong>${title}</strong>
    <span class="hint">Drag to pan • Scroll to zoom • Click any node to open source</span>
  </header>
  <div id="stage"><div id="wrap">${svg}</div></div>
  <script>
    const stage = document.getElementById('stage');
    const wrap = document.getElementById('wrap');
    let zoom = 0.9, x = 24, y = 24, drag = false, sx = 0, sy = 0;
    const apply = () => { wrap.style.transform = \`translate(\${x}px, \${y}px) scale(\${zoom})\`; };
    apply();
    stage.addEventListener('mousedown', (e) => { if (e.target.closest('.mm-node')) return; drag = true; sx = e.clientX - x; sy = e.clientY - y; });
    window.addEventListener('mousemove', (e) => { if (!drag) return; x = e.clientX - sx; y = e.clientY - sy; apply(); });
    window.addEventListener('mouseup', () => { drag = false; });
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.min(2.5, Math.max(0.25, zoom + (e.deltaY < 0 ? 0.1 : -0.1))); apply(); }, { passive: false });
    document.querySelectorAll('.mm-node[data-node-url]').forEach((el) => {
      el.addEventListener('click', () => { const u = el.getAttribute('data-node-url'); if (u) window.open(u, '_blank'); });
    });
  </script>
</body>
</html>`;
}

function truncate(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function escapeSvg(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
