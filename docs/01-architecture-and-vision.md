# 01: Arsitektur dan Visi Sistem LoadModer

Dokumen ini menjelaskan arsitektur perangkat lunak, batas modular, alur data, dan mekanisme komunikasi API pada LoadModer (`lm`).

---

## 1. Visi dan Masalah yang Diselesaikan

Pengelolaan mod Minecraft konvensional memiliki beberapa masalah praktis:
1. **Launcher GUI Berat**: Membutuhkan resource sistem tinggi dan tidak dapat dijalankan di terminal headless atau server VPS.
2. **Pemasangan Manual**: Menyalin file `.jar` secara manual ke folder `mods/` rentan kesalahan versi, tidak mendeteksi library dependensi wajib, dan meninggalkan file usang tak terpakai saat mod dihapus.
3. **Konflik Multi-Versi**: Berpindah versi Minecraft dalam instance yang sama sering mencampurkan file `.jar` dari versi berbeda yang menyebabkan game crash saat startup.

LoadModer menyelesaikan masalah ini dengan pendekatan package manager modern:
* **Eksekusi Cepat**: Berbasis Node.js 20+ native fetch tanpa runtime berat.
* **Pendeteksi Otomatis**: Memindai direktori launcher Minecraft di komputer pengguna.
* **Resolusi Dependensi**: Mendeteksi dan mengunduh library yang diwajibkan secara otomatis sesuai loader dan versi Minecraft aktif.
* **Isolasi State dan Profil**: Mengarsipkan file mod per kombinasi versi game dan loader dalam snapshot lokal (`.loadmoder/snapshots/`).
* **Deterministik**: Mencatat relasi modul pada lockfile (`loadmoder.lock.json`) untuk mencegah duplikasi dan membersihkan dependensi yatim (*orphan pruning*).
* **Multi-Interface**: Menyediakan antarmuka terminal (CLI & TUI) serta aplikasi desktop grafis (Electron & React 19) dengan installer drag-and-drop.

---

## 2. Arsitektur Berlapis (Layered Architecture)

Sistem dibagi menjadi empat lapisan dengan pemisahan tanggung jawab yang tegas:

```
┌────────────────────────────────────────────────────────────────────────┐
│                   PRESENTATION LAYER (MULTI-INTERFACE)                 │
│  Desktop GUI (Electron 32 + React 19) │ Interactive TUI Dashboard (lm) │
│  Commander CLI Router (Direct Args)   │ IPC Preload Security Gateway   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                    APPLICATION / ORCHESTRATION LAYER                   │
│   Install Orchestrator │ Update Engine │ Bisect Runner │ Watch Engine  │
│   Local Archive Router │ Log Analyzer  │ Modpack Export Coordinator    │
└───────────────────┬───────────────────────────────┬────────────────────┘
                    │                               │
┌───────────────────▼───────────────┐   ┌───────────▼────────────────────┐
│        CORE DOMAIN ENGINES        │   │    INSTANCE & STATE DOMAIN     │
│ • Modpack Engine (Unpack/Export)  │   │ • Launcher Auto-Discovery      │
│ • Dependency Resolver & DAG Graph │   │ • Lockfile Manager (.lock.json)│
│ • Dynamic Minecraft Versions API  │   │ • Profile Snapshot Manager     │
│ • Environment Filter (Client/Srv) │   │ • Mod Disabler (.disabled)     │
│ • Local File Drag-Drop Installer  │   │ • Crash Log Pattern Analyzer   │
└───────────────────┬───────────────┘   └───────────┬────────────────────┘
                    │                               │
┌───────────────────▼───────────────────────────────▼────────────────────┐
│                  INFRASTRUCTURE & ADAPTER LAYER                        │
│   Modrinth API Client (v2) │ Parallel Download Pool │ Streaming Crypto│
│   (Node:Fetch + RateLimit) │ (p-limit Concurrency)  │ (Node:Crypto)   │
└────────────────────────────────────────────────────────────────────────┘
```

