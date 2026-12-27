import path from 'node:path';
import crypto from 'node:crypto';
import { existsSync, createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipArchive } from 'archiver';
import { APP_VERSION, USER_AGENT } from '../../constants.js';
import { mainTr } from './desktopSettings.js';

function computeSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export interface CompanionModArtifact {
  id: string;
  mcVersion: string;
  loader: 'fabric' | 'quilt' | 'neoforge' | 'forge';
  modVersion: string;
  fileName: string;
  source: 'bundled' | 'github';
  localPath?: string;
  downloadUrl?: string;
  zipDownloadUrl?: string;
  sha256?: string;
  supportedVersionNote: string;
}

function formatLoaderNote(loader: 'fabric' | 'quilt' | 'neoforge' | 'forge', mcVersion: string): string {
  const versionLabel = mcVersion === '26.4' ? '26.4 / 26.4.1' : mcVersion;
  if (loader === 'fabric' || loader === 'quilt') {
    return `Fabric / Quilt • MC ${versionLabel}`;
  }
  if (loader === 'neoforge') {
    return `NeoForge • MC ${versionLabel}`;
  }
  return `Forge • MC ${versionLabel}`;
}

export function parseCompanionManifestJson(raw: unknown): CompanionModArtifact[] {
  if (!raw || typeof raw !== 'object') return [];
  const list = (raw as { artifacts?: unknown }).artifacts;
  if (!Array.isArray(list)) return [];

  const results: CompanionModArtifact[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const loaderRaw = String(rec.loader || '').toLowerCase();
    const loader =
      loaderRaw === 'neoforge'
        ? 'neoforge'
        : loaderRaw === 'forge'
        ? 'forge'
        : loaderRaw === 'fabric' || loaderRaw === 'quilt'
        ? 'fabric'
        : null;
    const mcVersion = String(rec.mcVersion || '').trim();
    const modVersion = String(rec.modVersion || '').trim();
    const fileName = String(rec.fileName || '').trim();
    const downloadUrl = String(rec.downloadUrl || '').trim();
    if (!loader || !mcVersion || !modVersion || !fileName || !downloadUrl) continue;

    const id = `${loader}-${mcVersion}`;
    if (seen.has(id)) continue;
    seen.add(id);

    results.push({
      id,
      mcVersion,
      loader,
      modVersion,
      fileName,
      source: 'github',
      downloadUrl,
      zipDownloadUrl:
        typeof rec.zipDownloadUrl === 'string' && rec.zipDownloadUrl.trim()
          ? rec.zipDownloadUrl.trim()
          : undefined,
      sha256: typeof rec.sha256 === 'string' && rec.sha256.trim() ? rec.sha256.trim() : undefined,
      supportedVersionNote: formatLoaderNote(loader, mcVersion),
    });
  }
  return results;
}

export interface CompanionModStatus {
  installed: boolean;
  installedFile?: string;
  updateAvailable?: boolean;
  compatible: boolean;
  instanceName?: string;
  instanceVersion?: string;
  instanceLoader?: string;
  recommendedTarget: CompanionModArtifact | null;
  availableTargets: CompanionModArtifact[];
  source: 'github' | 'bundled' | 'none';
}

const GITHUB_RELEASES_URL = 'https://api.github.com/repos/2Hafast8/LoadModer/releases?per_page=10';
const GITHUB_CACHE_TTL_MS = 10 * 60 * 1000;

let githubCache: { fetchedAt: number; artifacts: CompanionModArtifact[] } | null = null;

function parseCompanionJarFilename(fileName: string): {
  modVersion: string;
  mcVersion: string;
  loader: 'fabric' | 'neoforge' | 'forge';
} | null {
  // Matches: loadmoder-companion-2.0.0+mc26.3.jar or loadmoder-companion-2.0.0-neoforge+mc1.21.4.jar
  const match = fileName.match(
    /^loadmoder-companion-([0-9]+\.[0-9]+\.[0-9]+)(?:-(fabric|neoforge|forge))?\+mc([0-9]+\.[0-9]+(?:\.[0-9]+)?)\.jar$/i
  );
  if (!match) return null;
  const loaderRaw = (match[2] || 'fabric').toLowerCase();
  const loader =
    loaderRaw === 'neoforge' ? 'neoforge' : loaderRaw === 'forge' ? 'forge' : 'fabric';
  return {
    modVersion: match[1],
    mcVersion: match[3],
    loader,
  };
}

