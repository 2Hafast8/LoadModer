import path from "node:path";
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { readZipBufferEntries } from "./zipReader.js";

interface CachedJarIcons {
  mtimeMs: number;
  size: number;
  icons: Record<string, string>;
}

const jarIconCache = new Map<string, CachedJarIcons>();
const MAX_JAR_CACHE_ENTRIES = 256;
const MAX_ICON_BYTES = 160 * 1024;

function normalizeZipEntryPath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\/+/, "");
}

function pickFabricIconPath(rawIcon: unknown): string | null {
  if (typeof rawIcon === "string" && rawIcon.trim()) {
    return normalizeZipEntryPath(rawIcon.trim());
  }
  if (rawIcon && typeof rawIcon === "object" && !Array.isArray(rawIcon)) {
    const entries = Object.entries(rawIcon as Record<string, unknown>)
      .filter(([, v]) => typeof v === "string" && v.trim().length > 0)
      .map(([k, v]) => ({ size: Number(k) || 0, path: normalizeZipEntryPath(String(v).trim()) }));
    if (entries.length === 0) return null;
    // Prefer crisp 64-128px icon, otherwise largest available
    entries.sort((a, b) => b.size - a.size);
    const preferred = entries.find((e) => e.size <= 128) ?? entries[0];
    return preferred.path;
  }
  return null;
}

function parseTomlModEntries(tomlText: string): Array<{ id: string; logoFile?: string }> {
  const results: Array<{ id: string; logoFile?: string }> = [];
  const blocks = tomlText.split(/\[\[\s*mods\s*\]\]/i);
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const idMatch = block.match(/^\s*modId\s*=\s*["']([^"']+)["']/m);
    if (!idMatch) continue;
    const logoMatch = block.match(/^\s*logoFile\s*=\s*["']([^"']+)["']/m);
    results.push({
      id: idMatch[1].trim(),
      logoFile: logoMatch ? normalizeZipEntryPath(logoMatch[1].trim()) : undefined,
    });
  }
  return results;
}

function detectImageMime(entryName: string, data: Buffer): string {
  if (data.length >= 4 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return "image/png";
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return "image/jpeg";
  }
  if (entryName.toLowerCase().endsWith(".webp")) return "image/webp";
  return "image/png";
}

/**
 * Extracts modId -> base64 data URL thumbnails from a single JAR buffer (including 1-level nested META-INF/jars/*.jar).
 */
