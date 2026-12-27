# LoadModer: AI Coding Agent Guidelines (`AGENTS.md`)

This document defines architectural boundaries, quality standards, testing protocols, and engineering practices for AI coding agents operating on **LoadModer**.

---

## 1. Project Overview & Architecture

LoadModer (`lm`) is a standalone TypeScript CLI/TUI application for managing Minecraft mods, modpacks (`.mrpack`), shaders, and resource packs via Modrinth API v2.

### Module Boundaries
```text
src/
├── api/          # Modrinth API v2 client, rate-limit backoff, memory cache
├── commands/     # Commander action handlers (CLI presentation logic)
├── core/         # Pure domain logic (isolated from terminal/UI prompts)
│   ├── dependency/   # Directed Acyclic Graph (DAG), resolver, orphan pruning
│   ├── instance/     # Launcher auto-discovery, persistent config manager
│   ├── minecraft/    # Dynamic version fetching, semver-like comparator, cache
│   ├── modpack/      # .mrpack streaming unpacker, Zod validation, overrides
│   ├── profile/      # Version isolation snapshot manager, file migration
│   ├── troubleshoot/ # Mod disabler, binary search crash bisect engine
│   └── watcher/      # Real-time directory monitor (node:fs watch)
├── desktop/      # Electron Desktop GUI, System Tray & OSR In-Game Overlay
│   ├── main/         # Electron main process, IPC handlers, auto-updater, companion installer
│   ├── overlay/      # OSR Offscreen renderer, WS bridge server, JBR & relaunch manager
│   ├── preload/      # contextBridge security gateway
│   └── renderer/     # React 19 UI (Desktop Views, TrayMenuApp, OverlayApp)
├── types/        # Zod schemas and TypeScript interfaces (single source of truth)
├── ui/           # Terminal UI, Inquirer menus, Clack prompts, Nordic theme
└── utils/        # Streaming SHA-1/SHA-512 hashing, formatters, markdown viewer
```

### Core Architectural Rules
1. **Domain Decoupling:** Modules in `src/core/` must NEVER import UI libraries (`@clack/prompts`, `@inquirer/prompts`, `figlet`, `boxen`). Domain logic must be pure and testable without simulating terminal prompts.
2. **Atomic Writes:** All state-modifying disk operations (`config.json`, `loadmoder.lock.json`, snapshots) must use `write-file-atomic` to prevent file corruption during crashes or abrupt exits.
3. **Integrity Before Writes:** Remote files must be downloaded to temporary `.part` paths and verified against SHA-512 checksums before moving to final destinations.
4. **No External Databases:** LoadModer is a standalone client tool. State is stored locally in JSON files (`~/.loadmoder/config.json`, `<instance>/loadmoder.lock.json`). Do not introduce database drivers or background daemons.

---

## 2. Mandatory Task Execution Protocol (Wajib Sebelum Mulai Eksekusi & Pengerjaan)

Setiap kali pengguna memberikan tugas (permintaan fitur baru, perbaikan bug, refactoring, optimasi, atau modifikasi sistem apa pun), agen **WAJIB** menjalankan protokol pra-pengerjaan berikut secara berurutan:

### 1. Eksplorasi Read-Only & Penyusunan Walkthrough Rencana Pengerjaan
- **Eksplorasi Awal (Hanya Read-Only):** Agen diperbolehkan membaca kode, menelusuri berkas, memeriksa dependensi, dan menginspeksi alur eksekusi tanpa mengubah kode sumber (*write operations*).
- **Wajib Buat Berkas Walkthrough (`walkthrough-*.md`):** Sebelum menulis baris kode pertama atau mengedit berkas apa pun, agen wajib menyusun dokumen walkthrough/rencana kerja terperinci yang mencakup:
  1. **Tujuan & Ruang Lingkup Pengerjaan:** Analisis akar masalah (untuk bug) atau spesifikasi kebutuhan (untuk fitur).
  2. **Rencana Arsitektur & Daftar Berkas:** Rincian berkas mana saja yang akan dibuat, diubah, atau dihapus beserta alasannya, dengan tetap mematuhi batasan modul (`core/` decoupled dari UI, atomic writes, dsb.).
  3. **Rencana Pengujian & Verifikasi:** Strategi pengujian unit/integrasi untuk memastikan fungsi baru berjalan dan 440+ pengujian yang ada tidak mengalami regresi.
