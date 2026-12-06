import path from 'node:path';
import { readdir, rm } from 'node:fs/promises';
import { instanceConfig } from '../core/instance/config.js';
import { DependencyGraph } from '../core/dependency/graph.js';
import { profileSnapshotManager } from '../core/profile/snapshotManager.js';
import { scanModFiles } from '../core/instance/modScanner.js';
import { p, pc, exitIfCancel, showBanner } from '../ui/prompts.js';

interface RemoveOptions {
  dir?: string;
  type?: string;
  prune?: boolean;
  yes?: boolean;
  skipBanner?: boolean;
  subfolders?: boolean;
}

export async function removeCommand(targets: string[], opts: RemoveOptions) {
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

  const instanceDir = activeInst?.rootDir ?? path.dirname(modsDir);
  const graph = new DependencyGraph(instanceDir);
  await graph.load();

  const assetType = (opts.type ?? 'mod').toLowerCase();

  if (assetType === 'shader' || assetType === 'resourcepack') {
    const subfolder = assetType === 'shader' ? 'shaderpacks' : 'resourcepacks';
    const targetDir = path.join(instanceDir, subfolder);

    let filesInFolder: string[] = [];
    try {
      filesInFolder = await readdir(targetDir);
    } catch {
      p.log.warn(`Folder ${subfolder} belum ada.`);
      return;
    }

    for (const target of targets) {
      p.log.step(`Mencari ${assetType} "${target}"...`);
      const q = target.toLowerCase();
      const matched = filesInFolder.filter(
        (f) => f.toLowerCase().includes(q) && f.endsWith('.zip')
      );

      if (matched.length === 0) {
        p.log.warn(`Tidak ditemukan ${assetType} yang cocok dengan "${target}".`);
        continue;
      }

      for (const match of matched) {
        if (!opts.yes) {
          const confirm = await p.confirm({
            message: `Hapus berkas "${match}" dari folder ${subfolder}?`,
            initialValue: true,
          });
          exitIfCancel(confirm);
          if (!confirm) continue;
        }

        await rm(path.join(targetDir, match), { force: true });
        const matchedAsset =
          graph.findAsset(assetType as 'shader' | 'resourcepack', match) ??
          graph.findAsset(assetType as 'shader' | 'resourcepack', target);
        const slugToRemove = matchedAsset?.slug ?? target;
        graph.removeAsset(assetType as 'shader' | 'resourcepack', slugToRemove);
        p.log.success(pc.green(`Berkas dihapus: ${match}`));
      }
    }

    await graph.save();
    p.outro(pc.green('Operasi penghapusan selesai!'));
    return;
  }

  const scannedMods = await scanModFiles(modsDir, { includeSubfolders: Boolean(opts.subfolders) });
  if (scannedMods.length === 0) {
    p.log.warn('Folder mods belum ada atau kosong.');
    return;
  }

  for (const target of targets) {
    p.log.step(`Mencari mod "${target}"...`);
    const q = target.toLowerCase();

    const matchedFiles = scannedMods.filter(
      (f) => f.relativePath.toLowerCase().includes(q)
    );

    if (matchedFiles.length === 0) {
      p.log.warn(`Tidak ditemukan file yang cocok dengan "${target}".`);
      continue;
    }

    for (const match of matchedFiles) {
      if (!opts.yes) {
        const confirm = await p.confirm({
          message: `Hapus file "${match.relativePath}" dari folder mods?`,
          initialValue: true,
        });
        exitIfCancel(confirm);
        if (!confirm) continue;
      }

      await rm(match.fullPath, { force: true });
      p.log.success(pc.green(`Berkas dihapus: ${match.relativePath}`));

      const matchClean = match.fileName.replace(/\.disabled$/i, '');
      const relClean = match.relativePath.replace(/\.disabled$/i, '');
      const lockEntry = Object.entries(graph.data.mods).find(
        ([slug, m]) =>
          m.filename === match.relativePath ||
          m.filename === relClean ||
          m.filename === match.fileName ||
          m.filename === matchClean ||
          slug.toLowerCase() === target.toLowerCase()
      );
      const targetSlug = lockEntry ? lockEntry[0] : target;

      const { orphanedSlugs } = graph.removeMod(targetSlug);

      if (orphanedSlugs.length > 0) {
        p.log.warn(
          `Dependensi tidak terpakai terdeteksi: ${pc.yellow(orphanedSlugs.join(', '))}`
        );

        let doPrune = opts.prune || opts.yes;
        if (!doPrune) {
          const pruneConfirm = await p.confirm({
            message: `Hapus ${orphanedSlugs.length} dependensi tidak terpakai ini?`,
            initialValue: true,
          });
          exitIfCancel(pruneConfirm);
          doPrune = pruneConfirm;
        }

        if (doPrune) {
          const freshFiles = await scanModFiles(modsDir, { includeSubfolders: Boolean(opts.subfolders) });
          for (const orphan of orphanedSlugs) {
            const orphanEntry = graph.getMod(orphan);
            const orphanFilename = orphanEntry?.filename;
            const orphanFiles = freshFiles.filter(
              (f) =>
                (orphanFilename &&
                  (f.relativePath === orphanFilename ||
                    f.relativePath === `${orphanFilename}.disabled` ||
                    f.fileName === orphanFilename ||
                    f.fileName === `${orphanFilename}.disabled`)) ||
                f.relativePath.toLowerCase().includes(orphan.toLowerCase())
            );
            for (const ofile of orphanFiles) {
              await rm(ofile.fullPath, { force: true });
              p.log.message(pc.dim(`Dependensi yatim dihapus: ${ofile.relativePath}`));
            }
            graph.removeMod(orphan);
          }
        }
      }
    }
  }

  await graph.save();
  await profileSnapshotManager.syncActiveProfile();
  p.outro(pc.green('Operasi penghapusan selesai!'));
}