function resolveBundledCompanionDirs(extraDir?: string): string[] {
  const dirs = new Set<string>();
  if (extraDir) dirs.add(extraDir);
  if (process.resourcesPath) {
    dirs.add(path.join(process.resourcesPath, 'companion-mods'));
    dirs.add(path.join(process.resourcesPath, 'assets', 'companion-mods'));
  }
  dirs.add(path.resolve(process.cwd(), 'assets', 'companion-mods'));
  dirs.add(path.resolve(process.cwd(), '..', 'LoadModer-mod', 'versions'));
  return Array.from(dirs);
}

export async function listBundledCompanionArtifacts(
  customBundleDir?: string
): Promise<CompanionModArtifact[]> {
  const results: CompanionModArtifact[] = [];
  const seen = new Set<string>();

  for (const dir of resolveBundledCompanionDirs(customBundleDir)) {
    if (!existsSync(dir)) continue;
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.jar')) continue;
        if (entry.name.includes('-sources')) continue;
        const parsed = parseCompanionJarFilename(entry.name);
        if (!parsed) continue;
        const id = `${parsed.loader}-${parsed.mcVersion}`;
        if (seen.has(id)) continue;
        seen.add(id);
        results.push({
          id,
          mcVersion: parsed.mcVersion,
          loader: parsed.loader,
          modVersion: parsed.modVersion,
          fileName: entry.name,
          source: 'bundled',
          localPath: path.join(dir, entry.name),
          supportedVersionNote: formatLoaderNote(parsed.loader, parsed.mcVersion),
        });
      }
    } catch {}
  }

  return results.sort((a, b) => b.mcVersion.localeCompare(a.mcVersion, undefined, { numeric: true }));
}

export async function fetchGitHubCompanionArtifacts(): Promise<CompanionModArtifact[]> {
  if (githubCache && Date.now() - githubCache.fetchedAt < GITHUB_CACHE_TTL_MS) {
    return githubCache.artifacts;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    let res: Response;
    try {
      res = await fetch(GITHUB_RELEASES_URL, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) return [];

    const releases = (await res.json()) as Array<{
      assets?: Array<{ name: string; browser_download_url: string }>;
    }>;
    const artifacts: CompanionModArtifact[] = [];
    const seen = new Set<string>();

    // Prefer companion-manifest.json from CI for verified SHA-256 and multi-loader targets
    for (const rel of releases) {
      const manifestAsset = (rel.assets ?? []).find((a) => a.name === 'companion-manifest.json');
      if (!manifestAsset) continue;
      const mController = new AbortController();
      const mTimeout = setTimeout(() => mController.abort(), 3000);
      try {
        const mRes = await fetch(manifestAsset.browser_download_url, {
          headers: { 'User-Agent': USER_AGENT },
          signal: mController.signal,
        });
        if (mRes.ok) {
          const parsedManifest = parseCompanionManifestJson(await mRes.json());
          for (const item of parsedManifest) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            artifacts.push(item);
          }
        }
      } catch {
      } finally {
        clearTimeout(mTimeout);
      }
    }

    // Fallback to direct JAR assets if release has no manifest
    for (const rel of releases) {
      for (const asset of rel.assets ?? []) {
        if (!asset.name.endsWith('.jar') || asset.name.includes('-sources')) continue;
        const parsed = parseCompanionJarFilename(asset.name);
        if (!parsed) continue;
        const id = `${parsed.loader}-${parsed.mcVersion}`;
        if (seen.has(id)) continue;
        seen.add(id);
        artifacts.push({
          id,
          mcVersion: parsed.mcVersion,
          loader: parsed.loader,
          modVersion: parsed.modVersion,
          fileName: asset.name,
          source: 'github',
          downloadUrl: asset.browser_download_url,
          supportedVersionNote: formatLoaderNote(parsed.loader, parsed.mcVersion),
        });
      }
    }

    githubCache = { fetchedAt: Date.now(), artifacts };
    return artifacts;
  } catch {
    return [];
  }
}

