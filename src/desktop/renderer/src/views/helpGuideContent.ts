export type HelpLanguage = 'id' | 'en';

export interface PowerProfileMatrixRow {
  id: 'eco' | 'balanced' | 'high-end' | 'custom';
  label: string;
  targetHardware: string;
  windowBehavior: string;
  visualAndOsr: string;
  smtcAndHeavy: string;
  whenToUse: string;
}

export interface CustomTuningRecipe {
  id: string;
  title: string;
  badge: string;
  targetSpec: string;
  summary: string;
  settings: Array<{ control: string; value: string; reason: string }>;
}

export interface PerformanceControlEntry {
  id: string;
  name: string;
  impacts: Array<'FPS' | 'RAM' | 'GPU' | 'CPU'>;
  whatItDoes: string;
  impactDetail: string;
  recommendation: string;
}

export interface OverlaySubsystemGuide {
  id: string;
  badge: string;
  title: string;
  summary: string;
  details: string[];
}

export interface ExtendedFaqItem {
  id: string;
  category: 'performance' | 'overlay' | 'crash' | 'mods' | 'launcher' | 'antivirus';
  title: string;
  summary: string;
  solution: string;
  tags: string[];
}

export interface HelpGuideBundle {
  powerMatrix: PowerProfileMatrixRow[];
  customRecipes: CustomTuningRecipe[];
  controlDictionary: PerformanceControlEntry[];
  companionConfigTips: Array<{ tab: string; tip: string }>;
  overlaySystems: OverlaySubsystemGuide[];
  faqs: ExtendedFaqItem[];
}

