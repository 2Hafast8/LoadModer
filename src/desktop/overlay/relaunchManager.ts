import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import { GLOBAL_CONFIG_DIR } from '../../constants.js';

export interface JbrRelaunchOverride {
  javaExe: string;
  agentJarPath?: string;
}

export interface MinecraftLaunchSpec {
  pid: number;
  javaExe: string;
  vmArgs: string[];
  classPath: string;
  mainClass: string;
  gameArgs: string[];
  workDir: string;
  mcVersion?: string;
}

export interface PendingLockedFileOp {
  id: string;
  action: 'toggle' | 'remove';
  modsDir: string;
  fileName: string;
  enable?: boolean;
  createdAt: string;
}

/**
 * Deletes stale relaunch-args-*.txt files left behind in ~/.loadmoder/ older than maxAgeMs.
 */
export async function pruneStaleRelaunchArgFiles(
  configDir: string = GLOBAL_CONFIG_DIR,
  maxAgeMs: number = 60 * 60 * 1000
): Promise<number> {
  if (!configDir || !existsSync(configDir)) return 0;
  let deleted = 0;
  const cutoff = Date.now() - Math.max(0, maxAgeMs);
  try {
    const entries = await readdir(configDir);
    for (const name of entries) {
      if (!/^relaunch-args-\d+\.txt$/i.test(name)) continue;
      const fullPath = path.join(configDir, name);
      try {
        const info = await stat(fullPath);
        if (info.isFile() && info.mtimeMs <= cutoff) {
          await rm(fullPath, { force: true });
          deleted++;
        }
      } catch {}
    }
  } catch {}
  return deleted;
}

export function quoteArgFileToken(token: string): string {
  const escaped = token.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function buildJavaArgFileContent(vmArgs: string[], classPath: string): string {
  const lines: string[] = [];
  for (const arg of vmArgs) {
    if (arg && arg.trim() && !arg.startsWith('-agentlib:jdwp')) {
      lines.push(quoteArgFileToken(arg));
    }
  }
  if (classPath && classPath.trim()) {
    lines.push('-cp');
    lines.push(quoteArgFileToken(classPath));
  }
  return lines.join('\n') + '\n';
}

function isPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err?.code === 'EPERM';
  }
}

export async function waitForProcessExit(pid: number, timeoutMs = 25000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return !isPidAlive(pid);
}

/**
 * Orchestrates 3A automatic Minecraft relaunches from LoadModer Desktop so Windows
 * file locks (EBUSY) on disabled/removed/updated mod JARs are cleanly released and applied
 * right before starting the new Minecraft process with an @argfile.
 */
const INCOMPATIBLE_DCEVM_GC_FLAG_RE =
  /^-XX:(?:[+-]?(?:UseZGC|ZGenerational|ZUncommit|UseShenandoahGC|UseParallelGC|UseParallelOldGC|UseConcMarkSweepGC|UseEpsilonGC)|Z(?:AllocationSpikeTolerance|CollectionInterval|FragmentationLimit|MarkStackSpaceLimit|UncommitDelay)=|Shenandoah)/i;

const CONFLICTING_JBR_MDO_FLAG_RE =
  /^-XX:(?:-(?:TieredCompilation|ProfileInterpreter)|\+(?:UseTypeProfile|UseTypeSpeculation|UseCompactObjectHeaders)|(?:TypeProfileWidth|TypeProfileLevel)=.+)$/i;

const JBR_MDO_STABILITY_FLAGS = [
  '-XX:-UseTypeProfile',
  '-XX:TypeProfileWidth=0',
  '-XX:TypeProfileLevel=000',
  '-XX:-UseTypeSpeculation',
] as const;