- **Standar Bahasa Walkthrough (Ramah Pengguna seperti ke Anak Kecil + Akurat untuk Agen):**
  - Setiap walkthrough **WAJIB** menggunakan struktur dua-lapis pada setiap bagian utama:
    1. **Penjelasan Sederhana untuk Pengguna:** Jelaskan masalah, cara kerja solusi, dan gambaran hasilnya dengan bahasa sehari-hari yang ringan, analogi sederhana (seolah menjelaskan ke junior dev).
    2. **Detail Teknis Presisi untuk Agen:** Tetap sertakan nama berkas (`file://`), simbol, tipe/protokol, aturan modul, dan perintah pengujian yang jelas secara terstruktur sehingga agen bisa mengeksekusi implementasi tanpa menebak-nebak.

### 2. Meminta Persetujuan Eksplisit Pengguna (Wajib Tunggu Konfirmasi)
- **Larangan Keras Eksekusi Dini:** **DILARANG KERAS** mulai menulis kode, mengedit berkas, menghapus berkas, atau mengeksekusi perintah modifikasi disk sebelum pengguna meninjau dokumen walkthrough dan memberikan persetujuan eksplisit (misal: menekan tombol *Proceed* atau memberikan konfirmasi teks).
- Sajikan tautan berkas walkthrough secara langsung dalam balasan obrolan dan soroti keputusan kunci yang memerlukan masukan pengguna.

### 3. Mulai Eksekusi & Pengerjaan
- Setelah dan **hanya setelah** pengguna memberikan persetujuan, barulah agen diizinkan mulai mengedit kode dan mengeksekusi implementasi sesuai rencana yang telah disepakati.
- Jika di tengah pengerjaan muncul kendala teknis tak terduga yang membutuhkan perubahan rencana arsitektur secara drastis, agen wajib berhenti sejenak, memperbarui walkthrough, dan meminta konfirmasi ulang sebelum melanjutkan.

---

## 3. Verification Protocol (Mandatory Before Submitting Work)

Whenever code or tests are modified, execute the following commands in order:

```bash
# 1. Type-checking validation (must exit with 0 errors)
npx tsc --noEmit

# 2. Run full test suite (all tests must pass)
npm test

# 3. Build bundle validation (must succeed without esbuild warnings)
npm run build
```

Never report a task as complete if any test or type check fails.

---

## 4. Anti-Slop & Code Quality Rules

Follow the guidelines in `.agent/skills/`:
- **No Useless Comments (`antislop-code`):** Do not write comments that narrate syntax (e.g. `// increment count`, `// return result`). Only document non-obvious engineering decisions, constraints, or subtle edge cases.
- **No Speculative Abstractions (`clean-code`):** Do not create unnecessary wrapper classes, redundant helper utilities, or generic interfaces for single-use functions.
- **Concise Copy (`antislop-copywriting`):** In terminal messages, error logs, and documentation, avoid AI buzzwords (*"seamless"*, *"elevate"*, *"robust"*, *"revolutionary"*, *"game-changer"*). Write direct, factual, and actionable sentences.
- **Consistent Terminal UI (`antislop-ui`):** Use the established Nordic Clean palette (`src/ui/theme.ts`). Do not invent ad-hoc colors or add excessive decorative borders.

---

## 5. Agent Skills Catalog

LoadModer maintains 18 specialized engineering skills located in `.agent/skills/`. For full descriptions, consult [`docs/SKILL.md`](docs/SKILL.md):

- **Architecture:** `software-architecture`, `system-design`, `backend-patterns`, `c4-code`
- **Code Hygiene & Anti-Slop:** `antislop`, `antislop-code`, `antislop-copywriting`, `antislop-human`, `antislop-ui`, `clean-code`
- **Quality & Performance:** `code-review`, `performance-optimization`, `backend-security-coder`, `git-workflow`
- **TypeScript & Scaffolding:** `javascript-pro`, `javascript-typescript-typescript-scaffold`

---

## 6. Mandatory Pre-Push Protocol (Wajib Sebelum Melakukan Git Push)

Setiap kali pengguna meminta untuk melakukan `git push` (baik ke branch `dev`, `main`, maupun branch lainnya), agen **WAJIB** menyelesaikan dan memverifikasi langkah-langkah persiapan berikut secara berurutan:

### 1. Walkthrough & Konfirmasi Pengguna (Hal Utama & Wajib Pertama)
- **Prioritas Utama:** Selalu buat berkas walkthrough terperinci (`walkthrough-*.md`) sebelum melakukan tindakan signifikan atau persiapan rilis akhir.
- **Transparansi Pengerjaan:** Walkthrough wajib merangkum seluruh perubahan kode, berkas yang dimodifikasi, hasil pengujian, dan rencana rilis secara jelas.
- **Wajib Tunggu Konfirmasi:** **Dilarang keras** mengeksekusi git push, sinkronisasi branch, atau pembuatan git tag sebelum pengguna meninjau walkthrough dan memberikan konfirmasi/persetujuan eksplisit.

