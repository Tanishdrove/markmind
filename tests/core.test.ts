import { describe, expect, it, vi } from 'vitest';
import {
  applyAIPromptPreset,
  DEFAULT_PROVIDER_MODELS,
  formatCollectionForAI,
  formatSinglePageForAI,
  generateMermaidMindmap,
  generateOfflineQuiz,
  runBYOKSynthesis,
} from '../src/utils/aiExport.js';
import {
  buildCollectionMindmap,
  buildSinglePageMindmap,
  computeMindmapLayout,
  renderInteractiveMindmapHTML,
  renderMindmapSVG,
} from '../src/utils/mindmap.js';
import { validateLemonSqueezyKey } from '../src/utils/license.js';
import { normalizeUrl } from '../src/utils/storage.js';
import { Collection, Highlight, PageRecord } from '../src/types/index.js';

const samplePage: PageRecord = {
  url: 'https://example.com/article',
  title: 'Understanding Browser Extensions',
  collectionIds: ['col-1'],
  headings: ['Architecture', 'Monetization'],
  updatedAt: 1700000000000,
};

const sampleHighlights: Highlight[] = [
  {
    id: 'h-1',
    url: 'https://example.com/article',
    text: 'Manifest V3 uses service workers instead of persistent background pages.',
    note: 'Important for Chrome Web Store',
    color: 'yellow',
    heading: 'Architecture',
    prefix: '',
    suffix: '',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: 'h-2',
    url: 'https://example.com/article',
    text: 'Freemium with Stripe or Lemon Squeezy works best.',
    color: 'green',
    heading: 'Monetization',
    prefix: '',
    suffix: '',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
];

describe('normalizeUrl', () => {
  it('strips URL hash fragments while preserving query params', () => {
    expect(normalizeUrl('https://example.com/post?a=1#section-2')).toBe('https://example.com/post?a=1');
  });
});

describe('AI Export', () => {
  it('formats single page highlights into Markdown with headings and notes', () => {
    const md = formatSinglePageForAI(samplePage, sampleHighlights, 'markdown');
    expect(md).toContain('# Understanding Browser Extensions');
    expect(md).toContain('### Architecture');
    expect(md).toContain('Manifest V3 uses service workers');
    expect(md).toContain('*Note:* Important for Chrome Web Store');
  });

  it('formats single page highlights into XML context pack', () => {
    const xml = formatSinglePageForAI(samplePage, sampleHighlights, 'xml');
    expect(xml).toContain('<context_pack type="single_page">');
    expect(xml).toContain('section="Architecture"');
    expect(xml).toContain('<note>Important for Chrome Web Store</note>');
  });

  it('formats multi-page collection into Markdown', () => {
    const col: Collection = { id: 'col-1', name: 'Extension Research', createdAt: 1700000000000 };
    const md = formatCollectionForAI(col, [{ page: samplePage, highlights: sampleHighlights }], 'markdown');
    expect(md).toContain('# Research Collection: Extension Research');
    expect(md).toContain('Total Sources: 1');
    expect(md).toContain('[Understanding Browser Extensions](https://example.com/article)');
  });

  it('generates valid Mermaid mindmap syntax', () => {
    const mermaid = generateMermaidMindmap('My Topic (Test)', [
      { title: 'Architecture', items: ['Manifest V3', 'Side Panel'] },
    ]);
    expect(mermaid).toContain('mindmap');
    expect(mermaid).toContain('root((My Topic Test))');
    expect(mermaid).toContain('Manifest V3');
  });
});

describe('Mindmap Builder & SVG Renderer', () => {
  it('builds a single-page mindmap tree grouped by heading', () => {
    const tree = buildSinglePageMindmap(samplePage, sampleHighlights);
    expect(tree.children).toHaveLength(2);
    expect(tree.children[0].label).toBe('Architecture');
    expect(tree.children[0].children).toHaveLength(1);
  });

  it('builds a multi-page collection mindmap tree', () => {
    const col: Collection = { id: 'col-1', name: 'Research', createdAt: 1700000000000 };
    const tree = buildCollectionMindmap(col, [{ page: samplePage, highlights: sampleHighlights }]);
    expect(tree.label).toBe('Research');
    expect(tree.children).toHaveLength(1);
    expect(tree.children[0].children).toHaveLength(2);
  });

  it('computes non-overlapping layout and renders SVG', () => {
    const tree = buildSinglePageMindmap(samplePage, sampleHighlights);
    const layout = computeMindmapLayout(tree);
    expect(layout.nodes.length).toBe(5);
    const svg = renderMindmapSVG(tree);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Mapped with MarkMind');
    expect(svg).toContain('Architecture');
    expect(svg).toContain('data-node-url="https://example.com/article"');
  });

  it('groups mindmap by semantic color when groupBy=color', () => {
    const tree = buildSinglePageMindmap(samplePage, sampleHighlights, 'color');
    expect(tree.children).toHaveLength(2);
    expect(tree.children[0].label).toBe('Key Ideas');
    expect(tree.children[1].label).toBe('Actions & Useful');
  });

  it('applies AI prompt presets including Obsidian frontmatter + Mermaid', () => {
    const md = formatSinglePageForAI(samplePage, sampleHighlights, 'markdown');
    const compare = applyAIPromptPreset(md, 'compare', { title: samplePage.title });
    expect(compare).toContain('Contradictions');

    const obsidian = applyAIPromptPreset(md, 'obsidian', {
      title: samplePage.title,
      url: samplePage.url,
      mermaid: 'mindmap\n  root((Test))',
    });
    expect(obsidian).toContain('tags: [markmind, web-notes]');
    expect(obsidian).toContain('```mermaid');
  });
});

describe('BYOK AI Synthesis Providers', () => {
  it('routes Claude, DeepSeek, and NVIDIA NIM requests with expected endpoints and headers', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // Claude
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: 'Claude summary' }] }),
    });
    const claudeRes = await runBYOKSynthesis(
      { provider: 'claude', apiKey: 'sk-ant-test', model: DEFAULT_PROVIDER_MODELS.claude },
      '# Notes',
      'summary'
    );
    expect(claudeRes).toBe('Claude summary');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/messages');
    expect(fetchMock.mock.calls[0][1].headers['anthropic-dangerous-direct-browser-access']).toBe('true');

    // DeepSeek
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'DeepSeek summary' } }] }),
    });
    const dsRes = await runBYOKSynthesis(
      { provider: 'deepseek', apiKey: 'sk-ds-test', model: DEFAULT_PROVIDER_MODELS.deepseek },
      '# Notes',
      'summary'
    );
    expect(dsRes).toBe('DeepSeek summary');
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.deepseek.com/chat/completions');

    // NVIDIA NIM
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'NVIDIA summary' } }] }),
    });
    const nvRes = await runBYOKSynthesis(
      { provider: 'nvidia', apiKey: 'nvapi-test', model: DEFAULT_PROVIDER_MODELS.nvidia },
      '# Notes',
      'summary'
    );
    expect(nvRes).toBe('NVIDIA summary');
    expect(fetchMock.mock.calls[2][0]).toBe('https://integrate.api.nvidia.com/v1/chat/completions');

    vi.unstubAllGlobals();
  });

  it('supports collapsible mindmap branches and Pro watermark toggle', () => {
    const tree = buildSinglePageMindmap(samplePage, sampleHighlights);
    const collapsed = new Set(['branch-0']);
    const svgFree = renderMindmapSVG(tree, collapsed, true);
    expect(svgFree).toContain('+1 collapsed');
    expect(svgFree).toContain('Mapped with MarkMind');

    const svgPro = renderMindmapSVG(tree, collapsed, false);
    expect(svgPro).not.toContain('Mapped with MarkMind');
  });

  it('validates Lemon Squeezy license keys', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ valid: true, license_key: { status: 'active' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const lic = await validateLemonSqueezyKey('TEST-KEY-1234');
    expect(lic.status).toBe('pro');
    expect(lic.key).toBe('TEST-KEY-1234');
    vi.unstubAllGlobals();
  });

  it('generates offline quiz, tag-grouped mindmap, and interactive HTML export', () => {
    const tagged: Highlight[] = [
      { ...sampleHighlights[0], tag: 'claim' },
      { ...sampleHighlights[1], tag: 'evidence' },
    ];
    const quiz = generateOfflineQuiz(tagged);
    expect(quiz).toContain('Q1: Fill in the blank');

    const tree = buildSinglePageMindmap(samplePage, tagged, 'tag');
    expect(tree.children[0].label).toBe('Claims');
    expect(tree.children[1].label).toBe('Evidence');

    const html = renderInteractiveMindmapHTML(tree, false);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('MarkMind Interactive Map');
  });
});