### A. Presentation Layer (Multi-Interface)
* **Desktop GUI (Electron + React 19)**: Antarmuka jendela modern dengan drag-and-drop installer, inspeksi otomatis berkas arsip ZIP, visualisasi crash log, filter pencarian instan, dan dukungan dwibahasa (ID/EN).
* **Interactive Dashboard TUI (`lm` / `lm home`)**: Antarmuka berbasis menu interaktif `@inquirer/prompts` dengan kontrol panah (`↑`/`↓`) atau vim-keys (`j`/`k`).
* **Direct Command Router (`commander`)**: Parser CLI langsung (`lm install`, `lm search`, `lm profile`, `lm bisect`).
* **Komponen Visual**: Header banner Nordic Clean (`src/ui/theme.ts`), kartu ringkasan (`boxen`), dan tabel status (`cli-table3`).

### B. Application & Orchestration Layer
* Mengoordinasikan alur operasi:
  1. Menentukan jenis target (mod biasa, modpack `.mrpack`, shader, atau resource pack).
  2. Memverifikasi kompatibilitas terhadap profil aktif pengguna.
  3. Memanggil *Automatic Dependency Resolver* untuk library prasyarat.
  4. Menyimpan perubahan ke `loadmoder.lock.json` dan snapshot profil.

### C. Core Domain Engines
* **Dynamic Minecraft Versions Engine** (`src/core/minecraft/versions.ts`):
  Mengambil daftar versi rilis resmi Minecraft ($\ge$ 1.16) langsung dari endpoint Modrinth API, mengurutkan secara semantik, dan menyimpannya dalam cache lokal (TTL 1 jam) dengan fallback offline.
* **Automatic Dependency Resolver** (`src/core/dependency/resolver.ts`):
  Mendeteksi library yang dibutuhkan melalui metadata resmi API Modrinth dan parsing deskripsi mod, lalu mengunduh versi yang cocok untuk loader dan versi game aktif.
* **Modpack Engine** (`src/core/modpack/unpacker.ts` & `src/core/modpack/exporter.ts`):
  Membaca dan mengekstrak berkas `.mrpack`, memvalidasi manifest `modrinth.index.json` via Zod, memproses folder `overrides/`, memfilter komponen sesuai target `client` atau `server`, serta mengekspor modpack dari instance lokal ke format `.mrpack` atau `.zip`.
* **Local Archive Installer** (`src/core/instance/localInstaller.ts`):
  Memeriksa isi arsip lokal (apakah mod `.jar`, shader pack dengan folder `shaders/`, resource pack dengan `pack.mcmeta`, atau modpack dengan `modrinth.index.json`) lalu mendistribusikannya ke direktori target yang benar.
* **Crash Log Analyzer** (`src/core/troubleshoot/logAnalyzer.ts`):
  Memindai `latest.log` atau berkas crash report Minecraft untuk mendeteksi mod penyebab error menggunakan pattern matching regex.
* **Modpack Profile Vault & Baseline Manager** (`src/core/modpack/profileManager.ts` & `src/core/modpack/baselineManager.ts`):
  Mengisolasi profil modpack ke dalam brankas `.loadmoder/profiles/<id>/` pada setiap wadah client, mencadangkan kondisi asli wadah ke baseline permanen (`.loadmoder/baseline/`), dan memfasilitasi pertukaran modpack tanpa unduh ulang.
* **Profile Snapshot Manager** (`src/core/profile/snapshotManager.ts`):
  Mengarsipkan dan memulihkan berkas mod ke folder snapshot saat pengguna berganti konfigurasi via `lm profile switch`.
* **Dependency DAG & Lockfile Manager** (`src/core/dependency/graph.ts`):
  Mencatat Directed Acyclic Graph (DAG) di `loadmoder.lock.json`, menghitung relasi referensi (`dependedBy`), dan membersihkan dependensi yang tidak lagi terpakai saat mod induk dihapus via `lm remove --prune`.

### D. Infrastructure & Adapter Layer
* **Modrinth API Client** (`src/api/client.ts`):
  Klien HTTP resmi Modrinth API v2 (`https://api.modrinth.com/v2`), mematuhi kuota rate limit (300 req/menit), menyertakan header `User-Agent` terstruktur, dan menangani HTTP `429` via retry backoff.
