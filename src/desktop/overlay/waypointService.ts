import path from "node:path";
import crypto from "node:crypto";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import writeFileAtomic from "write-file-atomic";
import { GLOBAL_CONFIG_DIR } from "../../constants.js";
import type { WaypointDimension, WaypointEntry } from "./protocol.js";

export const FALLBACK_WAYPOINTS_PATH = path.join(GLOBAL_CONFIG_DIR, "waypoints.json");

const waypointWriteQueues = new Map<string, Promise<unknown>>();

function enqueueWaypointOp<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = path.resolve(filePath);
  const prev = waypointWriteQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  waypointWriteQueues.set(key, next);
  void next.finally(() => {
    if (waypointWriteQueues.get(key) === next) {
      waypointWriteQueues.delete(key);
    }
  });
  return next;
}

export const XAERO_COLOR_PALETTE: string[] = [
  "#000000", // 0 black
  "#0000AA", // 1 dark_blue
  "#00AA00", // 2 dark_green
  "#00AAAA", // 3 dark_aqua
  "#AA0000", // 4 dark_red
  "#AA00AA", // 5 dark_purple
  "#FFAA00", // 6 gold
  "#AAAAAA", // 7 gray
  "#555555", // 8 dark_gray
  "#5555FF", // 9 blue
  "#55FF55", // 10 green
  "#55FFFF", // 11 aqua
  "#FF5555", // 12 red
  "#FF55FF", // 13 light_purple
  "#FFFF55", // 14 yellow
  "#FFFFFF", // 15 white
];

export function normalizeWaypointDimension(raw?: string): WaypointDimension {
  const s = (raw || "").trim().toLowerCase();
  if (s.includes("nether") || s === "dim%-1" || s === "-1") return "the_nether";
  if (s.includes("end") || s === "dim%1" || s === "1") return "the_end";
  if (s.includes("overworld") || s === "dim%0" || s === "0" || !s) return "overworld";
  return "other";
}

export function xaeroColorIndexToHex(idx: number): string {
  const safe = Number.isFinite(idx) ? Math.max(0, Math.min(XAERO_COLOR_PALETTE.length - 1, Math.round(idx))) : 10;
  return XAERO_COLOR_PALETTE[safe] || "#34D399";
}

