import React, { useEffect, useRef, useState } from 'react';
import {
  HelpCircle,
  BookOpen,
  FolderOpen,
  RefreshCw,
  Search,
  ExternalLink,
  ShieldAlert,
  Sliders,
  Sparkles,
  ChevronRight,
  Layers,
  Wrench,
  CheckCircle2,
  Terminal,
  FileArchive,
  PackageCheck,
  Monitor,
  Loader2,
  Keyboard,
  LayoutGrid,
  Cpu,
  Gauge,
  Zap,
} from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect.js';
import { useLanguage } from '../i18n/LanguageContext.js';

interface LauncherGuide {
  id: string;
  name: string;
  type: 'Official' | 'Third-Party';
  badge: string;
  defaultPath: string;
  configPath: string;
  notes: string;
  structure: string;
}

const LAUNCHER_GUIDES_ID: LauncherGuide[] = [
  {
    id: 'official',
    name: 'Official Minecraft (Mojang/Microsoft)',
    type: 'Official',
    badge: 'Resmi Mojang (Standard Root)',
    defaultPath: '%appdata%\\.minecraft',
    configPath: '%appdata%\\.minecraft\\launcher_profiles.json',
    notes: 'Default instance utama di LoadModer. Tidak memiliki isolasi wadah bawaan; folder mods/ langsung di root .minecraft.',
    structure: `.minecraft/
├── versions/              # Jar dan JSON binary versi Minecraft
├── mods/                  # Mod (.jar) game
├── resourcepacks/         # Paket tekstur
├── shaderpacks/           # Paket shader (Iris/OptiFine)
├── config/                # Konfigurasi mod
├── saves/                 # Dunia permainan (world)
├── options.txt            # Pengaturan grafis, kontrol, FOV
└── launcher_profiles.json # Profil launcher resmi`,
  },
  {
    id: 'tlauncher',
    name: 'TLauncher',
    type: 'Third-Party',
    badge: 'Third-Party (Shared / Versions Containers)',
    defaultPath: '%appdata%\\.minecraft',
    configPath: '%appdata%\\.tlauncher\\tlauncher-2.0.properties',
    notes: 'Mendukung wadah modpack versi terisolasi di folder versions/<nama_versi>/. Setiap modpack memiliki folder mods/ mandiri di dalam versions/.',
    structure: `%appdata%/
├── .minecraft/
│   ├── versions/
│   │   └── <nama_modpack>/
│   │       ├── mods/                  # Folder mods khusus modpack ini
│   │       ├── config/                # Konfigurasi khusus modpack
│   │       ├── <nama_modpack>.json    # Metadata versi
│   │       └── TLauncherAdditional.json # Metadata modpack TLauncher
│   ├── mods/                          # Folder mods default root
│   ├── resourcepacks/
│   ├── shaderpacks/
│   └── TlauncherProfiles.json
└── .tlauncher/
    └── tlauncher-2.0.properties`,
  },
  {
    id: 'legacy',
    name: 'Legacy Launcher (Dulu TL Legacy)',
    type: 'Third-Party',
    badge: 'Third-Party (Dual-Path Engine & Container)',
    defaultPath: '%appdata%\\.tlauncher\\legacy\\Minecraft\\game',
    configPath: '%appdata%\\.tlauncher\\legacy\\Minecraft\\tl.properties',
    notes: 'Arsitektur Dual-Path unik: folder game/versions/ hanya berisi core engine, sedangkan modpack dan mods pengguna berada di game/home/<profile>/mods.',
    structure: `%appdata%/.tlauncher/legacy/Minecraft/
├── tl.properties              # Menentukan login.version aktif
└── game/
    ├── versions/              # Engine binary (read-only/shared)
    └── home/
        └── <profile>/         # Wadah profil kerja pengguna
            ├── mods/          # Mod (.jar) per profil
            ├── config/        # Konfigurasi per profil
            ├── resourcepacks/ # Paket tekstur
            ├── shaderpacks/   # Shader pack
            └── options.txt    # Pengaturan grafis per profil`,
  },
  {
    id: 'prism',
    name: 'Prism Launcher',
    type: 'Third-Party',
    badge: 'Third-Party (Multi-Instance Isolated)',
    defaultPath: '%appdata%\\PrismLauncher\\instances',
    configPath: '%appdata%\\PrismLauncher\\prismlauncher.cfg',
    notes: 'Setiap instance terisolasi penuh di dalam subfolder instances/<nama_instance>/. Folder game berada di dalam .minecraft/ atau minecraft/.',
    structure: `PrismLauncher/
├── prismlauncher.cfg          # Pengaturan global
├── accounts.json
└── instances/                 # Seluruh profil/instance terisolasi
    └── <NamaInstance>/
        ├── instance.cfg       # Konfigurasi instance (RAM, Java)
        ├── mmc-pack.json      # Komponen loader & versi
        └── .minecraft/        # Folder game terisolasi
            ├── mods/
            ├── config/
            └── options.txt`,
  },
  {
    id: 'modrinth',
    name: 'Modrinth App',
    type: 'Third-Party',
    badge: 'Third-Party (Profile Isolated)',
    defaultPath: '%appdata%\\com.modrinth.theseus\\profiles',
    configPath: '%appdata%\\com.modrinth.theseus\\profiles.json',
    notes: 'Setiap profil memiliki direktori terisolasi di dalam profiles/<profile_id>/. LoadModer dapat mendeteksi profil ini langsung.',
    structure: `com.modrinth.theseus/
├── profiles.json
└── profiles/
    └── <profile_id>/
        ├── profile.json
        ├── mods/
        ├── config/
        ├── resourcepacks/
        └── shaderpacks/`,
  },
  {
    id: 'atlauncher',
    name: 'ATLauncher',
    type: 'Third-Party',
    badge: 'Third-Party (Instances Folder)',
    defaultPath: '%appdata%\\ATLauncher\\instances',
    configPath: '%appdata%\\ATLauncher\\configs',
    notes: 'Instance tersimpan di dalam direktori instances/. Setiap instance memiliki folder mods, config, dan saves sendiri.',
    structure: `ATLauncher/
└── instances/
    └── <InstanceName>/
        ├── instance.json
        ├── mods/
        ├── config/
        └── saves/`,
  },
];