export async function listHybridCompanionArtifacts(
  customBundleDir?: string,
  skipNetwork = false
): Promise<{ artifacts: CompanionModArtifact[]; source: 'github' | 'bundled' | 'none' }> {
  const bundled = await listBundledCompanionArtifacts(customBundleDir);
  const remote = skipNetwork ? [] : await fetchGitHubCompanionArtifacts();

  const merged = new Map<string, CompanionModArtifact>();
  // Bundled local artifacts act as instant offline fallback
  for (const item of bundled) {
    merged.set(item.id, item);
  }
  // Prefer remote if strictly newer modVersion or not present locally
  for (const item of remote) {
    const existing = merged.get(item.id);
    if (!existing || item.modVersion.localeCompare(existing.modVersion, undefined, { numeric: true }) > 0) {
      merged.set(item.id, item);
    }
  }

  const list = Array.from(merged.values()).sort((a, b) =>
    b.mcVersion.localeCompare(a.mcVersion, undefined, { numeric: true })
  );
  const source: 'github' | 'bundled' | 'none' =
    remote.length > 0 ? 'github' : bundled.length > 0 ? 'bundled' : 'none';
  return { artifacts: list, source };
}

export function matchCompanionArtifact(
  mcVersion: string | undefined,
  loader: string | undefined,
  artifacts: CompanionModArtifact[]
): CompanionModArtifact | null {
  if (artifacts.length === 0) return null;
  const rawLoader = (loader || 'fabric').toLowerCase();
  const normalizedLoader = rawLoader === 'quilt' ? 'fabric' : rawLoader;
  const loaderMatches = artifacts
    .filter((a) => a.loader === normalizedLoader)
    .sort((a, b) => b.mcVersion.localeCompare(a.mcVersion, undefined, { numeric: true }));
  if (loaderMatches.length === 0) {
    return null;
  }

  const cleanVer = (mcVersion || '').trim();
  if (!cleanVer) return loaderMatches[0];

  const exact = loaderMatches.find((a) => a.mcVersion === cleanVer);
  if (exact) return exact;

  const parts = cleanVer.split('.');
  const familyPrefix = parts.length >= 2 ? `${parts[0]}.${parts[1]}` : parts[0];
  const familyMatch = loaderMatches.find(
    (a) => a.mcVersion === familyPrefix || a.mcVersion.startsWith(`${familyPrefix}.`)
  );
  if (familyMatch) return familyMatch;

  // MC 26.x+ year-based versioning fallback (e.g. 26.2 -> latest 26.x)
  const majorNum = Number.parseInt(parts[0] || '', 10);
  if (Number.isFinite(majorNum) && majorNum >= 26) {
    const yearMatch = loaderMatches.find((a) => a.mcVersion.startsWith(`${parts[0]}.`));
    if (yearMatch) return yearMatch;
  }

  return null;
}

/**
 * Best-effort removes older duplicate loadmoder-companion-*.jar files in modsDir,
 * keeping only the newest version (safe if an older JAR is locked by a running Minecraft JVM).
 */
export async function pruneDuplicateCompanionJars(modsDir: string): Promise<string[]> {
  if (!modsDir || !existsSync(modsDir)) return [];
  const removed: string[] = [];
  try {
    const files = await readdir(modsDir);
    const matching = files.filter(
      (f) => /^loadmoder-companion-.*\.jar$/i.test(f) && !f.endsWith('.disabled')
    );
    if (matching.length <= 1) return [];
    matching.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (let i = 1; i < matching.length; i++) {
      const stale = matching[i];
      try {
        await rm(path.join(modsDir, stale), { force: true });
        removed.push(stale);
      } catch {
        // Locked by running Minecraft on Windows — will be flagged via updateAvailable
      }
    }
  } catch {}
  return removed;
}