export function hexToNearestXaeroColorIndex(hex: string): number {
  const clean = (hex || "").trim().replace(/^#/, "");
  if (clean.length !== 6) return 10;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return 10;

  let bestIdx = 10;
  let bestDist = Infinity;
  for (let i = 0; i < XAERO_COLOR_PALETTE.length; i++) {
    const p = XAERO_COLOR_PALETTE[i].slice(1);
    const pr = parseInt(p.slice(0, 2), 16);
    const pg = parseInt(p.slice(2, 4), 16);
    const pb = parseInt(p.slice(4, 6), 16);
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function resolveWaypointsStorePath(instanceDir?: string | null): string {
  if (instanceDir && instanceDir.trim()) {
    return path.join(instanceDir.trim(), "loadmoder-waypoints.json");
  }
  return FALLBACK_WAYPOINTS_PATH;
}

export async function loadWaypoints(instanceDir?: string | null): Promise<WaypointEntry[]> {
  const filePath = resolveWaypointsStorePath(instanceDir);
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.waypoints) ? parsed.waypoints : [];
    return list
      .filter((w: unknown): w is Record<string, unknown> => Boolean(w && typeof w === "object"))
      .map((w: Record<string, unknown>) => ({
        id: typeof w.id === "string" && w.id.trim() ? w.id.trim() : crypto.randomUUID(),
        name: typeof w.name === "string" && w.name.trim() ? w.name.trim().slice(0, 64) : "Waypoint",
        x: Math.round(Number(w.x) || 0),
        y: Math.round(Number(w.y) || 64),
        z: Math.round(Number(w.z) || 0),
        dimension: normalizeWaypointDimension(typeof w.dimension === "string" ? w.dimension : "overworld"),
        color: typeof w.color === "string" && /^#[0-9a-fA-F]{6}$/.test(w.color.trim()) ? w.color.trim() : "#34D399",
        isDeath: Boolean(w.isDeath),
        worldKey: typeof w.worldKey === "string" && w.worldKey.trim() ? w.worldKey.trim() : undefined,
        subWorldId: typeof w.subWorldId === "string" && w.subWorldId.trim() ? w.subWorldId.trim() : undefined,
        createdAt: typeof w.createdAt === "string" ? w.createdAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

async function writeWaypointsFileUnlocked(
  filePath: string,
  waypoints: WaypointEntry[],
): Promise<WaypointEntry[]> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const payload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    waypoints,
  };
  await writeFileAtomic(filePath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  return waypoints;
}

export async function saveWaypointsAtomic(
  waypoints: WaypointEntry[],
  instanceDir?: string | null,
): Promise<WaypointEntry[]> {
  const filePath = resolveWaypointsStorePath(instanceDir);
  return enqueueWaypointOp(filePath, () => writeWaypointsFileUnlocked(filePath, waypoints));
}

export async function upsertWaypointAtomic(
  entry: Omit<WaypointEntry, "id" | "createdAt"> & { id?: string; createdAt?: string },
  instanceDir?: string | null,
): Promise<{ waypoints: WaypointEntry[]; saved: WaypointEntry }> {
  const filePath = resolveWaypointsStorePath(instanceDir);
  return enqueueWaypointOp(filePath, async () => {
    const existing = await loadWaypoints(instanceDir);
    const id = entry.id && entry.id.trim() ? entry.id.trim() : crypto.randomUUID();
    const saved: WaypointEntry = {
      id,
      name: (entry.name || "Waypoint").trim().slice(0, 64),
      x: Math.round(Number(entry.x) || 0),
      y: Math.round(Number(entry.y) || 64),
      z: Math.round(Number(entry.z) || 0),
      dimension: normalizeWaypointDimension(entry.dimension),
      color: /^#[0-9a-fA-F]{6}$/.test((entry.color || "").trim()) ? entry.color.trim() : "#34D399",
      isDeath: Boolean(entry.isDeath),
      worldKey: entry.worldKey?.trim() || undefined,
      subWorldId: entry.subWorldId?.trim() || undefined,
      createdAt: entry.createdAt || new Date().toISOString(),
    };

    const idx = existing.findIndex((w) => w.id === id);
    const next = idx >= 0 ? existing.map((w, i) => (i === idx ? saved : w)) : [saved, ...existing];
    await writeWaypointsFileUnlocked(filePath, next);
    return { waypoints: next, saved };
  });
}

export async function deleteWaypointAtomic(
  id: string,
  instanceDir?: string | null,
): Promise<WaypointEntry[]> {
  const filePath = resolveWaypointsStorePath(instanceDir);
  return enqueueWaypointOp(filePath, async () => {
    const existing = await loadWaypoints(instanceDir);
    const next = existing.filter((w) => w.id !== id);
    await writeWaypointsFileUnlocked(filePath, next);
    return next;
  });
}

/**
 * Parses Xaero's Minimap / World Map waypoint lines:
 * `waypoint:name:initials:x:y:z:color:disabled:type:set:rotate_on_tp:tp_yaw:visibility_type:destination`
 */
export function parseXaeroWaypointsText(
  content: string,
  dimensionHint: WaypointDimension = "overworld",
  worldKey?: string,
  subWorldId?: string,
): WaypointEntry[] {
  const out: WaypointEntry[] = [];
  const lines = (content || "").split(/\r?\n/);
  const cleanSub = subWorldId?.trim() || undefined;
  const scopePrefix = (worldKey || "global").toLowerCase().replace(/[^a-z0-9._/-]+/g, "_");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || !line.startsWith("waypoint:")) continue;
    const parts = line.split(":");
    if (parts.length < 7) continue;
    const name = (parts[1] || "Waypoint").replace(/§[0-9a-fk-or]/gi, "").trim() || "Waypoint";
    const x = Math.round(Number(parts[3]));
    const yRaw = parts[4] === "~" ? 64 : Number(parts[4]);
    const y = Number.isFinite(yRaw) ? Math.round(yRaw) : 64;
    const z = Math.round(Number(parts[5]));
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const colorIdx = Number(parts[6]);
    const typeVal = Number(parts[8] ?? 0);
    const isDeath = typeVal === 1 || typeVal === 2 || /^death\b/i.test(name);
    out.push({
      id: `xaero-${scopePrefix}-${dimensionHint}-${x}-${y}-${z}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 96),
      name: name.slice(0, 64),
      x,
      y,
      z,
      dimension: dimensionHint,
      color: xaeroColorIndexToHex(colorIdx),
      isDeath,
      worldKey,
      subWorldId: cleanSub,
      createdAt: new Date().toISOString(),
    });
  }
  return out;
}

/**
 * Serializes a LoadModer waypoint into Xaero's standard `.txt` waypoint line format.
 */
export function serializeXaeroWaypointLine(wp: WaypointEntry): string {
  const safeName = (wp.name || "Waypoint").replace(/[:\r\n]/g, " ").trim() || "Waypoint";
  const initials = safeName.slice(0, 2).toUpperCase();
  const colorIdx = hexToNearestXaeroColorIndex(wp.color);
  const typeVal = wp.isDeath ? 1 : 0;
  return `waypoint:${safeName}:${initials}:${Math.round(wp.x)}:${Math.round(wp.y)}:${Math.round(wp.z)}:${colorIdx}:false:${typeVal}:gui.xaero_default:false:0:0:false`;
}

export interface XaeroDiscoveredFile {
  filePath: string;
  fileName: string;
  subWorldId: string;
  subWorldLabel: string;
  worldDirName: string;
  dimension: WaypointDimension;
  rootKind: "xaero-minimap" | "xaero-waypoints";
}

export interface XaeroSubWorldOption {
  fileName: string;
  subWorldId: string;
  label: string;
  dimensions: WaypointDimension[];
}

export interface XaeroWorldGroup {
  worldDirName: string;
  rootKind: "xaero-minimap" | "xaero-waypoints";
  canonicalWorldKey: string;
  isMultiplayer: boolean;
  displayLabel: string;
  subWorlds: XaeroSubWorldOption[];
  fileCount: number;
}

export function deriveCanonicalWorldKeyFromXaeroDir(worldDirName: string): {
  canonicalWorldKey: string;
  isMultiplayer: boolean;
  displayLabel: string;
} {
  const clean = (worldDirName || "").trim();
  const isMp = clean.toLowerCase().startsWith("multiplayer_");
  if (isMp) {
    const rawHost = clean.slice("Multiplayer_".length).replace(/§/g, ":");
    const normHost = rawHost.toLowerCase().replace(/:25565$/, "").replace(/[^a-z0-9._:-]+/g, "_");
    return {
      canonicalWorldKey: `mp:${normHost || "server"}`,
      isMultiplayer: true,
      displayLabel: rawHost || clean,
    };
  }
  const normSp = clean.toLowerCase().replace(/[^a-z0-9._-]+/g, "_");
  return {
    canonicalWorldKey: `sp:${normSp || "world"}`,
    isMultiplayer: false,
    displayLabel: clean || "World",
  };
}

export function formatXaeroSubWorldLabel(fileName: string): { subWorldId: string; label: string } {
  const base = path.basename(fileName, path.extname(fileName));
  const stripped = base.replace(/^mw\$/i, "");
  if (!stripped || stripped.toLowerCase() === "default_1" || stripped.toLowerCase() === "default") {
    return { subWorldId: base, label: "Default" };
  }
  const readable = stripped.replace(/[_-]+/g, " ").trim();
  return { subWorldId: base, label: readable || base };
}

export function filterWaypointsByScope(
  waypoints: WaypointEntry[],
  worldKey?: string | null,
  subWorldId?: string | null,
): WaypointEntry[] {
  const targetKey = (worldKey || "").trim();
  if (!targetKey) {
    return [];
  }
  const targetSub = (subWorldId || "").trim();
  const targetBaseMp = targetKey.startsWith("mp:") && targetKey.includes("/")
    ? targetKey.slice(0, targetKey.indexOf("/"))
    : null;

  return waypoints.filter((w) => {
    const wk = (w.worldKey || "").trim();
    if (!wk) return false;
    const keyMatches = wk === targetKey || (targetBaseMp !== null && wk === targetBaseMp);
    if (!keyMatches) return false;
    if (targetSub && targetSub !== "all") {
      return !w.subWorldId || w.subWorldId === targetSub;
    }
    return true;
  });
}

export function matchXaeroGroupForScope(
  groups: XaeroWorldGroup[],
  activeWorldKey?: string | null,
  xaeroDirHint?: string | null,
): XaeroWorldGroup | null {
  if (!groups.length) return null;
  const hint = (xaeroDirHint || "").trim().toLowerCase();
  if (hint) {
    const exactHint = groups.find((g) => g.worldDirName.toLowerCase() === hint);
    if (exactHint) return exactHint;
  }
  const key = (activeWorldKey || "").trim().toLowerCase();
  if (!key) return null;
  const baseKey = key.startsWith("mp:") && key.includes("/") ? key.slice(0, key.indexOf("/")) : key;
  const byKey = groups.find((g) => g.canonicalWorldKey.toLowerCase() === baseKey);
  if (byKey) return byKey;

  const strippedKey = baseKey.replace(/^(sp|mp):/, "");
  return (
    groups.find(
      (g) =>
        g.worldDirName.toLowerCase() === strippedKey ||
        g.worldDirName.toLowerCase() === `multiplayer_${strippedKey}` ||
        g.displayLabel.toLowerCase() === strippedKey,
    ) ?? null
  );
}

async function safeDirExists(dirPath: string): Promise<boolean> {
  try {
    const st = await stat(dirPath);
    return st.isDirectory();
  } catch {
    return false;
  }
}

export async function discoverXaeroWaypointFiles(instanceDir: string): Promise<{
  detected: boolean;
  xaeroRootDir: string | null;
  files: XaeroDiscoveredFile[];
  worldGroups: XaeroWorldGroup[];
}> {
  if (!instanceDir || !instanceDir.trim()) {
    return { detected: false, xaeroRootDir: null, files: [], worldGroups: [] };
  }
  const candidates: Array<{ dir: string; kind: "xaero-minimap" | "xaero-waypoints" }> = [
    { dir: path.join(instanceDir, "xaero", "minimap"), kind: "xaero-minimap" },
    { dir: path.join(instanceDir, "XaeroWaypoints"), kind: "xaero-waypoints" },
  ];

  const files: XaeroDiscoveredFile[] = [];
  const groupMap = new Map<string, XaeroWorldGroup>();
  let firstRoot: string | null = null;

  for (const cand of candidates) {
    if (!(await safeDirExists(cand.dir))) continue;
    if (!firstRoot) firstRoot = cand.dir;
    const worldDirs = await readdir(cand.dir, { withFileTypes: true }).catch(() => []);
    for (const wd of worldDirs) {
      if (!wd.isDirectory()) continue;
      const worldPath = path.join(cand.dir, wd.name);
      const dimDirs = await readdir(worldPath, { withFileTypes: true }).catch(() => []);
      for (const dd of dimDirs) {
        if (!dd.isDirectory()) continue;
        const dim = normalizeWaypointDimension(dd.name);
        const dimPath = path.join(worldPath, dd.name);
        const txtFiles = await readdir(dimPath, { withFileTypes: true }).catch(() => []);
        for (const tf of txtFiles) {
          if (tf.isFile() && tf.name.toLowerCase().endsWith(".txt")) {
            const subMeta = formatXaeroSubWorldLabel(tf.name);
            files.push({
              filePath: path.join(dimPath, tf.name),
              fileName: tf.name,
              subWorldId: subMeta.subWorldId,
              subWorldLabel: subMeta.label,
              worldDirName: wd.name,
              dimension: dim,
              rootKind: cand.kind,
            });

            const groupId = `${cand.kind}::${wd.name.toLowerCase()}`;
            let grp = groupMap.get(groupId);
            if (!grp) {
              const derived = deriveCanonicalWorldKeyFromXaeroDir(wd.name);
              grp = {
                worldDirName: wd.name,
                rootKind: cand.kind,
                canonicalWorldKey: derived.canonicalWorldKey,
                isMultiplayer: derived.isMultiplayer,
                displayLabel: derived.displayLabel,
                subWorlds: [],
                fileCount: 0,
              };
              groupMap.set(groupId, grp);
            }
            grp.fileCount += 1;
            let subOpt = grp.subWorlds.find((s) => s.fileName === tf.name);
            if (!subOpt) {
              subOpt = {
                fileName: tf.name,
                subWorldId: subMeta.subWorldId,
                label: subMeta.label,
                dimensions: [dim],
              };
              grp.subWorlds.push(subOpt);
            } else if (!subOpt.dimensions.includes(dim)) {
              subOpt.dimensions.push(dim);
            }
          }
        }
      }
    }
  }

  return {
    detected: firstRoot !== null,
    xaeroRootDir: firstRoot,
    files,
    worldGroups: Array.from(groupMap.values()).sort((a, b) => a.displayLabel.localeCompare(b.displayLabel)),
  };
}

export interface ImportXaeroOptions {
  worldKey?: string;
  xaeroWorldDir?: string;
  xaeroSubWorldFile?: string;
}

export async function importXaeroWaypoints(
  instanceDir: string,
  options?: ImportXaeroOptions,
): Promise<{
  importedCount: number;
  totalCount: number;
  waypoints: WaypointEntry[];
  xaeroDetected: boolean;
  matchedWorldDir: string | null;
}> {
  const discovered = await discoverXaeroWaypointFiles(instanceDir);
  const current = await loadWaypoints(instanceDir);
  if (!discovered.detected || discovered.files.length === 0) {
    return {
      importedCount: 0,
      totalCount: current.length,
      waypoints: current,
      xaeroDetected: discovered.detected,
      matchedWorldDir: null,
    };
  }

  const requestedDir = options?.xaeroWorldDir?.trim();
  const requestedKey = options?.worldKey?.trim();
  const requestedSubFile = options?.xaeroSubWorldFile?.trim();

  let targetFiles = discovered.files;
  let matchedDir: string | null = null;

  if (requestedDir || requestedKey) {
    const matchedGroup = matchXaeroGroupForScope(discovered.worldGroups, requestedKey, requestedDir);
    if (!matchedGroup) {
      return {
        importedCount: 0,
        totalCount: current.length,
        waypoints: current,
        xaeroDetected: true,
        matchedWorldDir: null,
      };
    }
    matchedDir = matchedGroup.worldDirName;
    targetFiles = discovered.files.filter(
      (f) =>
        f.worldDirName.toLowerCase() === matchedGroup.worldDirName.toLowerCase() &&
        (!requestedSubFile || requestedSubFile === "all" || f.fileName === requestedSubFile),
    );
  }

  const seenKeys = new Set(
    current.map((w) => `${w.worldKey || ""}|${w.dimension}|${w.x}|${w.y}|${w.z}|${w.name.toLowerCase()}`),
  );
  const merged = [...current];
  let importedCount = 0;

  for (const f of targetFiles) {
    try {
      const content = await readFile(f.filePath, "utf8");
      const effectiveWorldKey =
        requestedKey || deriveCanonicalWorldKeyFromXaeroDir(f.worldDirName).canonicalWorldKey;
      const parsed = parseXaeroWaypointsText(content, f.dimension, effectiveWorldKey, f.subWorldId);
      for (const wp of parsed) {
        const key = `${wp.worldKey || ""}|${wp.dimension}|${wp.x}|${wp.y}|${wp.z}|${wp.name.toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          merged.push(wp);
          importedCount++;
        }
      }
    } catch {}
  }

  if (importedCount > 0) {
    await saveWaypointsAtomic(merged, instanceDir);
  }
  return {
    importedCount,
    totalCount: merged.length,
    waypoints: merged,
    xaeroDetected: true,
    matchedWorldDir: matchedDir,
  };
}

function dimensionToXaeroFolder(dim: WaypointDimension): string {
  if (dim === "the_nether") return "dim%-1";
  if (dim === "the_end") return "dim%1";
  return "dim%0";
}

export async function exportWaypointsToXaeroAtomic(
  instanceDir: string,
  waypoints: WaypointEntry[],
  worldFolderName = "LoadModer_Shared",
  subWorldFileName = "mw$default_1.txt",
): Promise<{ exportedCount: number; targetDir: string; fileName: string }> {
  const rawWorld = String(worldFolderName ?? "");
  const rawSub = String(subWorldFileName ?? "mw$default_1.txt");
  if (
    rawWorld.includes("\0") ||
    rawSub.includes("\0") ||
    rawWorld.includes("..") ||
    rawSub.includes("..") ||
    rawWorld.includes("/") ||
    rawWorld.includes("\\") ||
    rawSub.includes("/") ||
    rawSub.includes("\\")
  ) {
    throw new Error("Invalid Xaero export path");
  }
  const discovered = await discoverXaeroWaypointFiles(instanceDir);
  const baseRoot = path.resolve(discovered.xaeroRootDir || path.join(instanceDir, "xaero", "minimap"));
  const safeWorld = rawWorld.replace(/[<>:"/\\|?*]+/g, "_").trim() || "LoadModer_Shared";
  const cleanedFile = rawSub.replace(/[<>:"/\\|?*]+/g, "_").trim();
  const safeFile = cleanedFile.toLowerCase().endsWith(".txt") ? cleanedFile : `${cleanedFile || "mw$default_1"}.txt`;
  if (safeWorld === "." || safeWorld === ".." || safeFile === "." || safeFile === ".." || safeFile === ".txt") {
    throw new Error("Invalid Xaero export path");
  }
  const worldDir = path.resolve(baseRoot, safeWorld);
  const worldRel = path.relative(baseRoot, worldDir);
  if (!worldRel || worldRel.startsWith("..") || path.isAbsolute(worldRel)) {
    throw new Error("Xaero export path escapes target directory");
  }

  const byDim = new Map<WaypointDimension, WaypointEntry[]>();
  for (const wp of waypoints) {
    const arr = byDim.get(wp.dimension) || [];
    arr.push(wp);
    byDim.set(wp.dimension, arr);
  }

  let exportedCount = 0;
  for (const [dim, list] of byDim.entries()) {
    const dimDir = path.resolve(worldDir, dimensionToXaeroFolder(dim));
    await mkdir(dimDir, { recursive: true });
    const outFile = path.resolve(dimDir, safeFile);
    const outRel = path.relative(baseRoot, outFile);
    if (!outRel || outRel.startsWith("..") || path.isAbsolute(outRel)) {
      throw new Error("Xaero export file escapes target directory");
    }
    const header = [
      "#",
      "#waypoint:name:initials:x:y:z:color:disabled:type:set:rotate_on_tp:tp_yaw:visibility_type:destination",
      "#",
    ];
    const body = list.map((wp) => serializeXaeroWaypointLine(wp));
    await writeFileAtomic(outFile, [...header, ...body].join("\n") + "\n", "utf8");
    exportedCount += list.length;
  }

  return { exportedCount, targetDir: worldDir, fileName: safeFile };
}

/**
 * Computes horizontal & 3D distance and a relative 8-way compass arrow toward a waypoint
 * given player position and Minecraft yaw angle (0=South, 90=West, 180=North, 270=East).
 */
export function computeWaypointDistanceAndArrow(
  playerX: number,
  playerY: number,
  playerZ: number,
  playerYawDeg: number,
  wpX: number,
  wpY: number,
  wpZ: number,
): { distance2d: number; distance3d: number; arrow: string; relativeAngleDeg: number } {
  const dx = wpX - playerX;
  const dy = wpY - playerY;
  const dz = wpZ - playerZ;
  const distance2d = Math.round(Math.hypot(dx, dz));
  const distance3d = Math.round(Math.hypot(dx, dy, dz));

  // Minecraft forward vector for yaw Y: (-sin(Y), +cos(Y))
  const targetYawDeg = (Math.atan2(-dx, dz) * 180) / Math.PI;
  let rel = ((targetYawDeg - playerYawDeg) % 360 + 540) % 360 - 180; // -180..180
  if (!Number.isFinite(rel)) rel = 0;

  const arrows = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  const idx = Math.round((((rel % 360) + 360) % 360) / 45) % 8;
  return {
    distance2d,
    distance3d,
    arrow: arrows[idx] || "↑",
    relativeAngleDeg: Math.round(rel),
  };
}