export function extractIconsFromModJarBuffer(
  jarBuf: Buffer,
  depth = 0
): Record<string, string> {
  const icons: Record<string, string> = {};
  const metaEntries = readZipBufferEntries(
    jarBuf,
    (m) => {
      const lower = m.name.toLowerCase();
      return (
        lower === "fabric.mod.json" ||
        lower === "quilt.mod.json" ||
        lower === "meta-inf/neoforge.mods.toml" ||
        lower === "meta-inf/mods.toml"
      );
    },
    { maxEntries: 8, maxUncompressedBytes: 256 * 1024 }
  );

  const candidates = new Map<string, string[]>();
  const addCandidate = (modId: string, iconPath?: string | null) => {
    if (!modId) return;
    const list = candidates.get(modId) ?? [];
    if (iconPath) list.push(normalizeZipEntryPath(iconPath).toLowerCase());
    list.push(`assets/${modId.toLowerCase()}/icon.png`);
    list.push(`assets/${modId.toLowerCase().replace(/-/g, "_")}/icon.png`);
    list.push("icon.png");
    list.push("logo.png");
    candidates.set(modId, list);
  };

  for (const entry of metaEntries) {
    const lower = entry.name.toLowerCase();
    const text = entry.data.toString("utf8");
    if (lower === "fabric.mod.json") {
      try {
        const json = JSON.parse(text);
        if (typeof json.id === "string" && json.id.trim()) {
          addCandidate(json.id.trim(), pickFabricIconPath(json.icon));
        }
      } catch {}
    } else if (lower === "quilt.mod.json") {
      try {
        const json = JSON.parse(text);
        const ql = json?.quilt_loader;
        if (typeof ql?.id === "string" && ql.id.trim()) {
          addCandidate(ql.id.trim(), pickFabricIconPath(ql?.metadata?.icon));
        }
      } catch {}
    } else if (lower === "meta-inf/neoforge.mods.toml" || lower === "meta-inf/mods.toml") {
      for (const m of parseTomlModEntries(text)) {
        addCandidate(m.id, m.logoFile);
      }
    }
  }

  if (candidates.size > 0) {
    const wantedPaths = new Set<string>();
    for (const list of candidates.values()) {
      for (const p of list) wantedPaths.add(p);
    }

    const imageEntries = readZipBufferEntries(
      jarBuf,
      (m) => wantedPaths.has(m.name.toLowerCase()),
      { maxEntries: 16, maxUncompressedBytes: MAX_ICON_BYTES }
    );
    const byLowerPath = new Map<string, { name: string; data: Buffer }>();
    for (const img of imageEntries) {
      byLowerPath.set(img.name.toLowerCase(), { name: img.name, data: img.data });
    }

    for (const [modId, paths] of candidates.entries()) {
      for (const p of paths) {
        const found = byLowerPath.get(p);
        if (found && found.data.length > 0) {
          const mime = detectImageMime(found.name, found.data);
          icons[modId] = `data:${mime};base64,${found.data.toString("base64")}`;
          break;
        }
      }
    }
  }

  // Extract icons from 1-level nested Jar-in-Jar entries (e.g. Placeholder API / embedded libs)
  if (depth === 0) {
    const nestedJars = readZipBufferEntries(
      jarBuf,
      (m) => m.name.toLowerCase().startsWith("meta-inf/jars/") && m.name.toLowerCase().endsWith(".jar"),
      { maxEntries: 12, maxUncompressedBytes: 6 * 1024 * 1024 }
    );
    for (const nested of nestedJars) {
      const nestedIcons = extractIconsFromModJarBuffer(nested.data, 1);
      for (const [id, dataUrl] of Object.entries(nestedIcons)) {
        if (!icons[id]) icons[id] = dataUrl;
      }
    }
  }

  return icons;
}

/**
 * Scans `<instance>/mods/*.jar` on-demand and returns cached `modId -> data:image/png;base64,...` thumbnails
 * with zero WebSocket traffic or JVM heap impact.
 */
export async function getInstalledModIcons(instanceRoot: string): Promise<Record<string, string>> {
  if (!instanceRoot) return {};
  const modsDir = path.resolve(instanceRoot, "mods");
  if (!existsSync(modsDir)) return {};

  let entries;
  try {
    entries = await readdir(modsDir, { withFileTypes: true });
  } catch {
    return {};
  }

  const merged: Record<string, string> = {};
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".jar")) continue;
    const fullPath = path.join(modsDir, entry.name);
    try {
      const s = await stat(fullPath);
      const cacheKey = fullPath.toLowerCase();
      let cached = jarIconCache.get(cacheKey);
      if (!cached || cached.mtimeMs !== s.mtimeMs || cached.size !== s.size) {
        const buf = await readFile(fullPath);
        const extracted = extractIconsFromModJarBuffer(buf, 0);
        cached = { mtimeMs: s.mtimeMs, size: s.size, icons: extracted };
        if (jarIconCache.size >= MAX_JAR_CACHE_ENTRIES) {
          const oldest = jarIconCache.keys().next().value;
          if (oldest) jarIconCache.delete(oldest);
        }
        jarIconCache.set(cacheKey, cached);
      }
      for (const [modId, dataUrl] of Object.entries(cached.icons)) {
        if (!merged[modId]) merged[modId] = dataUrl;
        // Also map hyphen/underscore alias so Fabric ("loadmoder-companion") & NeoForge ("loadmoder_companion") both hit
        const alt = modId.includes("-") ? modId.replace(/-/g, "_") : modId.replace(/_/g, "-");
        if (alt !== modId && !merged[alt]) merged[alt] = dataUrl;
      }
    } catch {}
  }

  return merged;
}