const LAUNCHER_GUIDES_EN: LauncherGuide[] = [
  {
    id: 'official',
    name: 'Official Minecraft (Mojang/Microsoft)',
    type: 'Official',
    badge: 'Official / First-Party',
    defaultPath: '%appdata%\\.minecraft',
    configPath: '%appdata%\\.minecraft\\launcher_profiles.json',
    notes: 'Default primary instance in LoadModer. Lacks built-in container isolation; mods/ folder sits directly in the root .minecraft.',
    structure: `.minecraft/
├── versions/              # Minecraft version jars and binary JSONs
├── mods/                  # Game mods (.jar)
├── resourcepacks/         # Texture & resource packs
├── shaderpacks/           # Shader packs (Iris/OptiFine)
├── config/                # Mod configuration files
├── saves/                 # Game worlds
├── options.txt            # Graphics, controls, FOV settings
└── launcher_profiles.json # Official launcher profile metadata`,
  },
  {
    id: 'tlauncher',
    name: 'TLauncher',
    type: 'Third-Party',
    badge: 'Third-Party (Shared / Versions Containers)',
    defaultPath: '%appdata%\\.minecraft',
    configPath: '%appdata%\\.tlauncher\\tlauncher-2.0.properties',
    notes: 'Supports isolated version modpack containers in versions/<version_name>/. Each modpack has an independent mods/ folder inside versions/.',
    structure: `%appdata%/
├── .minecraft/
│   ├── versions/
│   │   └── <modpack_name>/
│   │       ├── mods/                  # Pack-specific mods folder
│   │       ├── config/                # Pack-specific configs
│   │       ├── <modpack_name>.json    # Version metadata
│   │       └── TLauncherAdditional.json # TLauncher modpack metadata
│   ├── mods/                          # Default root mods folder
│   ├── resourcepacks/
│   ├── shaderpacks/
│   └── TlauncherProfiles.json
└── .tlauncher/
    └── tlauncher-2.0.properties`,
  },
  {
    id: 'legacy',
    name: 'Legacy Launcher (formerly TL Legacy)',
    type: 'Third-Party',
    badge: 'Third-Party (Dual-Path Engine & Container)',
    defaultPath: '%appdata%\\.tlauncher\\legacy\\Minecraft\\game',
    configPath: '%appdata%\\.tlauncher\\legacy\\Minecraft\\tl.properties',
    notes: 'Unique Dual-Path architecture: game/versions/ holds only core engine binaries, while user modpacks and mods reside in game/home/<profile>/mods.',
    structure: `%appdata%/.tlauncher/legacy/Minecraft/
├── tl.properties              # Defines active login.version
└── game/
    ├── versions/              # Engine binary (read-only/shared)
    └── home/
        └── <profile>/         # User working profile container
            ├── mods/          # Per-profile mods (.jar)
            ├── config/        # Per-profile configs
            ├── resourcepacks/ # Resource packs
            ├── shaderpacks/   # Shader packs
            └── options.txt    # Per-profile graphics settings`,
  },
  {
    id: 'prism',
    name: 'Prism Launcher',
    type: 'Third-Party',
    badge: 'Third-Party (Multi-Instance Isolated)',
    defaultPath: '%appdata%\\PrismLauncher\\instances',
    configPath: '%appdata%\\PrismLauncher\\prismlauncher.cfg',
    notes: 'Each instance is fully isolated in subfolder instances/<instance_name>/. Game directory is located inside .minecraft/ or minecraft/.',
    structure: `PrismLauncher/
├── prismlauncher.cfg          # Global launcher config
├── accounts.json
└── instances/                 # Fully isolated instances
    └── <InstanceName>/
        ├── instance.cfg       # Instance config (RAM, Java)
        ├── mmc-pack.json      # Loader and version components
        └── .minecraft/        # Isolated game folder
            ├── mods/
            ├── config/
            └── options.txt`,
  },
  {
    id: 'modrinth',
    name: 'Modrinth App',
    type: 'Third-Party',
    badge: 'Third-Party (Profile Isolated)',
    defaultPath: '%appdata%\\com.modrinth.theseus\\profiles',
    configPath: '%appdata%\\com.modrinth.theseus\\profiles.json',
    notes: 'Each profile maintains an isolated directory under profiles/<profile_id>/. LoadModer detects these profiles automatically.',
    structure: `com.modrinth.theseus/
├── profiles.json
└── profiles/
    └── <profile_id>/
        ├── profile.json
        ├── mods/
        ├── config/
        ├── resourcepacks/
        └── shaderpacks/`,
  },
  {
    id: 'atlauncher',
    name: 'ATLauncher',
    type: 'Third-Party',
    badge: 'Third-Party (Instances Folder)',
    defaultPath: '%appdata%\\ATLauncher\\instances',
    configPath: '%appdata%\\ATLauncher\\configs',
    notes: 'Instances are stored inside the instances/ directory. Each instance has its own mods, config, and saves folders.',
    structure: `ATLauncher/
└── instances/
    └── <InstanceName>/
        ├── instance.json
        ├── mods/
        ├── config/
        └── saves/`,
  },
];

interface FAQItem {
  id: string;
  category: 'overlay' | 'crash' | 'mods' | 'launcher' | 'antivirus';
  title: string;
  summary: string;
  solution: string;
  tags: string[];
}