export function applyEnhancedHotSwapOverride(
  spec: MinecraftLaunchSpec,
  override?: JbrRelaunchOverride | null
): { javaExe: string; vmArgs: string[] } {
  const vmArgs = [...(spec.vmArgs || [])];
  if (!override?.javaExe) {
    return { javaExe: spec.javaExe, vmArgs };
  }

  // JBR -XX:+AllowEnhancedClassRedefinition requires G1GC/SerialGC and hits JBR-10786
  // (stale Klass*/SpeculativeTrapData in MDOs) if receiver/arg/return type profiling is active.
  // Disabling type profiling alone prevents JBR-10786 while keeping full Tiered C1+C2 JIT FPS.
  const sanitized = vmArgs.filter((a) => {
    const trimmed = a.trim();
    return (
      !INCOMPATIBLE_DCEVM_GC_FLAG_RE.test(trimmed) &&
      !CONFLICTING_JBR_MDO_FLAG_RE.test(trimmed)
    );
  });

  const hasSupportedGc = sanitized.some((a) => {
    const low = a.trim().toLowerCase();
    return low === '-xx:+useg1gc' || low === '-xx:+useserialgc';
  });
  if (!hasSupportedGc) {
    sanitized.push('-XX:+UseG1GC');
  }

  const hasDcevm = sanitized.some(
    (a) => a.trim().toLowerCase() === '-xx:+allowenhancedclassredefinition'
  );
  if (!hasDcevm) {
    sanitized.push('-XX:+AllowEnhancedClassRedefinition');
  }

  for (const flag of JBR_MDO_STABILITY_FLAGS) {
    const lowerFlag = flag.toLowerCase();
    if (!sanitized.some((a) => a.trim().toLowerCase() === lowerFlag)) {
      sanitized.push(flag);
    }
  }

  if (override.agentJarPath) {
    const filtered = sanitized.filter((a) => !a.toLowerCase().includes('loadmoder-agent.jar'));
    filtered.push(`-javaagent:${override.agentJarPath}`);
    return { javaExe: override.javaExe, vmArgs: filtered };
  }

  return { javaExe: override.javaExe, vmArgs: sanitized };
}

export class MinecraftRelaunchManager {
  private pendingOps: PendingLockedFileOp[] = [];
  private relaunching = false;
  private lastLaunchSpec: MinecraftLaunchSpec | null = null;

  rememberLaunchSpec(spec: MinecraftLaunchSpec): void {
    if (spec && spec.javaExe && spec.mainClass) {
      this.lastLaunchSpec = {
        ...spec,
        vmArgs: [...(spec.vmArgs || [])],
        gameArgs: [...(spec.gameArgs || [])],
      };
    }
  }

  getLastLaunchSpec(): MinecraftLaunchSpec | null {
    if (!this.lastLaunchSpec) return null;
    return {
      ...this.lastLaunchSpec,
      vmArgs: [...this.lastLaunchSpec.vmArgs],
      gameArgs: [...this.lastLaunchSpec.gameArgs],
    };
  }

  queueLockedOp(op: Omit<PendingLockedFileOp, 'id' | 'createdAt'>): PendingLockedFileOp {
    // Deduplicate existing pending op for the same file (case-insensitive on Windows)
    const normTarget = op.fileName.replace(/\\/g, '/').toLowerCase();
    const normDir = path.resolve(op.modsDir).toLowerCase();
    this.pendingOps = this.pendingOps.filter(
      (item) =>
        !(
          path.resolve(item.modsDir).toLowerCase() === normDir &&
          item.fileName.replace(/\\/g, '/').toLowerCase() === normTarget
        )
    );
    const entry: PendingLockedFileOp = {
      ...op,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    };
    this.pendingOps.push(entry);
    return entry;
  }

  findPendingOp(modsDir: string, fileName: string): PendingLockedFileOp | null {
    const normTarget = fileName.replace(/\\/g, '/').toLowerCase();
    const normDir = path.resolve(modsDir).toLowerCase();
    const found = this.pendingOps.find(
      (item) =>
        path.resolve(item.modsDir).toLowerCase() === normDir &&
        item.fileName.replace(/\\/g, '/').toLowerCase() === normTarget
    );
    return found ? { ...found } : null;
  }

  cancelLockedOp(idOrFileName: string): boolean {
    if (!idOrFileName) return false;
    const norm = idOrFileName.replace(/\\/g, '/').toLowerCase();
    const before = this.pendingOps.length;
    this.pendingOps = this.pendingOps.filter(
      (item) => item.id !== idOrFileName && item.fileName.replace(/\\/g, '/').toLowerCase() !== norm
    );
    return this.pendingOps.length < before;
  }

  getPendingOps(): PendingLockedFileOp[] {
    return this.pendingOps.map((item) => ({ ...item }));
  }

  clearPendingOps(): void {
    this.pendingOps = [];
  }

  isRelaunching(): boolean {
    return this.relaunching;
  }

