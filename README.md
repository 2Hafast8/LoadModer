<div align="center">

<img src="docs/assets/banner.png" alt="LoadModer Banner" width="100%" />

<br/>
<br/>

<a href="https://loadmoder.crft.my.id">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-light.png">
    <img src="docs/assets/logo.png" alt="LoadModer Logo" width="280" />
  </picture>
</a>

# LoadModer (`lm`)

**High-Performance Minecraft Mod, Modpack & Fullscreen In-Game Overlay Manager**  
*Desktop GUI • In-Game Overlay (`Shift+Tab`) • Interactive TUI • Automated CLI*

[![npm version](https://img.shields.io/npm/v/loadmoder?color=cb3837&logo=npm)](https://www.npmjs.com/package/loadmoder)
[![npm downloads](https://img.shields.io/npm/dm/loadmoder?color=blue&logo=npm)](https://www.npmjs.com/package/loadmoder)
[![Releases](https://img.shields.io/github/v/release/2Hafast8/LoadModer?color=a855f7&label=Windows%20App&logo=windows)](https://github.com/2Hafast8/LoadModer/releases)
[![CI](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml/badge.svg)](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml)
[![Vitest](https://img.shields.io/badge/tests-440%20passed-34d399.svg?logo=vitest)](https://vitest.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178c6.svg?logo=typescript)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/license-GPLv3%2B-34d399.svg)](https://github.com/2Hafast8/LoadModer/blob/main/LICENSE)
[![Website](https://img.shields.io/badge/website-loadmoder.crft.my.id-0284c7)](https://loadmoder.crft.my.id)

<p align="center">
  <a href="#preview--showcase">Preview</a> •
  <a href="#key-features">Features</a> •
  <a href="#installation--quick-start">Install</a> •
  <a href="#cli-command-reference">CLI Commands</a> •
  <a href="#architecture-overview">Architecture</a> •
  <a href="#documentation">Docs</a> •
  <a href="#testing">Testing</a>
</p>

---

</div>

**LoadModer (`lm`)** is a standalone package manager for Minecraft mods, modpacks (`.mrpack`), shader packs, and resource packs powered by **Modrinth API v2**.

It pairs a **Directed Acyclic Graph (DAG)** dependency resolver, isolated modpack profile snapshots, cross-drive launcher detection, active-process safety guards, and a lightweight **In-Game Overlay (`Shift+Tab`)** driven by the **LoadModer Companion Mod** (`v2.0.1`). Available as a native Windows Desktop app (`.exe`) with System Tray, an interactive terminal dashboard (TUI), and a scriptable headless CLI.

---

## Preview & Showcase

LoadModer ships two synchronized interfaces built on the same domain engine: a **Windows Desktop GUI** for visual management and the **Nordic Clean TUI / CLI** for keyboard-driven workflows.

### 1. Desktop GUI (Windows)
Built with Electron and React 19. Includes responsive Modrinth browsing, a *drag-and-drop installer* (`.jar`, `.zip`, `.mrpack`, or direct URLs), custom folder mapping, visual crash analysis, and an ultra-light System Tray mode.

### 2. Interactive TUI Dashboard
Run `lm` or `lm home` for ergonomic keyboard navigation (`↑`/`↓`/`Enter`), live filter chips, and disk usage readouts without leaving your terminal.

```text
  LOADMODER v2.14.1  •  Minecraft Mod & Modpack Manager  •  Nordic Clean TUI

┌─────────────────────────────────────────────────────────────────────────┐
│  Active Instance: Official Minecraft (.minecraft) • Fabric 1.21.1       │
│  Modpack Vault  : default (Active)                • Installed Mods: 48  │
└─────────────────────────────────────────────────────────────────────────┘

? Select Operation: (Use arrow keys ↑/↓ and Enter)
❯ 📦 Manage Installed Mods (Enable / Disable / Remove)
  🔍 Search & Install from Modrinth
  🚀 Check & Update All Mods
  ⚙️  Instance Settings & Configuration
```

### 3. Scriptable CLI Commands
Run direct commands for automation, quick maintenance, or CI/CD pipelines:

```bash
# Search with type, loader, and Minecraft version filters:
$ lm search sodium --loader fabric --version 1.21.1
✔ Found 12 compatible results on Modrinth API v2:
┌─────────────────┬──────────┬──────────────┬───────────┬─────────────┐
│ Sodium          │ sodium   │ mc1.21.1-0.6 │ 32.4M     │ [Installed] │
└─────────────────┴──────────┴──────────────┴───────────┴─────────────┘

# Install mods with automatic DAG dependency resolution:
$ lm install iris
✔ Resolved required dependencies: sodium, fabric-api
✔ Verifying SHA-512 checksums... Done.
✔ Installed files into .minecraft/mods... Success.
```

### 4. Fullscreen In-Game Overlay (`Shift+Tab`) & Companion Mod (`v2.0.1`)
Manage mods, shaders, resource packs, schematics, Flashback replays, voice chat, music, server details, and diagnostics right inside Minecraft — across **Windowed**, **Borderless Fullscreen**, and **Exclusive Fullscreen**:
* **Frosted Dark Glass Workspace & Snap Layouts**: Run multiple panels side-by-side (*Mod Menu*, *Shaders*, *Resource Packs*, *Litematica*, *Keybinds*, *Flashback Replay Studio*, *Voice Chat*, *Music & Lyrics*, *Waypoints*, *Chat History*, *Server Info*, *Diagnostics*, *Live*, *HUD*) with 5 Snap Layout presets, `Custom Full`, `85% / 100% / 115%` scaling, a native **Radial Quick Wheel (`Alt+Q`)**, and a **10-Step Interactive Tour**.
* **Ultra-Light Engine & Master Kill Switch**: Native Overlay mode for Windowed/Borderless (`0%` OSR pixel copy), auto-hibernating Desktop window, lazy `trayWindow`, 4 power profiles (`Ultra-Light` / `Balanced` / `Full` / `Custom`), **Sodium Inline Performance Panel** (Fabric & NeoForge), and zero-hard-dependency Auto-Compat.
* **Multi-Loader Companion Mod (10 Targets — `v2.0.1`)**: Supports **Fabric / Quilt (`1.20.1`–`26.4.1`)**, **NeoForge (`1.21.1`–`26.4.1`)**, and **Forge (`1.20.1`)** with adaptive compatibility for Sodium, Reese's Sodium Options, Iris, Oculus, Embeddium, OptiFine, Mod Menu/Configured, Controlling, Searchables, Litematica/Forgematica, Flashback, Simple Voice Chat, Melody, Xaero's Map, and Spark. Unified `26.4` JARs serve both `26.4` and `26.4.1`.

---

## Key Features

* **Modern Desktop GUI & System Tray**: Electron + React 19 interface with Nordic Clean themes, `mods/*/` subfolder management, instant search, and full bilingual support (English default & Bahasa Indonesia).
* **Hybrid In-Game Overlay (`Shift+Tab`)**: Native Overlay host on Windowed/Borderless with Windows z-order hardening, on-demand OSR renderer on Exclusive Fullscreen, PBO-safe sub-rect OpenGL uploads on MC `< 26.1`, and `~0%` idle overhead when hidden or killed via the Master Kill Switch.
* **Automatic Launcher Detection**: Scans across drives for **Official Mojang**, **Prism Launcher**, **MultiMC**, **Modrinth App (Theseus)**, **CurseForge**, **TLauncher**, **Legacy Launcher**, and **SKLauncher**.
* **DAG Dependency Resolution & Orphan Pruning**: Installs required libraries automatically, prevents loader/version conflicts, tracks exact ownership in `loadmoder.lock.json`, and removes unused dependencies with `--prune`.
* **Safe Modpack Switching & Golden Baseline**: Unpacks `.mrpack` archives cleanly into isolated vaults (`.loadmoder/profiles/`), backing up your original `.minecraft` state once so reverting always restores cleanly.
* **Crash Analyzer & Automated Bisect (`O(log N)`)**: Parses `crash-reports/` and `latest.log`, and isolates crash culprits among 32 mods in just 5 restarts via binary search.
* **Atomic Writes & SHA-512 Integrity**: Streams downloads to `.part` files, checks SHA-512 checksums before moving, and writes every JSON state file with `write-file-atomic`.
* **5-Layer Auto-Updater**: Checks `Content-Length`, asset sizes, minimum thresholds, SHA-256/512 hashes, and Windows PE `"MZ"` magic headers before running updates.

---

## Why LoadModer?

| Capability | Manual Management | Standard Launchers | LoadModer |
| :--- | :--- | :--- | :--- |
| **Interface Options** | File Explorer | Desktop GUI only | **Desktop GUI, In-Game Overlay, TUI & CLI** |
| **In-Game Overlay & Hot-Swap** | Not available | Alt+Tab & restart | **Native + OSR (`Shift+Tab`), Pinned HUD & 3B/3A** |
| **Multi-Launcher Support** | Manual per folder | Locked to one launcher | **Auto-detects 8+ launchers across drives** |
| **Automation & CI/CD** | Not scriptable | No CLI interface | **Headless CLI flags & `--json` output** |

---

## Installation & Quick Start

### Option 1: Windows Desktop App (Recommended)
1. Download the latest release from **[GitHub Releases](https://github.com/2Hafast8/LoadModer/releases)**:
   * **`LoadModer-Setup-2.14.1.exe`**: Full NSIS installer with desktop shortcut, System Tray, all 10 bundled Companion Mod JARs (`v2.0.1`), and auto-updater.
   * **`LoadModer-2.14.1-Portable.exe`**: Standalone portable executable, ready to run without installing.
2. Launch LoadModer, select your detected Minecraft instance, and start managing mods or click **1-Click Install** for the Companion Mod.

### Option 2: Global CLI via NPM
For terminal users, server administrators, and developers (requires **Node.js `>= 20.0.0`**):

```bash
# Install globally so "lm" and "loadmoder" are available everywhere:
npm install -g loadmoder

# Or run immediately without installing globally:
npx loadmoder
```

### Option 3: From Source (Development)

```bash
git clone https://github.com/2Hafast8/LoadModer.git
cd LoadModer
npm ci
npm run build:all
npm run desktop    # Launch Desktop GUI
# or: npm run dev  # Launch TUI Dashboard
```

---

## CLI Command Reference

All commands work with either `lm` or `loadmoder`:

```text
init                           Initialize and select active Minecraft instance
search <query>                 Search Modrinth with loader/version/type filters
install <targets...>           Install mods, .mrpack archives, or local files
list                           Display installed mods, disk usage & lockfile status
update                         Update installed mods to latest compatible versions
remove <slugs...>              Remove mods and optionally orphan libraries (--prune)
enable <mod>                   Enable a disabled mod (.jar.disabled -> .jar)
disable <mod>                  Disable a mod without deleting it (.jar -> .jar.disabled)
diagnose                       Scan crash-reports and latest.log for likely culprits
bisect <start|good|bad|reset>  Isolate crash culprits using binary search
modpack <install|switch|export> Manage isolated .mrpack modpack profiles
profile <snapshot|restore>     Create and restore instance snapshots
watch                          Monitor mods/ folder changes in real time
home                           Launch the interactive Nordic Clean TUI dashboard
```

### Common Examples

```bash
# Search Sodium for Fabric 1.21.1:
lm search sodium --loader fabric --version 1.21.1

# Install Fabric API and Iris Shaders with all required dependencies:
lm install iris

# Update every installed mod automatically:
lm update -y

# Remove a mod and clean up unused dependency libraries:
lm remove iris --prune

# Diagnose the latest crash report:
lm diagnose

# Start an automated crash bisect session:
lm bisect start
```

---

## Architecture Overview

LoadModer enforces strict *Domain-Driven Decoupling*: pure domain logic in `src/core/` stays completely independent from terminal prompts, Electron, and React so it remains fast and deterministically testable.

* **`src/api/`** — Modrinth API v2 client with rate-limit backoff and TTL caching.
* **`src/core/`** — Pure engines for DAG dependencies, launchers, `.mrpack`, snapshots, crash bisect, updater, and filesystem watching.
* **`src/desktop/`** — Electron main process (`mainTr` EN/ID), IPC handlers, Hybrid Native/OSR Overlay bridge, preload security gateway, and React 19 UI.
* **`src/commands/` & `src/ui/`** — Commander CLI handlers and Nordic Clean TUI.
* **`assets/companion-mods/`** — 10 pre-built LoadModer Companion Mod `v2.0.1` JARs.

### Environment Variables

| Variable | Description | Default |
| :--- | :--- | :--- |
| `LOADMODER_CONTACT` | Optional contact info included in Modrinth HTTP `User-Agent` header | Empty |
| `NO_COLOR` | Disable ANSI terminal colors | `0` (colors enabled) |

---

## Documentation

Architecture guides, technical references, and UI specifications live in [`docs/`](docs/README.md):
* [**01. Architecture & Vision**](docs/01-architecture-and-vision.md)
* [**02. Tech Stack & Libraries**](docs/02-tech-stack-and-libraries.md)
* [**03. CLI Commands & UX**](docs/03-cli-commands-and-ux.md)
* [**04. Modpack Engine**](docs/04-modpack-engine.md)
* [**05. Multi-Launcher Integration**](docs/05-multi-launcher-integration.md)
* [**06. Dependency Graph & Lockfile**](docs/06-dependency-graph-and-lockfile.md)
* [**07. Troubleshooting & Bisect**](docs/07-troubleshooting-and-bisect.md)
* [**08. Developer Guide & Build**](docs/08-developer-guide-and-api.md)
* [**09. UI/UX Design Specification**](docs/09-ui-ux-design-specification.md)
* [**Agent Skills Catalog**](docs/SKILL.md)

---

## Testing

```bash
npx tsc --noEmit    # 1. Strict TypeScript check (0 errors)
npm test            # 2. Full unit, integration & i18n parity test suite
npm run build:all   # 3. CLI + Desktop production bundle build
npm pack --dry-run  # 4. Validate clean npm tarball contents
```

Latest verification status:
* **58 Test Files** passing (`100%`)
* **440 Tests** passing (`100%`)

---

## License & Attribution

**LoadModer** and **LoadModer Companion** are **100% Open Source** under the **[GNU General Public License v3.0 or later (`GPL-3.0-or-later`)](LICENSE)** with **Section 7 Additional Attribution Terms**. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE) for full copyleft and fork terms:
* Anyone may fork, modify, and redistribute this project under GNU GPL v3.0 (Sections 4, 5, 6, 7, and 10), provided distributed builds remain licensed under **`GPL-3.0-or-later`**, include complete Corresponding Source Code, document modifications with dates, and preserve attribution to original creator **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)**.

Created and maintained by **[Hafast2008 / Hafiz Noval Rianto](https://github.com/2Hafast8)**. Bug reports, feature ideas, and pull requests are welcome via [GitHub Issues](https://github.com/2Hafast8/LoadModer/issues). *(For internal architecture and contributor documentation, see branch [`dev`](https://github.com/2Hafast8/LoadModer/tree/dev)).*