const GUIDE_ID: HelpGuideBundle = {
  powerMatrix: [
    {
      id: 'eco',
      label: 'Ultra-Light (iGPU)',
      targetHardware: 'Laptop iGPU (Intel Iris Xe / UHD / AMD Radeon) atau RAM 8–16 GB',
      windowBehavior: 'Auto-Hibernate Launcher ON • Idle Unload Overlay 30 detik • Mode Auto (Native di Borderless)',
      visualAndOsr: 'Blur & Animasi MATI • Kunci OSR DPR <= 1.0 • Skala OSR 0.75x',
      smtcAndHeavy: 'Litematica default 2D • Lirik 3D OFF • SMTC On-Demand • Recorder 30 FPS / 6 Mbps',
      whenToUse: 'Pilihan utama untuk laptop tanpa GPU diskrit atau saat ingin pemakaian RAM & CPU paling rendah.',
    },
    {
      id: 'balanced',
      label: 'Balanced',
      targetHardware: 'PC/Laptop GPU diskrit menengah (GTX 1650–RTX 4060 / RX 6600) & RAM 16 GB',
      windowBehavior: 'Auto-Hibernate Launcher ON • Idle Unload Overlay 60 detik • Mode Auto',
      visualAndOsr: 'Blur Otomatis • Kunci OSR DPR 1.25 • Skala OSR 0.85x',
      smtcAndHeavy: 'Litematica default 2D • Lirik 3D OFF • SMTC Persistent C# WinRT • Recorder 60 FPS / 10 Mbps',
      whenToUse: 'Keseimbangan terbaik antara respons buka Overlay cepat, visual kaca gelap rapi, dan FPS stabil.',
    },
    {
      id: 'high-end',
      label: 'Full (High-End)',
      targetHardware: 'PC Desktop GPU kuat (RTX 4070/5050+ / RX 7700+) & RAM >= 24–32 GB',
      windowBehavior: 'Auto-Hibernate OFF (tetap throttling saat tidak fokus) • Idle Unload OFF • VRAM OSR dilepas setelah 10d tertutup',
      visualAndOsr: 'Blur Penuh • OSR DPR maks 2.0 • Skala OSR 1.0x',
      smtcAndHeavy: 'Litematica default 3D • Lirik 3D OFF (bisa dinyalakan manual) • SMTC Persistent C# WinRT • Recorder 60 FPS / 14 Mbps',
      whenToUse: 'Untuk PC spek tinggi yang menginginkan buka-tutup Overlay instan dan visual penuh.',
    },
    {
      id: 'custom',
      label: 'Custom',
      targetHardware: 'Semua spesifikasi — aktif otomatis saat Anda mengubah salah satu sakelar manual',
      windowBehavior: 'Mengikuti setiap sakelar individual yang Anda atur (Hibernate, Idle Unload, Native/OSR)',
      visualAndOsr: 'Bebas memilih Blur, DPR <= 1.0, dan skala OSR 0.67x / 0.75x / 0.85x / 1.0x',
      smtcAndHeavy: 'Bebas mengatur Litematica, Lirik 3D, SMTC, Screenshot F2, dan override Auto-Compat per modul',
      whenToUse: 'Gunakan resep Custom di bawah ini jika ingin mencampur keunggulan profil tertentu (misal Full visual tapi tetap Idle Unload 30d).',
    },
  ],
  customRecipes: [
    {
      id: 'recipe-igpu',
      title: '1. Laptop iGPU / RAM 8–16 GB (Maksimal Ringan)',
      badge: 'iGPU / 8–16 GB',
      targetSpec: 'Intel Core i5 Gen 11–14 / Ryzen 5 iGPU, RAM 8–16 GB',
      summary: 'Memangkas beban RAM ~200–350 MB saat bermain dan mencegah shared memory iGPU terpakai oleh efek blur atau OSR.',
      settings: [
        { control: 'Mode Layar Minecraft + Render Overlay', value: 'Borderless/Windowed + Auto (Native)', reason: 'Menghindari pipeline OSR & upload tekstur OpenGL (0% beban OSR).' },
        { control: 'Auto-Hibernate Launcher', value: 'ON', reason: 'Menidurkan jendela utama Desktop saat game jalan (hemat ~200–350 MB RAM).' },
        { control: 'Idle Unload Overlay Window', value: '30 detik', reason: 'Melepas proses Chromium Overlay saat tidak dipakai lama.' },
        { control: 'Efek Visual (Blur)', value: 'Matikan Blur & Animasi', reason: 'backdrop-blur sangat berat pada iGPU.' },
        { control: 'Kualitas OSR (jika Fullscreen)', value: 'Kunci DPR <= 1.0 + Skala 0.67x / 0.75x', reason: 'Mengurangi ukuran bitmap yang disalin ke VRAM hingga >50%.' },
        { control: 'Litematica & Lirik 3D', value: '2D Layer Slice + Lirik 3D OFF', reason: 'Menghindari konteks WebGL 3D & pass render teks 3D di dunia game.' },
        { control: 'Windows SMTC Sync', value: 'On-Demand atau Mati', reason: '0 proses background musik saat tidak membuka tab Music.' },
      ],
    },
    {
      id: 'recipe-mid',
      title: '2. PC Mid-Range Gaming (RAM 16 GB, GTX/RTX Menengah)',
      badge: 'Mid-Range',
      targetSpec: 'GTX 1650 / RTX 3050–4060 / RX 6600, RAM 16 GB',
      summary: 'Menjaga FPS tetap tinggi pada shader ringan–menengah tanpa kehilangan kenyamanan akses cepat Overlay.',
      settings: [
        { control: 'Auto-Hibernate Launcher', value: 'ON', reason: 'Menyisakan lebih banyak RAM fisik untuk Minecraft + browser.' },
        { control: 'Idle Unload Overlay Window', value: '60 detik', reason: 'Tetap instan jika sering buka-tutup dalam 1 menit, hemat RAM saat main lama.' },
        { control: 'Mode Render Overlay', value: 'Auto', reason: 'Otomatis Native di Borderless, OSR hanya di Exclusive Fullscreen.' },
        { control: 'Efek Visual (Blur)', value: 'Otomatis', reason: 'Blur aktif normal dan otomatis mati bila FPS turun di bawah ambang.' },
        { control: 'Kualitas OSR', value: 'Kunci DPR <= 1.0 + Skala 0.75x atau 1.0x', reason: 'Tetap tajam di 1080p tanpa mengalikan resolusi DPI 125–150%.' },
        { control: 'Windows SMTC Sync', value: 'Persistent C# WinRT', reason: 'Helper native ~14 MB RAM, 0% CPU idle untuk kontrol Spotify/YouTube Music.' },
      ],
    },
    {
      id: 'recipe-shader-dh',
      title: '3. PC High-End + Shader Berat (BSL / Complementary) & Distant Horizons',
      badge: 'Shader Berat + DH',
      targetSpec: 'RTX 4060 Ti / 4070 / 5050+ / RX 7700+, RAM 16–32 GB',
      summary: 'Mencegah rebutan antrian GPU VRAM & stutter saat menjalankan shader berat + LOD jauh.',
      settings: [
        { control: 'Mode Render Overlay', value: 'Auto (Disarankan Minecraft Borderless)', reason: 'Di Borderless, Native Overlay tidak menyentuh OpenGL Minecraft sama sekali. Jika wajib Exclusive Fullscreen, VRAM OSR otomatis dilepas 10 detik setelah Overlay tutup.' },
        { control: 'Auto-Hibernate / Idle Unload', value: 'Hibernate ON atau Idle Unload 60 detik', reason: 'Menghilangkan seluruh beban proses GPU Chromium saat fokus main shader.' },
        { control: 'Lirik 3D & Pinned HUD', value: 'Lirik 3D OFF (pakai Floating 2D) + Pinned HUD seperlunya', reason: 'Pinned HUD 2D sudah memakai layout cache lock-free (0% alokasi per frame).' },
        { control: 'Companion In-Game (Tab Performa)', value: 'Direct Sub-Rect + Frame Queue 4', reason: 'Hanya mengunggah area piksel yang berubah ke GPU.' },
      ],
    },
    {
      id: 'recipe-pvp',
      title: '4. Competitive PvP / Benchmark FPS Murni (0% Overhead)',
      badge: 'Max FPS / PvP',
      targetSpec: 'Semua PC yang mengincar frametime & FPS 100% setara Vanilla/Sodium murni',
      summary: 'Mematikan seluruh proses Overlay & hook Mixin secara instan tanpa perlu mencopot Companion Mod.',
      settings: [
        { control: 'Master Kill Switch (Matikan Total Overlay)', value: 'OFF (Nonaktifkan Overlay)', reason: 'Memutus WebSocket, menutup window Overlay, dan menghentikan seluruh tick/render Mixin (~0% beban di Minecraft). Nyalakan lagi kapan saja tanpa restart!' },
        { control: 'Alternatif Ringan (Tetap Pakai FPS HUD)', value: 'Profil Ultra-Light + Matikan modul tak terpakai di Auto-Compat', reason: 'Biarkan hanya Pinned Telemetry HUD aktif; tutup semua watcher lain (SMTC Mati, Screenshot F2 OFF).' },
      ],
    },
    {
      id: 'recipe-streamer',
      title: '5. Streamer & Konten Kreator (OBS / Clean Capture)',
      badge: 'Streamer',
      targetSpec: 'Streaming Twitch / YouTube atau rekam konten gameplay bersih',
      summary: 'Menyembunyikan Overlay & koordinat sensitif dari penonton sambil tetap melihat Stream Chat in-game.',
      settings: [
        { control: 'Clean Capture (Media Hub)', value: 'ON', reason: 'Menggunakan Windows SetWindowDisplayAffinity agar Overlay tidak terekam OBS / Recorder.' },
        { control: 'Privacy Guard', value: 'ON (Sensor XYZ, Bioma, IP Server, World)', reason: 'Melindungi koordinat base & IP server privat di Pinned HUD maupun panel Overlay.' },
        { control: 'Stream Chat Pin', value: 'ON (mode Compact)', reason: 'Menampilkan live chat Twitch/YouTube langsung di pojok layar Minecraft.' },
        { control: 'Recorder FPS & Bitrate', value: '60 FPS / 10–14 Mbps (dGPU) atau 30 FPS / 6 Mbps (iGPU)', reason: 'Menjaga encoding tetap mulus tanpa menjatuhkan FPS game.' },
      ],
    },
  ],
  controlDictionary: [
    {
      id: 'ctrl-killswitch',
      name: '1. Master Kill Switch (Matikan Total Overlay)',
      impacts: ['FPS', 'RAM', 'GPU', 'CPU'],
      whatItDoes: 'Mematikan total seluruh sistem Overlay di Desktop (WebSocket, window Overlay, SMTC, Screenshot Watcher) dan menonaktifkan seluruh Mixin/reconnect di Companion Mod.',
      impactDetail: 'Menurunkan beban Overlay ke ~0% di Minecraft dan menjadikan LoadModer murni sebagai launcher/manajer mod biasa.',
      recommendation: 'Matikan sementara saat sedang benchmark FPS, main kompetitif, atau tidak butuh Overlay. Bisa dinyalakan ulang kapan saja dari Tray/Settings/In-Game Config tanpa restart Minecraft.',
    },
    {
      id: 'ctrl-profile',
      name: '2. Power Profile (Ultra-Light / Balanced / Full / Custom)',
      impacts: ['FPS', 'RAM', 'GPU', 'CPU'],
      whatItDoes: 'Preset satu klik yang mengatur seluruh sakelar performa sekaligus. Saat pertama kali dijalankan, LoadModer otomatis mendeteksi RAM & GPU Anda.',
      impactDetail: 'PC dengan iGPU atau RAM <= 16 GB otomatis memilih Ultra-Light; GPU diskrit >= 24 GB RAM memilih Full. Mengubah sakelar manual apa pun otomatis memindahkan status ke Custom.',
      recommendation: 'Mulai dari profil rekomendasi otomatis, lalu sesuaikan sakelar individual bila perlu.',
    },
    {
      id: 'ctrl-hibernate',
      name: '3. Auto-Hibernate Launcher (hibernateOnPlay)',
      impacts: ['RAM', 'CPU'],
      whatItDoes: 'Menghancurkan sementara jendela utama LoadModer Desktop 15 detik setelah diminimize ke tray atau saat Minecraft berjalan di latar depan.',
      impactDetail: 'Membebaskan ~200–350 MB RAM selama bermain. Saat ikon System Tray diklik, jendela utama dibuka ulang instan pada tab terakhir Anda.',
      recommendation: 'Aktifkan (ON) pada PC 8–16 GB RAM, atau bahkan di 32 GB RAM jika ingin beban latar belakang seminimal mungkin.',
    },
    {
      id: 'ctrl-idle-unload',
      name: '4. Idle Unload Overlay Window (Mati / 30d / 60d)',
      impacts: ['RAM', 'GPU'],
      whatItDoes: 'Menghancurkan proses Chromium jendela Overlay setelah tertutup selama 30 atau 60 detik (tidak berjalan bila Recorder atau Music lokal sedang aktif).',
      impactDetail: 'Membebaskan ~180–250 MB RAM & VRAM GPU saat bermain. Konsekuensinya ada jeda ~0.5–1 detik saat membuka Overlay pertama kali setelah unload.',
      recommendation: 'Pilih 30 detik di laptop iGPU/8–16 GB, 60 detik di PC menengah, atau Mati (Instan) di PC High-End jika ingin buka-tutup tanpa jeda.',
    },
    {
      id: 'ctrl-render-mode',
      name: '5. Mode Render Overlay (Auto / Paksa Native / Paksa OSR)',
      impacts: ['FPS', 'GPU', 'CPU'],
      whatItDoes: 'Menentukan cara Overlay ditampilkan: Native (jendela transparan Electron di atas Borderless/Windowed) vs OSR (rendering offscreen disalin ke tekstur OpenGL Minecraft untuk Exclusive Fullscreen).',
      impactDetail: 'Mode Native = 0% beban OSR/WebSocket piksel/upload tekstur OpenGL! Mode OSR hanya dibutuhkan jika Minecraft memakai Exclusive Fullscreen.',
      recommendation: 'Biarkan di "Auto". Jika ingin FPS tertinggi saat bermain dengan shader berat, jalankan Minecraft di mode Borderless Fullscreen agar otomatis memakai Native Overlay.',
    },
    {
      id: 'ctrl-blur',
      name: '6. Kurangi Efek Visual / Blur Mode (Otomatis / Ringan / Penuh)',
      impacts: ['GPU', 'FPS'],
      whatItDoes: 'Mengontrol efek kaca buram (backdrop-blur) dan transisi animasi di seluruh panel Overlay.',
      impactDetail: 'Efek backdrop-blur mengonsumsi bandwidth shader/compositor cukup besar di iGPU ketika Overlay terbuka.',
      recommendation: 'Pilih "Matikan Blur & Animasi" di iGPU, "Otomatis" di mid-range (otomatis nonaktif jika FPS rendah), atau "Penuh" di GPU diskrit kuat.',
    },
    {
      id: 'ctrl-osr-quality',
      name: '7. Kualitas OSR Exclusive Fullscreen (Kunci DPR <= 1.0 & Skala 0.67x–1.0x)',
      impacts: ['FPS', 'GPU', 'CPU'],
      whatItDoes: 'Hanya berpengaruh saat mode OSR (Exclusive Fullscreen). Mengunci Device Pixel Ratio (DPI Windows 125%/150% tidak memperbesar bitmap 2x lipat) dan mengatur skala resolusi render Overlay.',
      impactDetail: 'Kunci DPR <= 1.0 + Skala 0.75x memangkas jumlah piksel RGBA yang diunggah ke VRAM hingga 44–65% sehingga interaksi di Overlay jauh lebih responsif.',
      recommendation: 'Aktifkan Kunci DPR <= 1.0 pada layar Windows ber-DPI >100%. Gunakan 0.75x untuk iGPU/laptop, dan 1.0x untuk teks tertajam di dGPU.',
    },
    {
      id: 'ctrl-litematica',
      name: '8. Default Litematica Viewer (2D Layer Slice / 3D Preview / List Only)',
      impacts: ['GPU', 'RAM'],
      whatItDoes: 'Menentukan mode tampilan awal saat membuka skematik .litematic / .schem. Mode 3D memakai WebGL on-demand yang langsung di-dispose saat ditutup.',
      impactDetail: 'Mode 2D Layer Slice & List Only tidak pernah membuat konteks WebGL, sangat ringan di iGPU dan RAM terbatas.',
      recommendation: 'Pilih "2D Layer Slice" untuk iGPU/Balanced, "3D Preview" untuk dGPU, atau "List Only" jika hanya butuh daftar belanja material (Shulker/Stack).',
    },
    {
      id: 'ctrl-world3d',
      name: '9. Floating Lyrics 3D di Dunia Game (ON / OFF)',
      impacts: ['FPS', 'CPU'],
      whatItDoes: 'Menampilkan lirik lagu melayang dalam ruang 3D Minecraft (4 model arah kamera). Saat OFF, modul 3D dilewati dengan 1 pengecekan volatile (~0 ns) dan lirik tetap bisa tampil lewat HUD 2D ringan.',
      impactDetail: 'Mematikan fitur ini menghilangkan render teks 3D pada level render pass setiap frame.',
      recommendation: 'Biarkan OFF untuk performa maksimal; aktifkan hanya saat ingin efek visual lirik 3D di dunia game.',
    },
    {
      id: 'ctrl-smtc',
      name: '10. Windows SMTC Sync Mode (Persistent / On-Demand / Mati)',
      impacts: ['CPU', 'RAM'],
      whatItDoes: 'Menghubungkan pemutar musik Windows (Spotify, YouTube Music, Browser) ke Overlay & Auto-Mute musik game.',
      impactDetail: 'Mode Persistent memakai helper native C# WinRT (~14 MB RAM, 0.0% CPU saat idle, tanpa PowerShell!). Mode On-Demand hanya mengecek saat tab Music dibuka. Mode Mati = 0 proses.',
      recommendation: 'Pilih "Persistent" jika Anda pin Music HUD atau pakai Auto-Mute saat main; pilih "On-Demand" atau "Mati" jika tidak memakai fitur musik.',
    },
    {
      id: 'ctrl-screenshot',
      name: '11. Pantau Screenshot F2 (Toast Otomatis)',
      impacts: ['CPU'],
      whatItDoes: 'Memantau folder screenshots/ instance aktif agar foto F2 langsung memunculkan toast preview & tombol salin ke clipboard.',
      impactDetail: 'Beban sangat kecil (OS file watcher), namun bisa dimatikan jika Anda tidak membutuhkan galeri/toast screenshot.',
      recommendation: 'Biarkan ON untuk kenyamanan; matikan jika menginginkan minimal watcher di latar belakang.',
    },
    {
      id: 'ctrl-compat',
      name: '12. Auto-Compat Mod Eksternal, Override Per Modul & Tampilkan Fitur Nonaktif',
      impacts: ['FPS', 'RAM', 'CPU'],
      whatItDoes: 'Mendeteksi 12 mod eksternal 1× saat startup (ModMenu, Iris/Oculus/OptiFine, Litematica, Simple Voice Chat, Melody, Xaero, Controlling/Searchables, Spark). Jika mod tidak terpasang, hook & service-nya MATI TOTAL (0% beban).',
      impactDetail: 'Opsi "Tampilkan Fitur Tidak Aktif" default OFF agar menu bersih; aktifkan bila ingin melihat modul mana yang terkunci beserta penjelasan mod apa yang perlu dipasang. Anda juga bisa memaksa Auto / Paksa Aktif / Matikan per modul.',
      recommendation: 'Biarkan Auto-Disable ON. Matikan manual modul yang tidak pernah Anda gunakan (misal Litematica / Voice Chat) untuk memangkas menu dan resource lebih jauh.',
    },
  ],
  companionConfigTips: [
    {
      tab: 'Tab 1 (Overlay)',
      tip: 'Atur Master Kill Switch, Combo Keybind Overlay & Radial Quick Wheel (sinkron 2-arah ke Options -> Controls), Auto-Pause Singleplayer, dan Privacy Guard.',
    },
    {
      tab: 'Tab 2 (HUD)',
      tip: 'Pin hingga 5 HUD native (Telemetri FPS/XYZ, Waypoint, Musik/Lirik, Simple Voice Chat, Stream Chat) ke pojok layar pilihan Anda. Seluruh HUD sudah lock-free dan menggunakan layout cache.',
    },
    {
      tab: 'Tab 3 (Performa)',
      tip: 'Gunakan "Direct Sub-Rect" untuk upload piksel OSR tercepat; ganti ke "Safe Full Upload" hanya jika muncul glitch/layar hitam pada driver tertentu. Frame Queue 4 adalah setelan optimal.',
    },
    {
      tab: 'Tab 4 (Info)',
      tip: 'Periksa daftar 12 mod kompatibel yang terdeteksi secara runtime dan status koneksi bridge lokal.',
    },
    {
      tab: 'Tab 5 (Tentang)',
      tip: 'Cek versi LoadModer Companion (v2.0.0) dan tautan repositori resmi.',
    },
  ],
  overlaySystems: [
    {
      id: 'sys1',
      badge: 'RENDER & ZERO-TAX',
      title: 'Hybrid Native / OSR Renderer, VRAM Idle Release & Lock-Free HUD',
      summary: 'Otomatis memilih Native Overlay (0% OSR) di Borderless/Windowed dan OSR hemat GPU di Exclusive Fullscreen.',
      details: [
        'Borderless / Windowed: berjalan sebagai jendela transparan Electron langsung (0 MB frame buffer OSR, 0 upload tekstur OpenGL).',
        'Exclusive Fullscreen (OSR): langsung memanggil stopPainting(), melepas debugger CDP, mengaktifkan background throttling saat tertutup, dan melepas tekstur VRAM OSR di Minecraft setelah 10 detik idle.',
        'Seluruh 5 Pinned HUD di Companion Mod berjalan lock-free (volatile config) dengan layout cache sehingga tidak menghitung ulang teks/font.split pada 200 FPS.',
      ],
    },
    {
      id: 'sys2',
      badge: 'WORKSPACE & APPS',
      title: 'Modular Workspace, Apps Drawer (Ctrl+K), Pop-Out, Snap Layouts & Scale',
      summary: 'Akses seluruh 15+ modul lewat 5 Hub terorganisir, laci pencarian Ctrl+K, atau pisahkan jadi jendela floating Pop-Out.',
      details: [
        'Tekan Ctrl+K atau klik tombol Apps di kiri atas Rail untuk mencari & melompat instan ke modul mana pun.',
        'Snap Layouts menyediakan 5 template (1 Panel, 50/50, 64/36, 3-Pane, 2×2 Grid) + Custom Full untuk menyimpan tata letak favorit, serta Freeform resize 8 arah.',
        'Ubah skala UI 85% / 100% / 115% langsung di header atas agar tajam di layar 1080p hingga 4K.',
      ],
    },
    {
      id: 'sys3',
      badge: 'GAME & VISUAL HUB',
      title: 'Mod Menu + Config Editor, Shaders Live Sync, Resource Packs & Keybinds',
      summary: 'Kelola mod aktif, preset/opsi shader, urutan tekstur, dan bentrok tombol langsung dari dalam game.',
      details: [
        'Mod Menu Overlay menampilkan daftar mod runtime (dengan ikon & filter) + Live Config File Editor (.json/.toml/.json5/.properties) dengan penulisan atomik & backup otomatis.',
        'Shader Settings (Iris/Oculus/OptiFine) menyinkronkan status ON/OFF live dari JVM. Klik pack di panel kiri untuk melihat/mengubah opsi (badge Pending), lalu double-click pack atau klik Save & Reload Live untuk menerapkannya seketika.',
        'Resource Packs mendukung toggle & ubah prioritas live, sedangkan Keybind Conflicts mendeteksi bentrok tombol (termasuk kompatibilitas Controlling & Searchables).',
      ],
    },
    {
      id: 'sys4',
      badge: 'WORLD & BUILD HUB',
      title: 'Waypoints + Xaero Per-World, Litematica (3D/2D), Server Info & Chat History',
      summary: 'Alat eksplorasi dan pembangunan yang terisolasi rapi per world, server, dan sub-world.',
      details: [
        'Waypoints & Auto Death Pin otomatis menyimpan titik kematian, menampilkan panah kompas di Pinned HUD, dan sinkron 2-arah dengan Xaero Minimap/World Map secara terisolasi per world/server.',
        'Litematica Viewer membaca .litematic/.schem/.schematic lengkap dengan Material List (Shulker/Stack/Pcs + checklist) serta 3 mode: 2D Layer Slice (atas & samping), 3D Preview WebGL on-demand, atau List Only.',
        'Server Info menampilkan IP (patuh Privacy Guard), MOTD, ping, daftar pemain, & estimasi TPS; Chat History menyimpan riwayat chat per world/server lengkap dengan filter & mention alert.',
      ],
    },
    {
      id: 'sys5',
      badge: 'AUDIO, VOICE & CAPTURE',
      title: 'Music Player (Lokal + C# WinRT SMTC), Lyrics, Voice Chat, Recorder & Stream Chat',
      summary: 'Kontrol audio, lirik in-game, voice chat, perekaman video bersih, dan chat penonton dari satu tempat.',
      details: [
        'Music Player memutar audio lokal streaming hemat RAM maupun kontrol Spotify/YouTube Music lewat helper native C# WinRT SMTC (0% CPU idle) + pengatur volume per-aplikasi + Auto-Mute musik Minecraft via Melody.',
        'Lirik tersinkronisasi diinterpolasi lokal di Java (tanpa spam WebSocket) dengan 3 gaya: Floating 2D, Kartu, atau World 3D (4 arah kamera, default OFF).',
        'Capture & Stream mencakup Video Recorder, Quick Clip (15–120d), Clean Capture anti-OBS, OBS WebSocket, Galeri Screenshot F2, Simple Voice Chat HUD, dan Stream Chat Pin (Twitch/YouTube). Saat mod Flashback terpasang, sub-tab Rekam & aksi Radial Quick Wheel otomatis beralih ke kontrol Flashback Replay Studio (dengan OBS remote opsional yang bisa dilipat).',
      ],
    },
    {
      id: 'sys6',
      badge: 'PERF, PRIVACY & RADIAL',
      title: 'Perf & Privacy Hub, Radial Quick Wheel (Alt+Q) & Spark Lag Finder',
      summary: 'Kendalikan performa, privasi streamer, pintasan cepat native, dan diagnosis lag on-demand.',
      details: [
        'Tahan Alt+Q (atau keybind kustom di Controls -> LoadModer) untuk membuka Radial Quick Wheel native tanpa membuka jendela Overlay; klik kiri slot untuk eksekusi, lepas untuk batal aman.',
        'Privacy Guard menyensor koordinat XYZ, bioma, IP server, nama world, dan chat/pemain di seluruh HUD & panel Overlay.',
        'Lag Finder 100% on-demand (0 beban saat tidak dibuka): memindai kepadatan Entity & Block-Entity per chunk dan menyediakan jembatan perintah cepat /spark.',
      ],
    },
    {
      id: 'sys7',
      badge: 'HOT-SWAP & RELAUNCH',
      title: 'Context Guard, Homescreen Hot-Swap (3B / JBR) & 1-Klik Auto-Relaunch (3A)',
      summary: 'Aturan keamanan otomatis antara Homescreen dan In-World untuk melindungi save dunia Anda.',
      details: [
        'Shader & Resource Pack selalu mendukung live reload baik di Homescreen maupun In-World.',
        'Mod baru di Homescreen dicoba dimuat langsung (aktifkan runtime JBR DCEVM opsional di tab Live/Settings untuk mod Mixin berat seperti JEI/MaLiLib/Litematica).',
        'Perubahan mod saat In-World atau hapus/nonaktifkan file JAR yang terkunci Windows masuk antrean aman dan diterapkan sekali klik lewat Relaunch MC.',
      ],
    },
    {
      id: 'sys8',
      badge: 'AUTO-COMPAT & KILL SWITCH',
      title: 'Auto-Compat Total (12 Mod), True Kill Switch & 5-Tab In-Game Mod Config',
      summary: 'Zero-hard-dependency: fitur hanya berjalan jika mod pasangannya terpasang, atau matikan total kapan saja.',
      details: [
        '12 mod kompatibel dideteksi otomatis 1× saat init: ModMenu, Iris, Oculus, OptiFine, Litematica, Simple Voice Chat, Melody, Xaero Minimap/World Map, Controlling, Searchables, dan Spark.',
        'Fitur yang mod-nya tidak terpasang mati total (0% eksekusi di Java & Desktop) dan disembunyikan dari menu secara default (aktifkan "Tampilkan Fitur Tidak Aktif" di Settings jika ingin melihat kartu penjelasannya).',
        'True Kill Switch (Settings Desktop / Tray / In-Game Tab 1) langsung mematikan seluruh Overlay hingga ~0% beban dan bisa dinyalakan kembali tanpa restart Minecraft.',
      ],
    },
  ],
  faqs: [
    {
      id: 'perf-fps-shader-drop',
      category: 'performance',
      title: 'FPS Turun Saat Memakai Shader Berat di Exclusive Fullscreen',
      summary: 'Mengoptimalkan FPS saat bermain dengan Iris/BSL/Complementary dan Overlay.',
      solution: '1) Ubah Minecraft ke Borderless Fullscreen agar LoadModer memakai Native Overlay (0% OSR/OpenGL). 2) Jika tetap memakai Exclusive Fullscreen, aktifkan Auto-Hibernate Launcher + Idle Unload Overlay (30–60d) serta Kunci OSR DPR <= 1.0 di Settings → Performa. 3) Matikan Lirik 3D jika tidak dipakai, dan cek apakah ada duplikat file lama loadmoder-companion-0.1.0 di folder mods/.',
      tags: ['fps', 'shader', 'bsl', 'fullscreen', 'osr', 'native', 'igpu', 'lag'],
    },
    {
      id: 'compat-missing-modules',
      category: 'overlay',
      title: 'Kenapa Fitur Litematica / Voice Chat / Shaders / Spark Tidak Muncul di Menu Overlay?',
      summary: 'Beberapa tab di Game Hub, World Hub, Audio Hub, atau Perf Hub tidak terlihat.',
      solution: 'LoadModer menggunakan Auto-Compat Total: modul khusus mod eksternal otomatis dimatikan (0% beban) dan disembunyikan jika mod pasangannya belum terpasang di instance aktif. Buka Settings → Performa & Kompatibilitas, aktifkan "Tampilkan Fitur Tidak Aktif di Menu" untuk melihat alasan setiap modul, atau gunakan Override Manual per modul.',
      tags: ['compat', 'missing', 'hidden', 'litematica', 'voicechat', 'shaders', 'spark'],
    },
    {
      id: 'shader-pending-vs-active',
      category: 'overlay',
      title: 'Cara Mengganti Shader Pack di Overlay (Klik Biasa vs Double-Click / Save & Reload)',
      summary: 'Sudah klik nama shader di daftar kiri tetapi belum berubah di dalam Minecraft.',
      solution: 'Klik satu kali pada nama shader di panel kiri berfungsi untuk memilih & melihat opsi/preset-nya (ditandai badge "Pending", sementara badge hijau "Active" tetap menunjukkan shader yang benar-benar aktif di game). Untuk langsung menerapkan ke Minecraft, lakukan double-click pada nama shader atau klik tombol hijau "Simpan & Reload Live" di kanan atas.',
      tags: ['shader', 'iris', 'oculus', 'bsl', 'pending', 'active', 'reload'],
    },
    {
      id: 'kill-switch-zero-tax',
      category: 'performance',
      title: 'Cara Mematikan Total Overlay Sementara Tanpa Menghapus Companion Mod',
      summary: 'Ingin performa 100% murni tanpa menghapus file .jar dari folder mods/.',
      solution: 'Matikan sakelar "Master Kill Switch (In-Game Overlay)" di Desktop Settings, Menu System Tray, atau di dalam Minecraft (Options → LoadModer → Tab 1). Bridge WebSocket, window Overlay, dan seluruh hook Mixin langsung berhenti (~0% beban) dan dapat dinyalakan kembali kapan saja tanpa restart Minecraft.',
      tags: ['kill switch', 'disable', '0%', 'overhead', 'pvp', 'benchmark'],
    },
    {
      id: 'music-smtc-melody',
      category: 'overlay',
      title: 'Lirik / Music Player Online Tidak Muncul atau Musik Minecraft Masih Terdengar',
      summary: 'Kontrol Spotify/YouTube Music tidak sinkron atau BGM Minecraft tidak otomatis mengecil.',
      solution: 'Pastikan di Settings → Performa bagian Windows SMTC Sync diset ke "Persistent" (helper native C# WinRT, 0% CPU idle) jika Anda ingin Music HUD & Auto-Mute aktif otomatis saat bermain. Untuk mengecilkan musik latar Minecraft otomatis saat memutar lagu, pastikan sakelar Auto-Mute aktif di panel Music (mendukung mod Melody maupun vanilla SoundOptions).',
      tags: ['music', 'smtc', 'spotify', 'youtube', 'lyrics', 'melody', 'audio'],
    },
    {
      id: 'crash-oom',
      category: 'crash',
      title: 'Game Crash: OutOfMemoryError (Java heap space)',
      summary: 'Minecraft kehabisan alokasi memori RAM saat memuat banyak mod atau shader berat.',
      solution: 'Buka pengaturan launcher Minecraft Anda (Launcher Profil / Java Settings), naikkan alokasi RAM ke 4096–6144 MB (4–6 GB) atau 8192 MB (8 GB) untuk shader + Distant Horizons menggunakan argumen -Xmx6G / -Xmx8G.',
      tags: ['crash', 'ram', 'memory', 'oom', 'heap'],
    },
    {
      id: 'crash-java-version',
      category: 'crash',
      title: 'Crash: UnsupportedClassVersionError (Java Version Mismatch)',
      summary: 'Versi Java yang dijalankan di launcher tidak sesuai dengan persyaratan versi Minecraft atau Loader.',
      solution: 'Pastikan versi Java cocok: Minecraft 1.16 kebawah = Java 8; MC 1.17–1.20.4 = Java 17; MC 1.20.5–1.21.x = Java 21; MC 26.x = Java 25.',
      tags: ['java', 'version', 'class', 'incompatible'],
    },
    {
      id: 'crash-missing-dep',
      category: 'crash',
      title: 'Crash: ClassNotFoundException / Missing Dependency',
      summary: 'Ada mod yang memerlukan library atau API pendukung yang belum terpasang (contoh: Fabric API, Cloth Config, MaLiLib).',
      solution: 'Buka tab Diagnostics di LoadModer, periksa nama library yang hilang pada Crash Analyzer, lalu cari dan unduh mod dependensi tersebut di tab Explore Mods.',
      tags: ['dependency', 'fabric api', 'cloth config', 'library'],
    },
    {
      id: 'antivirus-false-positive',
      category: 'antivirus',
      title: 'Pembaruan Terblokir atau File .exe Hilang (Antivirus / SmartScreen)',
      summary: 'Windows Defender atau antivirus pihak ketiga menandai installer LoadModer atau helper SMTC sebagai unknown binary.',
      solution: 'Ketika muncul popup "Windows protected your PC", klik "More info" -> "Run anyway". Tambahkan folder instalasi LoadModer dan %USERPROFILE%\\.loadmoder\\cache ke daftar pengecualian antivirus Anda.',
      tags: ['antivirus', 'smartscreen', 'defender', 'update', 'blocked'],
    },
    {
      id: 'mods-drag-drop',
      category: 'mods',
      title: 'Cara Pasang Mod, Shader, atau Resourcepack Lewat Drag & Drop',
      summary: 'LoadModer mendukung pemasangan cepat hanya dengan menyeret berkas ke jendela aplikasi.',
      solution: 'Tarik berkas .jar (mod), .zip (shader / resourcepack), atau .mrpack langsung dari File Explorer dan lepaskan ke tab Mods atau Explore. LoadModer otomatis menempatkannya ke folder yang tepat.',
      tags: ['drag', 'drop', 'install', 'shader', 'resourcepack'],
    },
    {
      id: 'overlay-not-opening',
      category: 'overlay',
      title: 'In-Game Overlay Tidak Muncul Saat Tekan Shift + Tab',
      summary: 'Hotkey Shift+Tab tidak memunculkan panel overlay di dalam Minecraft.',
      solution: 'Pastikan 4 hal: (1) Master Kill Switch dalam keadaan ON, (2) LoadModer Desktop masih aktif di jendela utama atau System Tray Windows, (3) Companion Mod v2.0.0 terpasang di folder mods/ sesuai versi MC & loader (tanpa duplikat versi 0.1.0), dan (4) tidak ada overlay lain (seperti Steam Overlay) yang mengambil Shift+Tab — ubah keybind di Settings atau Options → Controls → LoadModer.',
      tags: ['overlay', 'shift+tab', 'keybind', 'companion', 'tray'],
    },
    {
      id: 'overlay-hotswap-relaunch',
      category: 'overlay',
      title: 'Perbedaan Hot-Swap Homescreen (3B / JBR) dan Auto-Relaunch (3A)',
      summary: 'Kapan mod langsung aktif tanpa restart dan kapan perlu klik Relaunch MC.',
      solution: 'Shader & Resource Pack selalu reload langsung di Homescreen maupun In-World. Mod baru di Homescreen dicoba dimuat langsung (aktifkan JBR DCEVM di tab Live/Settings untuk mod Mixin berat seperti JEI/Litematica). Saat In-World atau menghapus/menonaktifkan mod yang terkunci Windows, perubahan masuk antrean aman untuk 1-Klik Relaunch MC.',
      tags: ['overlay', 'hotswap', 'jbr', 'dcevm', 'relaunch', 'live'],
    },
    {
      id: 'overlay-black-screen',
      category: 'overlay',
      title: 'Overlay Layar Hitam atau Berkedip dengan Sodium / Iris / Oculus',
      summary: 'Tampilan overlay OSR tampak gelap atau berkedip pada pipeline shader tertentu.',
      solution: 'Buka pengaturan mod LoadModer Companion di dalam Minecraft (Sodium → LoadModer, Mod Menu, atau Options → LoadModer...) lalu masuk ke Tab 3 (Performa) dan ubah Mode Upload GPU ke Safe Full Upload, atau jalankan Minecraft di Borderless Fullscreen (Native Overlay).',
      tags: ['overlay', 'sodium', 'iris', 'oculus', 'embeddium', 'flicker', 'black'],
    },
    {
      id: 'launcher-mode-difference',
      category: 'launcher',
      title: 'Perbedaan Mode Standar (.minecraft) vs Mode Wadah Modpack',
      summary: 'Kapan harus menggunakan mode default dan kapan harus menggunakan mode wadah client.',
      solution: 'Mode Standar menggunakan folder root .minecraft/mods langsung (cocok untuk game harian). Mode Wadah Modpack mengisolasi mod dan shader ke profil versi mandiri (contoh: versions/MyPack/) agar mod tidak tercampur saat berganti modpack.',
      tags: ['mode', 'container', 'default', 'profile', 'isolation'],
    },
  ],
};