  /**
   * Attempts to apply queued locked file ops immediately (e.g. after Companion Mod releases JAR handles
   * during live unload/update, or after Minecraft exits cleanly). Ops that still fail remain queued.
   */
  async tryFlushPendingOpsNow(
    applySingleOp: (op: PendingLockedFileOp) => Promise<void>,
    filterFileName?: string
  ): Promise<{ appliedCount: number; remainingCount: number }> {
    if (this.relaunching || this.pendingOps.length === 0) {
      return { appliedCount: 0, remainingCount: this.pendingOps.length };
    }

    const normalizedFilter = filterFileName
      ? filterFileName.replace(/\\/g, '/').replace(/\.disabled$/i, '').toLowerCase()
      : null;

    const remaining: PendingLockedFileOp[] = [];
    let appliedCount = 0;

    for (const op of [...this.pendingOps]) {
      const opNorm = op.fileName.replace(/\\/g, '/').replace(/\.disabled$/i, '').toLowerCase();
      if (normalizedFilter && opNorm !== normalizedFilter) {
        remaining.push(op);
        continue;
      }
      try {
        await applySingleOp(op);
        appliedCount++;
      } catch {
        remaining.push(op);
      }
    }

    this.pendingOps = remaining;
    return { appliedCount, remainingCount: remaining.length };
  }

  async tryFlushPendingOpsIfProcessExited(
    applySingleOp: (op: PendingLockedFileOp) => Promise<void>
  ): Promise<{ appliedCount: number; remainingCount: number }> {
    if (this.relaunching || this.pendingOps.length === 0) {
      return { appliedCount: 0, remainingCount: this.pendingOps.length };
    }
    const lastPid = this.lastLaunchSpec?.pid ?? 0;
    if (lastPid > 0 && isPidAlive(lastPid)) {
      return { appliedCount: 0, remainingCount: this.pendingOps.length };
    }
    return this.tryFlushPendingOpsNow(applySingleOp);
  }

  async executeRelaunchPlan(
    spec: MinecraftLaunchSpec,
    applyPendingOps?: (ops: PendingLockedFileOp[]) => Promise<void>,
    jbrOverride?: JbrRelaunchOverride | null
  ): Promise<{ success: boolean; error?: string }> {
    if (this.relaunching) {
      return { success: false, error: 'Proses relaunch sudah berjalan.' };
    }
    this.relaunching = true;
    this.rememberLaunchSpec(spec);
    try {
      const exitedCleanly = await waitForProcessExit(spec.pid, 10000);
      if (!exitedCleanly && isPidAlive(spec.pid)) {
        // Force-terminate hung/crashed Minecraft process so relaunch never stalls
        try {
          process.kill(spec.pid, 'SIGKILL');
        } catch {}
        await waitForProcessExit(spec.pid, 2500);
      }
      // Extra grace delay so Windows releases all open JAR file handles
      await new Promise((r) => setTimeout(r, 650));

      if (this.pendingOps.length > 0 && applyPendingOps) {
        const snapshot = [...this.pendingOps];
        this.pendingOps = [];
        try {
          await applyPendingOps(snapshot);
        } catch (err) {
          console.warn('[LoadModer Relaunch] Warning applying pending locked ops:', err);
        }
      }

      const validOverride =
        jbrOverride?.javaExe && existsSync(jbrOverride.javaExe)
          ? {
              javaExe: jbrOverride.javaExe,
              agentJarPath:
                jbrOverride.agentJarPath && existsSync(jbrOverride.agentJarPath)
                  ? jbrOverride.agentJarPath
                  : undefined,
            }
          : null;
      const effective = applyEnhancedHotSwapOverride(spec, validOverride);

      await mkdir(GLOBAL_CONFIG_DIR, { recursive: true });
      void pruneStaleRelaunchArgFiles();
      const argFilePath = path.join(GLOBAL_CONFIG_DIR, `relaunch-args-${spec.pid}.txt`);
      const argContent = buildJavaArgFileContent(effective.vmArgs, spec.classPath || '');
      await writeFileAtomic(argFilePath, argContent, 'utf8');

      const spawnArgs = [`@${argFilePath}`, spec.mainClass, ...(spec.gameArgs || [])];
      const child = spawn(effective.javaExe, spawnArgs, {
        cwd: spec.workDir || undefined,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Gagal meluncurkan ulang Minecraft' };
    } finally {
      this.relaunching = false;
    }
  }
}

export const minecraftRelaunchManager = new MinecraftRelaunchManager();
