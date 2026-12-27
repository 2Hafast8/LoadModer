<div align="center">

<img src="docs/assets/banner.png" alt="LoadModer Banner" width="100%" />

<br/>
<br/>

<a href="https://loadmoder.crft.my.id">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-light.png">
    <img src="docs/assets/logo.png" alt="LoadModer Logo" width="240" />
  </picture>
</a>

# LoadModer (`dev` — Developer & Systems Architecture)

**Technical Reference for Contributors, Maintainers & Subsystem Engineers**  
*Branch `dev` • For end-user installation & downloads, switch to branch [`main`](https://github.com/2Hafast8/LoadModer/tree/main)*

[![CI](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml)
[![Vitest](https://img.shields.io/badge/tests-440%20passed%20(58%20files)-34d399.svg?logo=vitest)](tests/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg?logo=node.js)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg?logo=typescript)](tsconfig.json)
[![License](https://img.shields.io/badge/license-GPLv3%2B-34d399.svg)](LICENSE)

</div>

---

## 1. Branch Strategy & Multi-Worktree Layout

LoadModer uses 4 isolated branches with distinct responsibilities:

| Branch | Role | CI/CD Trigger | Notes |
| :--- | :--- | :--- | :--- |
| **`dev`** *(active)* | Feature integration, bug fixes, tests, and developer docs | `ci.yml` (Node 20.x & 22.x, Ubuntu & Windows) | `README.md` documents internal architecture (English) |
| **`main`** | Stable releases for end users | `ci.yml` + `release.yml` (tag `v*`) | `README.md` contains end-user guides & download links (English) |
| **`mc-mod`** | **LoadModer Companion Mod** Java sources (10 Stonecutter targets) | `build-mod.yml` (push `mc-mod` & tag `mod-v*`) | Maintained via a separate `git worktree`; 10 JARs synced to `assets/companion-mods/` |
| **`gh-pages`** | Orphan branch for the official website (`loadmoder.crft.my.id`) | GitHub Pages deploy | Fully isolated from application source code (English) |

> **Sync note (`dev` ↔ `main`):** `README.md` on `dev` (developer reference) and `main` (end-user guide) intentionally differ. When merging code from `dev` into `main`, preserve each branch's own `README.md`. All branch `README.md` files and the `gh-pages` website are maintained in English.

---

## 2. Architecture Map & Module Boundaries

All TypeScript code follows the rules defined in [`AGENTS.md`](AGENTS.md):
1. **Domain Decoupling:** Modules inside `src/core/` MUST NOT import terminal UI libraries (`@clack/prompts`, `@inquirer/prompts`, `figlet`, `boxen`), Electron, or React. Domain logic stays pure and testable without UI mocks.
2. **Atomic Disk Writes:** All local state writes (`~/.loadmoder/config.json`, `loadmoder.lock.json`, `overlay-bridge.json`, snapshots) use `write-file-atomic`.
3. **Integrity Before Writes:** Remote downloads stream to `.part` files and pass SHA-512 verification before moving into place.
4. **No External Databases:** State is stored locally as JSON files with zero background daemons or database drivers.

```text
LoadModer/
├── src/
│   ├── api/                 # Modrinth API v2 client, rate-limit backoff (300 req/m), TTL cache
│   ├── commands/            # Commander.js CLI handlers (presentation layer)
│   ├── core/                # Pure domain engines (100% decoupled from UI)
│   │   ├── dependency/      # DAG resolver, graph reconciliation, lockfile, orphan pruner
│   │   ├── instance/        # Drive/launcher scanner, modScanner (subfolders), modToggle, localInstaller
│   │   ├── minecraft/       # Dynamic version fetcher, semver comparator, cache
│   │   ├── modpack/         # Streaming .mrpack unpacker (Zod + unzipper), exporter (archiver)
│   │   ├── profile/         # Version snapshots, modpack vault (.loadmoder/profiles), golden baseline
│   │   ├── troubleshoot/    # Crash log regex analyzer, binary search bisect engine O(log N)
│   │   ├── updater/         # GitHub Release checker, 5-layer integrity downloader & cache verifier
│   │   └── watcher/         # Native node:fs watch + 300ms debounce
│   ├── desktop/
│   │   ├── main/            # Electron Main, IPC handlers, desktopSettings (EN/ID mainTr), updaterService, companionModService, System Tray
│   │   ├── overlay/         # NativeOverlayWindow, OffscreenOverlayWindow, RFC 6455 bridgeServer, RGBA protocol, jbrRuntimeManager, relaunchManager, flashbackService, service
│   │   ├── preload/         # contextBridge type-safe IPC gateway
│   │   └── renderer/        # React 19 + Vite + Tailwind CSS v3
│   │       ├── components/  # TopBar, TrayMenuApp, TourOverlay, CustomSelect (portal), Modals, DownloadCenter
│   │       ├── i18n/        # LanguageContext & EN/ID dictionary (translations.ts)
│   │       ├── overlay/     # OverlayApp, OverlayWindowFrame, OverlayOnboardingModal, layoutEngine, compatResolver
│   │       └── views/       # ModsView, ExploreView, InstancesView, BisectView, HelpView, SettingsView
│   ├── types/               # Zod schemas & TypeScript contracts (single source of truth)
│   ├── ui/                  # Terminal TUI (Nordic Clean theme, WCAG 2.2 AA contrast)
│   ├── utils/               # Streaming SHA-1/SHA-512 crypto, formatters, process guard
│   └── constants.ts         # APP_NAME, APP_VERSION (2.14.1), API constants
├── assets/companion-mods/   # 10 pre-built Companion Mod v2.0.1 JARs (bundled via electron-builder extraResources)
├── docs/                    # Technical documentation 01–09, C4 Architecture, Agent Skills catalog
├── scripts/                 # extract-release-notes.js (extracts CHANGELOG.md notes for GitHub Releases)
└── tests/                   # 58 Vitest test files (440 unit & integration tests)
```

---

## 3. Core Subsystems

### A. Hybrid In-Game Overlay (Native + OSR) & WebSocket Protocol (`src/desktop/overlay/`)
Works across **Windowed**, **Borderless Fullscreen**, and **Exclusive Fullscreen** without DLL injection:
- **Native Overlay Host (`cleanCaptureWindow.ts`):** Transparent always-on-top Electron window used in Windowed and Borderless Fullscreen (`0%` OSR pixel copy), with `setContentProtection(true)` during Clean Capture and `setAlwaysOnTop(true, "screen-saver")` + `moveTop()` re-assertion to stay above Windows DWM borderless swapchains.
- **Off-Screen Rendering (`offscreenWindow.ts`):** Created strictly on-demand for Exclusive Fullscreen (`BGRA → RGBA` + dirty rectangles), stops painting (`stopPainting()`) when hidden, and forwards mouse/keyboard input with CDP focus emulation (`Emulation.setFocusEmulationEnabled`).
- **RFC 6455 WebSocket Bridge (`bridgeServer.ts`, `protocol.ts`):** Zero-dependency loopback server (`127.0.0.1`, dynamic port) storing session metadata and a 32+ byte token atomically in `~/.loadmoder/overlay-bridge.json`. Supports binary RGBA frames and JSON control channels (`auth`, `overlay:visibility`, `overlay:resize`, `overlay:input`, `overlay:telemetry`, `overlay:config`, `hud:config`, `compat:capabilities`, `assets:reload`, `hotswap:*`, `flashback:*`, `minecraft:relaunch`).
- **Workspace & Layout Engine (`layoutEngine.ts`, `OverlayApp.tsx`, `OverlayWindowFrame.tsx`):** Persistent normalized window geometry (`loadmoder_overlay_windows_v2`), 5 Snap Layout presets (`single`, `split-even`, `split-focus`, `three-pane`, `quad-grid`), `Custom Full` (>4 panels), 8-way `Freeform` resize, and portal-mounted menus (`createPortal(..., document.body)`).

### B. True Hot-Swap (3B / JBR DCEVM) & Auto-Relaunch Queue (3A)
- **Context Guard (`GameContextGuard` + `bridgeServer.ts`):** Shaders and Resource Packs reload live in any context; mod JAR actions execute immediately on the Homescreen (`client.world == null`) or queue safely into `stagedQueue` when In-World.
- **JBR Runtime Manager (`jbrRuntimeManager.ts`):** Optional JetBrains Runtime 21/25 (DCEVM) management (`-XX:+AllowEnhancedClassRedefinition`) for zero-relaunch class retransformation.
- **Auto-Relaunch & Locked File Queue (`relaunchManager.ts`, `ipcHandlers.ts`):** Tracks Windows-locked file operations (`pendingLockedOps`), shuts Minecraft down cleanly, applies pending disk changes, and relaunches with validated JVM arguments.

### C. Companion Mod Multi-Loader (`mc-mod` — Stonecutter `0.10.1`)
- **10-Target Build Matrix (`v2.0.1`):**
  - **Fabric:** `1.20.1`, `1.21.1`, `1.21.4`, `26.3`, `26.4` (covers `26.4` & `26.4.1`)
  - **Forge:** `1.20.1`
  - **NeoForge:** `1.21.1`, `1.21.4`, `26.3`, `26.4` (covers `26.4` & `26.4.1`)
- **Toolchain:** Gradle `9.x` + JDK 25 targeting per-version bytecode (`Java 17` for `1.20.1`, `Java 21` for `1.21.x`, `Java 25` for `26.3 / 26.4 / 26.4.1`).
- **Key Java Components:** `OverlayBridgeClient`, `OverlayRenderer` (PBO-safe sub-rect upload on `< 26.1`), `GameRendererMixin` (explicit 2D ortho + `ModelViewStack` `z=-11000` on `< 26.1`), `SodiumConfigCompat` (Fabric & NeoForge), `GraphicsCompatDetector`, `RuntimeModBridge`, `MelodyCompatBridge`, `SimpleVoiceChatBridge`, `FlashbackBridge`, `KeybindBridge`, `CompanionI18n` (English default / Indonesian on `id_id`), and `LoadModerConfigScreen` (5 tabs).

### D. Core Package Manager, Subfolder Scanner & Auto-Updater (`src/core/`)
- **DAG Dependency Engine:** Recursive Modrinth API v2 resolution, loader/version conflict checks, `loadmoder.lock.json` reconciliation, and orphan pruning.
- **Subfolder Mods (`modScanner.ts`):** Recursive `mods/**` scanning with path-traversal protection (`resolveModPathSafe`) preserving subfolder placement during toggle/update/remove.
- **Multi-Launcher & Profile Vault:** Cross-drive detection (`Official`, `Prism`, `MultiMC`, `Modrinth App`, `CurseForge`, `TLauncher`, `Legacy Launcher`, `SKLauncher`), isolated modpack containers (`.loadmoder/profiles/`), and one-time Golden Baseline snapshots.
- **5-Layer Auto-Updater (`src/core/updater/`):** Validates `Content-Length`, GitHub asset size, minimum byte threshold, SHA-256/512 checksum, PE `"MZ"` magic header, and local cache reuse.

### E. Full Bilingual i18n (EN / ID, English Default)
- **Desktop Renderer:** `LanguageContext.tsx` + `translations.ts` (`1515` symmetric keys across `en` and `id`), guarded by `tests/desktopI18n.test.ts` and `tests/i18n-parity.test.ts`.
- **Desktop Main Process:** `DesktopSettings.language` (default `'en'`) synced via `app:setLanguage`, backing `mainTr(en, id)` in `ipcHandlers.ts`, `companionModService.ts`, and `updaterService.ts`.
- **Companion Mod:** `CompanionI18n.java` reads Minecraft's `options.languageCode` and defaults to English for all non-Indonesian locales.

---

## 4. Local Development, Scripts & Testing

### Prerequisites
- **Node.js `>= 20.0.0`** (native ESM; CI runs on Node `20.x` & `22.x` across Ubuntu & Windows)
- **JDK 25** *(only required to rebuild the Companion Mod in the `mc-mod` worktree)*

### Primary Commands
```bash
# 1. Install dependencies from lockfile
npm ci

# 2. Run CLI/TUI in development mode
npm run dev -- --help
npm run dev

# 3. Build & launch Desktop GUI + Overlay
npm run desktop

# 4. Mandatory verification gate before commit/PR/push (0 errors)
npx tsc --noEmit
npm test
npm run build:all
npm pack --dry-run

# 5. Build Windows NSIS Setup & Portable .exe (bundles Companion Mod JARs)
npm run desktop:dist
```

### Companion Mod Build (`mc-mod` Worktree)
```bash
./gradlew chiseledTest chiseledBuild
```

### Test Suite Notes (`58 files / 440 tests`)
- **Close Minecraft before running `npm test`:** `assertMinecraftNotRunning` intentionally blocks disk mutations when a Minecraft JVM process is active.
- **Node 20.x Compatibility:** `tests/overlayBridge.test.ts` uses a zero-dependency RFC 6455 client (`TestWebSocketClient`) so all tests pass on both Node `20.x` and `22+`.
- **Translation Parity (`tests/i18n-parity.test.ts` & `tests/desktopI18n.test.ts`):** Verifies recursive key/placeholder parity between `en` and `id` and blocks leaked Indonesian words inside `translations.en`.

---

## 5. Packaging & CI/CD Workflows

| Workflow / Config | Purpose |
| :--- | :--- |
| [`electron-builder.json`](electron-builder.json) | Packages `dist/`, `dist-desktop/`, `LICENSE`, `NOTICE`, and `extraResources` (`assets/companion-mods` → `resources/companion-mods`) into NSIS & Portable `.exe`. |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Matrix CI (`ubuntu-latest` & `windows-latest` × `Node 20.x` & `22.x`): `tsc --noEmit`, `build:all`, `npm test`, CLI smoke test. |
| [`.github/workflows/release.yml`](.github/workflows/release.yml) | Triggered by tag `v*`: full verification, Windows `.exe` builds, `SHA256SUMS.txt`, changelog extraction via [`scripts/extract-release-notes.js`](scripts/extract-release-notes.js), and GitHub Release publishing. |
| `mc-mod:.github/workflows/build-mod.yml` | Triggered by push to `mc-mod` & tag `mod-v*`: `chiseledTest` + `chiseledBuild` for all 10 JARs, `companion-manifest.json`, and `SHA256SUMS.txt`. |

---

## 6. Further Documentation, License & Attribution

* **Docs & Guides:** [`docs/README.md`](docs/README.md) • [`docs/c4-architecture.md`](docs/c4-architecture.md) • [`docs/08-developer-guide-and-api.md`](docs/08-developer-guide-and-api.md) • [`AGENTS.md`](AGENTS.md) • [`CONTRIBUTING.md`](CONTRIBUTING.md) • [`SECURITY.md`](SECURITY.md)
* **License (`GPL-3.0-or-later`):** Licensed under **[GNU General Public License v3.0 or later](LICENSE)** with **Section 7 Additional Terms** crediting original creator **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)**. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE) for copyleft and fork terms.
