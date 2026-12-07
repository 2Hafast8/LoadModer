import path from 'node:path';
import crypto from 'node:crypto';
import { existsSync, createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import unzipper from 'unzipper';
import { GLOBAL_CONFIG_DIR, USER_AGENT } from '../../constants.js';

export type JbrMajorVersion = 21 | 25;

export interface JbrReleaseSpec {
  major: JbrMajorVersion;
  label: string;
  archiveName: string;
  downloadUrl: string;
  checksumUrl: string;
  approxSizeMb: number;
}

export interface JbrRuntimeStatus {
  major: JbrMajorVersion;
  label: string;
  installed: boolean;
  javaExePath: string | null;
  installDir: string;
  approxSizeMb: number;
  downloading: boolean;
  progressPercent: number;
  stage?: string;
}

export const JBR_RELEASES: Record<JbrMajorVersion, JbrReleaseSpec> = {
  25: {
    major: 25,
    label: 'JetBrains Runtime 25 (DCEVM • MC 26.x)',
    archiveName: 'jbr-25.0.5.1-windows-x64-b635.117.zip',
    downloadUrl:
      'https://cache-redirector.jetbrains.com/intellij-jbr/jbr-25.0.5.1-windows-x64-b635.117.zip',
    checksumUrl:
      'https://cache-redirector.jetbrains.com/intellij-jbr/jbr-25.0.5.1-windows-x64-b635.117.zip.checksum',
    approxSizeMb: 96,
  },
  21: {
    major: 21,
    label: 'JetBrains Runtime 21 (DCEVM • MC 1.20.1–1.21.x)',
    archiveName: 'jbr-21.0.11-windows-x64-b1163.125.zip',
    downloadUrl:
      'https://cache-redirector.jetbrains.com/intellij-jbr/jbr-21.0.11-windows-x64-b1163.125.zip',
    checksumUrl:
      'https://cache-redirector.jetbrains.com/intellij-jbr/jbr-21.0.11-windows-x64-b1163.125.zip.checksum',
    approxSizeMb: 90,
  },
};

export const JBR_RUNTIMES_ROOT = path.join(GLOBAL_CONFIG_DIR, 'runtimes');
export const AGENT_JAR_PATH = path.join(GLOBAL_CONFIG_DIR, 'loadmoder-agent.jar');

/**
 * Selects the appropriate JetBrains Runtime major version for a Minecraft version string:
 * MC 26.x+ requires Java 25; MC 1.20.1–1.21.x runs cleanly on Java 21.
 */
export function resolveJbrMajorForMcVersion(mcVersion?: string): JbrMajorVersion {
  const clean = (mcVersion || '').trim();
  const firstPart = Number.parseInt(clean.split('.')[0] || '', 10);
  if (Number.isFinite(firstPart) && firstPart >= 26) {
    return 25;
  }
  return 21;
}

export function parseChecksumText(text: string): string | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  const firstToken = trimmed.split(/\s+/)[0] || '';
  if (/^[a-f0-9]{64,128}$/i.test(firstToken)) {
    return firstToken.toLowerCase();
  }
  return null;
}

function computeFileHash(filePath: string, algorithm: 'sha512' | 'sha256'): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

export function getJbrInstallDir(major: JbrMajorVersion, rootDir = JBR_RUNTIMES_ROOT): string {
  return path.join(rootDir, `jbr-${major}`);
}

export function findJbrJavaExecutable(major: JbrMajorVersion, rootDir = JBR_RUNTIMES_ROOT): string | null {
  const dir = getJbrInstallDir(major, rootDir);
  const direct = path.join(dir, 'bin', 'javaw.exe');
  if (existsSync(direct)) return direct;
  const fallbackJava = path.join(dir, 'bin', 'java.exe');
  if (existsSync(fallbackJava)) return fallbackJava;
  return null;
}

let activeDownloadState: {
  major: JbrMajorVersion;
  progressPercent: number;
  stage: string;
} | null = null;

export function getJbrRuntimeStatus(
  mcVersion?: string,
  rootDir = JBR_RUNTIMES_ROOT
): JbrRuntimeStatus {
  const major = resolveJbrMajorForMcVersion(mcVersion);
  const spec = JBR_RELEASES[major];
  const installDir = getJbrInstallDir(major, rootDir);
  const javaExePath = findJbrJavaExecutable(major, rootDir);
  const isDownloading = activeDownloadState?.major === major;

  return {
    major,
    label: spec.label,
    installed: Boolean(javaExePath),
    javaExePath,
    installDir,
    approxSizeMb: spec.approxSizeMb,
    downloading: isDownloading,
    progressPercent: isDownloading ? activeDownloadState!.progressPercent : javaExePath ? 100 : 0,
    stage: isDownloading ? activeDownloadState!.stage : undefined,
  };
}

