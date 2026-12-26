# LoadModer Official Website (`gh-pages`)

Branch **`gh-pages`** adalah *orphan branch* yang didedikasikan khusus untuk menampung situs landing page resmi **LoadModer** yang dipublikasikan secara otomatis melalui **GitHub Pages**.

---

## 1. Informasi Branch & Website

### Peta 4 Branch Repositori LoadModer

| Branch | Peran | URL / Trigger | Catatan |
| :--- | :--- | :--- | :--- |
| **`gh-pages`** *(branch ini)* | Situs web statis resmi LoadModer (`v2.14.0`) | `https://loadmoder.crft.my.id` | *Orphan branch*, terisolasi penuh dari kode aplikasi |
| **`main`** | Rilis stabil aplikasi Desktop & CLI | Tag `v*` → `release.yml` | `README.md` khusus pengguna akhir & link unduhan |
| **`dev`** | Integrasi fitur, bugfix, & tes otomatis | Push/PR → `ci.yml` | `README.md` khusus developer & arsitektur sistem |
| **`mc-mod`** | Sumber Java **LoadModer Companion Mod** (10 target) | Tag `mod-v*` → `build-mod.yml` | Dikelola via `git worktree` terpisah |

### Ringkasan Website Live
- **Domain Utama (Custom Domain):** `https://loadmoder.crft.my.id/`
- **URL Fallback GitHub Pages:** `https://2hafast8.github.io/LoadModer/`
- **Versi yang Ditampilkan:** LoadModer **`v2.14.0`** & Companion Mod **`v2.0.0`** (10 target MC `1.20.1`–`26.4.1`, `438` tes lulus)
- **Teknologi:** HTML5 + CSS3 + Vanilla JS statis murni tanpa bundler (`.nojekyll` aktif agar seluruh berkas dilayani apa adanya oleh GitHub Pages).
- **Lisensi:** **`GPL-3.0-or-later`** — pencipta asli **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)**.

### Struktur Direktori Branch `gh-pages`
```text
gh-pages/
├── index.html          # Halaman utama (Hero, Demo Interaktif, Fitur, Launcher, Instalasi, FAQ)
├── styles.css          # Token warna Obsidian/Emerald/Frost, layout responsif & animasi
├── app.js              # Simulasi Desktop/CLI/Bisect/DAG, scrollspy, spotlight, lightbox & FAQ
├── CNAME               # Konfigurasi custom domain (loadmoder.crft.my.id)
├── .nojekyll           # Nonaktifkan pemrosesan Jekyll GitHub Pages
├── README.md           # Informasi branch & tutorial kustomisasi ini
└── assets/
    ├── icon.png & favicon*   # Logo & ikon aplikasi LoadModer
    ├── site.webmanifest      # Web app manifest
    ├── mc/                   # Tekstur SVG piksel prosedural (deepslate-moss, deepslate-ore, obsidian)
    ├── icons/                # 18 ikon SVG 16x16 (palet Obsidian, Emerald, & Frost Cyan)
    └── media/                # Tangkapan layar asli (app-desktop, app-overlay, app-cli) & latar Nordic (hero-bg, photo-band)
```

---

## 2. Tutorial Mengubah & Mengkustomisasi GitHub Pages

### A. Mengganti atau Menghapus Custom Domain (`CNAME`)
Saat ini situs terhubung ke domain `loadmoder.crft.my.id` melalui berkas `CNAME`.

#### 1. Mengganti ke Domain Baru
1. Ubah isi berkas **`CNAME`** di root branch ini menjadi domain baru Anda (1 baris saja, tanpa `https://` atau `/` di akhir), misalnya:
   ```text
   loadmoder.example.com
   ```
2. Atur DNS record di panel registrar domain Anda:
   - **Apex Domain** (`example.com`), tambahkan 4 DNS record tipe **`A`**:
     - `185.199.108.153`
     - `185.199.109.153`
     - `185.199.110.153`
     - `185.199.111.153`
   - **Subdomain** (`www.example.com` atau `loadmoder.example.com`), tambahkan DNS record tipe **`CNAME`**:
     - Target: `2hafast8.github.io`
3. Buka menu **Settings → Pages** di repositori GitHub:
   - Pastikan **Source** mengarah ke branch **`gh-pages`** dan folder **`/ (root)`**.
   - Tunggu propagasi DNS & penerbitan sertifikat TLS, lalu centang **Enforce HTTPS**.

#### 2. Kembali ke Domain Bawaan GitHub (`github.io`)
1. Hapus berkas `CNAME` dari branch `gh-pages`.
2. Hapus nilai *Custom domain* di **Settings → Pages** dan simpan.
3. Situs otomatis kembali dapat diakses di **`https://2hafast8.github.io/LoadModer/`**.

---

### B. Mengubah Konten, Tautan Rilis, Tema, & Aset

| Ingin Mengubah | Berkas Target | Panduan Singkat |
| :--- | :--- | :--- |
| **Versi, teks, & link download `.exe`** | `index.html` | Perbarui nomor `v2.14.0`, link `releases/download/...`, jumlah tes (`438`), dan tabel kompatibilitas |
| **Palet warna & font** | `styles.css` | Ubah CSS variables di `:root` (`--color-paper*`, `--em-*`, `--frost`, `--font-display`, `--font-pixel`, `--font-mono`, `--font-body`) |
| **Gambar latar & ilustrasi kartu** | `assets/media/` | Ganti `hero-bg.jpg`, `photo-band.jpg`, `card-overlay.jpg`, atau `card-desktop.jpg` dengan nama file yang sama |
| **Ikon piksel & tekstur strip** | `assets/icons/`, `assets/mc/` | Ganti berkas `.svg` dengan menjaga ukuran/viewBox (`16x16` untuk ikon, `32x14` / `32x32` untuk tekstur) |
| **Perilaku salin / FAQ / animasi** | `app.js` | Sesuaikan teks `"Tersalin!"`, durasi count-up, atau threshold `IntersectionObserver` |

> **Penting:** Pastikan file **`.nojekyll`** tetap ada di root branch dan gunakan path relatif (`assets/...`) agar situs berfungsi baik di custom domain maupun di URL fallback `2hafast8.github.io/LoadModer/`.

---

### C. Alur Edit Aman Menggunakan `git worktree` (Disarankan)

Agar perubahan website tidak mengganggu branch kerja `dev` atau `main`, gunakan `git worktree`:

```bash
# 1. Buat folder kerja sementara untuk branch gh-pages
git worktree add ../LoadModer-ghpages gh-pages
cd ../LoadModer-ghpages

# 2. Preview lokal di browser sebelum push
npx serve .
# atau menggunakan Python 3:
python -m http.server 8080

# 3. Simpan & deploy perubahan ke GitHub Pages
git add -A
git commit -m "docs(website): update content"
git push origin gh-pages

# 4. Bersihkan worktree sementara setelah selesai
cd ../LoadModer
git worktree remove ../LoadModer-ghpages
```

Perubahan biasanya aktif di `https://loadmoder.crft.my.id/` dalam 1–2 menit setelah `git push origin gh-pages`.
