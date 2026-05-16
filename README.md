# AI Catalog Creator

Desktop app for creatives: point it at a folder of images or 3D assets, and it auto-generates an upload-ready product catalog using a vision LLM. Names, descriptions, categories, tags, prices, and Shopify-ready CSV exports.

## What it does

1. You pick a folder of assets (`.jpg`, `.png`, `.glb`, `.fbx`, `.obj`, etc).
2. The app scans + watches the folder. Adding/removing files in Explorer updates the catalog automatically.
3. For 3D assets, it spawns headless Blender to render a 4-angle turntable.
4. Each asset is sent to your chosen vision LLM (Ollama, OpenAI, Anthropic, OpenRouter, NVIDIA NIM).
5. The LLM returns structured JSON: title, handle, short + long description, category, subcategory, tags, attributes, suggested price.
6. You review/edit in the grid, then export to CSV, Excel, or Shopify product CSV.

## Requirements

- **Node 20+** (tested on 22)
- **Windows 10/11** (other platforms not tested; should work on macOS/Linux with minor path tweaks)
- **Blender 3.6+** — required for 3D asset enrichment only. Install from [blender.org](https://www.blender.org/download/). The app auto-detects it; if it can't find it, set `BLENDER_PATH=C:\path\to\blender.exe`.
- **Ollama** (optional) — for local/private inference. Install from [ollama.com](https://ollama.com/), then:
  ```
  ollama pull qwen2.5vl:7b
  ```

## Run it

```
npm install
npm run build
npm start
```

For development with hot-reload:

```
npm run dev
```

## Provider setup

Open the app, click **AI Providers & API Keys** in the sidebar. Each provider needs:

| Provider     | Setup                                                                |
| ------------ | -------------------------------------------------------------------- |
| Ollama       | Just install + `ollama pull qwen2.5vl:7b`. No key. Free, local.      |
| OpenAI       | Key from [platform.openai.com](https://platform.openai.com).         |
| Anthropic    | Key from [console.anthropic.com](https://console.anthropic.com).     |
| OpenRouter   | Key from [openrouter.ai](https://openrouter.ai). One key, many models. |
| NVIDIA NIM   | Key from [build.nvidia.com](https://build.nvidia.com). Free tier available. |

Keys are encrypted at rest using the Windows DPAPI (via Electron `safeStorage`).

## First run

1. Click **+ New Catalog**, pick your assets folder.
2. The scanner runs and the file watcher starts.
3. Pick a provider + model in the toolbar.
4. Click **Auto-Catalog N assets**.
5. Watch the grid fill in. Click any card to review/edit.
6. Click **Export** when ready.

## Architecture

```
src/
  main/               Electron main process (Node)
    main.ts           App entry, window, IPC wiring
    db.ts             SQLite catalog (better-sqlite3)
    scanner.ts        Folder scan + chokidar watcher
    enrichment.ts     Asset → vision LLM → CatalogEntry pipeline
    keystore.ts       Encrypted API key storage (safeStorage)
    thumbnails.ts     Image resizing (sharp)
    prompts.ts        System + user prompts for the LLM
    providers/        Vision LLM adapters
      registry.ts     Factory + provider metadata
      ollama.ts       Local Ollama via /api/chat
      anthropic.ts    Claude Messages API
      openaiCompatible.ts  OpenAI / OpenRouter / NVIDIA NIM
    workers/
      blenderRender.ts     Headless Blender subprocess driver
    exporters/
      csv.ts          Generic CSV
      shopify.ts      Shopify product CSV
      xlsx.ts         Excel (exceljs)
  preload/
    preload.ts        Typed contextBridge API
  renderer/           React UI (Vite)
    App.tsx           Root, state, IPC wiring
    components/       UI components
  shared/
    types.ts          Asset, CatalogEntry, Project, etc.
    ipc.ts            IPC channel names + IpcApi contract
resources/
  blender/
    render_turntable.py  Python script run inside headless Blender
```

## Data locations

- **App database + thumbnails**: `%APPDATA%\ai-catalog-creator\`
  - `catalog.db` — SQLite, all projects/assets/catalog rows
  - `keys.enc.json` — encrypted API keys
  - `thumbnails/<projectId>/` — generated thumbnails and 3D renders

## Known limitations (v1)

- Images and 3D models only. Audio and video are deferred to v2.
- No bulk re-enrich button (you can click individual assets to re-enrich).
- Single-folder catalogs (no nested project structures).
- Shopify export creates products in `draft` status — you'll review and publish in Shopify.

## Roadmap

- [ ] Audio: route through Qwen2-Audio or Whisper+LLM
- [ ] Video: keyframe extraction
- [ ] Etsy/Amazon/WooCommerce export templates
- [ ] Cost/usage tracking dashboard
- [ ] Bulk edit (apply tag/category to selection)
- [ ] Custom prompt templates per project

## Launch Site

- Coming-soon page: `site/index.html`
- Signup and analytics notes: `site/README.md`
- Product strategy notes: `docs/product-strategy.md`
