import path from "node:path";
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import writeFileAtomic from "write-file-atomic";
import type { RuntimeResourcePackEntry } from "./protocol.js";

/**
 * Parses Minecraft's options.txt `resourcePacks:["vanilla","file/MyPack.zip"]` array safely.
 */
export function parseOptionsResourcePacks(optionsTxtContent: string): string[] {
  for (const line of optionsTxtContent.split(/\r?\n/)) {
    if (!line.startsWith("resourcePacks:")) continue;
    const raw = line.slice("resourcePacks:".length).trim();
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === "string");
      }
    } catch {}
  }
  return ["vanilla"];
}

/**
 * Offline fallback when Minecraft Companion Mod is not connected:
 * reads active order from options.txt and scans `<instance>/resourcepacks/`.
 */
export async function listResourcePacksOffline(
  instanceRoot: string
): Promise<RuntimeResourcePackEntry[]> {
  if (!instanceRoot) return [];
  const optionsPath = path.join(instanceRoot, "options.txt");
  let selectedIds: string[] = ["vanilla"];
  if (existsSync(optionsPath)) {
    try {
      selectedIds = parseOptionsResourcePacks(await readFile(optionsPath, "utf8"));
    } catch {}
  }

  const discoveredIds = new Set<string>(selectedIds);
  discoveredIds.add("vanilla");

  const rpDir = path.join(instanceRoot, "resourcepacks");
  if (existsSync(rpDir)) {
    try {
      const entries = await readdir(rpDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        if (entry.isDirectory() || entry.name.toLowerCase().endsWith(".zip")) {
          discoveredIds.add(`file/${entry.name}`);
        }
      }
    } catch {}
  }

  const selectedSet = new Set(selectedIds);
  const packs: RuntimeResourcePackEntry[] = [];
  for (const id of discoveredIds) {
    const isVanilla = id === "vanilla";
    const isSelected = selectedSet.has(id);
    const title = isVanilla
      ? "Default (Vanilla)"
      : id.startsWith("file/")
      ? id.slice("file/".length)
      : id;
    packs.push({
      id,
      title,
      description: isVanilla ? "Built-in Minecraft resources" : "Local resource pack",
      selected: isSelected,
      required: isVanilla,
      fixedPosition: isVanilla,
      compatible: true,
      orderIndex: isSelected ? selectedIds.indexOf(id) : -1,
    });
  }

  // Sort selected packs by priority (highest priority first — Minecraft stores lowest-to-highest in options.txt)
  return packs.sort((a, b) => {
    if (a.selected !== b.selected) return a.selected ? -1 : 1;
    if (a.selected && b.selected) return b.orderIndex - a.orderIndex;
    return a.title.localeCompare(b.title);
  });
}

export async function saveResourcePacksOfflineAtomic(
  instanceRoot: string,
  selectedIds: string[]
): Promise<{ success: boolean }> {
  const optionsPath = path.join(instanceRoot, "options.txt");
  const normalized = selectedIds.includes("vanilla") ? selectedIds : ["vanilla", ...selectedIds];
  const serialized = `resourcePacks:${JSON.stringify(normalized)}`;

  let lines: string[] = [];
  if (existsSync(optionsPath)) {
    lines = (await readFile(optionsPath, "utf8")).split(/\r?\n/);
  }
  let replaced = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("resourcePacks:")) {
      lines[i] = serialized;
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    lines.push(serialized);
  }
  await writeFileAtomic(optionsPath, lines.filter((l, idx) => idx < lines.length - 1 || l !== "").join("\n") + "\n", "utf8");
  return { success: true };
}
