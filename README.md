# MarkMind — Web Highlighter, AI Context & Mindmap Extension

A local-first, cross-browser **Manifest V3** extension for **Chrome** and **Firefox** that turns any webpage or YouTube video into structured highlights, AI-ready context packs, interactive mindmaps, and flashcards.

## Features
- **Floating Highlighter & Shortcuts:** 4 semantic highlight colors, sticky notes, `</>` Code Block / Table Markdown capture, right-click context menu, and `Alt+H` / `Alt+N` / `Alt+C` shortcuts.
- **Persistent & SPA-Ready Anchoring:** Highlights automatically restore on reload and dynamic SPAs.
- **YouTube Power Tools:** Save `[MM:SS]` timestamp notes, **Snap Frame** video thumbnails, **Jump** directly to exact video seconds, and 1-click **Transcript → AI**.
- **Single-Page & Multi-Page Collections + Global Vault:** Group multiple articles & videos into collections, or search across every highlight you've ever saved.
- **AI Context Packs & 1-Click Launcher:** Export with presets (*Clean Markdown*, *Compare & Contradictions*, *Study Guide*, *Takeaways & Blind Spots*, *Obsidian `.md`*, *XML*) or **Send to ChatGPT / Claude / Gemini / Perplexity**.
- **Interactive Mindmaps:** Pan/zoom, **Fit**, collapsible branches, **Full-Tab (`↗`)** view, grouping by **Page/Heading**, **Color**, or **Semantic Tag** (`Claim`/`Evidence`/`Counter`/`Example`), and export as **SVG**, **PNG**, **Interactive HTML**, or **Mermaid.js**.
- **BYOK AI Synthesis, Grounded Chat & Flashcards:** Supports **Google Gemini**, **OpenAI**, **Anthropic Claude**, **DeepSeek**, and **NVIDIA NIM**, plus interactive **Quiz Me** flashcards (works offline too).
- **Data Control & Monetization:** Dark/Light theme, storage usage meter, JSON Backup/Restore, Clear Data, and Lemon Squeezy Pro license validation.

## Build & Test

```bash
npm install
npm run typecheck
npm test
npm run build
```

Outputs:
- `dist/chrome/` & `dist/markmind-chrome.zip`
- `dist/firefox/` & `dist/markmind-firefox.zip`

## Load in Browser

### Chrome / Edge / Brave
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select `markmind-extension/dist/chrome`

### Firefox
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on...**
3. Select `markmind-extension/dist/firefox/manifest.json`