export async function getCompanionModStatus(
  instance: { name?: string; gameVersion?: string; loader?: string; modsDir?: string } | null,
  options?: { customBundleDir?: string; skipNetwork?: boolean }
): Promise<CompanionModStatus> {
  const { artifacts, source } = await listHybridCompanionArtifacts(
    options?.customBundleDir,
    options?.skipNetwork
  );

  let installedFile: string | undefined;
  let duplicateOldJars = false;
  if (instance?.modsDir && existsSync(instance.modsDir)) {
    try {
      await pruneDuplicateCompanionJars(instance.modsDir);
      const files = await readdir(instance.modsDir);
      const matching = files.filter(
        (f) => /^loadmoder-companion-.*\.jar$/i.test(f) && !f.endsWith('.disabled')
      );
      if (matching.length > 0) {
        // Prefer highest version filename as primary installedFile; flag remaining locked duplicates
        matching.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        installedFile = matching[0];
        duplicateOldJars = matching.length > 1;
      }
    } catch {}
  }

  const recommended = matchCompanionArtifact(instance?.gameVersion, instance?.loader, artifacts);

  let updateAvailable = duplicateOldJars;
  if (!updateAvailable && installedFile && instance?.modsDir && recommended) {
    try {
      const installedPath = path.join(instance.modsDir, installedFile);
      if (recommended.fileName !== installedFile) {
        updateAvailable = true;
      } else if (recommended.localPath && existsSync(recommended.localPath)) {
        const [installedHash, targetHash] = await Promise.all([
          computeSha256(installedPath),
          computeSha256(recommended.localPath),
        ]);
        updateAvailable = installedHash !== targetHash;
      } else if (recommended.sha256) {
        const installedHash = await computeSha256(installedPath);
        updateAvailable = installedHash.toLowerCase() !== recommended.sha256.toLowerCase();
      }
    } catch {}
  }

  return {
    installed: Boolean(installedFile),
    installedFile,
    updateAvailable,
    compatible: Boolean(recommended),
    instanceName: instance?.name,
    instanceVersion: instance?.gameVersion,
    instanceLoader: instance?.loader,
    recommendedTarget: recommended,
    availableTargets: artifacts,
    source,
  };
}

async function resolveArtifactToLocalFile(
  artifact: CompanionModArtifact,
  tempDir: string
): Promise<string> {
  if (artifact.localPath && existsSync(artifact.localPath)) {
    return artifact.localPath;
  }
  if (!artifact.downloadUrl) {
    throw new Error(mainTr(
      `Companion Mod file ${artifact.fileName} is not available locally or online.`,
      `Berkas Companion Mod ${artifact.fileName} tidak tersedia secara lokal maupun online.`
    ));
  }

  await mkdir(tempDir, { recursive: true });
  const partPath = path.join(tempDir, `${artifact.fileName}.part`);
  const finalPath = path.join(tempDir, artifact.fileName);

  const res = await fetch(artifact.downloadUrl, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok || !res.body) {
    throw new Error(mainTr(
      `Failed to download ${artifact.fileName} (HTTP ${res.status})`,
      `Gagal mengunduh ${artifact.fileName} (HTTP ${res.status})`
    ));
  }

  try {
    await pipeline(Readable.fromWeb(res.body as any), createWriteStream(partPath));
  } catch (err) {
    await rm(partPath, { force: true }).catch(() => {});
    throw err;
  }

  if (artifact.sha256) {
    const actual = await computeSha256(partPath);
    if (actual.toLowerCase() !== artifact.sha256.toLowerCase()) {
      await rm(partPath, { force: true }).catch(() => {});
      throw new Error(mainTr(
        'Companion Mod SHA-256 checksum verification failed.',
        'Verifikasi checksum SHA-256 Companion Mod gagal.'
      ));
    }
  }

  await rename(partPath, finalPath);
  return finalPath;
}

