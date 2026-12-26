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
*Branch `dev` • For end-user installation & guides, switch to branch [`main`](https://github.com/2Hafast8/LoadModer/tree/main)*

[![CI](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml)
[![Vitest](https://img.shields.io/badge/tests-438%20passed%20(57%20files)-34d399.svg?logo=vitest)](tests/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg?logo=node.js)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg?logo=typescript)](tsconfig.json)
[![License](https://img.shields.io/badge/license-GPLv3%2B-34d399.svg)](LICENSE)

</div>

---

## 1. Strategi Branch & Multi-Worktree

Repositori LoadModer menggunakan 4 branch terisolasi dengan peran yang jelas:

| Branch | Peran | CI/CD Trigger | Catatan |
| :--- | :--- | :--- | :--- |
| **`dev`** *(aktif)* | Integrasi fitur, bugfix, pengujian, dan dokumentasi developer | `ci.yml` (Node 20.x & 22.x, Ubuntu & Windows) | `README.md` berisi rincian sistem internal untuk developer |
| **`main`** | Rilis stabil untuk pengguna akhir | `ci.yml` + `release.yml` (pada tag `v*`) | `README.md` berisi panduan pengguna, showcase & link unduhan |
| **`mc-mod`** | Sumber Java **LoadModer Companion Mod** (Stonecutter 10 target) | `build-mod.yml` (pada push `mc-mod` & tag `mod-v*`) | Dikelola via `git worktree` terpisah; hasil 10 JAR disalin ke `assets/companion-mods/` |
| **`gh-pages`** | Orphan branch landing page resmi (`loadmoder.crft.my.id`) | GitHub Pages build & deploy | Terisolasi penuh dari kode sumber aplikasi |

> **Catatan Sinkronisasi `dev` ↔ `main`:** `README.md` pada `dev` (Developer) dan `main` (Pengguna) sengaja berbeda. Saat memindahkan commit kode dari `dev` ke `main`, pertahankan `README.md` masing-masing branch agar panduan pengguna di `main` tidak tertimpa.

---

## 2. Peta Arsitektur & Batasan Modul

Seluruh kode TypeScript mengikuti aturan ketat di [`AGENTS.md`](AGENTS.md):
1. **Domain Decoupling:** Modul di `src/core/` **dilarang keras** mengimpor pustaka UI terminal (`@clack/prompts`, `@inquirer/prompts`, `figlet`, `boxen`) maupun Electron/React. Seluruh logika domain harus murni dan dapat diuji secara deterministik.
2. **Atomic Disk Writes:** Semua penulisan state lokal (`~/.loadmoder/config.json`, `loadmoder.lock.json`, `overlay-bridge.json`, snapshots) wajib menggunakan `write-file-atomic`.
3. **Integrity Before Writes:** Berkas jarak jauh diunduh ke path sementara `.part` dan diverifikasi checksum SHA-512 secara streaming sebelum dipindahkan ke target akhir.
4. **Zero External Database:** Seluruh state disimpan sebagai JSON lokal; tidak ada driver database eksternal.

```text
LoadModer/
├── src/
│   ├── api/                 # Modrinth API v2 client, rate-limit backoff (300 req/m), TTL cache
│   ├── commands/            # Commander.js CLI handlers (presentation layer)
│   ├── core/                # Pure domain engines (100% decoupled from UI)
│   │   ├── dependency/      # DAG resolver, graph reconciliation, lockfile, orphan pruner
│   │   ├── instance/        # Drive/launcher signature scanner, modScanner (subfolders), modToggle, localInstaller
│   │   ├── minecraft/       # Dynamic version fetcher, semver comparator, cache
│   │   ├── modpack/         # Streaming .mrpack unpacker (Zod + unzipper), exporter (archiver)
│   │   ├── profile/         # Version snapshots, modpack vault (.loadmoder/profiles), golden baseline
│   │   ├── troubleshoot/    # Crash log regex analyzer, binary search bisect engine O(log N)
│   │   ├── updater/         # GitHub Release checker, 5-layer integrity downloader & cache verifier
│   │   └── watcher/         # Native node:fs watch + debounce 300ms
│   ├── desktop/
│   │   ├── main/            # Electron Main, IPC handlers, desktopSettings, updaterService, companionModService, System Tray
│   │   ├── overlay/         # OSR offscreenWindow, RFC 6455 bridgeServer, RGBA protocol, jbrRuntimeManager, relaunchManager, service
│   │   ├── preload/         # contextBridge type-safe IPC gateway
│   │   └── renderer/        # React 19 + Vite + Tailwind CSS v3
│   │       ├── components/  # TopBar, TrayMenuApp, TourOverlay, CustomSelect (portal), Modals, DownloadCenter
│   │       ├── i18n/        # LanguageContext & EN/ID dictionary (translations.ts)
│   │       ├── overlay/     # OverlayApp, OverlayWindowFrame, OverlayOnboardingModal, layoutEngine
│   │       └── views/       # ModsView, ExploreView, InstancesView, BisectView, HelpView, SettingsView
│   ├── types/               # Skema Zod & kontrak TypeScript (single source of truth)
│   ├── ui/                  # Terminal TUI (Nordic Clean theme, WCAG 2.2 AA contrast)
│   ├── utils/               # Streaming SHA-1/SHA-512 crypto, formatters, process guard
│   └── constants.ts         # APP_NAME, APP_VERSION (2.14.0), API constants
├── assets/companion-mods/   # 10 pre-built Companion Mod JARs (dibundel via electron-builder extraResources)
├── docs/                    # Dokumentasi teknis 01–09, C4 Architecture, Agent Skills catalog
├── scripts/                 # extract-release-notes.js (ekstraksi CHANGELOG.md untuk GitHub Release)
└── tests/                   # 57 file pengujian Vitest (438 unit & integration tests)
```

---

## 3. Rincian Sistem Internal LoadModer

### A. Fullscreen In-Game Overlay OSR & Protokol WebSocket (`src/desktop/overlay/`)
Dirancang untuk bekerja di **Exclusive Fullscreen**, **Borderless**, dan **Windowed** tanpa injeksi DLL OS/C++:
- **Off-Screen Rendering (`offscreenWindow.ts`):**
  - Electron membuat `BrowserWindow` off-screen (`offscreen: true`, transparan) dengan konversi `BGRA → RGBA` dan ekstraksi dirty rectangle (`extractDirtyRgba`).
  - Saat overlay ditutup, `stopPainting()` dipanggil otomatis sehingga beban render turun ke **0%**.
  - Meneruskan event input (`mouseMove`, `mouseDown`, `mouseUp`, `mouseWheel`, `keyDown`, `keyUp`, `char`) beserta **CDP Focus Emulation** (`Emulation.setFocusEmulationEnabled`) agar kotak pencarian & input teks bekerja deterministik di dalam OSR.
- **RFC 6455 WebSocket Bridge (`bridgeServer.ts`, `protocol.ts`):**
  - Server WebSocket loopback murni (`127.0.0.1`, port dinamis, **zero external WS library**) menulis metadata koneksi + token sesi 32+ byte secara atomik ke `~/.loadmoder/overlay-bridge.json`.
  - **Frame Biner RGBA:** Header tetap (`OVERLAY_FRAME_HEADER_BYTES`) berisi dimensi layar, koordinat `dirtyX/Y/W/H`, dan payload RGBA mentah.
  - **Kanal Kontrol JSON:** Menangani `auth`, `overlay:visibility`, `overlay:resize`, `overlay:input`, `overlay:telemetry`, `overlay:config` (keybind 2-arah & `pauseOnOpen`), `hud:config` (Pinned HUD 2-arah), `assets:reload`, `hotswap:*`, dan `minecraft:relaunch`.
- **Workspace & Layout Engine (`layoutEngine.ts`, `OverlayApp.tsx`, `OverlayWindowFrame.tsx`):**
  - Persistensi tata letak ternormalisasi (`loadmoder_overlay_windows_v2`) agar jendela tetap proporsional lintas resolusi dan skala (`85% / 100% / 115%`).
  - Mendukung 5 preset Snap Layout (`single`, `split-even`, `split-focus`, `three-pane`, `quad-grid`) dengan slot custom, `Custom Full` (>4 panel), dan `Freeform` 8-arah resize.
  - Dropdown `Snap Layouts` dan `CustomSelect` dirender melalui React `createPortal(..., document.body)` agar tidak pernah terpotong oleh `overflow` maupun `backdrop-blur` container.
  - Menggunakan CSS `@container panel` (`panel-cq`) untuk responsivitas komponen di panel sempit, serta **First-Run `OverlayOnboardingModal` + 10-Step `TourOverlay`**.

### B. True Hot-Swap (3B / JBR DCEVM) & Auto-Relaunch Queue (3A)
- **Context Guard (`GameContextGuard` + `bridgeServer.ts`):**
  - **Shader & Resource Pack:** Selalu menjalankan live reload (`assets:reload` → `client.reloadResources()` + refresh pipeline Iris/Oculus) di Homescreen maupun In-World.
  - **Homescreen (`client.world == null`):** Aksi mod langsung dikirim via `hotswap:apply` (3B).
  - **In-World (`client.world != null`):** Aksi JAR mod otomatis diantrekan di `stagedQueue` (`hotswap:staged`) dan otomatis di-flush saat kembali ke Homescreen, mencegah kerusakan world save.
- **JBR Runtime Manager (`jbrRuntimeManager.ts`):** Mengelola unduhan dan aktivasi opsional **JetBrains Runtime 21/25 (DCEVM)** (`-XX:+AllowEnhancedClassRedefinition`) agar mod Mixin struktural berat (JEI, MaLiLib, Litematica) dapat dimuat tanpa restart.
- **Auto-Relaunch & Locked File Queue (`relaunchManager.ts`, `ipcHandlers.ts`):** Menumpuk operasi hapus/nonaktif file yang terkunci handle Windows (`pendingLockedOps`), menutup Minecraft secara bersih, menerapkan perubahan disk, lalu meluncurkan ulang proses game dengan validasi argumen JVM yang ketat.

### C. Companion Mod Multi-Loader (`mc-mod` — Stonecutter `0.10.1`)
- **10 Target Build Matrix (`v2.0.0`):**
  - Fabric: `1.20.1`, `1.21.1`, `1.21.4`, `26.3`, `26.4 / 26.4.1`
  - Forge: `1.20.1`
  - NeoForge: `1.21.1`, `1.21.4`, `26.3`, `26.4 / 26.4.1`
- **Toolchain:** Gradle `9.x` + JDK 25 dengan target bytecode per-versi (`Java 17` untuk `1.20.1`, `Java 21` untuk `1.21.x`, `Java 25` untuk `26.3 / 26.4 / 26.4.1`).
- **Komponen Inti Java:** `OverlayBridgeClient`, `OverlayRenderer` (*Direct Sub-Rect GPU Upload* vs *Safe Full Upload*), `GraphicsCompatDetector` (Sodium, Iris, Embeddium, Rubidium, Oculus, OptiFine, VulkanMod), `LoadModerConfigScreen` (4 tab + logo + kredit), `HotSwapAgent` / `HotSwapBytecodeRewriter` / `RuntimeModHotSwapper`, dan `RuntimeRelauncher`.

### D. Core Package Manager, Subfolder Scanner & Auto-Updater (`src/core/`)
- **DAG Dependency Engine:** Resolusi rekursif dari Modrinth API v2, deteksi konflik loader/versi, rekonsiliasi disk `loadmoder.lock.json`, dan pembersihan orphan library.
- **Subfolder Mods (`modScanner.ts`):** Pemindaian rekursif `mods/**` dengan sanitasi anti *path traversal* (`resolveModPathSafe`), mempertahankan mod tetap berada di subfolder asalnya saat toggle/update/remove.
- **Multi-Launcher & Profile Vault:** Deteksi lintas partisi drive (`Official`, `Prism`, `MultiMC`, `Modrinth App`, `CurseForge`, `TLauncher`, `Legacy Launcher`, `SKLauncher`), wadah modpack terisolasi (`.loadmoder/profiles/`), serta *One-Time Golden Baseline Snapshot*.
- **5-Layer Auto-Updater (`src/core/updater/`):** Verifikasi `Content-Length`, ukuran asset GitHub Release, ambang ukuran minimum, checksum SHA-256/512, header PE `"MZ"`, dan `findCachedReleaseAsset()` untuk menghindari unduhan ganda.

---

## 4. Pengembangan Lokal, Script & Pengujian

### Prasyarat
- **Node.js `>= 20.0.0`** (ESM native; diuji rutin pada Node `20.x` dan `22.x` di Ubuntu & Windows)
- **JDK 25** *(hanya jika membangun ulang Companion Mod di worktree `mc-mod`)*

### Daftar Perintah Utama
```bash
# 1. Pasang dependensi persis sesuai lockfile
npm ci

# 2. Jalankan CLI/TUI dalam mode pengembangan
npm run dev -- --help
npm run dev

# 3. Build & jalankan Desktop GUI + Overlay dalam mode pengembangan
npm run desktop

# 4. Protokol verifikasi wajib sebelum commit/PR/push (0 toleransi gagal)
npx tsc --noEmit
npm test
npm run build:all
npm pack --dry-run

# 5. Kompilasi Windows NSIS Setup & Portable .exe (termasuk extraResources Companion Mod)
npm run desktop:dist
```

### Build Companion Mod (Worktree `mc-mod`)
```bash
# Jalankan unit test & build seluruh 10 target Stonecutter
./gradlew chiseledTest chiseledBuild
```

### Catatan Suite Pengujian (`57 files / 438 tests`)
- **Tutup Minecraft sebelum `npm test`:** Guard `assertMinecraftNotRunning` (`tests/processGuard.test.ts` dkk.) secara sengaja menolak operasi mutasi saat `java.exe`/`javaw.exe` Minecraft aktif.
- **Kompatibilitas Node 20.x:** `tests/overlayBridge.test.ts` memakai klien RFC 6455 zero-dependency (`TestWebSocketClient`) sehingga 100% kompatibel dengan Node 20.x maupun Node 22+.
- **Paritas Dwibahasa (`tests/desktopI18n.test.ts`):** Secara otomatis memvalidasi kesamaan kunci dan placeholder `{...}` antara `translations.en` dan `translations.id` (termasuk `overlay`, `overlayTour`, `helpOverlay`, `tray`, `relaunchQueue`).

---

## 5. Packaging & CI/CD Workflows

| Workflow / Config | Fungsi |
| :--- | :--- |
| [`electron-builder.json`](electron-builder.json) | Membungkus `dist/`, `dist-desktop/`, `LICENSE`, `NOTICE`, serta `extraResources` (`assets/companion-mods` → `resources/companion-mods`) ke NSIS & Portable `.exe`. |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Matrix CI (`ubuntu-latest` & `windows-latest` × `Node 20.x` & `22.x`): `tsc --noEmit`, `build:all`, `npm test`, CLI smoke test. |
| [`.github/workflows/release.yml`](.github/workflows/release.yml) | Dipicu tag `v*`: verifikasi penuh, kompilasi `.exe`, pembangkitan `SHA256SUMS.txt`, ekstraksi catatan rilis dari `CHANGELOG.md` via [`scripts/extract-release-notes.js`](scripts/extract-release-notes.js), dan publikasi GitHub Release. |
| `mc-mod:.github/workflows/build-mod.yml` | Dipicu push `mc-mod` & tag `mod-v*`: `chiseledTest` + `chiseledBuild` 10 target JAR, `companion-manifest.json`, dan `SHA256SUMS.txt`. |

---

## 6. Dokumentasi Lanjutan, Lisensi & Aturan Kontribusi

* **Dokumentasi Arsitektur:** [`docs/README.md`](docs/README.md) • [`docs/c4-architecture.md`](docs/c4-architecture.md) • [`docs/08-developer-guide-and-api.md`](docs/08-developer-guide-and-api.md) • [`AGENTS.md`](AGENTS.md) • [`CONTRIBUTING.md`](CONTRIBUTING.md) • [`SECURITY.md`](SECURITY.md)
* **Lisensi (`GPL-3.0-or-later`):** Seluruh kode berada di bawah **[GNU General Public License v3.0 or later](LICENSE)** beserta **Pasal 7 Ketentuan Atribusi Tambahan** untuk pencipta asli **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)**. Lihat [`LICENSE`](LICENSE) dan [`NOTICE`](NOTICE) untuk ketentuan copyleft dan aturan fork resmi standar GNU GPL v3.0.
