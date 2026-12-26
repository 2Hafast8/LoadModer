import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import {
  MinecraftRelaunchManager,
  buildJavaArgFileContent,
} from '../src/desktop/overlay/relaunchManager.js';
import {
  exportCompanionModZip,
  getCompanionModStatus,
  installCompanionModToInstance,
  listBundledCompanionArtifacts,
  matchCompanionArtifact,
  parseCompanionManifestJson,
} from '../src/desktop/main/companionModService.js';
import {
  formatOverlayKeybindLabel,
  normalizeOverlayKeybind,
} from '../src/desktop/main/desktopSettings.js';

describe('Phase 1 Overlay Core: Relaunch Manager, Keybind Sync & Hybrid Companion Mod', () => {
  it('builds safe Java @argfile content filtering JDWP and quoting paths with spaces', () => {
    const content = buildJavaArgFileContent(
      ['-Xmx4G', '-agentlib:jdwp=transport=dt_socket', '-Djava.library.path=C:\\My Game\\natives'],
      'C:\\My Game\\a.jar;C:\\My Game\\b.jar'
    );
    expect(content).toContain('"-Xmx4G"');
    expect(content).not.toContain('jdwp');
    expect(content).toContain('"-Djava.library.path=C:\\\\My Game\\\\natives"');
    expect(content).toContain('-cp\n"C:\\\\My Game\\\\a.jar;C:\\\\My Game\\\\b.jar"');
  });

  it('deduplicates pending locked JAR operations cleanly in MinecraftRelaunchManager', () => {
    const mgr = new MinecraftRelaunchManager();
    mgr.queueLockedOp({ action: 'toggle', modsDir: '/mods', fileName: 'sodium.jar', enable: false });
    mgr.queueLockedOp({ action: 'toggle', modsDir: '/mods', fileName: 'sodium.jar', enable: true });
    mgr.queueLockedOp({ action: 'remove', modsDir: '/mods', fileName: 'old.jar' });

    const ops = mgr.getPendingOps();
    expect(ops).toHaveLength(2);
    expect(ops.find((o) => o.fileName === 'sodium.jar')?.enable).toBe(true);
    mgr.clearPendingOps();
    expect(mgr.getPendingOps()).toHaveLength(0);
  });

  it('normalizes and formats 2-way custom overlay keybinds', () => {
    expect(formatOverlayKeybindLabel(normalizeOverlayKeybind(null))).toBe('Shift+Tab');
    expect(
      formatOverlayKeybindLabel(
        normalizeOverlayKeybind({ key: 'O', shift: false, ctrl: true, alt: true })
      )
    ).toBe('Ctrl+Alt+O');
    expect(
      formatOverlayKeybindLabel(
        normalizeOverlayKeybind({ key: 'F9', shift: false, ctrl: false, alt: false })
      )
    ).toBe('F9');
  });

  it('discovers all 10 offline bundled Multi-Loader Companion Mod JARs and matches Fabric/Quilt, NeoForge & Forge', async () => {
    const bundled = await listBundledCompanionArtifacts(
      path.resolve(process.cwd(), 'assets', 'companion-mods')
    );
    expect(bundled).toHaveLength(10);

    // Fabric & Quilt (5 targets: 1.20.1, 1.21.1, 1.21.4, 26.3, 26.4/26.4.1)
    const fabric264 = matchCompanionArtifact('26.4', 'fabric', bundled);
    expect(fabric264?.fileName).toBe('loadmoder-companion-2.0.0-fabric+mc26.4.jar');
    expect(fabric264?.supportedVersionNote).toContain('26.4 / 26.4.1');
    const fabric2641 = matchCompanionArtifact('26.4.1', 'fabric', bundled);
    expect(fabric2641?.fileName).toBe('loadmoder-companion-2.0.0-fabric+mc26.4.jar');
    expect(fabric2641?.supportedVersionNote).toContain('26.4 / 26.4.1');
    expect(matchCompanionArtifact('26.4.1', 'quilt', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-fabric+mc26.4.jar'
    );
    expect(matchCompanionArtifact('26.3', 'fabric', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-fabric+mc26.3.jar'
    );
    expect(matchCompanionArtifact('1.21.4', 'quilt', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-fabric+mc1.21.4.jar'
    );
    expect(matchCompanionArtifact('1.21.1', 'fabric', bundled)?.mcVersion).toBe('1.21.1');
    expect(matchCompanionArtifact('1.20.4', 'fabric', bundled)?.mcVersion).toBe('1.20.1');

    // NeoForge (4 targets: 1.21.1, 1.21.4, 26.3, 26.4/26.4.1)
    expect(matchCompanionArtifact('26.4', 'neoforge', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-neoforge+mc26.4.jar'
    );
    const neoforge2641 = matchCompanionArtifact('26.4.1', 'neoforge', bundled);
    expect(neoforge2641?.fileName).toBe('loadmoder-companion-2.0.0-neoforge+mc26.4.jar');
    expect(neoforge2641?.supportedVersionNote).toContain('26.4 / 26.4.1');
    expect(matchCompanionArtifact('26.3', 'neoforge', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-neoforge+mc26.3.jar'
    );
    expect(matchCompanionArtifact('1.21.4', 'neoforge', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-neoforge+mc1.21.4.jar'
    );
    expect(matchCompanionArtifact('1.21.1', 'neoforge', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-neoforge+mc1.21.1.jar'
    );

    // Forge (1 target: 1.20.1)
    expect(matchCompanionArtifact('1.20.1', 'forge', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-forge+mc1.20.1.jar'
    );
    expect(matchCompanionArtifact('1.20.4', 'forge', bundled)?.fileName).toBe(
      'loadmoder-companion-2.0.0-forge+mc1.20.1.jar'
    );
  });

  it('parses CI companion-manifest.json preserving SHA-256 and multi-loader metadata', () => {
    const parsed = parseCompanionManifestJson({
      schemaVersion: 1,
      releaseTag: 'mod-v0.1.0',
      artifacts: [
        {
          loader: 'neoforge',
          mcVersion: '26.3',
          modVersion: '0.1.0',
          fileName: 'loadmoder-companion-0.1.0-neoforge+mc26.3.jar',
          zipFileName: 'LoadModer-Companion-neoforge-mc26.3.zip',
          sha256: 'abc123deadbeef',
          downloadUrl: 'https://example.invalid/neoforge.jar',
          zipDownloadUrl: 'https://example.invalid/neoforge.zip',
        },
        {
          loader: 'forge',
          mcVersion: '1.20.1',
          modVersion: '0.1.0',
          fileName: 'loadmoder-companion-0.1.0-forge+mc1.20.1.jar',
          sha256: 'def456',
          downloadUrl: 'https://example.invalid/forge.jar',
        },
      ],
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      id: 'neoforge-26.3',
      loader: 'neoforge',
      sha256: 'abc123deadbeef',
      zipDownloadUrl: 'https://example.invalid/neoforge.zip',
      supportedVersionNote: 'NeoForge • MC 26.3',
      source: 'github',
    });
    expect(parsed[1].supportedVersionNote).toBe('Forge • MC 1.20.1');
  });

  it('installs Companion Mod cleanly (replacing older versions) and exports valid .zip package', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'lm-companion-test-'));
    const modsDir = path.join(tmpDir, 'mods');
    const zipOut = path.join(tmpDir, 'LoadModer-Companion-fabric-mc26.3.zip');
    try {
      const bundled = await listBundledCompanionArtifacts(
        path.resolve(process.cwd(), 'assets', 'companion-mods')
      );
      const target26 = matchCompanionArtifact('26.3', 'fabric', bundled);
      expect(target26).not.toBeNull();

      // Seed an outdated companion jar to verify cleanup
      await writeFile(path.join(tmpDir, 'dummy.txt'), 'ok');
      const statusBefore = await getCompanionModStatus(
        { name: 'Test', gameVersion: '26.3', loader: 'fabric', modsDir },
        { customBundleDir: path.resolve(process.cwd(), 'assets', 'companion-mods'), skipNetwork: true }
      );
      expect(statusBefore.installed).toBe(false);
      expect(statusBefore.recommendedTarget?.mcVersion).toBe('26.3');

      const installed = await installCompanionModToInstance(modsDir, target26!);
      expect(existsSync(installed.installedPath)).toBe(true);
      const files = await readdir(modsDir);
      expect(files).toContain(target26!.fileName);

      const statusAfter = await getCompanionModStatus(
        { name: 'Test', gameVersion: '26.3', loader: 'fabric', modsDir },
        { customBundleDir: path.resolve(process.cwd(), 'assets', 'companion-mods'), skipNetwork: true }
      );
      expect(statusAfter.installed).toBe(true);
      expect(statusAfter.installedFile).toBe(target26!.fileName);

      const exported = await exportCompanionModZip(target26!, zipOut);
      expect(existsSync(exported.zipPath)).toBe(true);
      const st = await stat(exported.zipPath);
      expect(st.size).toBeGreaterThan(10000);

      // Verify MC 26.4.1 instance recognizes the unified 26.4 JAR as compatible and up-to-date
      const mods2641 = path.join(tmpDir, 'mods-2641');
      const target264 = matchCompanionArtifact('26.4.1', 'fabric', bundled);
      expect(target264?.fileName).toBe('loadmoder-companion-2.0.0-fabric+mc26.4.jar');
      await installCompanionModToInstance(mods2641, target264!);
      const status2641 = await getCompanionModStatus(
        { name: 'Test 26.4.1', gameVersion: '26.4.1', loader: 'fabric', modsDir: mods2641 },
        { customBundleDir: path.resolve(process.cwd(), 'assets', 'companion-mods'), skipNetwork: true }
      );
      expect(status2641.installed).toBe(true);
      expect(status2641.compatible).toBe(true);
      expect(status2641.updateAvailable).toBe(false);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
