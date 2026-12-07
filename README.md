<div align="center">

```text
  ██╗      ██████╗  █████╗ ██████╗ ███╗   ███╗ ██████╗ ██████╗ ███████╗██████╗
  ██║     ██╔═══██╗██╔══██╗██╔══██╗████╗ ████║██╔═══██╗██╔══██╗██╔════╝██╔══██╗
  ██║     ██║   ██║███████║██║  ██║██╔████╔██║██║   ██║██║  ██║█████╗  ██████╔╝
  ██║     ██║   ██║██╔══██║██║  ██║██║╚██╔╝██║██║   ██║██║  ██║██╔══╝  ██╔══██╗
  ███████╗╚██████╔╝██║  ██║██████╔╝██║ ╚═╝ ██║╚██████╔╝██████╔╝███████╗██║  ██║
  ╚══════╝ ╚═════╝ ╚═╝  ╚═╝╚═════╝ ╚═╝     ╚═╝ ╚═════╝ ╚═════╝ ╚══════╝╚═╝  ╚═╝
```

**Fast Package Manager, Desktop Client & Fullscreen In-Game Overlay for Minecraft Mods, Modpacks, Shaders & Resource Packs**

[![Releases](https://img.shields.io/github/v/release/2Hafast8/LoadModer?color=a855f7&label=Windows%20App&logo=windows)](https://github.com/2Hafast8/LoadModer/releases)
[![CI](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml/badge.svg)](https://github.com/2Hafast8/LoadModer/actions/workflows/ci.yml)
[![Vitest](https://img.shields.io/badge/tests-361%20passed-34d399.svg?logo=vitest)](https://vitest.dev/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg?logo=node.js)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-GPLv3%2B-34d399.svg)](LICENSE)
[![Creator](https://img.shields.io/badge/creator-Hafast2008-10b981.svg)](https://github.com/2Hafast8)

[English Overview](#what-is-loadmoder) • [In-Game Overlay](#-in-game-overlay--companion-mod) • [Instalasi](#-instalasi--unduhan) • [Perintah CLI](#-referensi-perintah-cli) • [Lisensi & Atribusi](#-lisensi-kredit-hafast2008--aturan-fork)

</div>

---

## What is LoadModer?

**LoadModer** is a standalone **Desktop Application (Electron + React)**, **Fullscreen In-Game Overlay (`Shift+Tab`)**, and **Terminal CLI/TUI (`lm`)** built to discover, install, organize, update, hot-swap, and troubleshoot Minecraft **mods**, **modpacks (`.mrpack`)**, **shaders**, and **resource packs** via the official Modrinth API v2.

Designed with **atomic writes**, **streaming SHA-512 verification**, and **native WebSocket Companion bridge**, LoadModer works alongside Official Minecraft Launcher, Prism Launcher, MultiMC, Modrinth App, CurseForge, TLauncher, and Legacy Launcher.

---

## ✨ Highlight Utama di v2.13.0

### 🎮 In-Game Overlay & Companion Mod (`Shift+Tab`)
Kelola mod langsung di dalam Minecraft—bahkan saat mode **Fullscreen**—tanpa Alt+Tab:
* **Electron Off-Screen Rendering (OSR):** Render panel overlay beresolusi tinggi ke buffer RGBA dan streaming langsung lewat `ws://127.0.0.1` ke Companion Mod tanpa window pop-up yang mengganggu fullscreen game.
* **Frosted Dark Glass, Full Overlay Tour & Panduan Lengkap:** Multi-panel floating workspace (*Mods*, *Explore*, *Live Session*, *Diagnostics*, *Help*, *Settings*) dengan layout snap presets (`50/50`, `2x2`, `Freeform`), drag/resize 8 arah, skala tampilan `85%–115%`, **First-Run Welcome Modal + 10-Step Interactive Spotlight Full Tour** saat pertama kali membuka Overlay, serta panduan lengkap 5 langkah & 6 sistem Overlay di tab Help.
* **Pinned In-Game HUD (2-Way Sync):** Sematkan telemetri FPS, koordinat XYZ, Biome, penggunaan RAM JVM, jam dunia, dan ping server ke sudut layar mana saja—sinkron dua arah antara In-Game Companion GUI dan Overlay Desktop (`auto-hide` saat `F1`/`F3`).
* **8 Target Loader & Versi Minecraft (Stonecutter):** Mendukung **Fabric**, **Forge**, dan **NeoForge** pada **Minecraft 1.20.1, 1.21.1, 1.21.4, dan 26.3** dengan deteksi kompatibilitas Sodium, Iris, Embeddium, Oculus, serta layar pengaturan in-game 4-tab lengkap dengan logo dan kredit.

### ⚡ True Hot-Swap (3B) & Auto-Relaunch Queue (3A)
* **Homescreen Hot-Swap (3B + JBR DCEVM):** Saat Minecraft berada di Title Screen, Companion Mod & PreLaunch HotSwap Agent mendukung pemasangan/aktif-nonaktif mod langsung dengan guard keselamatan `GameContextGuard`. Dukungan opsional JetBrains Runtime (JBR) DCEVM tersedia langsung di Pengaturan Desktop.
* **In-World Safe Queue & 1-Click Auto-Relaunch (3A):** Saat sedang berada di dalam World/Server, perubahan mod otomatis masuk antrean aman dan dapat diterapkan melalui satu klik **Relaunch MC** dengan pembatasan argumen JVM yang ketat.

### 🖥️ Desktop App, System Tray & Dwibahasa (EN / ID)
* **System Tray & Background Mode:** Aplikasi dapat berjalan minim di System Tray Windows agar hotkey overlay `Shift+Tab` selalu siap saat Anda membuka Minecraft.
* **Subfolder Mods Management:** Pindai, aktifkan/nonaktifkan, hapus, dan perbarui mod yang disimpan rapi dalam subfolder (`mods/<kategori>/`) tanpa merusak struktur folder.
* **Bilingual Instant Switch (EN / ID):** Seluruh antarmuka Desktop, Overlay, Tooltip, dan System Tray mendukung Bahasa Indonesia dan English secara penuh (`language-change` sinkron real-time).

### 🔍 Paket Manager & Diagnostik Inti
* **Smart Dependency Resolver (DAG):** Menyelesaikan dependensi mod otomatis, mendeteksi konflik versi, serta membersihkan orphan library yang tidak lagi terpakai.
* **Streaming `.mrpack` & Local Drop Engine:** Ekstrak modpack Modrinth, seret-lepas berkas `.jar`/`.mrpack`/`.zip` ke Desktop, dan cek SHA-512 secara streaming sebelum menulis ke disk.
* **Crash Analyzer & Binary Bisect (`lm bisect`):** Pindai `latest.log` atau `crash-reports` secara instan dan isolasi mod penyebab crash dalam $\mathcal{O}(\log N)$ langkah.
* **Version Isolation & Snapshots (`lm profile`):** Buat backup snapshot cepat sebelum mencoba mod atau versi Minecraft baru.

---

## ⚖️ Perbandingan dengan Launcher Lain

| Fitur Utama | LoadModer v2.13.0 | Prism / MultiMC | Modrinth App |
| :--- | :---: | :---: | :---: |
| **Desktop App + TUI/CLI Cepat (`lm`)** | ✅ Keduanya | ❌ Hanya GUI | ❌ Hanya GUI |
| **Fullscreen In-Game Overlay (`Shift+Tab`)** | ✅ Ya (OSR Bridge) | ❌ Tidak | ❌ Tidak |
| **Pinned In-Game HUD + Live Shader/Pack Reload** | ✅ Ya (2-Way Sync) | ❌ Tidak | ❌ Tidak |
| **Homescreen Hot-Swap + In-World Relaunch Queue** | ✅ Ya (3B + 3A) | ❌ Tidak | ❌ Tidak |
| **Kelola Mod di Dalam Subfolder (`mods/*/`)** | ✅ Ya | ❌ Terbatas | ❌ Datar |
| **Crash Log Analyzer & Automated Binary Bisect** | ✅ Ya ($\mathcal{O}(\log N)$) | ❌ Manual | ❌ Manual |
| **Dukungan Multi-Launcher (Official, Prism, TLauncher, dll.)** | ✅ Auto-Scan | ❌ Eksklusif | ❌ Eksklusif |
| **100% Open Source Copyleft (`GPL-3.0+`)** | ✅ Ya | ✅ Ya (GPLv3) | ✅ Ya |

---

## 📦 Instalasi & Unduhan

### 1. Desktop App Windows (Direkomendasikan)
Unduh rilis resmi dari **[GitHub Releases](https://github.com/2Hafast8/LoadModer/releases)**:
* **`LoadModer-Setup-2.13.0.exe`** — Setup installer Windows dengan desktop shortcut, System Tray support, bundled Companion Mod JARs (8 target), dan auto-updater.
* **`LoadModer-2.13.0-Portable.exe`** — Versi portabel mandiri yang langsung berjalan tanpa instalasi.

### 2. CLI / TUI via npm
Membutuhkan **Node.js >= 20.0.0**:
```bash
npm install -g loadmoder
lm
```

### 3. Build dari Source Code
```bash
git clone https://github.com/2Hafast8/LoadModer.git
cd LoadModer
npm install

# Jalankan Desktop App dalam mode dev
npm run desktop

# Build CLI, Desktop & Windows Installer (.exe)
npm run build:all
npm run desktop:dist
```

---

## 💻 Referensi Perintah CLI

| Perintah | Deskripsi & Flag Penting |
| :--- | :--- |
| `lm` / `lm home` | Membuka Dashboard TUI interaktif (Nordic Clean UI) |
| `lm init` | Pindai otomatis launcher & atur instance aktif (`--scan`, `--path <dir>`) |
| `lm search <query>` | Cari mod, modpack, shader, atau resourcepack (`-t`, `-v`, `-l`, `-s`, `--json`) |
| `lm add <slug...>` | Pasang mod beserta dependensi otomatis & validasi SHA-512 |
| `lm remove <slug>` | Hapus mod beserta deteksi & pembersihan orphan dependencies (`-y`) |
| `lm list` | Tampilkan mod terpasang, status aktif/nonaktif, dan ukuran (`-r` subfolder, `--json`) |
| `lm update [slug]` | Cek dan perbarui seluruh mod ke versi terbaru yang kompatibel (`-y`, `-r`) |
| `lm enable` / `lm disable <mod>` | Aktifkan/nonaktifkan mod secara aman via ekstensi `.jar.disabled` |
| `lm export [output]` | Ekspor instance aktif ke paket `.mrpack` atau `.zip` (`--with-overrides`, `-f`) |
| `lm profile` | Kelola profil & isolasi snapshot (`save`, `switch`, `list`, `delete`) |
| `lm diagnose` | Analisis crash log / `latest.log` secara otomatis (`--file <path>`) |
| `lm bisect` | Pelacakan biner otomatis untuk mencari mod penyebab crash (`start`, `good`, `bad`, `reset`) |
| `lm status` / `lm config` | Tampilkan ringkasan instance aktif atau kelola pengaturan (`--json`) |

---

## 🏗️ Arsitektur & Standar Mutu

```text
LoadModer Workspace
├── src/
│   ├── api/                 # Modrinth API v2 client, rate-limit backoff & TTL cache
│   ├── commands/            # Handler perintah CLI Commander.js
│   ├── core/                # Domain engine murni (terpisah dari UI & atomik)
│   ├── desktop/
│   │   ├── main/            # Electron Main, IPC, Auto-Updater & Companion Mod Service
│   │   ├── overlay/         # OSR Offscreen Window, WebSocket Bridge, JBR & Relaunch Manager
│   │   ├── preload/         # Security contextBridge gateway
│   │   └── renderer/        # React 19 UI (Desktop Views, Tray UI, Frosted Glass Overlay)
│   ├── types/               # Skema Zod & kontrak TypeScript
│   ├── ui/                  # Komponen terminal TUI (Nordic Clean)
│   └── utils/               # Streaming SHA-1/512 hashing & utilities
├── assets/companion-mods/   # 8 pre-built Companion Mod JARs (Fabric/Forge/NeoForge)
├── docs/                    # Dokumentasi arsitektur C4, spesifikasi UX & panduan developer
└── tests/                   # 49 file pengujian Vitest (361 unit & integration tests)
```

Verifikasi kualitas lokal sebelum berkontribusi atau merilis:
```bash
npx tsc --noEmit
npm test
npm run build:all
```

> **Catatan Pengujian:** Pastikan jendela Minecraft sedang tertutup saat menjalankan `npm test` karena guard keamanan `assertMinecraftNotRunning` secara sengaja memblokir simulasi modifikasi berkas ketika proses game aktif.

---

## 🛡️ Lisensi, Atribusi (`Hafast2008`) & Ketentuan Fork (GNU GPL v3.0+)

Proyek **LoadModer** dan **LoadModer Companion** didistribusikan secara **100% Open Source** di bawah lisensi **[GNU General Public License v3.0 or later (`GPL-3.0-or-later`)](LICENSE)** beserta **Pasal 7 Ketentuan Atribusi Tambahan** (*Section 7 Additional Terms*). Detail hukum lengkap tersedia di [`LICENSE`](LICENSE) dan [`NOTICE`](NOTICE).

### Ketentuan Fork & Distribusi Sesuai Peraturan GNU GPL v3.0 yang Berlaku:
1. **Kebebasan Fork & Kewajiban Copyleft (Pasal 4, 5, 6):** Siapa pun bebas melakukan *fork*, memodifikasi, dan mendistribusikan ulang proyek ini tanpa izin awal—dengan syarat setiap *fork*, modifikasi, *re-build* JAR, atau installer yang didistribusikan **wajib tetap berlisensi `GPL-3.0-or-later`** dan menyediakan seluruh *Corresponding Source Code*-nya ke publik (dilarang mengubah menjadi *closed-source*).
2. **Atribusi Pencipta Asli Wajib Dipertahankan (`Hafast2008`) (Pasal 7(b)):** Pemberitahuan hak cipta dan kredit pencipta asli **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)** serta tautan repositori asal (`https://github.com/2Hafast8/LoadModer`) **wajib tetap tercantum** pada `LICENSE`, `NOTICE`, dokumentasi, dan layar About/Credits aplikasi maupun mod.
3. **Penandaan Perubahan & Larangan Menyesatkan Identitas (Pasal 5(a), 7(c), 7(e)):** Setiap *fork* atau modifikasi **wajib mencantumkan keterangan bahwa berkas telah diubah beserta tanggalnya**, serta membedakan identitasnya agar tidak disalahartikan sebagai rilis resmi `Hafast2008`.
4. **Etika Komunitas (Sukarela):** Sesuai Pasal 7 & 10 GPLv3, tidak ada pembatasan tambahan di luar lisensi GPLv3; namun pengembang *fork* sangat dianjurkan membagikan tautan repositori publiknya di [GitHub Discussions](https://github.com/2Hafast8/LoadModer/discussions) atau [Issues](https://github.com/2Hafast8/LoadModer/issues).

---

<div align="center">

Dikembangkan oleh **[Hafast2008 (Hafiz Noval Rianto)](https://github.com/2Hafast8)**  
Website Resmi: **[loadmoder.crft.my.id](https://loadmoder.crft.my.id/)** • [Laporkan Bug / Daftarkan Fork](https://github.com/2Hafast8/LoadModer/issues)

</div>