const FAQ_LIST_ID: FAQItem[] = [
  {
    id: 'crash-oom',
    category: 'crash',
    title: 'Game Crash: OutOfMemoryError (Java heap space)',
    summary: 'Minecraft kehabisan alokasi memori RAM saat memuat banyak mod atau shader berat.',
    solution: 'Buka pengaturan launcher Minecraft Anda (misal: Launcher Profil / Java Settings), naikkan alokasi RAM minimal ke 4096 MB (4 GB) atau 6144 MB (6 GB) menggunakan argumen -Xmx4G atau -Xmx6G.',
    tags: ['crash', 'ram', 'memory', 'oom', 'heap'],
  },
  {
    id: 'crash-java-version',
    category: 'crash',
    title: 'Crash: UnsupportedClassVersionError (Java Version Mismatch)',
    summary: 'Versi Java yang dijalankan di launcher tidak sesuai dengan persyaratan versi Minecraft atau Loader.',
    solution: 'Pastikan versi Java launcher Anda cocok: Minecraft 1.16 kebawah membutuhkan Java 8; Minecraft 1.17 - 1.20.4 membutuhkan Java 17; Minecraft 1.20.5+ membutuhkan Java 21.',
    tags: ['java', 'version', 'class', 'incompatible'],
  },
  {
    id: 'crash-missing-dep',
    category: 'crash',
    title: 'Crash: ClassNotFoundException / Missing Dependency',
    summary: 'Ada mod yang memerlukan library atau API pendukung yang belum terpasang (contoh: Fabric API, Cloth Config, Architecture API).',
    solution: 'Buka tab Diagnostics di LoadModer, periksa nama library yang hilang pada Crash Analyzer, lalu cari dan unduh mod dependensi tersebut di tab Explore Mods.',
    tags: ['dependency', 'fabric api', 'cloth config', 'library'],
  },
  {
    id: 'antivirus-false-positive',
    category: 'antivirus',
    title: 'Pembaruan Terblokir atau File .exe Hilang (Antivirus / SmartScreen)',
    summary: 'Windows Defender atau antivirus pihak ketiga menandai installer LoadModer sebagai unknown binary atau false positive.',
    solution: 'Ketika muncul popup "Windows protected your PC", klik "More info" ➔ "Run anyway". Tambahkan folder %LOCALAPPDATA%\\Programs\\loadmoder atau folder instalasi ke daftar pengecualian (whitelist) antivirus Anda.',
    tags: ['antivirus', 'smartscreen', 'defender', 'update', 'blocked'],
  },
  {
    id: 'mods-drag-drop',
    category: 'mods',
    title: 'Cara Pasang Mod, Shader, atau Resourcepack Lewat Drag & Drop',
    summary: 'LoadModer mendukung pemasangan cepat hanya dengan menyeret berkas ke jendela aplikasi.',
    solution: 'Tarik berkas .jar (mod), .zip (shader / resourcepack), atau .mrpack langsung dari File Explorer dan lepaskan ke tab Mods atau Explore. LoadModer akan otomatis mendeteksi tipe berkas dan menempatkannya ke direktori yang tepat.',
    tags: ['drag', 'drop', 'install', 'shader', 'resourcepack'],
  },
  {
    id: 'overlay-not-opening',
    category: 'overlay',
    title: 'In-Game Overlay Tidak Muncul Saat Tekan Shift + Tab',
    summary: 'Hotkey Shift+Tab tidak memunculkan panel overlay di dalam Minecraft.',
    solution: 'Pastikan 3 hal: (1) LoadModer Desktop masih aktif di jendela utama atau System Tray Windows, (2) LoadModer Companion Mod sudah terpasang di folder mods/ dengan versi MC & loader yang tepat, dan (3) tidak ada overlay lain (seperti Steam Overlay) yang mengambil tombol Shift+Tab — ubah keybind lewat Settings → Keybind Overlay.',
    tags: ['overlay', 'shift+tab', 'keybind', 'companion', 'tray'],
  },
  {
    id: 'overlay-hotswap-relaunch',
    category: 'overlay',
    title: 'Perbedaan Hot-Swap Homescreen (3B / JBR) dan Auto-Relaunch (3A)',
    summary: 'Kapan mod langsung aktif tanpa restart dan kapan perlu klik Relaunch MC.',
    solution: 'Shader & Resource Pack selalu reload langsung baik di Homescreen maupun In-World. Mod baru yang dipasang di Homescreen dicoba dimuat langsung (aktifkan JBR DCEVM di tab Live/Settings untuk mod Mixin berat seperti JEI/Litematica). Jika Anda berada di dalam World atau menghapus/menonaktifkan mod yang file-nya terkunci Windows, perubahan otomatis masuk antrean aman dan diterapkan lewat 1-Klik Relaunch MC.',
    tags: ['overlay', 'hotswap', 'jbr', 'dcevm', 'relaunch', 'live'],
  },
  {
    id: 'overlay-black-screen',
    category: 'overlay',
    title: 'Overlay Layar Hitam atau Berkedip dengan Sodium / Iris / Oculus',
    summary: 'Tampilan overlay tampak gelap atau berkedip pada pipeline shader tertentu.',
    solution: 'Buka pengaturan mod LoadModer Companion di dalam Minecraft (Sodium → LoadModer, Mod Menu, atau Options → LoadModer...) lalu masuk ke tab Grafis & Performa dan ubah mode upload GPU ke Safe Full Upload.',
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
];

const FAQ_LIST_EN: FAQItem[] = [
  {
    id: 'crash-oom',
    category: 'crash',
    title: 'Game Crash: OutOfMemoryError (Java heap space)',
    summary: 'Minecraft ran out of allocated RAM when loading heavy mods or shaders.',
    solution: 'Open your Minecraft launcher settings (e.g. Launcher Profile / Java Settings) and increase allocated RAM to at least 4096 MB (4 GB) or 6144 MB (6 GB) using arguments -Xmx4G or -Xmx6G.',
    tags: ['crash', 'ram', 'memory', 'oom', 'heap'],
  },
  {
    id: 'crash-java-version',
    category: 'crash',
    title: 'Crash: UnsupportedClassVersionError (Java Version Mismatch)',
    summary: 'The Java runtime used by the launcher does not match Minecraft or mod loader requirements.',
    solution: 'Ensure your Java runtime matches: Minecraft 1.16 and older requires Java 8; Minecraft 1.17 - 1.20.4 requires Java 17; Minecraft 1.20.5+ requires Java 21.',
    tags: ['java', 'version', 'class', 'incompatible'],
  },
  {
    id: 'crash-missing-dep',
    category: 'crash',
    title: 'Crash: ClassNotFoundException / Missing Dependency',
    summary: 'A mod requires a library or helper API that is not installed (e.g. Fabric API, Cloth Config, Architecture API).',
    solution: 'Open the Diagnostics tab in LoadModer, check the missing library name in Crash Analyzer, then search and install the dependency from the Explore tab.',
    tags: ['dependency', 'fabric api', 'cloth config', 'library'],
  },
  {
    id: 'antivirus-false-positive',
    category: 'antivirus',
    title: 'Update Blocked or .exe Missing (Antivirus / SmartScreen)',
    summary: 'Windows Defender or third-party antivirus flagged LoadModer installer as an unknown binary (false positive).',
    solution: 'When the "Windows protected your PC" dialog appears, click "More info" ➔ "Run anyway". Add %LOCALAPPDATA%\\Programs\\loadmoder or the install directory to your antivirus whitelist.',
    tags: ['antivirus', 'smartscreen', 'defender', 'update', 'blocked'],
  },
  {
    id: 'mods-drag-drop',
    category: 'mods',
    title: 'Installing Mods, Shaders, or Resource Packs via Drag & Drop',
    summary: 'LoadModer supports instant installation by dragging files directly into the window.',
    solution: 'Drag .jar (mods), .zip (shaders / resource packs), or .mrpack files from File Explorer and drop them onto the Mods or Explore tab. LoadModer detects the file type and places it in the right directory.',
    tags: ['drag', 'drop', 'install', 'shader', 'resourcepack'],
  },
  {
    id: 'overlay-not-opening',
    category: 'overlay',
    title: 'In-Game Overlay Does Not Open When Pressing Shift + Tab',
    summary: 'Pressing Shift+Tab inside Minecraft does not display the overlay workspace.',
    solution: 'Verify 3 items: (1) LoadModer Desktop is running (check the Windows System Tray), (2) LoadModer Companion Mod is installed in mods/ matching your exact Minecraft version and loader, and (3) no other overlay (such as Steam Overlay) conflicts with Shift+Tab — rebind anytime in Settings → Overlay Keybind.',
    tags: ['overlay', 'shift+tab', 'keybind', 'companion', 'tray'],
  },
  {
    id: 'overlay-hotswap-relaunch',
    category: 'overlay',
    title: 'Homescreen Hot-Swap (3B / JBR) vs 1-Click Auto-Relaunch (3A)',
    summary: 'When mods apply immediately without restarting versus using the Relaunch queue.',
    solution: 'Shaders and Resource Packs always live-reload both at the Homescreen and In-World. Mods added at the Homescreen attempt live hot-swap (enable JBR DCEVM in Live/Settings for heavy structural Mixin mods like JEI/Litematica). While In-World or deleting/disabling Windows-locked JARs, changes stage safely until you click 1-Click Relaunch MC.',
    tags: ['overlay', 'hotswap', 'jbr', 'dcevm', 'relaunch', 'live'],
  },
  {
    id: 'overlay-black-screen',
    category: 'overlay',
    title: 'Overlay Black Screen or Flickering with Sodium / Iris / Oculus',
    summary: 'Overlay texture flickers or renders dark under certain shader or GPU pipelines.',
    solution: 'Open LoadModer Companion Config inside Minecraft (Sodium → LoadModer, Mod Menu, or Options → LoadModer...), open the Graphics & Performance tab, and switch GPU Upload mode to Safe Full Upload.',
    tags: ['overlay', 'sodium', 'iris', 'oculus', 'embeddium', 'flicker', 'black'],
  },
  {
    id: 'launcher-mode-difference',
    category: 'launcher',
    title: 'Standard Mode (.minecraft) vs Modpack Container Mode',
    summary: 'When to use default mode versus isolated client container mode.',
    solution: 'Standard Mode uses the root .minecraft/mods folder directly (great for daily play). Modpack Container Mode isolates mods and shaders into separate version profiles (e.g. versions/MyPack/) so packs never conflict.',
    tags: ['mode', 'container', 'default', 'profile', 'isolation'],
  },
];

interface HelpViewProps {
  onStartTour?: () => void;
  onOpenDiagnostics?: () => void;
}

export const HelpView: React.FC<HelpViewProps> = ({ onStartTour, onOpenDiagnostics }) => {
  const { t, language } = useLanguage();
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeTab, setActiveTab] = useState<'overlay' | 'faq' | 'launcher' | 'quicktools'>('overlay');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLauncherId, setSelectedLauncherId] = useState<string>('official');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>('crash-oom');
  const [expandedOverlaySystemId, setExpandedOverlaySystemId] = useState<string | null>('sys1');
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [companionStatus, setCompanionStatus] = useState<{
    installed: boolean;
    installedFile?: string;
    compatible: boolean;
    instanceName?: string;
    instanceVersion?: string;
    instanceLoader?: string;
    recommendedTarget: {
      id: string;
      mcVersion: string;
      loader: string;
      modVersion: string;
      fileName: string;
      source: 'bundled' | 'github';
      supportedVersionNote: string;
    } | null;
    availableTargets: Array<{
      id: string;
      mcVersion: string;
      loader: string;
      modVersion: string;
      fileName: string;
      source: 'bundled' | 'github';
      supportedVersionNote: string;
    }>;
    source: 'github' | 'bundled' | 'none';
  } | null>(null);
  const [selectedCompanionTargetId, setSelectedCompanionTargetId] = useState<string>('');
  const [installingCompanion, setInstallingCompanion] = useState(false);
  const [exportingCompanion, setExportingCompanion] = useState(false);

  const loadCompanionStatus = async () => {
    try {
      const res = await window.api.companion?.getStatus?.();
      if (!res) return;
      setCompanionStatus(res);
      setSelectedCompanionTargetId((prev) => {
        if (prev && res.availableTargets.some((item: { id: string }) => item.id === prev)) return prev;
        return res.recommendedTarget?.id || res.availableTargets[0]?.id || '';
      });
    } catch {}
  };

  useEffect(() => {
    void loadCompanionStatus();
    const unsubInst = window.api.instances?.onChanged?.(() => {
      void loadCompanionStatus();
    });
    const unsubMods = window.api.mods?.onChanged?.(() => {
      void loadCompanionStatus();
    });
    return () => {
      unsubInst?.();
      unsubMods?.();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  const handleInstallCompanion = async () => {
    if (installingCompanion) return;
    setInstallingCompanion(true);
    try {
      const res = await window.api.companion.install(selectedCompanionTargetId || undefined);
      if (res.success) {
        showNotice(t.helpOverlay.installSuccessNotice.replace('{file}', res.fileName || ''));
        await loadCompanionStatus();
      } else {
        showNotice(res.error || t.helpOverlay.installFailedNotice);
      }
    } catch (err: any) {
      showNotice(err?.message || t.helpOverlay.installFailedNotice);
    } finally {
      setInstallingCompanion(false);
    }
  };

  const handleExportCompanionZip = async () => {
    if (exportingCompanion) return;
    setExportingCompanion(true);
    try {
      const res = await window.api.companion.exportZip(selectedCompanionTargetId || undefined);
      if (res.success) {
        showNotice(t.helpOverlay.exportSuccessNotice.replace('{file}', res.fileName || ''));
      } else if (!res.canceled) {
        showNotice(res.error || t.helpOverlay.exportFailedNotice);
      }
    } catch (err: any) {
      showNotice(err?.message || t.helpOverlay.exportFailedNotice);
    } finally {
      setExportingCompanion(false);
    }
  };

  const launcherGuides = language === 'en' ? LAUNCHER_GUIDES_EN : LAUNCHER_GUIDES_ID;
  const faqList = language === 'en' ? FAQ_LIST_EN : FAQ_LIST_ID;
  const activeLauncher = launcherGuides.find((l) => l.id === selectedLauncherId) || launcherGuides[0];

  const filteredFaq = faqList.filter((item) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      item.title.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q) ||
      item.solution.toLowerCase().includes(q) ||
      item.tags.some((tag) => tag.includes(q))
    );
  });

  const handleOpenActiveFolder = async () => {
    try {
      const res = await window.api.instances.openFolder();
      if (res.success) {
        showNotice(t.help?.openActiveFolderSuccess || 'Direktori game aktif berhasil dibuka.');
      } else {
        showNotice(
          res.error ||
            t.help?.openActiveFolderFailed.replace('{error}', t.common.error) ||
            'Gagal membuka direktori game.'
        );
      }
    } catch (err: any) {
      showNotice(err.message || t.common.error);
    }
  };

  const showNotice = (msg: string) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setActionNotice(msg);
    noticeTimerRef.current = setTimeout(() => {
      setActionNotice(null);
      noticeTimerRef.current = null;
    }, 3000);
  };

  return (
    <div className="flex flex-col h-full bg-obsidian-bg">
      {/* Header Bar */}
      <div className="p-4 border-b border-obsidian-border bg-obsidian-surface flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center space-x-2">
            <HelpCircle className="w-4 h-4 text-emerald-primary shrink-0" />
            <h2 className="text-xs font-semibold text-nordic-text uppercase tracking-wider truncate">
              {t.help?.title || 'Pusat Bantuan & Dokumentasi'}
            </h2>
          </div>
          <p className="text-[11px] text-nordic-muted truncate">
            {t.help?.subtitle || 'Panduan solusi masalah, struktur direktori launcher, dan alat darurat'}
          </p>
        </div>

        {/* Search Bar */}
        <div data-tour="help-search-box" className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-nordic-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              const val = e.target.value;
              setSearchQuery(val);
              if (val.trim() && activeTab !== 'faq') {
                setActiveTab('faq');
              }
            }}
            placeholder={t.help?.searchPlaceholder || 'Cari solusi kendala & panduan...'}
            className="pl-8 pr-3 py-1.5 bg-obsidian-card border border-obsidian-border rounded text-xs text-nordic-text placeholder-nordic-muted focus:outline-none focus:border-emerald-primary/60 w-full transition-colors"
          />
        </div>
      </div>

      {/* Notice Banner */}
      {actionNotice && (
        <div className="px-4 py-2 text-xs flex items-center space-x-2 bg-emerald-dark/30 border-b border-emerald-primary text-emerald-active animate-fade-in">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div data-tour="help-subtabs" className="px-4 pt-3 border-b border-obsidian-border bg-obsidian-surface/60 flex items-center space-x-1 sm:space-x-2 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab('overlay')}
          className={`flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'overlay'
              ? 'border-emerald-primary text-emerald-active'
              : 'border-transparent text-nordic-muted hover:text-nordic-text'
          }`}
        >
          <Monitor className="w-3.5 h-3.5 shrink-0" />
          <span>{t.helpOverlay.tabLabel}</span>
        </button>

        <button
          onClick={() => setActiveTab('faq')}
          className={`flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'faq'
              ? 'border-emerald-primary text-emerald-active'
              : 'border-transparent text-nordic-muted hover:text-nordic-text'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{t.help?.tabFaq || 'Solusi & Tanya Jawab (FAQ)'}</span>
        </button>

        <button
          onClick={() => setActiveTab('launcher')}
          className={`flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'launcher'
              ? 'border-emerald-primary text-emerald-active'
              : 'border-transparent text-nordic-muted hover:text-nordic-text'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span>{t.help?.tabLauncherGuide || 'Panduan Struktur Launcher'}</span>
        </button>

        <button
          onClick={() => setActiveTab('quicktools')}
          className={`flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'quicktools'
              ? 'border-emerald-primary text-emerald-active'
              : 'border-transparent text-nordic-muted hover:text-nordic-text'
          }`}
        >
          <Wrench className="w-3.5 h-3.5 shrink-0" />
          <span>{t.help?.tabTools || 'Alat Cepat & Pintasan'}</span>
        </button>
      </div>

      {/* Main Content Area */}
      <div data-tour="help-content-card" className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* TAB 0: In-Game Overlay & Companion Mod (.zip / 1-Click Installer + Full Guide) */}
        {activeTab === 'overlay' && (
          <div className="space-y-4">
            {/* Companion Mod Status & Installer Card */}
            <section className="border border-emerald-primary/35 bg-obsidian-card rounded-xl p-4 space-y-3.5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-obsidian-border pb-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-nordic-text">
                      {t.helpOverlay.cardTitle}
                    </h3>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                        companionStatus?.installed
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      {companionStatus?.installed
                        ? t.helpOverlay.badgeInstalled
                        : t.helpOverlay.badgeNotInstalled}
                    </span>
                  </div>
                  <p className="text-[11px] text-nordic-muted leading-relaxed">
                    {t.helpOverlay.cardDescPrefix}{' '}
                    <strong className="text-nordic-text">{t.helpOverlay.cardDescLoaders}</strong>
                    {t.helpOverlay.cardDescCompatPrefix}{' '}
                    <strong className="text-nordic-text">{t.helpOverlay.cardDescCompatHighlight}</strong>.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                      Fabric / Quilt: 1.20.1 • 1.21.1 • 1.21.4 • 26.3
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300">
                      NeoForge: 1.21.1 • 1.21.4 • 26.3
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
                      Forge: 1.20.1
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadCompanionStatus()}
                  className="px-2.5 py-1.5 rounded bg-obsidian-surface hover:bg-obsidian-hover border border-obsidian-border text-[11px] text-nordic-muted hover:text-nordic-text flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t.helpOverlay.refreshBtn}</span>
                </button>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-obsidian-surface border border-obsidian-border">
                  <div className="text-[10px] text-nordic-muted">{t.helpOverlay.activeInstanceLabel}</div>
                  <div className="font-semibold text-nordic-text truncate mt-0.5">
                    {companionStatus?.instanceName || t.helpOverlay.notSelected}
                  </div>
                  <div className="text-[10px] font-mono text-emerald-400 mt-0.5">
                    MC {companionStatus?.instanceVersion || '?'} • {(companionStatus?.instanceLoader || 'fabric').toUpperCase()}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-obsidian-surface border border-obsidian-border">
                  <div className="text-[10px] text-nordic-muted">{t.helpOverlay.modFileStatusLabel}</div>
                  <div className="font-mono text-[11px] text-nordic-text truncate mt-0.5">
                    {companionStatus?.installedFile || t.helpOverlay.notFoundInMods}
                  </div>
                  <div className="text-[10px] text-nordic-muted mt-0.5">
                    {t.helpOverlay.sourceLabel.replace(
                      '{source}',
                      companionStatus?.source === 'github'
                        ? t.helpOverlay.sourceGithub
                        : t.helpOverlay.sourceBundled
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-obsidian-surface border border-obsidian-border">
                  <div className="text-[10px] text-nordic-muted mb-1">{t.helpOverlay.selectTargetLabel}</div>
                  {companionStatus && companionStatus.availableTargets.length > 0 ? (
                    <CustomSelect
                      value={selectedCompanionTargetId}
                      options={companionStatus.availableTargets.map((item) => ({
                        value: item.id,
                        label: `${item.supportedVersionNote} (v${item.modVersion})`,
                      }))}
                      onChange={setSelectedCompanionTargetId}
                      className="w-full"
                    />
                  ) : (
                    <div className="text-[11px] text-amber-300">{t.helpOverlay.packageUnavailable}</div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={installingCompanion || !selectedCompanionTargetId}
                  onClick={handleInstallCompanion}
                  className="px-3.5 py-2 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-50 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {installingCompanion ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}
                  <span>
                    {installingCompanion
                      ? t.helpOverlay.installingBtn
                      : companionStatus?.installed
                      ? t.helpOverlay.reinstallBtn
                      : t.helpOverlay.installOneClickBtn}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={exportingCompanion || !selectedCompanionTargetId}
                  onClick={handleExportCompanionZip}
                  className="px-3.5 py-2 rounded-lg bg-obsidian-surface hover:bg-obsidian-hover border border-obsidian-border text-nordic-text font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  {exportingCompanion ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileArchive className="w-3.5 h-3.5 text-emerald-400" />}
                  <span>{t.helpOverlay.exportZipBtn}</span>
                </button>

                {onStartTour && (
                  <button
                    type="button"
                    onClick={() => {
                      onStartTour();
                      showNotice(t.help?.tourStartedNotice || 'Tur interaktif dimulai.');
                    }}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    title={t.helpOverlay.replayTourDesc}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t.helpOverlay.replayTourBtn}</span>
                  </button>
                )}
              </div>
            </section>

            {/* Full 5-Step Quick Start Flow */}
            <section className="border border-obsidian-border bg-obsidian-card rounded-xl p-4 space-y-3 shadow-sm">
              <div className="border-b border-obsidian-border pb-2.5">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                  <Monitor className="w-4 h-4 shrink-0" />
                  <span>{t.helpOverlay.quickStartTitle}</span>
                </div>
                <p className="text-[11px] text-nordic-muted mt-0.5 leading-relaxed">
                  {t.helpOverlay.quickStartSubtitle}
                </p>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-2.5">
                {[
                  { num: '01', title: t.helpOverlay.quickStep1Title, desc: t.helpOverlay.quickStep1Desc },
                  { num: '02', title: t.helpOverlay.quickStep2Title, desc: t.helpOverlay.quickStep2Desc },
                  { num: '03', title: t.helpOverlay.quickStep3Title, desc: t.helpOverlay.quickStep3Desc },
                  { num: '04', title: t.helpOverlay.quickStep4Title, desc: t.helpOverlay.quickStep4Desc },
                  { num: '05', title: t.helpOverlay.quickStep5Title, desc: t.helpOverlay.quickStep5Desc },
                ].map((step) => (
                  <div
                    key={step.num}
                    className="p-3 rounded-lg bg-obsidian-surface border border-obsidian-border space-y-1"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 shrink-0">
                        {step.num}
                      </span>
                      <span className="text-xs font-bold text-nordic-text leading-snug">
                        {step.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-nordic-muted leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Complete Guide to All 6 Overlay Subsystems */}
            <section className="space-y-2.5">
              <div className="px-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-nordic-text">
                  {t.helpOverlay.systemsTitle}
                </h3>
                <p className="text-[11px] text-nordic-muted mt-0.5">
                  {t.helpOverlay.systemsSubtitle}
                </p>
              </div>

              <div className="space-y-2">
                {[
                  {
                    id: 'sys1',
                    icon: Cpu,
                    badge: t.helpOverlay.sys1Badge,
                    title: t.helpOverlay.sys1Title,
                    summary: t.helpOverlay.sys1Summary,
                    details: [t.helpOverlay.sys1Detail1, t.helpOverlay.sys1Detail2, t.helpOverlay.sys1Detail3],
                  },
                  {
                    id: 'sys2',
                    icon: LayoutGrid,
                    badge: t.helpOverlay.sys2Badge,
                    title: t.helpOverlay.sys2Title,
                    summary: t.helpOverlay.sys2Summary,
                    details: [t.helpOverlay.sys2Detail1, t.helpOverlay.sys2Detail2, t.helpOverlay.sys2Detail3],
                  },
                  {
                    id: 'sys3',
                    icon: Gauge,
                    badge: t.helpOverlay.sys3Badge,
                    title: t.helpOverlay.sys3Title,
                    summary: t.helpOverlay.sys3Summary,
                    details: [t.helpOverlay.sys3Detail1, t.helpOverlay.sys3Detail2, t.helpOverlay.sys3Detail3],
                  },
                  {
                    id: 'sys4',
                    icon: Zap,
                    badge: t.helpOverlay.sys4Badge,
                    title: t.helpOverlay.sys4Title,
                    summary: t.helpOverlay.sys4Summary,
                    details: [t.helpOverlay.sys4Detail1, t.helpOverlay.sys4Detail2, t.helpOverlay.sys4Detail3],
                  },
                  {
                    id: 'sys5',
                    icon: Keyboard,
                    badge: t.helpOverlay.sys5Badge,
                    title: t.helpOverlay.sys5Title,
                    summary: t.helpOverlay.sys5Summary,
                    details: [t.helpOverlay.sys5Detail1, t.helpOverlay.sys5Detail2, t.helpOverlay.sys5Detail3],
                  },
                  {
                    id: 'sys6',
                    icon: ShieldAlert,
                    badge: t.helpOverlay.sys6Badge,
                    title: t.helpOverlay.sys6Title,
                    summary: t.helpOverlay.sys6Summary,
                    details: [t.helpOverlay.sys6Detail1, t.helpOverlay.sys6Detail2, t.helpOverlay.sys6Detail3],
                  },
                ].map((sys) => {
                  const Icon = sys.icon;
                  const isOpen = expandedOverlaySystemId === sys.id;
                  return (
                    <div
                      key={sys.id}
                      className={`border rounded-xl overflow-hidden transition-colors shadow-sm ${
                        isOpen
                          ? 'border-emerald-primary/50 bg-obsidian-card'
                          : 'border-obsidian-border bg-obsidian-card/90'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedOverlaySystemId(isOpen ? null : sys.id)}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 hover:bg-obsidian-hover transition-colors cursor-pointer"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/30 text-emerald-300">
                                {sys.badge}
                              </span>
                              <h4 className="text-xs font-bold text-nordic-text">
                                {sys.title}
                              </h4>
                            </div>
                            <p className="text-[11px] text-nordic-muted leading-relaxed">
                              {sys.summary}
                            </p>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 text-nordic-muted shrink-0 mt-1 transition-transform ${
                            isOpen ? 'rotate-90 text-emerald-primary' : ''
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-3.5 pt-2.5 border-t border-obsidian-border/70 bg-obsidian-surface/65 space-y-2 animate-fade-in">
                          <ul className="space-y-1.5 text-[11px] text-nordic-text leading-relaxed">
                            {sys.details.map((line, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-primary shrink-0 mt-1.5" />
                                <span>{line}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 1: FAQ & Troubleshooting */}
        {activeTab === 'faq' && (
          <div className="space-y-3">
            <div className="text-[11px] font-mono text-nordic-muted flex items-center justify-between">
              <span>
                {(t.help?.showingSolutions || 'Menampilkan {count} solusi permasalahan umum')
                  .replace('{count}', String(filteredFaq.length))}
              </span>
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="text-emerald-primary hover:underline cursor-pointer"
                >
                  {t.help?.resetSearch || 'Reset Pencarian'}
                </button>
              )}
            </div>

            {filteredFaq.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-obsidian-border rounded-lg text-xs text-nordic-muted">
                {(t.help?.noMatchingTopic || 'Tidak ada topik solusi yang cocok dengan kata kunci "{query}".')
                  .replace('{query}', searchQuery)}
              </div>
            ) : (
              filteredFaq.map((item) => {
                const isExpanded = expandedFaqId === item.id;
                return (
                  <div
                    key={item.id}
                    className="border border-obsidian-border bg-obsidian-card rounded-lg overflow-hidden transition-all shadow-sm"
                  >
                    <button
                      onClick={() => setExpandedFaqId(isExpanded ? null : item.id)}
                      className="w-full p-3.5 text-left flex items-start justify-between gap-3 hover:bg-obsidian-hover transition-colors cursor-pointer"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-950/40 text-emerald-400 border border-emerald-500/30">
                            {item.category}
                          </span>
                          <h3 className="text-xs font-bold text-nordic-text">{item.title}</h3>
                        </div>
                        <p className="text-[11px] text-nordic-muted leading-relaxed">
                          {item.summary}
                        </p>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 text-nordic-muted shrink-0 mt-1 transition-transform ${
                          isExpanded ? 'rotate-90 text-emerald-primary' : ''
                        }`}
                      />
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2 border-t border-obsidian-border/60 bg-obsidian-surface/60 space-y-2.5 animate-fade-in">
                        <div className="text-[11px] font-bold text-emerald-primary uppercase tracking-wider">
                          {t.help?.recommendedSteps || 'Langkah Solusi Rekomendasi:'}
                        </div>
                        <div className="p-3 rounded bg-obsidian-bg border border-emerald-500/20 text-xs text-nordic-text leading-relaxed">
                          {item.solution}
                        </div>
                        <div className="flex items-center space-x-1.5 flex-wrap gap-1 pt-1">
                          {item.tags.map((tag) => (
                            <span
                              key={tag}
                              className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-obsidian-surface text-nordic-muted border border-obsidian-border"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: Launcher Structure Guide */}
        {activeTab === 'launcher' && (
          <div className="flex flex-wrap items-start gap-4">
            {/* Sidebar Daftar Launcher */}
            <div className="flex-[1_1_200px] min-w-0 space-y-2">
              <div className="text-[11px] font-bold text-nordic-muted uppercase tracking-wider px-1">
                {t.help?.selectLauncher || 'Pilih Launcher Minecraft'}
              </div>
              <div className="space-y-1">
                {launcherGuides.map((launcher) => {
                  const isSelected = selectedLauncherId === launcher.id;
                  return (
                    <button
                      key={launcher.id}
                      onClick={() => setSelectedLauncherId(launcher.id)}
                      className={`w-full text-left p-3 rounded border text-xs transition-colors cursor-pointer flex items-center justify-between ${
                        isSelected
                          ? 'bg-emerald-dark/20 border-emerald-primary/70 text-emerald-active font-semibold shadow-sm'
                          : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:border-emerald-primary/40 hover:text-nordic-text'
                      }`}
                    >
                      <div className="truncate mr-2">
                        <div className="truncate">{launcher.name}</div>
                        <div className="text-[10px] font-mono opacity-70 truncate">{launcher.badge}</div>
                      </div>
                      <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-emerald-primary' : 'text-nordic-muted'}`} />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Detail Struktur Direktori Launcher */}
            <div className="flex-[2_1_300px] min-w-0 border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-4 shadow-sm">
              <div className="border-b border-obsidian-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <h3 className="text-sm font-bold text-nordic-text">{activeLauncher.name}</h3>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-950/40 text-emerald-400 border border-emerald-500/30">
                    {activeLauncher.badge}
                  </span>
                </div>
                <p className="text-xs text-nordic-muted leading-relaxed">
                  {activeLauncher.notes}
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-nordic-muted text-[11px] block">
                    {t.help?.standardPath || 'Jalur Direktori Standar:'}
                  </span>
                  <code className="text-emerald-primary font-mono text-xs break-all bg-obsidian-bg px-2 py-1 rounded block mt-0.5 border border-obsidian-border">
                    {activeLauncher.defaultPath}
                  </code>
                </div>
                <div>
                  <span className="text-nordic-muted text-[11px] block">
                    {t.help?.mainConfig || 'Berkas Konfigurasi Utama:'}
                  </span>
                  <code className="text-nordic-text font-mono text-xs break-all bg-obsidian-bg px-2 py-1 rounded block mt-0.5 border border-obsidian-border">
                    {activeLauncher.configPath}
                  </code>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold text-nordic-muted uppercase tracking-wider block mb-1.5">
                  {t.help?.directoryHierarchy || 'Hierarki Arsitektur Berkas:'}
                </span>
                <pre className="p-3.5 rounded bg-obsidian-bg border border-obsidian-border text-xs font-mono text-emerald-300 leading-relaxed overflow-x-auto select-text">
                  {activeLauncher.structure}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Quick Tools & Emergency Actions */}
        {activeTab === 'quicktools' && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-3.5">
            <div className="p-4 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center space-x-2 text-emerald-primary font-bold text-xs">
                  <FolderOpen className="w-4 h-4" />
                  <span>{t.help?.openActiveGameDir || 'Buka Direktori Game Aktif'}</span>
                </div>
                <p className="text-[11px] text-nordic-muted leading-relaxed">
                  {t.help?.openActiveGameDirDesc || 'Buka folder direktori instalasi Minecraft yang sedang dikelola saat ini di File Explorer.'}
                </p>
              </div>
              <button
                onClick={handleOpenActiveFolder}
                className="w-full flex items-center justify-center space-x-1.5 px-3 py-2 rounded bg-obsidian-surface border border-obsidian-border hover:border-emerald-primary/40 text-xs font-semibold text-nordic-text hover:text-emerald-primary transition-colors cursor-pointer"
              >
                <span>{t.help?.openInExplorer || 'Buka di Explorer'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            {onStartTour && (
              <div className="p-4 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center space-x-2 text-emerald-primary font-bold text-xs">
                    <Sparkles className="w-4 h-4" />
                    <span>{t.help?.restartTourTitle || 'Mulai Ulang Tur Interaktif'}</span>
                  </div>
                  <p className="text-[11px] text-nordic-muted leading-relaxed">
                    {t.help?.restartTourDesc || 'Jalankan ulang tur panduan interaktif spotlight untuk mempelajari fungsi setiap fitur aplikasi.'}
                  </p>
                </div>
                <button
                  onClick={() => {
                    onStartTour();
                    showNotice(t.help?.tourStartedNotice || 'Tur interaktif dimulai.');
                  }}
                  className="w-full flex items-center justify-center space-x-1.5 px-3 py-2 rounded bg-emerald-500/15 border border-emerald-500/40 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.help?.startAppTour || 'Mulai Tur Aplikasi'}</span>
                </button>
              </div>
            )}

            <div className="p-4 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center space-x-2 text-amber-400 font-bold text-xs">
                  <ShieldAlert className="w-4 h-4" />
                  <span>{t.help?.diagnosticsCenterTitle || 'Pusat Diagnostik & Analisis'}</span>
                </div>
                <p className="text-[11px] text-nordic-muted leading-relaxed">
                  {t.help?.diagnosticsCenterDesc || 'Periksa file crash report terbaru dan jalankan binary search bisect untuk menemukan mod bermasalah.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onOpenDiagnostics) {
                    onOpenDiagnostics();
                  } else {
                    showNotice(t.help?.openDiagnosticsHint || 'Gunakan tab Diagnostics di navigasi utama untuk analisis crash mendalam.');
                  }
                }}
                className="w-full flex items-center justify-center space-x-1.5 px-3 py-2 rounded bg-obsidian-surface border border-obsidian-border hover:border-amber-500/40 text-xs font-semibold text-nordic-text hover:text-amber-400 transition-colors cursor-pointer"
              >
                <span>{t.help?.openDiagnosticsTab || 'Buka Tab Diagnostics'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