export async function installJbrRuntime(
  major: JbrMajorVersion,
  onProgress?: (progressPercent: number, stage: string) => void,
  rootDir = JBR_RUNTIMES_ROOT
): Promise<{ success: boolean; javaExePath?: string; error?: string }> {
  if (activeDownloadState) {
    return { success: false, error: 'Pengunduhan JetBrains Runtime sudah berjalan.' };
  }

  const existing = findJbrJavaExecutable(major, rootDir);
  if (existing) {
    return { success: true, javaExePath: existing };
  }

  const spec = JBR_RELEASES[major];
  const finalDir = getJbrInstallDir(major, rootDir);
  const tmpDir = path.join(rootDir, `.jbr-${major}-tmp-${Date.now()}`);
  const zipPartPath = path.join(tmpDir, `${spec.archiveName}.part`);
  const extractDir = path.join(tmpDir, 'extracted');

  const report = (pct: number, stage: string) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    activeDownloadState = { major, progressPercent: clamped, stage };
    onProgress?.(clamped, stage);
  };

  try {
    await mkdir(tmpDir, { recursive: true });
    report(2, 'Mengambil checksum resmi JetBrains...');

    let expectedHash: string | null = null;
    try {
      const sumRes = await fetch(spec.checksumUrl, { headers: { 'User-Agent': USER_AGENT } });
      if (sumRes.ok) {
        expectedHash = parseChecksumText(await sumRes.text());
      }
    } catch {}

    report(5, `Mengunduh ${spec.label} (~${spec.approxSizeMb} MB)...`);
    const res = await fetch(spec.downloadUrl, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok || !res.body) {
      throw new Error(`Gagal mengunduh JBR ${major} (HTTP ${res.status})`);
    }

    const totalBytes = Number(res.headers.get('content-length') || '0');
    let downloadedBytes = 0;

    const ws = createWriteStream(zipPartPath);
    const reader = res.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          ws.write(Buffer.from(value));
          downloadedBytes += value.byteLength;
          if (totalBytes > 0) {
            const pct = 5 + (downloadedBytes / totalBytes) * 70;
            report(
              pct,
              `Mengunduh JBR ${major}: ${(downloadedBytes / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
            );
          }
        }
      }
    } finally {
      ws.end();
      await new Promise<void>((resolve, reject) => {
        ws.on('finish', () => resolve());
        ws.on('error', reject);
      });
    }

    if (expectedHash) {
      report(78, 'Memverifikasi integritas checksum...');
      const alg = expectedHash.length === 128 ? 'sha512' : 'sha256';
      const actualHash = await computeFileHash(zipPartPath, alg);
      if (actualHash !== expectedHash) {
        throw new Error('Verifikasi checksum JetBrains Runtime gagal.');
      }
    }

    report(82, 'Mengekstrak JetBrains Runtime...');
    await mkdir(extractDir, { recursive: true });
    const directory = await unzipper.Open.file(zipPartPath);
    await directory.extract({ path: extractDir });

    // Locate extracted root containing bin/javaw.exe (either extractDir directly or single nested folder)
    let resolvedRoot = extractDir;
    if (!existsSync(path.join(resolvedRoot, 'bin', 'javaw.exe'))) {
      const entries = await readdir(extractDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const candidate = path.join(extractDir, entry.name);
          if (existsSync(path.join(candidate, 'bin', 'javaw.exe'))) {
            resolvedRoot = candidate;
            break;
          }
        }
      }
    }

    if (!existsSync(path.join(resolvedRoot, 'bin', 'javaw.exe'))) {
      throw new Error('Arsip JetBrains Runtime tidak memuat bin/javaw.exe.');
    }

    report(96, 'Menyelesaikan instalasi runtime...');
    await rm(finalDir, { recursive: true, force: true }).catch(() => {});
    await rename(resolvedRoot, finalDir);
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});

    const javaExePath = findJbrJavaExecutable(major, rootDir);
    if (!javaExePath) {
      throw new Error('Gagal memverifikasi javaw.exe setelah ekstraksi JBR.');
    }

    report(100, 'JetBrains Runtime siap digunakan.');
    return { success: true, javaExePath };
  } catch (err: any) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return { success: false, error: err?.message || 'Gagal memasang JetBrains Runtime.' };
  } finally {
    activeDownloadState = null;
  }
}