### 2. Persiapan & Penyesuaian Versi Aplikasi (SemVer)
- Evaluasi seluruh perubahan dan commit yang dibuat sejak rilis sebelumnya.
- Naikkan nomor versi aplikasi (`MAJOR.MINOR.PATCH`) secara konsisten pada:
  - `package.json` (`"version"`)
  - `package-lock.json` (`"version"`)
  - `src/constants.ts` (`APP_VERSION`)
- Pastikan versi baru dan rincian perubahannya terdokumentasi di [`CHANGELOG.md`](CHANGELOG.md) mengikuti standar *Keep a Changelog*.

### 3. Pembaruan Menyeluruh Seluruh Berkas Markdown (`.md`)
- Periksa dan perbarui semua berkas dokumentasi markdown:
  - [`README.md`](README.md): pastikan petunjuk instalasi, badge status/test, ringkasan fitur, dan panduan penggunaan selalu akurat.
  - [`CHANGELOG.md`](CHANGELOG.md): pastikan rilis baru memiliki catatan perubahan yang lengkap (Added, Changed, Fixed, Security).
  - Folder `docs/` (`docs/*.md`): pastikan dokumen spesifikasi arsitektur, tech stack, UX/UI, dan panduan launcher selaras dengan kode nyata.
  - **Standar Bahasa Inggris Permanen:** Seluruh berkas `README.md` di setiap branch (`dev`, `main`, `mc-mod`, `gh-pages`) serta seluruh konten website resmi `gh-pages` (`loadmoder.crft.my.id`) **WAJIB** ditulis dan dipelihara dalam **Bahasa Inggris**.
- **Dilarang keras** melakukan push dengan dokumentasi yang tertinggal atau bertentangan dengan implementasi kode (*out-of-sync*).

### 4. Eksekusi Protokol Verifikasi (0 Toleransi Kegagalan)
Jalankan urutan perintah verifikasi berikut hingga seluruhnya sukses (exit code 0):
```bash
# 1. Type-checking (wajib exit code 0)
npx tsc --noEmit

# 2. Test suite lengkap (seluruh unit & integration tests wajib lulus)
npm test

# 3. Kompilasi bundle distribusi (wajib sukses tanpa warning/error)
npm run build:all

# 4. Validasi tarball paket distribusi (pastikan whitelist 'files' bersih)
npm pack --dry-run
```

### 5. Eksekusi Push & Publikasi Rilis Otomatis (GitHub Release Trigger)
Setelah pengguna memberikan konfirmasi untuk melakukan push, lakukan eksekusi rilis secara berurutan:
1. **Sinkronisasi Branch**:
   - Pastikan commit rilis berada di branch `dev` dan di-*fast-forward merge* ke branch `main`.
2. **Push Branch ke Remote**:
   ```bash
   git push origin dev
   git push origin main
   ```
3. **Pembuatan dan Pengiriman Git Tag Rilis**:
   - Buat tag versi dengan format `v<MAJOR.MINOR.PATCH>` mengacu pada versi yang baru dinaikkan:
   ```bash
   git tag v<version>
   git push origin v<version>
   ```
   - **Tujuan Wajib**: Push tag `v*` ini secara otomatis memicu GitHub Actions CI/CD (`.github/workflows/release.yml`) untuk mengompilasi installer Windows (`LoadModer-Setup-<version>.exe` dan `LoadModer-<version>-Portable.exe`), menghasilkan checksum SHA-256, dan menerbitkan rilis baru di GitHub Releases sehingga seluruh pengguna dapat langsung mengunduh/memperbarui aplikasi.

### 6. Standar Catatan Rilis GitHub (GitHub Release Notes)
Agar rilis di GitHub selalu informatif dan tidak menampilkan template kosong:
1. **Otomasi CI/CD Workflow**: Workflow `.github/workflows/release.yml` secara otomatis mengekstrak rincian versi dari `CHANGELOG.md` dan menyematkan tabel unduhan binary (`LoadModer-Setup-<version>.exe`, `LoadModer-<version>-Portable.exe`, dan `SHA256SUMS.txt`) ke dalam deskripsi rilis GitHub.
2. **Penyajian Teks Rilis**: Setiap kali push tag selesai, agen **WAJIB** menyajikan format teks catatan rilis yang lengkap (Highlights fitur terperinci, tabel berkas unduhan Windows, kontributor, dan tautan compare changelog) dalam balasan percakapan untuk memudahkan pengguna menyalin atau menyesuaikan rilis di GitHub.


