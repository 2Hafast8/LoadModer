import { EventEmitter } from "node:events";
import path from "node:path";
import { existsSync, watch, type FSWatcher } from "node:fs";
import { readdir, readFile, stat, unlink } from "node:fs/promises";

export interface ScreenshotItem {
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  mtimeMs: number;
  createdAt: string;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export function isImageFileName(name: string): boolean {
  const ext = path.extname(name).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

/**
 * Ensures requested screenshot path stays strictly inside the target screenshots directory
 * (blocks directory traversal such as `../` or alternate drive paths).
 */
export function resolveScreenshotPathSafe(screenshotsDir: string, fileName: string): string {
  const base = path.resolve(screenshotsDir);
  const cleanName = path.basename(fileName);
  if (!cleanName || cleanName !== fileName || !isImageFileName(cleanName)) {
    throw new Error("Invalid screenshot filename");
  }
  const target = path.resolve(base, cleanName);
  const rel = path.relative(base, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Path traversal blocked");
  }
  return target;
}

export async function listScreenshotsInDir(
  screenshotsDir: string,
  options?: { query?: string; dateFilter?: "all" | "today" | "7d" | "30d"; limit?: number }
): Promise<ScreenshotItem[]> {
  if (!screenshotsDir || !existsSync(screenshotsDir)) {
    return [];
  }
  const entries = await readdir(screenshotsDir, { withFileTypes: true });
  const now = Date.now();
  const cutoffMs =
    options?.dateFilter === "today"
      ? now - 24 * 60 * 60 * 1000
      : options?.dateFilter === "7d"
      ? now - 7 * 24 * 60 * 60 * 1000
      : options?.dateFilter === "30d"
      ? now - 30 * 24 * 60 * 60 * 1000
      : 0;
  const q = (options?.query ?? "").trim().toLowerCase();

  const results: ScreenshotItem[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isImageFileName(entry.name)) continue;
    if (q && !entry.name.toLowerCase().includes(q)) continue;
    const fullPath = path.join(screenshotsDir, entry.name);
    try {
      const st = await stat(fullPath);
      if (cutoffMs > 0 && st.mtimeMs < cutoffMs) continue;
      results.push({
        fileName: entry.name,
        fullPath,
        sizeBytes: st.size,
        mtimeMs: st.mtimeMs,
        createdAt: new Date(st.mtimeMs).toISOString(),
      });
    } catch {}
  }

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const maxItems = options?.limit ?? 200;
  return results.slice(0, maxItems);
}

export async function readScreenshotDataUrl(screenshotsDir: string, fileName: string): Promise<string> {
  const fullPath = resolveScreenshotPathSafe(screenshotsDir, fileName);
  const raw = await readFile(fullPath);
  const ext = path.extname(fileName).toLowerCase();
  const mime =
    ext === ".jpg" || ext === ".jpeg"
      ? "image/jpeg"
      : ext === ".webp"
      ? "image/webp"
      : "image/png";
  return `data:${mime};base64,${raw.toString("base64")}`;
}

export async function deleteScreenshotSafe(screenshotsDir: string, fileName: string): Promise<void> {
  const fullPath = resolveScreenshotPathSafe(screenshotsDir, fileName);
  await unlink(fullPath);
}

/**
 * Watches active Minecraft instance's `screenshots/` folder in real time and emits
 * `added` whenever Minecraft saves a new F2 screenshot.
 */
export class ScreenshotWatcherService extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private watchedDir = "";
  private knownFiles = new Set<string>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private watchEpoch = 0;

  get currentDir(): string {
    return this.watchedDir;
  }

  async watchInstanceDir(instanceDir: string | null | undefined): Promise<void> {
    const nextDir = instanceDir ? path.join(instanceDir, "screenshots") : "";
    if (nextDir === this.watchedDir && this.watcher) return;
    this.stop();
    if (!nextDir || !existsSync(nextDir)) {
      this.watchedDir = nextDir;
      return;
    }

    const epoch = ++this.watchEpoch;
    this.watchedDir = nextDir;
    const initial = await listScreenshotsInDir(nextDir, { limit: 500 });
    if (epoch !== this.watchEpoch) return;
    this.knownFiles = new Set(initial.map((item) => item.fileName));

    try {
      const w = watch(nextDir, (_eventType, fileName) => {
        if (epoch !== this.watchEpoch || this.watcher !== w) return;
        if (!fileName || !isImageFileName(String(fileName))) return;
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.debounceTimer = null;
          void this.scanForNewFiles(epoch);
        }, 300);
      });
      w.on("error", () => {
        if (this.watcher === w) {
          this.stop();
        }
      });
      this.watcher = w;
    } catch {
      this.watcher = null;
    }
  }

  private async scanForNewFiles(epoch: number): Promise<void> {
    if (epoch !== this.watchEpoch || !this.watchedDir || !existsSync(this.watchedDir)) return;
    const latest = await listScreenshotsInDir(this.watchedDir, { limit: 500 });
    if (epoch !== this.watchEpoch) return;
    const nextSet = new Set(latest.map((item) => item.fileName));
    for (const item of latest) {
      if (!this.knownFiles.has(item.fileName) && item.sizeBytes > 0) {
        this.emit("added", item);
      }
    }
    this.knownFiles = nextSet;
  }

  stop(): void {
    this.watchEpoch++;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {}
      this.watcher = null;
    }
    this.knownFiles.clear();
  }
}

export const screenshotWatcherService = new ScreenshotWatcherService();
