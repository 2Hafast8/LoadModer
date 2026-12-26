import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Wrench,
  CheckCircle2,
  FileArchive,
  PackageCheck,
  Monitor,
  Loader2,
  Keyboard,
  LayoutGrid,
  Cpu,
  Gauge,
  Zap,
  SlidersHorizontal,
  Compass,
  Music,
  ShieldCheck,
} from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { getHelpGuideBundle, type ExtendedFaqItem } from './helpGuideContent.js';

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

const OVERLAY_SYSTEM_ICONS = [
  Cpu,
  LayoutGrid,
  Sliders,
  Compass,
  Music,
  Gauge,
  Zap,
  ShieldCheck,
];

interface HelpViewProps {
  onStartTour?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenSettings?: () => void;
}

type HelpTabId = 'overlay' | 'performance' | 'faq' | 'launcher' | 'quicktools';
type FaqCategoryFilter = 'all' | ExtendedFaqItem['category'];
type ImpactFilter = 'ALL' | 'FPS' | 'RAM' | 'GPU' | 'CPU';

export const HelpView: React.FC<HelpViewProps> = ({
  onStartTour,
  onOpenDiagnostics,
  onOpenSettings,
}) => {
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const guideBundle = useMemo(() => getHelpGuideBundle(isEn ? 'en' : 'id'), [isEn]);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeTab, setActiveTab] = useState<HelpTabId>('overlay');
  const [searchQuery, setSearchQuery] = useState('');
  const [faqCategory, setFaqCategory] = useState<FaqCategoryFilter>('all');
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>('ALL');
  const [selectedLauncherId, setSelectedLauncherId] = useState<string>('official');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>('perf-fps-shader-drop');
  const [expandedOverlaySystemId, setExpandedOverlaySystemId] = useState<string | null>('sys1');
  const [expandedRecipeId, setExpandedRecipeId] = useState<string | null>('recipe-igpu');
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

  const launcherGuides = isEn ? LAUNCHER_GUIDES_EN : LAUNCHER_GUIDES_ID;
  const activeLauncher = launcherGuides.find((l) => l.id === selectedLauncherId) || launcherGuides[0];

  const filteredFaq = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return guideBundle.faqs.filter((item) => {
      if (faqCategory !== 'all' && item.category !== faqCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.solution.toLowerCase().includes(q) ||
        item.tags.some((tag) => tag.includes(q))
      );
    });
  }, [guideBundle.faqs, faqCategory, searchQuery]);

  const filteredControls = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return guideBundle.controlDictionary.filter((ctrl) => {
      if (impactFilter !== 'ALL' && !ctrl.impacts.includes(impactFilter)) return false;
      if (!q) return true;
      return (
        ctrl.name.toLowerCase().includes(q) ||
        ctrl.whatItDoes.toLowerCase().includes(q) ||
        ctrl.impactDetail.toLowerCase().includes(q) ||
        ctrl.recommendation.toLowerCase().includes(q)
      );
    });
  }, [guideBundle.controlDictionary, impactFilter, searchQuery]);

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

  return (
    <div className="flex flex-col h-full bg-obsidian-bg">
      <div className="p-4 border-b border-obsidian-border bg-obsidian-surface flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center space-x-2">
            <HelpCircle className="w-4 h-4 text-emerald-primary shrink-0" />
            <h2 className="text-xs font-semibold text-nordic-text uppercase tracking-wider truncate">
              {t.help?.title || 'Pusat Bantuan & Dokumentasi'}
            </h2>
          </div>
          <p className="text-[11px] text-nordic-muted truncate">
            {t.help?.subtitle || 'Panduan fitur Overlay, pengaturan Performa & Custom, FAQ, dan struktur launcher'}
          </p>
        </div>

        <div data-tour="help-search-box" className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-nordic-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              const val = e.target.value;
              setSearchQuery(val);
              if (val.trim() && activeTab !== 'faq' && activeTab !== 'performance') {
                setActiveTab('faq');
              }
            }}
            placeholder={t.help?.searchPlaceholder || 'Cari solusi kendala, performa, atau kontrol...'}
            className="pl-8 pr-3 py-1.5 bg-obsidian-card border border-obsidian-border rounded text-xs text-nordic-text placeholder-nordic-muted focus:outline-none focus:border-emerald-primary/60 w-full transition-colors"
          />
        </div>
      </div>

      {actionNotice && (
        <div className="px-4 py-2 text-xs flex items-center space-x-2 bg-emerald-dark/30 border-b border-emerald-primary text-emerald-active animate-fade-in">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      <div
        data-tour="help-subtabs"
        className="px-4 pt-3 border-b border-obsidian-border bg-obsidian-surface/60 flex items-center space-x-1 sm:space-x-2 overflow-x-auto no-scrollbar"
      >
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
          data-tour="help-perf-tab"
          onClick={() => setActiveTab('performance')}
          className={`flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'performance'
              ? 'border-emerald-primary text-emerald-active'
              : 'border-transparent text-nordic-muted hover:text-nordic-text'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span>{t.help?.tabPerformance || (isEn ? 'Performance & Custom Guide' : 'Panduan Performa & Custom')}</span>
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

      <div data-tour="help-content-card" className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'overlay' && (
          <div className="space-y-4">
            <section className="border border-emerald-primary/35 bg-obsidian-card rounded-xl p-4 space-y-3.5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-obsidian-border pb-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-nordic-text">{t.helpOverlay.cardTitle}</h3>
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
                      Fabric / Quilt: 1.20.1 • 1.21.1 • 1.21.4 • 26.3 • 26.4 / 26.4.1
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300">
                      NeoForge: 1.21.1 • 1.21.4 • 26.3 • 26.4 / 26.4.1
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

                <button
                  type="button"
                  onClick={() => setActiveTab('performance')}
                  className="px-3.5 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{t.help?.tabPerformance || (isEn ? 'Performance & Custom Guide' : 'Panduan Performa & Custom')}</span>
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
                      <span className="text-xs font-bold text-nordic-text leading-snug">{step.title}</span>
                    </div>
                    <p className="text-[11px] text-nordic-muted leading-relaxed">{step.desc}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2.5">
              <div className="px-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-nordic-text">
                  {t.helpOverlay.systemsTitle}
                </h3>
                <p className="text-[11px] text-nordic-muted mt-0.5">{t.helpOverlay.systemsSubtitle}</p>
              </div>

              <div className="space-y-2">
                {guideBundle.overlaySystems.map((sys, idx) => {
                  const Icon = OVERLAY_SYSTEM_ICONS[idx % OVERLAY_SYSTEM_ICONS.length] || Keyboard;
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
                              <h4 className="text-xs font-bold text-nordic-text">{sys.title}</h4>
                            </div>
                            <p className="text-[11px] text-nordic-muted leading-relaxed">{sys.summary}</p>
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
                            {sys.details.map((line, dIdx) => (
                              <li key={dIdx} className="flex items-start gap-2">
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

        {activeTab === 'performance' && (
          <div className="space-y-5">
            <section className="border border-emerald-primary/35 bg-obsidian-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                  <Gauge className="w-4 h-4 shrink-0" />
                  <span>
                    {isEn
                      ? 'Complete Performance, Power Profile & Custom Tuning Guide'
                      : 'Panduan Lengkap Performa, Profil Daya & Pengaturan Custom'}
                  </span>
                </div>
                <p className="text-[11px] text-nordic-muted leading-relaxed">
                  {isEn
                    ? 'Learn what every performance toggle does, follow ready-made Custom recipes for your hardware, and avoid Minecraft JVM RAM over-allocation stutters.'
                    : 'Pelajari fungsi setiap sakelar performa, ikuti resep Custom siap pakai sesuai spesifikasi PC Anda, dan hindari stutter akibat salah alokasi RAM JVM Minecraft.'}
                </p>
              </div>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-3.5 py-2 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Open Performance Settings' : 'Buka Pengaturan Performa'}</span>
                </button>
              )}
            </section>

            <section className="border border-obsidian-border bg-obsidian-card rounded-xl p-4 space-y-3 shadow-sm">
              <div className="border-b border-obsidian-border pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-nordic-text">
                  {isEn ? '1. Power Profile Comparison (Auto-Detected on Startup)' : '1. Perbandingan 4 Profil Daya (Deteksi Hardware Otomatis)'}
                </h3>
                <p className="text-[11px] text-nordic-muted mt-0.5">
                  {isEn
                    ? 'LoadModer checks your RAM and GPU at startup. Changing any individual switch automatically transitions to Custom.'
                    : 'LoadModer mengecek RAM & GPU saat awal buka. Mengubah salah satu sakelar manual otomatis memindahkan profil ke Custom.'}
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {guideBundle.powerMatrix.map((row) => (
                  <div
                    key={row.id}
                    className="p-3 rounded-lg bg-obsidian-surface border border-obsidian-border space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-300">{row.label}</span>
                      <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted">
                        {row.id}
                      </span>
                    </div>
                    <div className="text-[11px] text-nordic-text">
                      <strong className="text-nordic-muted">Target: </strong>
                      {row.targetHardware}
                    </div>
                    <div className="text-[10px] text-nordic-muted leading-relaxed space-y-0.5 font-mono">
                      <div>• {row.windowBehavior}</div>
                      <div>• {row.visualAndOsr}</div>
                      <div>• {row.smtcAndHeavy}</div>
                    </div>
                    <p className="text-[11px] text-nordic-text/90 pt-1 border-t border-obsidian-border/60">
                      {row.whenToUse}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2.5">
              <div className="px-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-nordic-text">
                  {isEn ? '2. Ready-to-Use Custom Setup Recipes by PC Spec' : '2. Resep Setting Custom Siap Pakai Berdasarkan Spesifikasi PC'}
                </h3>
                <p className="text-[11px] text-nordic-muted mt-0.5">
                  {isEn
                    ? 'Unsure how to configure Custom mode? Click the scenario that matches your PC and apply each listed value in Settings.'
                    : 'Bingung cara mengatur mode Custom? Klik skenario yang paling cocok dengan PC Anda dan tiru setelannya di Pengaturan.'}
                </p>
              </div>

              <div className="space-y-2">
                {guideBundle.customRecipes.map((recipe) => {
                  const isOpen = expandedRecipeId === recipe.id;
                  return (
                    <div
                      key={recipe.id}
                      className={`border rounded-xl overflow-hidden transition-colors shadow-sm ${
                        isOpen ? 'border-emerald-primary/50 bg-obsidian-card' : 'border-obsidian-border bg-obsidian-card/90'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedRecipeId(isOpen ? null : recipe.id)}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 hover:bg-obsidian-hover transition-colors cursor-pointer"
                      >
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/35 text-emerald-300">
                              {recipe.badge}
                            </span>
                            <h4 className="text-xs font-bold text-nordic-text">{recipe.title}</h4>
                          </div>
                          <p className="text-[10px] font-mono text-sky-300/90">{recipe.targetSpec}</p>
                          <p className="text-[11px] text-nordic-muted leading-relaxed">{recipe.summary}</p>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 text-nordic-muted shrink-0 mt-1 transition-transform ${
                            isOpen ? 'rotate-90 text-emerald-primary' : ''
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-2.5 border-t border-obsidian-border/70 bg-obsidian-surface/65 space-y-2 animate-fade-in">
                          {recipe.settings.map((s, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-lg bg-obsidian-bg border border-obsidian-border/80 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-nordic-text">{s.control}</div>
                                <div className="text-[10px] text-nordic-muted mt-0.5 leading-relaxed">{s.reason}</div>
                              </div>
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 shrink-0 self-start">
                                {s.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="border border-obsidian-border bg-obsidian-card rounded-xl p-4 space-y-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-obsidian-border pb-2.5">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-nordic-text">
                    {isEn ? '3. Complete Dictionary of All 12 Custom Controls' : '3. Kamus Rinci Seluruh 12 Kontrol Custom & Kompatibilitas'}
                  </h3>
                  <p className="text-[11px] text-nordic-muted mt-0.5">
                    {isEn
                      ? 'Filter by hardware impact (FPS, RAM, GPU, CPU) or use the search bar above.'
                      : 'Filter berdasarkan dampak ke FPS, RAM, GPU, atau CPU, atau cari langsung lewat kotak pencarian di atas.'}
                  </p>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {(['ALL', 'FPS', 'RAM', 'GPU', 'CPU'] as const).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setImpactFilter(tag)}
                      className={`px-2 py-1 rounded text-[10px] font-mono font-bold border cursor-pointer transition-colors ${
                        impactFilter === tag
                          ? 'bg-emerald-tint border-emerald-primary/60 text-emerald-300'
                          : 'bg-obsidian-surface border-obsidian-border text-nordic-muted hover:text-nordic-text'
                      }`}
                    >
                      {tag === 'ALL' ? (isEn ? 'All' : 'Semua') : tag}
                    </button>
                  ))}
                </div>
              </div>

              {filteredControls.length === 0 ? (
                <div className="p-6 text-center text-xs text-nordic-muted border border-dashed border-obsidian-border rounded-lg">
                  {isEn ? 'No performance controls matched your filter.' : 'Tidak ada kontrol performa yang cocok dengan pencarian Anda.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {filteredControls.map((ctrl) => (
                    <div
                      key={ctrl.id}
                      className="p-3 rounded-lg bg-obsidian-surface border border-obsidian-border space-y-1.5 flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-start justify-between gap-1.5">
                          <h4 className="text-xs font-bold text-nordic-text leading-snug">{ctrl.name}</h4>
                          <div className="flex items-center gap-1 shrink-0">
                            {ctrl.impacts.map((imp) => (
                              <span
                                key={imp}
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-obsidian-card border border-emerald-500/30 text-emerald-300"
                              >
                                {imp}
                              </span>
                            ))}
                          </div>
                        </div>
                        <p className="text-[11px] text-nordic-text/90 leading-relaxed">{ctrl.whatItDoes}</p>
                        <p className="text-[10px] text-nordic-muted leading-relaxed">
                          <strong className="text-sky-300">{isEn ? 'Impact: ' : 'Dampak: '}</strong>
                          {ctrl.impactDetail}
                        </p>
                      </div>
                      <div className="pt-1.5 border-t border-obsidian-border/70 text-[10px] text-emerald-300/95 leading-relaxed">
                        <strong>{isEn ? 'Recommended: ' : 'Rekomendasi: '}</strong>
                        {ctrl.recommendation}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="border border-obsidian-border bg-obsidian-card rounded-xl p-4 space-y-2.5 shadow-sm">
              <div className="border-b border-obsidian-border pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-nordic-text">
                  {isEn ? '4. In-Game Companion Mod Settings (5 Tabs inside Minecraft)' : '4. Pengaturan Companion Mod In-Game (5 Tab di Dalam Minecraft)'}
                </h3>
                <p className="text-[11px] text-nordic-muted mt-0.5">
                  {isEn
                    ? 'Open via Options → Video Settings → LoadModer (Sodium), Mod Menu, Mods → Config, or Options → LoadModer...'
                    : 'Buka lewat Options → Video Settings → LoadModer (Sodium), Mod Menu, Mods → Config, atau Options → LoadModer...'}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {guideBundle.companionConfigTips.map((item) => (
                  <div
                    key={item.tab}
                    className="p-2.5 rounded-lg bg-obsidian-surface border border-obsidian-border text-[11px] leading-relaxed"
                  >
                    <span className="font-bold text-emerald-300 block">{item.tab}</span>
                    <span className="text-nordic-muted">{item.tip}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'faq' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                {([
                  { id: 'all', label: isEn ? 'All' : 'Semua' },
                  { id: 'performance', label: isEn ? 'Performance & RAM' : 'Performa & RAM' },
                  { id: 'overlay', label: 'Overlay' },
                  { id: 'crash', label: 'Crash' },
                  { id: 'mods', label: 'Mods' },
                  { id: 'launcher', label: 'Launcher' },
                  { id: 'antivirus', label: 'Antivirus' },
                ] as const).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFaqCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition-colors ${
                      faqCategory === cat.id
                        ? 'bg-emerald-tint border-emerald-primary/60 text-emerald-300'
                        : 'bg-obsidian-surface border-obsidian-border text-nordic-muted hover:text-nordic-text'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="text-[11px] font-mono text-nordic-muted flex items-center gap-2">
                <span>
                  {(t.help?.showingSolutions || 'Menampilkan {count} solusi permasalahan umum').replace(
                    '{count}',
                    String(filteredFaq.length)
                  )}
                </span>
                {(searchQuery || faqCategory !== 'all') && (
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setFaqCategory('all');
                    }}
                    className="text-emerald-primary hover:underline cursor-pointer"
                  >
                    {t.help?.resetSearch || 'Reset Pencarian'}
                  </button>
                )}
              </div>
            </div>

            {filteredFaq.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-obsidian-border rounded-lg text-xs text-nordic-muted">
                {(t.help?.noMatchingTopic || 'Tidak ada topik solusi yang cocok dengan kata kunci "{query}".').replace(
                  '{query}',
                  searchQuery || faqCategory
                )}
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
                        <p className="text-[11px] text-nordic-muted leading-relaxed">{item.summary}</p>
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

        {activeTab === 'launcher' && (
          <div className="flex flex-wrap items-start gap-4">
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
                      <ChevronRight
                        className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-emerald-primary' : 'text-nordic-muted'}`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-[2_1_300px] min-w-0 border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-4 shadow-sm">
              <div className="border-b border-obsidian-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <h3 className="text-sm font-bold text-nordic-text">{activeLauncher.name}</h3>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-950/40 text-emerald-400 border border-emerald-500/30">
                    {activeLauncher.badge}
                  </span>
                </div>
                <p className="text-xs text-nordic-muted leading-relaxed">{activeLauncher.notes}</p>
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

            {onOpenSettings && (
              <div className="p-4 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center space-x-2 text-sky-400 font-bold text-xs">
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>{isEn ? 'Performance & Auto-Compat Settings' : 'Pengaturan Performa & Auto-Compat'}</span>
                  </div>
                  <p className="text-[11px] text-nordic-muted leading-relaxed">
                    {isEn
                      ? 'Jump directly to Master Kill Switch, Power Profiles (Ultra-Light/Balanced/Full/Custom), and per-module compat overrides.'
                      : 'Lompat langsung ke Master Kill Switch, Profil Daya (Ultra-Light/Balanced/Full/Custom), dan override kompatibilitas per modul.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="w-full flex items-center justify-center space-x-1.5 px-3 py-2 rounded bg-sky-500/15 border border-sky-500/40 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 transition-colors cursor-pointer"
                >
                  <span>{isEn ? 'Open Settings' : 'Buka Pengaturan'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