const GUIDE_EN: HelpGuideBundle = {
  powerMatrix: [
    {
      id: 'eco',
      label: 'Ultra-Light (iGPU)',
      targetHardware: 'iGPU laptops (Intel Iris Xe / UHD / AMD Radeon) or 8–16 GB RAM',
      windowBehavior: 'Auto-Hibernate Launcher ON • Idle Unload Overlay 30s • Auto Render (Native in Borderless)',
      visualAndOsr: 'Blur & Animations OFF • Lock OSR DPR <= 1.0 • OSR Scale 0.75x',
      smtcAndHeavy: 'Litematica default 2D • 3D Lyrics OFF • SMTC On-Demand • Recorder 30 FPS / 6 Mbps',
      whenToUse: 'Best default for integrated-GPU laptops or whenever you want the lowest possible RAM & CPU footprint.',
    },
    {
      id: 'balanced',
      label: 'Balanced',
      targetHardware: 'Mid-range discrete GPU (GTX 1650–RTX 4060 / RX 6600) & 16 GB RAM',
      windowBehavior: 'Auto-Hibernate Launcher ON • Idle Unload Overlay 60s • Auto Render',
      visualAndOsr: 'Blur Auto • OSR DPR max 1.25 • OSR Scale 0.85x',
      smtcAndHeavy: 'Litematica default 2D • 3D Lyrics OFF • Persistent C# WinRT SMTC • Recorder 60 FPS / 10 Mbps',
      whenToUse: 'Best balance between fast overlay reopen, clean dark glass visuals, and steady FPS.',
    },
    {
      id: 'high-end',
      label: 'Full (High-End)',
      targetHardware: 'Strong discrete GPU (RTX 4070/5050+ / RX 7700+) & >= 24–32 GB RAM',
      windowBehavior: 'Auto-Hibernate OFF (still throttles when unfocused) • Idle Unload OFF • OSR VRAM released 10s after close',
      visualAndOsr: 'Full Blur • OSR DPR max 2.0 • OSR Scale 1.0x',
      smtcAndHeavy: 'Litematica default 3D • 3D Lyrics OFF (manual toggle) • Persistent C# WinRT SMTC • Recorder 60 FPS / 14 Mbps',
      whenToUse: 'Ideal on high-spec desktops when you want instant overlay toggle with full visuals.',
    },
    {
      id: 'custom',
      label: 'Custom',
      targetHardware: 'Any machine — activated automatically when you toggle any individual switch',
      windowBehavior: 'Follows your exact per-switch settings (Hibernate, Idle Unload, Native/OSR)',
      visualAndOsr: 'Freely mix Blur mode, DPR <= 1.0 lock, and 0.67x / 0.75x / 0.85x / 1.0x OSR scale',
      smtcAndHeavy: 'Freely tune Litematica, 3D Lyrics, SMTC mode, F2 watcher, and per-module Auto-Compat overrides',
      whenToUse: 'Follow the Custom recipes below to combine high-end visuals with aggressive idle memory savings.',
    },
  ],
  customRecipes: [
    {
      id: 'recipe-igpu',
      title: '1. iGPU Laptop / 8–16 GB RAM (Maximum Lightweight)',
      badge: 'iGPU / 8–16 GB',
      targetSpec: 'Intel Core i5 Gen 11–14 / Ryzen 5 iGPU, 8–16 GB RAM',
      summary: 'Cuts ~200–350 MB RAM while playing and keeps shared iGPU memory free from blur and OSR buffers.',
      settings: [
        { control: 'Minecraft Display + Render Mode', value: 'Borderless/Windowed + Auto (Native)', reason: 'Bypasses OSR frame capture & OpenGL texture uploads (0% OSR load).' },
        { control: 'Auto-Hibernate Launcher', value: 'ON', reason: 'Suspends the main Desktop window during play (~200–350 MB RAM freed).' },
        { control: 'Idle Unload Overlay Window', value: '30 seconds', reason: 'Destroys the idle Overlay Chromium renderer when unused.' },
        { control: 'Visual Effects (Blur)', value: 'Disable Blur & Animations', reason: 'backdrop-blur shaders are costly on integrated GPUs.' },
        { control: 'OSR Quality (if Fullscreen)', value: 'Lock DPR <= 1.0 + Scale 0.67x / 0.75x', reason: 'Cuts RGBA pixel upload volume by >50%.' },
        { control: 'Litematica & 3D Lyrics', value: '2D Layer Slice + 3D Lyrics OFF', reason: 'Avoids WebGL 3D contexts and world-space 3D text passes.' },
        { control: 'Windows SMTC Sync', value: 'On-Demand or Off', reason: 'Zero background media helper when Music tab is closed.' },
      ],
    },
    {
      id: 'recipe-mid',
      title: '2. Mid-Range Gaming PC (16 GB RAM, GTX/RTX Mid-Tier)',
      badge: 'Mid-Range',
      targetSpec: 'GTX 1650 / RTX 3050–4060 / RX 6600, 16 GB RAM',
      summary: 'Keeps FPS steady with light-to-medium shaders while maintaining fast overlay access.',
      settings: [
        { control: 'Auto-Hibernate Launcher', value: 'ON', reason: 'Leaves more physical RAM for Minecraft and browser tabs.' },
        { control: 'Idle Unload Overlay Window', value: '60 seconds', reason: 'Stays instant for quick reopens within 1 minute, frees RAM during long runs.' },
        { control: 'Overlay Render Mode', value: 'Auto', reason: 'Native in Borderless/Windowed, OSR only in Exclusive Fullscreen.' },
        { control: 'Visual Effects (Blur)', value: 'Auto', reason: 'Blur enabled normally and automatically disabled under low FPS.' },
        { control: 'OSR Quality', value: 'Lock DPR <= 1.0 + Scale 0.75x or 1.0x', reason: 'Crisp at 1080p without 125–150% DPI bitmap inflation.' },
        { control: 'Windows SMTC Sync', value: 'Persistent C# WinRT', reason: 'Tiny native helper (~14 MB RAM, 0% idle CPU) for Spotify/YouTube Music.' },
      ],
    },
    {
      id: 'recipe-shader-dh',
      title: '3. High-End PC + Heavy Shaders (BSL / Complementary) & Distant Horizons',
      badge: 'Heavy Shaders + DH',
      targetSpec: 'RTX 4060 Ti / 4070 / 5050+ / RX 7700+, 16–32 GB RAM',
      summary: 'Eliminates GPU VRAM queue contention under heavy shader + LOD loads.',
      settings: [
        { control: 'Overlay Render Mode', value: 'Auto (Borderless Recommended)', reason: 'In Borderless, Native Overlay never touches Minecraft OpenGL. In Exclusive Fullscreen, OSR VRAM is auto-released 10s after closing.' },
        { control: 'Auto-Hibernate / Idle Unload', value: 'Hibernate ON or Idle Unload 60s', reason: 'Frees Chromium GPU process memory completely during heavy shader gameplay.' },
        { control: '3D Lyrics & Pinned HUDs', value: '3D Lyrics OFF (use 2D Floating) + essential Pinned HUDs', reason: '2D Pinned HUDs are lock-free and layout-cached (0 per-frame allocations).' },
        { control: 'In-Game Companion (Perf Tab)', value: 'Direct Sub-Rect + Frame Queue 4', reason: 'Uploads only changed dirty pixel rects to VRAM.' },
      ],
    },
    {
      id: 'recipe-pvp',
      title: '4. Competitive PvP / Pure FPS Benchmark (0% Overhead)',
      badge: 'Max FPS / PvP',
      targetSpec: 'Any PC seeking 100% Vanilla/Sodium frametimes',
      summary: 'Shuts down every Overlay service and Mixin hook instantly without uninstalling the Companion Mod.',
      settings: [
        { control: 'Master Kill Switch (Disable Overlay Completely)', value: 'OFF (Disabled)', reason: 'Stops WebSocket, destroys Overlay windows, and bypasses all tick/render Mixins (~0% MC overhead). Re-enable anytime without restarting.' },
        { control: 'Light Alternative (Keep FPS HUD Only)', value: 'Ultra-Light profile + disable unused modules in Auto-Compat', reason: 'Keep only Pinned Telemetry HUD active; turn off SMTC and F2 Screenshot Watcher.' },
      ],
    },
    {
      id: 'recipe-streamer',
      title: '5. Streamer & Content Creator (OBS / Clean Capture)',
      badge: 'Streamer',
      targetSpec: 'Twitch / YouTube streaming or clean gameplay recording',
      summary: 'Hides Overlay & sensitive coordinates from viewers while keeping Stream Chat visible in-game.',
      settings: [
        { control: 'Clean Capture (Capture Hub)', value: 'ON', reason: 'Uses Windows SetWindowDisplayAffinity so OBS/Recorder never captures the Overlay.' },
        { control: 'Privacy Guard', value: 'ON (Censor XYZ, Biome, Server IP, World)', reason: 'Protects base coordinates and private server IPs across all HUDs and panels.' },
        { control: 'Stream Chat Pin', value: 'ON (Compact mode)', reason: 'Displays live Twitch/YouTube messages natively on your Minecraft screen.' },
        { control: 'Recorder FPS & Bitrate', value: '60 FPS / 10–14 Mbps (dGPU) or 30 FPS / 6 Mbps (iGPU)', reason: 'Smooth hardware-prioritized recording without dropping gameplay FPS.' },
      ],
    },
  ],
  controlDictionary: [
    {
      id: 'ctrl-killswitch',
      name: '1. Master Kill Switch (Disable Overlay Completely)',
      impacts: ['FPS', 'RAM', 'GPU', 'CPU'],
      whatItDoes: 'Stops the entire Overlay stack on Desktop (WebSocket, Overlay windows, SMTC, Screenshot Watcher) and short-circuits every Mixin & reconnect loop in the Companion Mod.',
      impactDetail: 'Drops Overlay impact in Minecraft to ~0% and turns LoadModer into a pure lightweight mod manager.',
      recommendation: 'Turn OFF temporarily for FPS benchmarks or PvP. Re-enable anytime from Tray, Desktop Settings, or In-Game Config Tab 1 without restarting Minecraft.',
    },
    {
      id: 'ctrl-profile',
      name: '2. Power Profile (Ultra-Light / Balanced / Full / Custom)',
      impacts: ['FPS', 'RAM', 'GPU', 'CPU'],
      whatItDoes: 'One-click presets that configure all performance switches together. On first launch, LoadModer auto-detects your RAM and GPU.',
      impactDetail: 'iGPU or <= 16 GB RAM defaults to Ultra-Light; dGPU >= 24 GB RAM defaults to Full. Tweaking any individual toggle switches the profile to Custom.',
      recommendation: 'Start with the auto-detected preset, then customize individual switches as needed.',
    },
    {
      id: 'ctrl-hibernate',
      name: '3. Auto-Hibernate Launcher (hibernateOnPlay)',
      impacts: ['RAM', 'CPU'],
      whatItDoes: 'Destroys the main Desktop BrowserWindow 15 seconds after minimizing to tray or while Minecraft is focused.',
      impactDetail: 'Reclaims ~200–350 MB RAM during gameplay. Clicking the System Tray icon restores the window instantly to your last tab.',
      recommendation: 'Keep ON for 8–16 GB RAM systems, or even 32 GB machines for minimal background footprint.',
    },
    {
      id: 'ctrl-idle-unload',
      name: '4. Idle Unload Overlay Window (Off / 30s / 60s)',
      impacts: ['RAM', 'GPU'],
      whatItDoes: 'Destroys the idle Overlay Chromium renderer after 30 or 60 seconds closed (paused while Recorder or local Music is active).',
      impactDetail: 'Reclaims ~180–250 MB RAM & VRAM during gameplay, with a ~0.5–1s cold reopen delay.',
      recommendation: 'Use 30s on iGPU/8–16 GB, 60s on mid-range, or Off (Instant) on high-end PCs.',
    },
    {
      id: 'ctrl-render-mode',
      name: '5. Overlay Render Mode (Auto / Force Native / Force OSR)',
      impacts: ['FPS', 'GPU', 'CPU'],
      whatItDoes: 'Controls how the Overlay renders: Native (transparent Electron window over Borderless/Windowed) vs OSR (offscreen bitmap uploaded to Minecraft OpenGL for Exclusive Fullscreen).',
      impactDetail: 'Native mode has 0% OSR capture, 0 WebSocket frame traffic, and 0 OpenGL texture uploads. OSR is only needed for Exclusive Fullscreen.',
      recommendation: 'Leave on "Auto". For best FPS with heavy shaders, run Minecraft in Borderless Fullscreen so Native mode activates automatically.',
    },
    {
      id: 'ctrl-blur',
      name: '6. Reduce Visual Effects / Blur Mode (Auto / Reduced / Full)',
      impacts: ['GPU', 'FPS'],
      whatItDoes: 'Controls backdrop-blur frosted glass and UI animations across Overlay panels.',
      impactDetail: 'backdrop-blur increases GPU compositor bandwidth on integrated GPUs while the Overlay is open.',
      recommendation: 'Use Reduced on iGPU, Auto on mid-range (disables blur automatically on low FPS), or Full on strong discrete GPUs.',
    },
    {
      id: 'ctrl-osr-quality',
      name: '7. Exclusive Fullscreen OSR Quality (Lock DPR <= 1.0 & Scale 0.67x–1.0x)',
      impacts: ['FPS', 'GPU', 'CPU'],
      whatItDoes: 'Applies only in OSR (Exclusive Fullscreen) mode. Caps Device Pixel Ratio at 1.0 on 125–150% DPI displays and scales internal OSR resolution.',
      impactDetail: 'Locking DPR <= 1.0 + 0.75x scale reduces pixel upload volume by 44–65% for snappier input in Exclusive Fullscreen.',
      recommendation: 'Keep Lock DPR <= 1.0 enabled on scaled Windows displays. Use 0.75x on laptops/iGPU or 1.0x on strong dGPUs.',
    },
    {
      id: 'ctrl-litematica',
      name: '8. Default Litematica Viewer (2D Layer Slice / 3D Preview / List Only)',
      impacts: ['GPU', 'RAM'],
      whatItDoes: 'Sets the initial view when opening .litematic / .schem files. 3D Preview uses on-demand WebGL that disposes immediately on close.',
      impactDetail: '2D Layer Slice and List Only never allocate a WebGL context, saving GPU memory on iGPU laptops.',
      recommendation: 'Use 2D Layer Slice for iGPU/Balanced, 3D Preview for dGPU, or List Only for pure material checklists.',
    },
    {
      id: 'ctrl-world3d',
      name: '9. 3D Floating Lyrics in Game World (ON / OFF)',
      impacts: ['FPS', 'CPU'],
      whatItDoes: 'Renders floating music lyrics in 3D world space (4 camera-follow models). When OFF, the 3D render hook exits via a single volatile check (~0 ns) while 2D Music HUD stays available.',
      impactDetail: 'Keeping this OFF eliminates world-space 3D text submission on every rendered frame.',
      recommendation: 'Leave OFF for maximum FPS; enable only when you specifically want 3D world-space lyrics.',
    },
    {
      id: 'ctrl-smtc',
      name: '10. Windows SMTC Sync Mode (Persistent / On-Demand / Off)',
      impacts: ['CPU', 'RAM'],
      whatItDoes: 'Syncs Windows media sessions (Spotify, YouTube Music, Browsers) with Music HUD & game music Auto-Mute.',
      impactDetail: 'Persistent uses a cached native C# WinRT helper (~14 MB RAM, 0.0% idle CPU, zero PowerShell). On-Demand queries only when Music tab is open. Off runs nothing.',
      recommendation: 'Use Persistent if you pin Music HUD or use Auto-Mute; use On-Demand or Off if you do not use online music sync.',
    },
    {
      id: 'ctrl-screenshot',
      name: '11. Watch F2 Screenshots (Automatic Toast)',
      impacts: ['CPU'],
      whatItDoes: 'Watches your active instance screenshots/ folder so F2 captures trigger instant preview toasts and clipboard copy.',
      impactDetail: 'Minimal OS filesystem watcher cost; disable if you never use the Overlay Screenshot Gallery.',
      recommendation: 'Keep ON for convenience, or OFF for minimal background watchers.',
    },
    {
      id: 'ctrl-compat',
      name: '12. External Mod Auto-Compat, Per-Module Overrides & Show Inactive Modules',
      impacts: ['FPS', 'RAM', 'CPU'],
      whatItDoes: 'Detects 12 external mods once at startup (ModMenu, Iris/Oculus/OptiFine, Litematica, Simple Voice Chat, Melody, Xaero, Controlling/Searchables, Spark). Missing mods have 0% Java/Desktop execution.',
      impactDetail: '"Show Inactive Modules" defaults to OFF to keep menus clean; turn ON to view locked modules with install guidance. Each module also supports Auto / Force On / Force Off overrides.',
      recommendation: 'Keep Auto-Disable ON. Manually disable any compat module you never use to declutter the Overlay.',
    },
  ],
  companionConfigTips: [
    {
      tab: 'Tab 1 (Overlay)',
      tip: 'Configure Master Kill Switch, Overlay & Radial Quick Wheel Combo Keybinds (2-way synced with Options -> Controls), Singleplayer Auto-Pause, and Privacy Guard.',
    },
    {
      tab: 'Tab 2 (HUD)',
      tip: 'Pin up to 5 native HUDs (FPS/XYZ Telemetry, Waypoint, Music/Lyrics, Simple Voice Chat, Stream Chat) to any corner. All HUDs are lock-free and layout-cached.',
    },
    {
      tab: 'Tab 3 (Performance)',
      tip: 'Keep "Direct Sub-Rect" for fastest OSR pixel upload; switch to "Safe Full Upload" only if a specific GPU driver flickers. Frame Queue 4 is the recommended default.',
    },
    {
      tab: 'Tab 4 (Info)',
      tip: 'Inspect the 12 detected runtime compatibility mods and live local WebSocket bridge status.',
    },
    {
      tab: 'Tab 5 (About)',
      tip: 'Check LoadModer Companion version (v2.0.0) and official repository links.',
    },
  ],
  overlaySystems: [
    {
      id: 'sys1',
      badge: 'RENDER & ZERO-TAX',
      title: 'Hybrid Native / OSR Renderer, VRAM Idle Release & Lock-Free HUD',
      summary: 'Automatically uses Native Overlay (0% OSR) in Borderless/Windowed and GPU-friendly OSR in Exclusive Fullscreen.',
      details: [
        'Borderless / Windowed: renders via a transparent Electron window directly (0 MB OSR buffers, 0 OpenGL texture uploads).',
        'Exclusive Fullscreen (OSR): calls stopPainting(), detaches CDP debugger, enables background throttling immediately on close, and releases the Minecraft OSR VRAM texture after 10s idle.',
        'All 5 native Pinned HUDs read lock-free volatile config with render-thread layout caches (0 font.split / string rebuilds at 200 FPS).',
      ],
    },
    {
      id: 'sys2',
      badge: 'WORKSPACE & APPS',
      title: 'Modular Workspace, Apps Drawer (Ctrl+K), Pop-Out, Snap Layouts & Scale',
      summary: 'Access all 15+ modules via 5 categorized Hubs, the Ctrl+K Apps launcher, or detached Pop-Out floating windows.',
      details: [
        'Press Ctrl+K or click Apps at the top of the Left Rail to search and jump straight to any Overlay module.',
        'Snap Layouts provide 5 presets (Single, 50/50, 64/36, 3-Pane, 2×2 Grid) + Custom Full saved layouts, plus 8-way Freeform resizing.',
        'Switch display scale (85% / 100% / 115%) directly in the header for 1080p–4K monitors.',
      ],
    },
    {
      id: 'sys3',
      badge: 'GAME & VISUAL HUB',
      title: 'Mod Menu + Config Editor, Shaders Live Sync, Resource Packs & Keybinds',
      summary: 'Manage active mods, shader presets/options, texture pack priority, and keybind conflicts in-game.',
      details: [
        'Mod Menu Overlay lists runtime mods (with icons & search) plus an atomic Live Config Editor (.json/.toml/.json5/.properties) with automatic backups.',
        'Shader Settings (Iris/Oculus/OptiFine) syncs live ON/OFF status from the JVM. Click a pack on the left to inspect/tweak options (Pending badge), then double-click the pack or click Save & Reload Live to apply immediately.',
        'Resource Packs supports live priority reordering and reload; Keybind Conflicts highlights clashes with Controlling & Searchables compatibility.',
      ],
    },
    {
      id: 'sys4',
      badge: 'WORLD & BUILD HUB',
      title: 'Per-World Waypoints + Xaero, Litematica (3D/2D), Server Info & Chat History',
      summary: 'Exploration and building utilities isolated cleanly per world, server, and sub-world.',
      details: [
        'Waypoints & Auto Death Pin record death locations automatically, show compass arrows on the Pinned HUD, and sync 2-way with Xaero Minimap/World Map isolated per world/server.',
        'Litematica Viewer parses .litematic/.schem/.schematic with a Material Checklist (Shulker/Stack/Pcs) and 3 views: 2D Layer Slice (top & side), on-demand 3D WebGL Preview, or List Only.',
        'Server Info shows IP (Privacy Guard aware), MOTD, ping, online players, and TPS estimate; Chat History keeps per-world/server logs with search and mention alerts.',
      ],
    },
    {
      id: 'sys5',
      badge: 'AUDIO, VOICE & CAPTURE',
      title: 'Music Player (Local + C# WinRT SMTC), Lyrics, Voice Chat, Recorder & Stream Chat',
      summary: 'Audio playback, synced in-game lyrics, voice chat HUD, clean video capture, and viewer chat in one workspace.',
      details: [
        'Music Player streams local audio and controls Spotify/YouTube Music via a cached native C# WinRT SMTC helper (0% idle CPU) + per-app Windows Volume Mixer + Melody game-music Auto-Mute.',
        'Synced lyrics interpolate locally in Java with 3 styles: 2D Floating, Card, or 3D World Space (4 camera modes, OFF by default).',
        'Capture & Stream includes Video Recorder, Quick Clip (15–120s), Clean Capture anti-OBS, OBS WebSocket, F2 Screenshot Gallery, Simple Voice Chat HUD, and pinned Twitch/YouTube Stream Chat. When Flashback is installed, the Capture tab and Radial Quick Wheel automatically switch to Flashback Replay Studio controls (with optional collapsible OBS remote).',
      ],
    },
    {
      id: 'sys6',
      badge: 'PERF, PRIVACY & RADIAL',
      title: 'Perf & Privacy Hub, Radial Quick Wheel (Alt+Q) & Spark Lag Finder',
      summary: 'Tune performance profiles, protect streamer privacy, trigger native quick actions, and diagnose lag on-demand.',
      details: [
        'Hold Alt+Q (customizable in Controls -> LoadModer) to open the native Radial Quick Wheel without opening the Overlay; left-click a slot to execute, release to cancel safely.',
        'Privacy Guard censors XYZ coordinates, biome, server IP, world name, and player/chat names across HUDs and panels.',
        'Lag Finder is 100% on-demand (0 background load): scans chunk Entity & Block-Entity hotspots and provides quick /spark commands.',
      ],
    },
    {
      id: 'sys7',
      badge: 'HOT-SWAP & RELAUNCH',
      title: 'Context Guard, Homescreen Hot-Swap (3B / JBR) & 1-Click Auto-Relaunch (3A)',
      summary: 'Automatic safety boundary between Homescreen and In-World sessions to protect world saves.',
      details: [
        'Shaders and Resource Packs always support instant live reload at both the Homescreen and In-World.',
        'Mods added at the Homescreen attempt live hot-swap (enable optional JBR DCEVM in Live/Settings for heavy Mixin mods like JEI/MaLiLib/Litematica).',
        'In-World mod changes or Windows-locked JAR deletes/disables stage safely for 1-Click Relaunch MC.',
      ],
    },
    {
      id: 'sys8',
      badge: 'AUTO-COMPAT & KILL SWITCH',
      title: 'Total Auto-Compat (12 Mods), True Kill Switch & 5-Tab In-Game Mod Config',
      summary: 'Zero-hard-dependency architecture: features only run when their companion mod exists, or disable completely anytime.',
      details: [
        'Detects 12 external mods once at startup: ModMenu, Iris, Oculus, OptiFine, Litematica, Simple Voice Chat, Melody, Xaero Minimap/World Map, Controlling, Searchables, and Spark.',
        'Modules for missing mods remain 100% inactive (0% Java/Desktop execution) and hidden by default (toggle "Show Inactive Modules" in Settings to inspect locked module cards).',
        'True Kill Switch (Desktop Settings / Tray / In-Game Tab 1) drops Overlay load to ~0% immediately and can be re-enabled without restarting Minecraft.',
      ],
    },
  ],
  faqs: [
    {
      id: 'perf-fps-shader-drop',
      category: 'performance',
      title: 'FPS Drops With Heavy Shaders in Exclusive Fullscreen',
      summary: 'How to maximize FPS when using Iris/BSL/Complementary shaders with the Overlay.',
      solution: '1) Switch Minecraft to Borderless Fullscreen so LoadModer uses Native Overlay (0% OSR/OpenGL). 2) If you require Exclusive Fullscreen, enable Auto-Hibernate Launcher + Idle Unload Overlay (30–60s) and Lock OSR DPR <= 1.0 in Settings → Performance. 3) Keep 3D Lyrics OFF, and ensure no duplicate old loadmoder-companion-0.1.0 JAR remains in mods/.',
      tags: ['fps', 'shader', 'bsl', 'fullscreen', 'osr', 'native', 'igpu', 'lag'],
    },
    {
      id: 'compat-missing-modules',
      category: 'overlay',
      title: 'Why Are Litematica / Voice Chat / Shaders / Spark Missing From the Overlay Menu?',
      summary: 'Certain tabs in Game, World, Audio, or Perf Hubs do not appear.',
      solution: 'LoadModer uses Total Auto-Compat: modules requiring an external mod stay completely disabled (0% overhead) and hidden when that mod is not installed in your active instance. Open Settings → Performance & Compatibility and enable "Show Inactive Modules in Menu" to view why a module is locked, or set per-module manual overrides.',
      tags: ['compat', 'missing', 'hidden', 'litematica', 'voicechat', 'shaders', 'spark'],
    },
    {
      id: 'shader-pending-vs-active',
      category: 'overlay',
      title: 'How to Switch Shader Packs in Overlay (Single Click vs Double-Click / Save & Reload)',
      summary: 'Clicked a shader pack on the left list, but Minecraft has not switched yet.',
      solution: 'A single click selects the shader so you can inspect or tweak its presets/options first (marked "Pending", while the green "Active" badge always reflects the shader currently running in Minecraft). Double-click a shader pack or click "Save & Reload Live" at the top-right to apply it live.',
      tags: ['shader', 'iris', 'oculus', 'bsl', 'pending', 'active', 'reload'],
    },
    {
      id: 'kill-switch-zero-tax',
      category: 'performance',
      title: 'How to Disable the Overlay Completely Without Removing the Companion Mod',
      summary: 'Want 100% pure Vanilla/Sodium performance without deleting the .jar from mods/.',
      solution: 'Turn OFF "Master Kill Switch (In-Game Overlay)" in Desktop Settings, the System Tray menu, or inside Minecraft (Options → LoadModer → Tab 1). The WebSocket bridge, Overlay windows, and all Mixin hooks stop immediately (~0% overhead) and can be re-enabled anytime without restarting.',
      tags: ['kill switch', 'disable', '0%', 'overhead', 'pvp', 'benchmark'],
    },
    {
      id: 'music-smtc-melody',
      category: 'overlay',
      title: 'Online Music / Lyrics Do Not Appear or Minecraft Music Keeps Playing',
      summary: 'Spotify/YouTube Music is not syncing or Minecraft BGM does not duck automatically.',
      solution: 'In Settings → Performance, set Windows SMTC Sync to "Persistent" (native C# WinRT helper, 0% idle CPU) if you want automatic Music HUD and Auto-Mute during gameplay. Make sure Auto-Mute is enabled in the Music panel (supports both Melody mod and vanilla SoundOptions).',
      tags: ['music', 'smtc', 'spotify', 'youtube', 'lyrics', 'melody', 'audio'],
    },
    {
      id: 'crash-oom',
      category: 'crash',
      title: 'Game Crash: OutOfMemoryError (Java heap space)',
      summary: 'Minecraft ran out of allocated RAM when loading heavy mods or shaders.',
      solution: 'Open your Minecraft launcher settings (Launcher Profile / Java Settings) and increase allocated RAM to 4096–6144 MB (4–6 GB) or 8192 MB (8 GB) for shaders + Distant Horizons using -Xmx6G / -Xmx8G.',
      tags: ['crash', 'ram', 'memory', 'oom', 'heap'],
    },
    {
      id: 'crash-java-version',
      category: 'crash',
      title: 'Crash: UnsupportedClassVersionError (Java Version Mismatch)',
      summary: 'The Java runtime used by the launcher does not match Minecraft or mod loader requirements.',
      solution: 'Match your Java version: MC 1.16 and older = Java 8; MC 1.17–1.20.4 = Java 17; MC 1.20.5–1.21.x = Java 21; MC 26.x = Java 25.',
      tags: ['java', 'version', 'class', 'incompatible'],
    },
    {
      id: 'crash-missing-dep',
      category: 'crash',
      title: 'Crash: ClassNotFoundException / Missing Dependency',
      summary: 'A mod requires a library or helper API that is not installed (e.g. Fabric API, Cloth Config, MaLiLib).',
      solution: 'Open the Diagnostics tab in LoadModer, inspect the missing library in Crash Analyzer, then search and install it from the Explore tab.',
      tags: ['dependency', 'fabric api', 'cloth config', 'library'],
    },
    {
      id: 'antivirus-false-positive',
      category: 'antivirus',
      title: 'Update Blocked or .exe Missing (Antivirus / SmartScreen)',
      summary: 'Windows Defender or antivirus flagged the LoadModer installer or SMTC helper as an unknown binary.',
      solution: 'In "Windows protected your PC", click "More info" -> "Run anyway". Whitelist the LoadModer install directory and %USERPROFILE%\\.loadmoder\\cache in your antivirus.',
      tags: ['antivirus', 'smartscreen', 'defender', 'update', 'blocked'],
    },
    {
      id: 'mods-drag-drop',
      category: 'mods',
      title: 'Installing Mods, Shaders, or Resource Packs via Drag & Drop',
      summary: 'LoadModer supports instant installation by dragging files directly into the window.',
      solution: 'Drag .jar (mods), .zip (shaders / resource packs), or .mrpack files from File Explorer onto the Mods or Explore tab. LoadModer automatically routes them to the right folder.',
      tags: ['drag', 'drop', 'install', 'shader', 'resourcepack'],
    },
    {
      id: 'overlay-not-opening',
      category: 'overlay',
      title: 'In-Game Overlay Does Not Open When Pressing Shift + Tab',
      summary: 'Pressing Shift+Tab inside Minecraft does not display the overlay workspace.',
      solution: 'Verify 4 items: (1) Master Kill Switch is ON, (2) LoadModer Desktop is running (check System Tray), (3) Companion Mod v2.0.0 is installed in mods/ matching your exact MC version + loader (with no duplicate 0.1.0 JAR), and (4) no other overlay (like Steam) steals Shift+Tab — rebind in Settings or Options → Controls → LoadModer.',
      tags: ['overlay', 'shift+tab', 'keybind', 'companion', 'tray'],
    },
    {
      id: 'overlay-hotswap-relaunch',
      category: 'overlay',
      title: 'Homescreen Hot-Swap (3B / JBR) vs 1-Click Auto-Relaunch (3A)',
      summary: 'When mods apply immediately without restarting versus using the Relaunch queue.',
      solution: 'Shaders and Resource Packs always live-reload at both the Homescreen and In-World. Mods added at the Homescreen attempt live hot-swap (enable JBR DCEVM in Live/Settings for heavy Mixin mods like JEI/Litematica). While In-World or deleting/disabling Windows-locked JARs, changes stage safely for 1-Click Relaunch MC.',
      tags: ['overlay', 'hotswap', 'jbr', 'dcevm', 'relaunch', 'live'],
    },
    {
      id: 'overlay-black-screen',
      category: 'overlay',
      title: 'Overlay Black Screen or Flickering with Sodium / Iris / Oculus',
      summary: 'OSR overlay texture flickers or renders dark under certain shader or GPU pipelines.',
      solution: 'Open LoadModer Companion Config inside Minecraft (Sodium → LoadModer, Mod Menu, or Options → LoadModer...), open Tab 3 (Performance), and switch GPU Upload mode to Safe Full Upload, or run Minecraft in Borderless Fullscreen (Native Overlay).',
      tags: ['overlay', 'sodium', 'iris', 'oculus', 'embeddium', 'flicker', 'black'],
    },
    {
      id: 'launcher-mode-difference',
      category: 'launcher',
      title: 'Standard Mode (.minecraft) vs Modpack Container Mode',
      summary: 'When to use default mode versus isolated client container mode.',
      solution: 'Standard Mode uses the root .minecraft/mods folder directly (best for daily play). Modpack Container Mode isolates mods and shaders into separate version profiles (e.g. versions/MyPack/) so packs never conflict.',
      tags: ['mode', 'container', 'default', 'profile', 'isolation'],
    },
  ],
};

export function getHelpGuideBundle(language: HelpLanguage): HelpGuideBundle {
  return language === 'en' ? GUIDE_EN : GUIDE_ID;
}
