import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, rm, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { toggleModFile } from '../src/core/instance/modToggle.js';
import {
  getJbrRuntimeStatus,
  parseChecksumText,
  resolveJbrMajorForMcVersion,
} from '../src/desktop/overlay/jbrRuntimeManager.js';
import {
  applyEnhancedHotSwapOverride,
  MinecraftRelaunchManager,
} from '../src/desktop/overlay/relaunchManager.js';
import { normalizeDesktopSettings } from '../src/desktop/main/desktopSettings.js';

describe('True Hot-Swap Engine: JBR Runtime Selection, Checksums & Relaunch Override', () => {
  it('selects JBR 25 for MC 26.x and JBR 21 for MC 1.20.1–1.21.x', () => {
    expect(resolveJbrMajorForMcVersion('26.4.1')).toBe(25);
    expect(resolveJbrMajorForMcVersion('26.4')).toBe(25);
    expect(resolveJbrMajorForMcVersion('26.3')).toBe(25);
    expect(resolveJbrMajorForMcVersion('26.1.2')).toBe(25);
    expect(resolveJbrMajorForMcVersion('1.21.4')).toBe(21);
    expect(resolveJbrMajorForMcVersion('1.21.1')).toBe(21);
    expect(resolveJbrMajorForMcVersion('1.20.1')).toBe(21);
    expect(resolveJbrMajorForMcVersion(undefined)).toBe(21);
  });

  it('parses official JetBrains SHA-512 and SHA-256 checksum formats cleanly', () => {
    const sha512 = 'a'.repeat(128);
    expect(parseChecksumText(`${sha512} *jbr-25.0.5.1-windows-x64.zip\n`)).toBe(sha512);
    const sha256 = 'B'.repeat(64);
    expect(parseChecksumText(`${sha256}  jbr.zip`)).toBe(sha256.toLowerCase());
    expect(parseChecksumText('not-a-hash')).toBeNull();
  });

  it('injects -XX:+AllowEnhancedClassRedefinition and -javaagent without duplicating flags', () => {
    const baseSpec = {
      pid: 1234,
      javaExe: 'C:\\Program Files\\Java\\jdk-25\\bin\\javaw.exe',
      vmArgs: [
        '-Xmx4G',
        '-XX:+AllowEnhancedClassRedefinition',
        '-javaagent:C:\\old\\loadmoder-agent.jar',
      ],
      classPath: 'a.jar',
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      gameArgs: ['--version', '26.3'],
      workDir: 'C:\\mc',
    };

    const result = applyEnhancedHotSwapOverride(baseSpec, {
      javaExe: 'C:\\Users\\Test\\.loadmoder\\runtimes\\jbr-25\\bin\\javaw.exe',
      agentJarPath: 'C:\\Users\\Test\\.loadmoder\\loadmoder-agent.jar',
    });

    expect(result.javaExe).toBe('C:\\Users\\Test\\.loadmoder\\runtimes\\jbr-25\\bin\\javaw.exe');
    expect(
      result.vmArgs.filter((a) => a.toLowerCase() === '-xx:+allowenhancedclassredefinition')
    ).toHaveLength(1);
    expect(result.vmArgs.filter((a) => a.includes('loadmoder-agent.jar'))).toEqual([
      '-javaagent:C:\\Users\\Test\\.loadmoder\\loadmoder-agent.jar',
    ]);
    expect(result.vmArgs).toContain('-XX:+UseG1GC');
  });

  it('replaces incompatible GC flags (ZGC/Shenandoah/Parallel) with -XX:+UseG1GC while preserving SerialGC', () => {
    const zgcSpec = {
      pid: 42,
      javaExe: 'javaw.exe',
      vmArgs: [
        '-Xmx8G',
        '-XX:+UseZGC',
        '-XX:+ZGenerational',
        '-XX:ZAllocationSpikeTolerance=2',
        '-XX:+UseShenandoahGC',
        '-XX:+UseCompactObjectHeaders',
      ],
      classPath: 'a.jar',
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      gameArgs: [],
      workDir: 'C:\\mc',
    };

    const withG1 = applyEnhancedHotSwapOverride(zgcSpec, {
      javaExe: 'C:\\jbr-25\\bin\\javaw.exe',
    });
    expect(withG1.vmArgs).not.toContain('-XX:+UseZGC');
    expect(withG1.vmArgs).not.toContain('-XX:+ZGenerational');
    expect(withG1.vmArgs).not.toContain('-XX:ZAllocationSpikeTolerance=2');
    expect(withG1.vmArgs).not.toContain('-XX:+UseShenandoahGC');
    expect(withG1.vmArgs).not.toContain('-XX:+UseCompactObjectHeaders');
    expect(withG1.vmArgs).toContain('-XX:+UseG1GC');
    expect(withG1.vmArgs).toContain('-XX:+AllowEnhancedClassRedefinition');

    const serialSpec = { ...zgcSpec, vmArgs: ['-Xmx4G', '-XX:+UseSerialGC'] };
    const withSerial = applyEnhancedHotSwapOverride(serialSpec, {
      javaExe: 'C:\\jbr-25\\bin\\javaw.exe',
    });
    expect(withSerial.vmArgs).toContain('-XX:+UseSerialGC');
    expect(withSerial.vmArgs).not.toContain('-XX:+UseG1GC');
  });

  it('injects surgical JBR-10786 type-profile flags while preserving full Tiered C1+C2 JIT', () => {
    const spec = {
      pid: 77,
      javaExe: 'javaw.exe',
      vmArgs: [
        '-Xmx6G',
        '-XX:-TieredCompilation',
        '-XX:-ProfileInterpreter',
        '-XX:+UseTypeProfile',
        '-XX:TypeProfileWidth=2',
        '-XX:TypeProfileLevel=111',
        '-XX:+UseTypeSpeculation',
        '-XX:-UseTypeSpeculation',
      ],
      classPath: 'a.jar',
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      gameArgs: [],
      workDir: 'C:\\mc',
    };

    const result = applyEnhancedHotSwapOverride(spec, {
      javaExe: 'C:\\jbr-25\\bin\\javaw.exe',
    });

    expect(result.vmArgs).not.toContain('-XX:-TieredCompilation');
    expect(result.vmArgs).not.toContain('-XX:-ProfileInterpreter');
    expect(result.vmArgs).not.toContain('-XX:+UseTypeProfile');
    expect(result.vmArgs).not.toContain('-XX:TypeProfileWidth=2');
    expect(result.vmArgs).not.toContain('-XX:TypeProfileLevel=111');
    expect(result.vmArgs).not.toContain('-XX:+UseTypeSpeculation');
    expect(result.vmArgs.filter((a) => a === '-XX:-UseTypeProfile')).toHaveLength(1);
    expect(result.vmArgs.filter((a) => a === '-XX:TypeProfileWidth=0')).toHaveLength(1);
    expect(result.vmArgs.filter((a) => a === '-XX:TypeProfileLevel=000')).toHaveLength(1);
    expect(result.vmArgs.filter((a) => a === '-XX:-UseTypeSpeculation')).toHaveLength(1);
  });

  it('persists enhancedHotSwapRuntime setting cleanly and reports uninstalled JBR status safely', () => {
    expect(normalizeDesktopSettings(null).enhancedHotSwapRuntime).toBe(true);
    expect(normalizeDesktopSettings({ enhancedHotSwapRuntime: false }).enhancedHotSwapRuntime).toBe(false);
    expect(normalizeDesktopSettings({ enhancedHotSwapRuntime: true }).enhancedHotSwapRuntime).toBe(true);

    const status = getJbrRuntimeStatus('26.3', 'C:\\non-existent-loadmoder-test-jbr-dir');
    expect(status.major).toBe(25);
    expect(status.installed).toBe(false);
    expect(status.javaExePath).toBeNull();
  });

  it('caches and clones lastLaunchSpec safely for crash-recovery relaunches', () => {
    const mgr = new MinecraftRelaunchManager();
    expect(mgr.getLastLaunchSpec()).toBeNull();
    mgr.rememberLaunchSpec({
      pid: 9999,
      javaExe: 'C:\\jbr\\bin\\javaw.exe',
      vmArgs: ['-Xmx4G'],
      classPath: 'a.jar',
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      gameArgs: ['--version', '26.3'],
      workDir: 'C:\\mc',
    });
    const copy = mgr.getLastLaunchSpec();
    expect(copy?.pid).toBe(9999);
    expect(copy?.vmArgs).toEqual(['-Xmx4G']);
    copy?.vmArgs.push('-Dmutated=true');
    expect(mgr.getLastLaunchSpec()?.vmArgs).toEqual(['-Xmx4G']);
  });

  it('flushes unlocked pending ops cleanly while retaining still-locked ops for relaunch/exit', async () => {
    const mgr = new MinecraftRelaunchManager();
    mgr.queueLockedOp({
      action: 'remove',
      modsDir: 'C:\\mc\\mods',
      fileName: 'modmenu-18.0.0.jar',
    });
    mgr.queueLockedOp({
      action: 'toggle',
      modsDir: 'C:\\mc\\mods',
      fileName: 'litematica.jar',
      enable: false,
    });
    expect(mgr.getPendingOps()).toHaveLength(2);

    const applied: string[] = [];
    const flushRes = await mgr.tryFlushPendingOpsNow(async (op) => {
      if (op.fileName === 'litematica.jar') {
        throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      }
      applied.push(op.fileName);
    });

    expect(flushRes).toEqual({ appliedCount: 1, remainingCount: 1 });
    expect(applied).toEqual(['modmenu-18.0.0.jar']);
    expect(mgr.getPendingOps().map((o) => o.fileName)).toEqual(['litematica.jar']);
  });

  it('stacks multiple delete/disable ops, deduplicates same-file overrides, and supports cancelLockedOp', async () => {
    const mgr = new MinecraftRelaunchManager();
    const d1 = mgr.queueLockedOp({
      action: 'toggle',
      modsDir: 'C:\\mc\\mods',
      fileName: 'modmenu.jar',
      enable: false,
    });
    mgr.queueLockedOp({
      action: 'remove',
      modsDir: 'C:\\mc\\mods',
      fileName: 'litematica.jar',
    });
    expect(mgr.getPendingOps()).toHaveLength(2);
    expect(mgr.findPendingOp('C:\\mc\\mods', 'MODMENU.JAR')?.id).toBe(d1.id);

    // Queueing delete on same file supersedes previous disable op cleanly
    mgr.queueLockedOp({
      action: 'remove',
      modsDir: 'C:\\mc\\mods',
      fileName: 'modmenu.jar',
    });
    expect(mgr.getPendingOps()).toHaveLength(2);
    expect(mgr.findPendingOp('C:\\mc\\mods', 'modmenu.jar')?.action).toBe('remove');

    expect(mgr.cancelLockedOp('litematica.jar')).toBe(true);
    expect(mgr.getPendingOps().map((o) => o.fileName)).toEqual(['modmenu.jar']);
    expect(mgr.cancelLockedOp('non-existent.jar')).toBe(false);

    // Verify toggleModFile supports skipProcessGuard for live enabling .disabled files
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'loadmoder-toggle-'));
    try {
      await writeFile(path.join(tmpDir, 'zoom.jar.disabled'), 'dummy');
      const renamed = await toggleModFile(tmpDir, 'zoom.jar.disabled', true, { skipProcessGuard: true });
      expect(renamed).toBe('zoom.jar');
      await expect(access(path.join(tmpDir, 'zoom.jar'))).resolves.toBeUndefined();
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
