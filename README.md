# JXG AI Video

English | [简体中文](./README.zh-CN.md)

JXG AI Video is an independent Obsidian plugin for AI video generation: **text-to-video**, **image-to-video**, and **start/end frame to video**. It does not depend on any third-party plugin, author-hosted service, or credit system, and it contains no image generation, chat, knowledge base, or workflow editor features. You use your own API key for the video provider you choose. See [Network and privacy](#network-and-privacy) for details.

## Features

- **Video panel in the right sidebar**: generation mode switcher, vault image picker with preview, prompt input, model and parameter controls, task status, and result playback. The interface is modeled on mainstream AI video tools, with a custom model list (capability summaries), pill-style parameter options, card-based media inputs, and a progress-aware task status. It adapts to 300–700 px sidebars and to light and dark themes.
- **Start/end frame generation**: the first and last frames are read, validated, and sent separately to the provider using each provider's own upload/field rules.
- **Multiple providers and models**: parameters are shown dynamically based on model capabilities; unsupported models or parameters are rejected before submission.
- **Settings tab**: API keys, base URLs, connection test, default model and parameters, save folder, and logs/error records (API keys are automatically redacted).
- **Automatic save**: generated videos are saved to the configured folder inside your vault.

## Built-in models

| Provider | Model | Modes | Notes |
| --- | --- | --- | --- |
| Zhipu BigModel | `cogvideox-flash` | Text-to-video | **Official free model ($0 per call)**; 5/10 s, 720p/1080p, 16:9 or 9:16, prompt ≤ 512 characters |
| Zhipu BigModel | `cogvideox-flash` | Image-to-video | **Official free model**; first frame passed as Base64 (PNG/JPG ≤ 5 MB); first frame only, no end frame |
| MiniMax Open Platform | `MiniMax-Hailuo-02` | Text / image / start-end frame | 768P (6/10 s), 1080P (6 s); images passed as Data URLs |
| fal.ai | `kling/v4.5-preview/text-to-video` | Text-to-video | 3–45 s, 480p/1080p, 7 aspect ratios |
| fal.ai | `kling/v4.5-preview/image-to-video` | Image / start-end frame | 3–45 s, 480p/1080p; end frame requires a prompt |
| fal.ai | `fal-ai/kling-video/v3/pro/image-to-video` | Image / start-end frame | 3–15 s, optional native audio |

Model definitions and parameter constraints are maintained in `src/core/models.ts`; API field details are documented in `docs/VIDEO_PLUGIN_ARCHITECTURE.md`.

## Network and privacy

- **Bring your own API key**: the plugin ships without keys, credits, or proxy services. Register with your chosen provider and configure an API key. Some providers/models are paid (for example MiniMax and fal.ai); Zhipu BigModel's `cogvideox-flash` is an official free model. Actual pricing, quotas, and availability are determined by the provider. The plugin itself charges no fees.
- **Network access**: HTTPS requests are sent only to the selected provider when you generate a video or click "Test connection":
  - Zhipu BigModel (`https://open.bigmodel.cn/api/paas/v4`): submit text/image tasks, query task status, fetch results. Submitted data includes the prompt, parameters, and selected images.
  - MiniMax (`https://api.minimax.io`, `https://api.minimax.cn`): submit text/image/start-end frame tasks, query task status, fetch results. Submitted data includes the prompt, parameters, and selected images.
  - fal.ai (`https://queue.fal.run`, `https://rest.fal.ai`, and result download URLs returned by the provider): upload selected images, submit text/image/start-end frame tasks, query task status, download generated videos.
- **Installers (optional, desktop only)**: the one-click installers download release assets from the CNB mirror (`https://cnb.cool/dazhizn.ocg/jxg-ai-video`) before copying them into the vault; the plugin itself makes no requests to CNB.
- **No telemetry**: the plugin has no analytics, tracking, advertising, auto-updates, or remote code loading, and does not send data to any third party other than the selected provider.
- **Local storage**: settings, API keys, default parameters, redacted logs, and result history are stored in the plugin's local data file (`.obsidian/plugins/jxg-ai-video/data.json`). API keys are stored in plaintext on your device; do not share this file. Generated videos are saved in the configured vault folder. Uninstalling the plugin does not delete generated videos.

## Development

```bash
npm install
npm run typecheck
npm test          # vitest unit tests: request building / validation / orchestration / redaction
npm run build     # produces main.js
```

## Installation

### Community marketplace (requires GitHub access)

Open **Settings → Community plugins → Browse**, search for **JXG AI Video**, and install.

### One-click installers (CNB mirror, no GitHub access required)

The installers download and verify release assets from the CNB mirror, locate your vault automatically, and enable the plugin:

- **Windows**: download [install-windows.bat](https://cnb.cool/dazhizn.ocg/jxg-ai-video/-/releases/download/2.0.7/install-windows.bat), quit Obsidian, and double-click it (if Windows SmartScreen appears, choose **More info → Run anyway**).
- **macOS**: download [jxg-installer-macos.zip](https://cnb.cool/dazhizn.ocg/jxg-ai-video/-/releases/download/2.0.7/jxg-installer-macos.zip), unzip it, and double-click `install-macos.command` (right-click → Open if macOS warns about the developer).

> The plugin itself needs no GitHub access at runtime; it only talks to the video provider you configure. Obsidian's built-in marketplace install and auto-update use GitHub; without GitHub access, re-run the latest installer to update (plugin settings are preserved). Installers are desktop-only; on iOS use the community marketplace (GitHub access required).

### Manual installation

1. Download the [offline package](https://cnb.cool/dazhizn.ocg/jxg-ai-video/-/releases/download/2.0.7/jxg-ai-video.zip) or the individual files from the [2.0.7 Release](https://github.com/dazhizn/jxg-ai-video/releases/tag/2.0.7).
2. Copy `main.js`, `manifest.json`, and `styles.css` into your vault:

```
<Vault>/.obsidian/plugins/jxg-ai-video/
```

3. Restart Obsidian and enable **JXG AI Video** under Settings → Community plugins. See `docs/LOCAL_INSTALLATION_GUIDE.md` for more details.

## Usage

1. Open Settings → JXG AI Video, enter an API key for Zhipu BigModel (free), MiniMax, or fal.ai, and click "Test connection".
2. Click the video icon in the left ribbon, or run the "Open video generation panel" command from the command palette.
3. Choose a generation mode and model, enter a prompt or select images, and click "Generate video".
4. The video is saved to the configured folder (default `JXG-AI-Video`) and can be played directly in the panel.

## Documentation

- `docs/VIDEO_PLUGIN_AUDIT.md` — independent development assessment and scope boundaries
- `docs/VIDEO_PLUGIN_ARCHITECTURE.md` — architecture and API integration details
- `docs/VIDEO_PLUGIN_TEST_REPORT.md` — test report
- `docs/LOCAL_INSTALLATION_GUIDE.md` — local installation and acceptance guide

## License

MIT. Independently developed and maintained by JxgAI; copyright belongs to JxgAI. See `LICENSE` and `NOTICE`.

Author: [GitHub](https://github.com/dazhizn) · [CNB](https://cnb.cool/u/vens)