* **Parallel Download Pool**:
  Mengatur antrean unduhan multi-berkas dengan pembatas konkurensi `p-limit` (default: 4 koneksi simultan).
* **Streaming I/O & Crypto** (`src/utils/crypto.ts`):
  Menghitung hash SHA-1 dan SHA-512 secara streaming saat file dialirkan ke disk.

---

## 3. Alur Data Pemasangan Mod (Data Flow)

```mermaid
sequenceDiagram
    autonumber
    actor User as Pengguna (CLI / GUI)
    participant Presentation as Presentation Layer
    participant Orch as Install Orchestrator
    participant Prof as Profile / Instance State
    participant Resolver as Dependency Resolver
    participant API as Modrinth API v2
    participant CDN as Modrinth CDN
    participant Lock as Lockfile Manager
    participant FS as Local File System (mods/)

    User->>Presentation: Pasang mod (misal: "sodium")
    Presentation->>Prof: Ambil versi MC & loader profil aktif
    Prof-->>Presentation: Instance Aktif: 1.21.1 / Fabric
    Presentation->>Orch: Pasang "sodium" (1.21.1, fabric)
    Orch->>API: GET /v2/project/sodium/version
    API-->>Orch: Versi rilis yang kompatibel + Berkas utama
    
    rect rgb(235, 245, 255)
        note over Orch,Resolver: Resolusi Dependensi Otomatis
        Orch->>Resolver: Analisis dependensi wajib dari versi & proyek
        Resolver->>API: Periksa dependensi API + Parsing teks deskripsi
        Resolver->>FS: Periksa apakah file library sudah ada di folder mods/
        Resolver-->>Orch: Daftar library yang harus diunduh (misal: fabric-api)
    end

    Orch->>Presentation: Tampilkan ringkasan unduhan
    par Unduh Paralel (p-limit)
        Orch->>CDN: Unduh file sodium ke sodium.jar.part
        CDN-->>FS: Tulis chunk ke disk
        Orch->>CDN: Unduh file fabric-api ke fabric-api.jar.part
        CDN-->>FS: Tulis chunk ke disk
    end

    Orch->>FS: Verifikasi SHA-512 & Rename atomik .part -> .jar
    Orch->>Lock: Perbarui loadmoder.lock.json (catat root & dependensi)
    Lock-->>FS: Tulis lockfile baru
    Orch->>Prof: Perbarui snapshot profil aktif
    Orch->>Presentation: Selesai
    Presentation-->>User: Tampilkan konfirmasi sukses
```

---

## 4. Keamanan, Integritas Berkas, dan Manajemen API

### A. Kebijakan Header User-Agent
Setiap permintaan HTTP menyertakan header `User-Agent` terstruktur:
```text
User-Agent: hafiznovelrianto/loadmoder/2.13.0 (contact@example.com)
```
Informasi kontak dapat ditentukan pengguna melalui variabel lingkungan `LOADMODER_CONTACT`.

### B. Penanganan Rate-Limit
Modrinth membatasi permintaan hingga 300 req/menit per IP:
1. Klien membaca header `X-Ratelimit-Remaining` dan `X-Ratelimit-Reset`.
2. Jika menerima HTTP `429 Too Many Requests`, klien membaca waktu tunggu dari header `X-Ratelimit-Reset` (+ buffer 250ms), lalu mengulang permintaan hingga maksimal 3 kali.
3. Operasi pembaruan massal memanfaatkan endpoint batch:
   - `POST /v2/version_files`: Mengecek ratusan hash file lokal dalam 1 request.
   - `POST /v2/version_files/update`: Mengecek pembaruan seluruh mod sekaligus.
   - `GET /v2/projects?ids=[...]`: Mengambil metadata banyak mod dalam 1 request.

### C. Integritas Unduhan
* Berkas sementara diunduh dengan ekstensi `.part`.
* Checksum SHA-512 diverifikasi secara streaming setelah unduhan selesai.
* Jika checksum tidak cocok, berkas `.part` langsung dihapus dan operasi dibatalkan.
* Berkas hanya diubah namanya menjadi `.jar` setelah checksum diverifikasi valid.
