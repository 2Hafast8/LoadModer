import path from "node:path";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { RuntimeKeybindEntry } from "./protocol.js";

export interface AnnotatedKeybindEntry extends RuntimeKeybindEntry {
  conflictGroupKey: string | null;
  conflictCount: number;
  conflictsWith: string[];
}

export interface KeybindConflictReport {
  total: number;
  conflictGroupCount: number;
  conflictingEntriesCount: number;
  unboundCount: number;
  entries: AnnotatedKeybindEntry[];
}

export function buildKeybindSignature(entry: RuntimeKeybindEntry): string | null {
  if (entry.unbound || !entry.keyName || entry.keyName === "key.keyboard.unknown") {
    return null;
  }
  const mods: string[] = [];
  if (entry.ctrl) mods.push("ctrl");
  if (entry.alt) mods.push("alt");
  if (entry.shift) mods.push("shift");
  const baseKey = entry.keyName.trim().toLowerCase();
  return mods.length > 0 ? `${mods.join("+")}+${baseKey}` : baseKey;
}

/**
 * Pure keybind conflict analyzer.
 * Distinguishes combo keybinds (e.g. Shift+Tab) from plain keys (e.g. Tab) to prevent false positives.
 */
export function analyzeKeybindConflicts(entries: RuntimeKeybindEntry[]): KeybindConflictReport {
  const groups = new Map<string, RuntimeKeybindEntry[]>();
  let unboundCount = 0;

  for (const entry of entries) {
    const sig = buildKeybindSignature(entry);
    if (!sig) {
      unboundCount++;
      continue;
    }
    const list = groups.get(sig) ?? [];
    list.push(entry);
    groups.set(sig, list);
  }

  let conflictGroupCount = 0;
  let conflictingEntriesCount = 0;
  for (const list of groups.values()) {
    if (list.length > 1) {
      conflictGroupCount++;
      conflictingEntriesCount += list.length;
    }
  }

  const annotated: AnnotatedKeybindEntry[] = entries.map((entry) => {
    const sig = buildKeybindSignature(entry);
    if (!sig) {
      return { ...entry, conflictGroupKey: null, conflictCount: 0, conflictsWith: [] };
    }
    const peers = groups.get(sig) ?? [];
    if (peers.length <= 1) {
      return { ...entry, conflictGroupKey: null, conflictCount: 0, conflictsWith: [] };
    }
    return {
      ...entry,
      conflictGroupKey: sig,
      conflictCount: peers.length,
      conflictsWith: peers.filter((p) => p.name !== entry.name).map((p) => p.label || p.name),
    };
  });

  return {
    total: entries.length,
    conflictGroupCount,
    conflictingEntriesCount,
    unboundCount,
    entries: annotated,
  };
}

/**
 * Supports Controlling/Searchables-style smart filtering:
 * - `@category` filters by category
 * - `#key` filters by bound key label
 * - free text matches label, action name, category, or key label
 */
export function filterKeybindEntries(
  entries: AnnotatedKeybindEntry[],
  options: { query?: string; mode?: "all" | "conflicts" | "unbound" }
): AnnotatedKeybindEntry[] {
  const mode = options.mode ?? "all";
  let list = entries;
  if (mode === "conflicts") {
    list = list.filter((e) => e.conflictCount > 1);
  } else if (mode === "unbound") {
    list = list.filter((e) => e.unbound);
  }

  const rawQuery = (options.query ?? "").trim().toLowerCase();
  if (!rawQuery) return list;

  const tokens = rawQuery.split(/\s+/).filter(Boolean);
  return list.filter((entry) => {
    const label = (entry.label || "").toLowerCase();
    const name = (entry.name || "").toLowerCase();
    const cat = `${entry.categoryLabel || ""} ${entry.category || ""}`.toLowerCase();
    const key = `${entry.keyLabel || ""} ${entry.keyName || ""}`.toLowerCase();

    return tokens.every((tok) => {
      if (tok.startsWith("@") && tok.length > 1) {
        return cat.includes(tok.slice(1));
      }
      if (tok.startsWith("#") && tok.length > 1) {
        return key.includes(tok.slice(1));
      }
      return label.includes(tok) || name.includes(tok) || cat.includes(tok) || key.includes(tok);
    });
  });
}

function humanizeOptionsKeyName(raw: string): string {
  if (!raw || raw === "key.keyboard.unknown") return "Not Bound";
  return raw
    .replace(/^key\.keyboard\./, "")
    .replace(/^key\.mouse\./, "Mouse ")
    .replace(/\./g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

/**
 * Offline fallback when Minecraft Companion Mod is not connected: reads `key_*` entries from options.txt.
 */
export async function readKeybindsOffline(instanceRoot: string): Promise<RuntimeKeybindEntry[]> {
  if (!instanceRoot) return [];
  const optionsPath = path.join(instanceRoot, "options.txt");
  if (!existsSync(optionsPath)) return [];

  let content: string;
  try {
    content = await readFile(optionsPath, "utf8");
  } catch {
    return [];
  }

  const out: RuntimeKeybindEntry[] = [];
  for (const line of content.split(/\r?\n/)) {
    if (!line.startsWith("key_")) continue;
    const colon = line.indexOf(":");
    if (colon <= 4) continue;
    const name = line.slice(4, colon).trim();
    const keyName = line.slice(colon + 1).trim();
    const unbound = !keyName || keyName === "key.keyboard.unknown";
    const label = name
      .replace(/^key\./, "")
      .replace(/\./g, " ")
      .replace(/\b\w/g, (m) => m.toUpperCase());
    const category = name.split(".").slice(0, 2).join(".") || "options.txt";
    out.push({
      name,
      label,
      category,
      categoryLabel: category.replace(/^key\./, "").toUpperCase(),
      keyName: keyName || "key.keyboard.unknown",
      keyLabel: humanizeOptionsKeyName(keyName),
      keyCode: -1,
      defaultKeyName: keyName,
      unbound,
      isDefault: true,
    });
  }
  return out;
}
