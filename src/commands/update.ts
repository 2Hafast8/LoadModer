import path from 'node:path';
import { rm } from 'node:fs/promises';
import { modrinthClient } from '../api/client.js';
import { instanceConfig } from '../core/instance/config.js';
import { DependencyGraph } from '../core/dependency/graph.js';
import { resolveAndInstallDependencies } from '../core/dependency/resolver.js';
import { scanModFiles, resolveModPathSafe } from '../core/instance/modScanner.js';
import { p, pc, exitIfCancel, showBanner } from '../ui/prompts.js';
import { hashFile } from '../utils/crypto.js';
import { formatBytes } from '../utils/format.js';
import { isTrueUpdate } from '../utils/versionCompare.js';
import pLimit from 'p-limit';
import type { VersionType, ModVersion, ModVersionFile, ModVersionDependency } from '../types/modrinth.js';

interface UpdateOptions {
  dir?: string;
  mcVersion?: string;
  loader?: string;
  prerelease?: boolean;
  yes?: boolean;
  targetFile?: string;
  skipBanner?: boolean;
  subfolders?: boolean;
}

export async function updateCommand(opts: UpdateOptions) {
  if (!opts.skipBanner) {
    showBanner();
  }
  await instanceConfig.load();
  const activeInst = instanceConfig.getActiveInstance();

  const modsDir = opts.dir ?? activeInst?.modsDir;
  if (!modsDir) {
    p.log.error('Folder mods belum ditentukan. Jalankan "loadmoder init" terlebih dahulu.');
    process.exitCode = 1;
    return;
  }

  const gameVersion = opts.mcVersion ?? activeInst?.gameVersion;
  const loader = opts.loader ?? activeInst?.loader;

  if (!gameVersion || !loader) {
    p.log.error('Versi Minecraft atau loader belum ditentukan. Gunakan -v dan -l.');
    process.exitCode = 1;
    return;
  }

  const s = p.spinner();
  s.start(pc.cyan('Memindai mod lokal dan mencari pembaruan di Modrinth...'));

  const instanceDir = activeInst?.rootDir ?? path.dirname(modsDir);
  const graph = new DependencyGraph(instanceDir);
  await graph.load();
  await graph.reconcileWithDisk(modsDir);

  const scanned = await scanModFiles(modsDir, { includeSubfolders: Boolean(opts.subfolders) });
  const activeJars = scanned.filter(
    (f) => f.enabled && (!opts.targetFile || f.relativePath === opts.targetFile || f.fileName === opts.targetFile)
  );

  if (activeJars.length === 0) {
    s.stop(pc.yellow('Tidak ada mod aktif (.jar) yang terpasang di folder ini.'));
    return;
  }

  const limit = pLimit(8);
  const fileHashes = await Promise.all(
    activeJars.map((jar) =>
      limit(async () => {
        const sha1 = await hashFile(jar.fullPath, 'sha1');
        return { filename: jar.relativePath, subfolder: jar.subfolder, sha1, filePath: jar.fullPath };
      })
    )
  );

  const versionTypes: VersionType[] = opts.prerelease ? ['release', 'beta', 'alpha'] : ['release'];
  const latestMap = await modrinthClient.getLatestByHashes(
    fileHashes.map((f) => f.sha1),
    { gameVersion, loader },
    versionTypes
  );

  const currentVersionsMap = await modrinthClient
    .getVersionsByHashes(fileHashes.map((f) => f.sha1))
    .catch(() => ({} as Record<string, ModVersion>));

  const updates: { current: string; subfolder: string; currentPath: string; nextVersion: ModVersion; nextFile: ModVersionFile }[] = [];

  for (const item of fileHashes) {
    const nextVer = latestMap[item.sha1];
    const currentVer = currentVersionsMap[item.sha1];
    if (nextVer && isTrueUpdate(item, currentVer, nextVer)) {
      const nextFile = nextVer.files.find((f) => f.primary) ?? nextVer.files[0];
      updates.push({
        current: item.filename,
        subfolder: item.subfolder,
        currentPath: item.filePath,
        nextVersion: nextVer,
        nextFile,
      });
    }
  }

  s.stop();

  if (updates.length === 0) {
    p.outro(pc.green('Semua mod sudah berada pada versi terbaru yang kompatibel! ✨'));
    return;
  }

  p.log.info(pc.cyan(`Ditemukan ${updates.length} pembaruan:`));
  for (const up of updates) {
    console.log(`  • ${pc.yellow(up.current)} -> ${pc.green(up.nextFile.filename)} (${formatBytes(up.nextFile.size)})`);
  }

  if (!opts.yes) {
    const confirm = await p.confirm({
      message: `Lanjutkan pembaruan ${updates.length} mod ini?`,
      initialValue: true,
    });
    exitIfCancel(confirm);
    if (!confirm) {
      p.cancel('Pembaruan dibatalkan.');
      return;
    }
  }

  for (const up of updates) {
    p.log.step(`Memperbarui ${pc.bold(up.nextFile.filename)}...`);
    if (!up.nextFile.hashes?.sha512) {
      p.log.error(`Berkas ${up.nextFile.filename} tidak memiliki hash integritas SHA-512 dari Modrinth.`);
      continue;
    }

    const safeFilename = path.basename(up.nextFile.filename);
    const nextRelative = up.subfolder ? `${up.subfolder}/${safeFilename}` : safeFilename;
    const newDest = resolveModPathSafe(modsDir, nextRelative);

    await modrinthClient.download(up.nextFile.url, newDest, {
      sha512: up.nextFile.hashes.sha512,
      size: up.nextFile.size,
    });

    if (up.currentPath !== newDest) {
      await rm(up.currentPath, { force: true });
      p.log.message(pc.dim(`Versi lama dihapus: ${up.current}`));
    }

    const existingLockEntry = Object.entries(graph.data.mods).find(
      ([, m]) => m.filename === up.current || m.filename === path.basename(up.current) || m.projectId === up.nextVersion.project_id
    );

    const slug = existingLockEntry ? existingLockEntry[0] : up.nextVersion.project_id;
    const isRoot = existingLockEntry ? existingLockEntry[1].isRoot : true;
    const reqDeps = (up.nextVersion.dependencies || [])
      .filter((d: ModVersionDependency) => d.dependency_type === 'required' && Boolean(d.project_id))
      .map((d: ModVersionDependency) => d.project_id!);

    graph.registerMod(slug, {
      projectId: up.nextVersion.project_id,
      versionId: up.nextVersion.id,
      versionNumber: up.nextVersion.version_number,
      filename: safeFilename,
      sha512: up.nextFile.hashes.sha512,
      isRoot,
      dependencies: reqDeps,
    });

    const missingDeps = reqDeps.filter((depId: string) => !graph.findMod(depId));
    if (missingDeps.length > 0) {
      await resolveAndInstallDependencies({
        mainModSlug: slug,
        mainVersion: up.nextVersion,
        modsDir,
        gameVersion,
        loader,
        graph,
        onLog: (level, msg) => {
          if (level === 'step') p.log.step(msg);
          else if (level === 'warn') p.log.warn(pc.yellow(msg));
          else if (level === 'dim') p.log.message(pc.dim(msg));
          else if (level === 'success') p.log.message(pc.green(msg));
          else p.log.info(msg);
        },
      });
    }
  }

  if (updates.length > 0) {
    await graph.save();
  }

  p.outro(pc.green(`Berhasil memperbarui ${updates.length} mod!`));
}
