import { AIProvider, AISettings, Collection, Highlight, PageRecord } from '../types/index.js';

export const DEFAULT_PROVIDER_MODELS: Record<AIProvider, string> = {
  gemini: 'gemini-2.0-flash',
  openai: 'gpt-4o-mini',
  claude: 'claude-3-5-sonnet-latest',
  deepseek: 'deepseek-chat',
  nvidia: 'meta/llama-3.1-70b-instruct',
};

const OPENAI_COMPATIBLE_ENDPOINTS: Partial<Record<AIProvider, { url: string; label: string }>> = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', label: 'OpenAI' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', label: 'DeepSeek' },
  nvidia: { url: 'https://integrate.api.nvidia.com/v1/chat/completions', label: 'NVIDIA NIM' },
};

export type AIExportFormat = 'markdown' | 'xml';
export type AIPromptPreset = 'raw' | 'compare' | 'study' | 'actions' | 'obsidian';

export interface ExportPageInput {
  page: PageRecord;
  highlights: Highlight[];
}

export function applyAIPromptPreset(
  markdownBody: string,
  preset: AIPromptPreset,
  meta: { title: string; url?: string; mermaid?: string }
): string {
  switch (preset) {
    case 'compare':
      return `Analyze the highlighted sources below. Identify:\n1. Core agreements across sources\n2. Contradictions, tensions, or differing assumptions\n3. Missing context or open questions\n\n${markdownBody}`;
    case 'study':
      return `Turn the highlights and notes below into:\n1. A concise 5-bullet study guide\n2. 5 active-recall Q&A flashcards\n3. Key definitions to remember\n\n${markdownBody}`;
    case 'actions':
      return `Synthesize the highlights below into:\n1. Key takeaways\n2. Concrete action items / next steps\n3. Potential blind spots or edge cases\n\n${markdownBody}`;
    case 'obsidian': {
      const today = new Date().toISOString().slice(0, 10);
      const frontmatter = [
        '---',
        `title: "${meta.title.replace(/"/g, '\\"')}"`,
        meta.url ? `source: "${meta.url}"` : '',
        `date: ${today}`,
        'tags: [markmind, web-notes]',
        '---',
        '',
      ]
        .filter((l) => l !== '')
        .join('\n');
      const mermaidBlock = meta.mermaid
        ? `\n\n## Mindmap\n\n\`\`\`mermaid\n${meta.mermaid}\n\`\`\``
        : '';
      return `${frontmatter}\n${markdownBody}${mermaidBlock}`;
    }
    case 'raw':
    default:
      return markdownBody;
  }
}

export function formatSinglePageForAI(
  page: PageRecord,
  highlights: Highlight[],
  format: AIExportFormat = 'markdown'
): string {
  if (format === 'xml') {
    const items = highlights
      .map((h) => {
        const noteTag = h.note ? `\n      <note>${escapeXml(h.note)}</note>` : '';
        const headingAttr = h.heading ? ` section="${escapeXml(h.heading)}"` : '';
        return `    <highlight color="${h.color}"${headingAttr}>\n      <text>${escapeXml(h.text)}</text>${noteTag}\n    </highlight>`;
      })
      .join('\n');

    return `<context_pack type="single_page">\n  <source title="${escapeXml(page.title)}" url="${escapeXml(page.url)}">\n${items}\n  </source>\n</context_pack>`;
  }

  const lines: string[] = [
    `# ${page.title}`,
    `Source: ${page.url}`,
    '',
    '## Highlights & Notes',
  ];

  const grouped = groupByHeading(highlights);
  for (const [heading, items] of Object.entries(grouped)) {
    if (heading !== '__none__') {
      lines.push('', `### ${heading}`);
    }
    for (const h of items) {
      lines.push(`- **"${h.text}"**`);
      if (h.note) {
        lines.push(`  - *Note:* ${h.note}`);
      }
    }
  }

  return lines.join('\n');
}

