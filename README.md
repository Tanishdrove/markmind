# MarkMind — Web Highlighter, AI Context & Mindmap Extension

A cross-browser **Manifest V3** extension for **Chrome** and **Firefox** that lets you highlight any webpage, attach notes, group multiple pages into research collections, copy clean AI-ready context packs, and generate interactive mindmaps.

## Features
- **Floating Highlighter Toolbar:** 4 semantic highlight colors, sticky notes, and 1-click *Copy AI* snippet on any webpage.
- **Persistent Anchoring:** Highlights automatically restore when you revisit a URL.
- **Single-Page & Multi-Page Collections:** Organize highlights on the current page or group multiple articles into a shared collection.
- **AI Context Pack Export:** 1-click copy as structured **Markdown** or **XML** (`<context_pack>`) for ChatGPT, Claude, or Gemini.
- **Interactive Mindmap:** Pan/zoom SVG mindmap built locally with zero API cost, plus **Export SVG**, **Export PNG**, and **Copy Mermaid.js**.
- **Optional BYOK AI Synthesis:** Plug in your own Google Gemini or OpenAI API key (stored locally) to summarize or generate AI Mermaid diagrams.

## Build & Test

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Load in Browser

### Chrome / Edge / Brave
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select `markmind-extension/dist/chrome`

### Firefox
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on...**
3. Select `markmind-extension/dist/firefox/manifest.json`