export async function installCompanionModToInstance(
  modsDir: string,
  artifact: CompanionModArtifact
): Promise<{ installedPath: string; fileName: string }> {
  await mkdir(modsDir, { recursive: true });
  const tempDir = path.join(modsDir, '.loadmoder-tmp');
  const partDest = path.join(modsDir, `${artifact.fileName}.part`);
  const finalDest = path.join(modsDir, artifact.fileName);

  try {
    const sourcePath = await resolveArtifactToLocalFile(artifact, tempDir);

    try {
      const existing = await readdir(modsDir);
      for (const file of existing) {
        if (/^loadmoder-companion-.*\.jar(\.disabled)?$/i.test(file) && file !== artifact.fileName) {
          await rm(path.join(modsDir, file), { force: true }).catch(() => {});
        }
      }
    } catch {}

    await copyFile(sourcePath, partDest);
    await rename(partDest, finalDest);
    return { installedPath: finalDest, fileName: artifact.fileName };
  } catch (err) {
    await rm(partDest, { force: true }).catch(() => {});
    throw err;
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function exportCompanionModZip(
  artifact: CompanionModArtifact,
  destZipPath: string
): Promise<{ zipPath: string; fileName: string }> {
  const tempDir = path.join(path.dirname(destZipPath), '.loadmoder-zip-tmp');
  try {
    const jarPath = await resolveArtifactToLocalFile(artifact, tempDir);
    await mkdir(path.dirname(destZipPath), { recursive: true });

    const guideText = mainTr(
      [
        `LoadModer Companion Mod — In-Game Overlay Package (v${artifact.modVersion})`,
        `Target: ${artifact.supportedVersionNote}`,
        `LoadModer Desktop App: v${APP_VERSION}`,
        '',
        'MANUAL INSTALLATION:',
        `1. Extract "${artifact.fileName}" from this .zip archive.`,
        '2. Copy the .jar file into your Minecraft instance "mods/" folder.',
        '   (Example: %appdata%\\.minecraft\\mods\\)',
        '3. Make sure LoadModer Desktop is running (minimized to System Tray is fine).',
        '4. Launch Minecraft and press Shift + Tab (or your custom keybind) to open the In-Game Overlay!',
        '',
        'IN-GAME SETTINGS & COMPATIBILITY:',
        '- Multi-loader support: Fabric / Quilt (1.20.1 - 26.4.1), NeoForge (1.21.1 - 26.4.1), and Forge (1.20.1).',
        '- Compatible with Sodium, Iris Shaders, Embeddium, Rubidium, Oculus & Mod Menu.',
        '- In-game settings are available in Sodium Video Settings -> LoadModer, Mod Menu (Fabric), Mods -> Config (NeoForge/Forge), or Options -> LoadModer...',
        '',
      ].join('\r\n'),
      [
        `LoadModer Companion Mod — Paket In-Game Overlay (v${artifact.modVersion})`,
        `Target: ${artifact.supportedVersionNote}`,
        `Aplikasi LoadModer Desktop: v${APP_VERSION}`,
        '',
        'CARA PEMASANGAN MANUAL:',
        `1. Ekstrak berkas "${artifact.fileName}" dari dalam arsip .zip ini.`,
        '2. Salin berkas .jar tersebut ke folder "mods/" pada instance Minecraft Anda.',
        '   (Contoh: %appdata%\\.minecraft\\mods\\)',
        '3. Pastikan LoadModer Desktop sedang berjalan (boleh diminimalkan ke System Tray).',
        '4. Jalankan Minecraft dan tekan Shift + Tab (atau keybind kustom Anda) untuk membuka In-Game Overlay!',
        '',
        'PENGATURAN IN-GAME & KOMPATIBILITAS:',
        '- Mendukung multi-loader: Fabric / Quilt (1.20.1 - 26.4.1), NeoForge (1.21.1 - 26.4.1), dan Forge (1.20.1).',
        '- Kompatibel dengan Sodium, Iris Shaders, Embeddium, Rubidium, Oculus & Mod Menu.',
        '- Pengaturan in-game tersedia di Sodium Video Settings -> LoadModer, Mod Menu (Fabric), Mods -> Config (NeoForge/Forge), atau Options -> LoadModer...',
        '',
      ].join('\r\n')
    );

    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(destZipPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });

      output.on('close', () => resolve());
      output.on('error', reject);
      archive.on('error', reject);

      archive.pipe(output);
      archive.file(jarPath, { name: artifact.fileName });
      archive.append(guideText, { name: mainTr('HOW-TO-INSTALL-OVERLAY.txt', 'CARA-PASANG-OVERLAY.txt') });
      void archive.finalize();
    });

    return { zipPath: destZipPath, fileName: path.basename(destZipPath) };
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