export function formatCollectionForAI(
  collection: Collection,
  pages: ExportPageInput[],
  format: AIExportFormat = 'markdown'
): string {
  const nonEmpty = pages.filter((p) => p.highlights.length > 0);
  if (format === 'xml') {
    const sources = nonEmpty
      .map(({ page, highlights }) => {
        const items = highlights
          .map((h) => {
            const noteTag = h.note ? `\n        <note>${escapeXml(h.note)}</note>` : '';
            return `      <highlight color="${h.color}">\n        <text>${escapeXml(h.text)}</text>${noteTag}\n      </highlight>`;
          })
          .join('\n');
        return `  <source title="${escapeXml(page.title)}" url="${escapeXml(page.url)}">\n${items}\n  </source>`;
      })
      .join('\n');

    return `<context_pack type="collection" name="${escapeXml(collection.name)}">\n${sources}\n</context_pack>`;
  }

  const lines: string[] = [
    `# Research Collection: ${collection.name}`,
    collection.description ? `> ${collection.description}` : '',
    `Total Sources: ${nonEmpty.length}`,
    '',
  ].filter((l) => l !== '');

  for (const { page, highlights } of nonEmpty) {
    lines.push(`---`, `## [${page.title}](${page.url})`);
    for (const h of highlights) {
      lines.push(`- "${h.text}"`);
      if (h.note) {
        lines.push(`  - *Note:* ${h.note}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function generateMermaidMindmap(rootTitle: string, branches: { title: string; items: string[] }[]): string {
  const safeRoot = sanitizeMermaid(rootTitle, 42);
  const lines = ['mindmap', `  root((${safeRoot}))`];

  for (const branch of branches) {
    if (branch.items.length === 0) continue;
    lines.push(`    ${sanitizeMermaid(branch.title, 38)}`);
    for (const item of branch.items) {
      lines.push(`      ${sanitizeMermaid(item, 54)}`);
    }
  }
  return lines.join('\n');
}

export function generateOfflineQuiz(highlights: Highlight[]): string {
  if (highlights.length === 0) return 'No highlights available to quiz.';
  return highlights
    .slice(0, 8)
    .map((h, i) => {
      const words = h.text.split(/\s+/);
      const targetIdx = words.findIndex((w) => w.length > 5);
      const masked =
        targetIdx >= 0
          ? words.map((w, idx) => (idx === targetIdx ? '______' : w)).join(' ')
          : h.text;
      const answer = targetIdx >= 0 ? words[targetIdx].replace(/[.,;:!?()"]/g, '') : h.text;
      return `Q${i + 1}: Fill in the blank (${h.heading || 'General'}):\n"${masked}"\nAnswer: ${answer}${h.note ? ` (Note: ${h.note})` : ''}`;
    })
    .join('\n\n');
}

export async function runBYOKSynthesis(
  settings: AISettings,
  contextMarkdown: string,
  mode: 'summary' | 'mermaid' | 'quiz' | 'chat',
  question?: string
): Promise<string> {
  if (!settings.apiKey.trim()) {
    throw new Error('Please enter an API key in Settings to use AI Synthesis.');
  }

  let prompt: string;
  if (mode === 'mermaid') {
    prompt = `Convert the following highlighted notes into a clean Mermaid.js mindmap diagram. Return ONLY valid Mermaid mindmap syntax starting with "mindmap", no markdown fences.\n\n${contextMarkdown}`;
  } else if (mode === 'quiz') {
    prompt = `Create 5 active-recall Q&A flashcards from the highlighted notes below. Format each as:\nQ: ...\nA: ...\n\n${contextMarkdown}`;
  } else if (mode === 'chat') {
    prompt = `Answer the user's question strictly using ONLY the highlighted notes below. Cite the source title or URL for every claim. If the highlights do not contain the answer, say so clearly.\n\nQuestion: ${question || 'Summarize the key points.'}\n\n${contextMarkdown}`;
  } else {
    prompt = `Synthesize the following highlighted web notes into a concise, structured summary with key takeaways, action items, and open questions.\n\n${contextMarkdown}`;
  }

  const apiKey = settings.apiKey.trim();
  const model = settings.model.trim() || DEFAULT_PROVIDER_MODELS[settings.provider] || 'gemini-2.0-flash';

  if (settings.provider === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 140)}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || 'No response generated.';
  }

  if (settings.provider === 'claude') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Claude API error (${res.status}): ${errText.slice(0, 140)}`);
    }
    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    return json.content?.find((c) => c.type === 'text')?.text?.trim() || 'No response generated.';
  }

  const compat = OPENAI_COMPATIBLE_ENDPOINTS[settings.provider];
  if (!compat) {
    throw new Error(`Unsupported AI provider: ${settings.provider}`);
  }

  const res = await fetch(compat.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`${compat.label} API error (${res.status}): ${errText.slice(0, 140)}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content?.trim() || 'No response generated.';
}

function groupByHeading(highlights: Highlight[]): Record<string, Highlight[]> {
  const map: Record<string, Highlight[]> = {};
  for (const h of highlights) {
    const key = h.heading?.trim() || '__none__';
    if (!map[key]) map[key] = [];
    map[key].push(h);
  }
  return map;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeMermaid(text: string, maxLen: number): string {
  const cleaned = text.replace(/[()[\]{}"`]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}
