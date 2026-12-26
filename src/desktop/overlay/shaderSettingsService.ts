import path from "node:path";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import writeFileAtomic from "write-file-atomic";
import { readZipEntries } from "./zipReader.js";

export type ShaderStackType = "iris" | "oculus" | "optifine" | "none";

export interface ShaderPackSummary {
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  mtimeMs: number;
  hasOverridesFile: boolean;
}

export interface ShaderProfileDef {
  id: string;
  label: string;
  overrides: Record<string, string>;
}

export interface ShaderOptionDef {
  key: string;
  label: string;
  comment?: string;
  type: "boolean" | "enum" | "slider";
  defaultValue: string;
  value: string;
  values?: string[];
  section: string;
}

export interface ParsedShaderPackDetails {
  packName: string;
  profiles: ShaderProfileDef[];
  options: ShaderOptionDef[];
  rawOverrides: Record<string, string>;
  activeProfileId: string | null;
}

interface CachedShaderParse {
  mtimeMs: number;
  size: number;
  profiles: ShaderProfileDef[];
  options: Omit<ShaderOptionDef, "value">[];
}

const shaderParseCache = new Map<string, CachedShaderParse>();
const MAX_SHADER_CACHE_ENTRIES = 16;
const SHADER_OPTION_KEY_RE = /^[A-Za-z0-9_.-]+$/;

function resolveSafeShaderPackPath(shaderpacksDir: string, packName: string, suffix = ""): string {
  if (
    !packName ||
    packName === "." ||
    packName === ".." ||
    packName.includes("\0") ||
    packName.includes("..") ||
    packName.includes("/") ||
    packName.includes("\\")
  ) {
    throw new Error("Invalid shaderpack name");
  }
  const baseDir = path.resolve(shaderpacksDir);
  const resolved = path.resolve(baseDir, `${packName}${suffix}`);
  const rel = path.relative(baseDir, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Shaderpack path escapes shaderpacks directory");
  }
  return resolved;
}

export function clearShaderParseCache(): void {
  shaderParseCache.clear();
}

function unescapePropertiesSegment(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else out += next;
      i++;
    } else {
      out += ch;
    }
  }
  return out;
}

function escapePropertiesValue(raw: string): string {
  return String(raw ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function findUnescapedSeparator(line: string): number {
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "=" || ch === ":") {
      return i;
    }
  }
  return -1;
}

function parseKeyValueLines(raw: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
    const sep = findUnescapedSeparator(trimmed);
    if (sep <= 0) continue;
    const key = unescapePropertiesSegment(trimmed.slice(0, sep).trim());
    const val = unescapePropertiesSegment(trimmed.slice(sep + 1).trim());
    if (key) map[key] = val;
  }
  return map;
}

function formatPropertiesFile(map: Record<string, string>): string {
  const entries = Object.entries(map).filter(([k]) => Boolean(k && k.trim()));
  if (entries.length === 0) return "";
  return (
    entries
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${escapePropertiesValue(v)}`)
      .join("\n") + "\n"
  );
}

export function detectShaderStackFromDisk(instanceRoot: string): ShaderStackType {
  if (!instanceRoot) return "none";
  if (existsSync(path.join(instanceRoot, "config", "iris.properties"))) return "iris";
  if (existsSync(path.join(instanceRoot, "config", "oculus.properties"))) return "oculus";
  if (existsSync(path.join(instanceRoot, "optionsshaders.txt"))) return "optifine";
  return "none";
}

function resolveStackPropertiesPath(instanceRoot: string, stack: ShaderStackType): string {
  if (stack === "oculus") return path.join(instanceRoot, "config", "oculus.properties");
  if (stack === "optifine") return path.join(instanceRoot, "optionsshaders.txt");
  return path.join(instanceRoot, "config", "iris.properties");
}

export async function readActiveShaderState(
  instanceRoot: string,
  preferredStack?: ShaderStackType
): Promise<{
  stack: ShaderStackType;
  activePack: string;
  enabled: boolean;
  packs: ShaderPackSummary[];
}> {
  const stack =
    preferredStack && preferredStack !== "none"
      ? preferredStack
      : detectShaderStackFromDisk(instanceRoot);

  let activePack = "";
  let enabled = false;

  if (instanceRoot) {
    const propPath = resolveStackPropertiesPath(instanceRoot, stack === "none" ? "iris" : stack);
    try {
      const raw = await readFile(propPath, "utf8");
      const props = parseKeyValueLines(raw);
      activePack = (props.shaderPack || "").trim();
      if (activePack === "(internal)" || activePack === "OFF") {
        activePack = "";
      }
      if (stack === "optifine") {
        enabled = Boolean(activePack);
      } else {
        enabled = props.enableShaders !== "false" && Boolean(activePack);
      }
    } catch {}
  }

  const packs: ShaderPackSummary[] = [];
  const shaderpacksDir = path.join(instanceRoot, "shaderpacks");
  if (instanceRoot && existsSync(shaderpacksDir)) {
    try {
      const entries = await readdir(shaderpacksDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        if (entry.isFile() && !entry.name.toLowerCase().endsWith(".zip")) continue;
        const fullPath = path.join(shaderpacksDir, entry.name);
        try {
          const s = await stat(fullPath);
          const overridesPath = path.join(shaderpacksDir, `${entry.name}.txt`);
          packs.push({
            name: entry.name,
            isDirectory: entry.isDirectory(),
            sizeBytes: s.size,
            mtimeMs: s.mtimeMs,
            hasOverridesFile: existsSync(overridesPath),
          });
        } catch {}
      }
    } catch {}
  }

  packs.sort((a, b) => a.name.localeCompare(b.name));
  return { stack, activePack, enabled, packs };
}

function humanizeOptionKey(key: string): string {
  return key
    .replace(/^_+/, "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

/**
 * Pure parser for Iris/OptiFine shader pack metadata:
 * extracts profile presets, screen sections, sliders, lang labels, and #define/const defaults.
 */
export function parseShaderMetadataSources(sources: {
  shadersProperties?: string;
  enUsLang?: string;
  shaderCodeSnippets?: string[];
}): {
  profiles: ShaderProfileDef[];
  options: Omit<ShaderOptionDef, "value">[];
} {
  const langMap = sources.enUsLang ? parseKeyValueLines(sources.enUsLang) : {};
  const propText = sources.shadersProperties || "";

  // Join backslash-continued lines per Java .properties specification
  const joinedLines: string[] = [];
  let accum = "";
  for (const rawLine of propText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      if (!accum) continue;
      continue;
    }
    if (trimmed.endsWith("\\")) {
      accum += trimmed.slice(0, -1) + " ";
    } else {
      joinedLines.push((accum + trimmed).trim());
      accum = "";
    }
  }
  if (accum.trim()) joinedLines.push(accum.trim());

  const rawProfileDefs: Array<{ id: string; tokens: string[] }> = [];
  const rawProfileMap = new Map<string, string[]>();
  const sliderKeys = new Set<string>();
  const optionSection = new Map<string, string>();
  const discoveredOrder: string[] = [];

  const registerOrdered = (key: string, section: string) => {
    if (!key || key === "*" || key === "<empty>" || key === "<profile>" || key.startsWith("[")) return;
    if (!optionSection.has(key)) {
      optionSection.set(key, section);
      discoveredOrder.push(key);
    }
  };

  for (const line of joinedLines) {
    const eq = findUnescapedSeparator(line);
    if (eq <= 0) continue;
    const lhs = line.slice(0, eq).trim();
    // Strip trailing inline comments after #
    const rawRhs = line.slice(eq + 1);
    const hashIdx = rawRhs.indexOf("#");
    const rhs = (hashIdx >= 0 ? rawRhs.slice(0, hashIdx) : rawRhs).trim();

    if (lhs.startsWith("profile.")) {
      const id = lhs.slice("profile.".length).trim();
      if (!id || id === "comment" || id.endsWith(".comment")) continue;
      const tokens = rhs.split(/\s+/).filter(Boolean);
      if (!rawProfileMap.has(id)) {
        rawProfileDefs.push({ id, tokens });
      }
      rawProfileMap.set(id, tokens);
    } else if (lhs === "sliders") {
      for (const token of rhs.split(/\s+/)) {
        if (token) sliderKeys.add(token);
      }
    } else if (lhs === "screen" || lhs.startsWith("screen.")) {
      const sectionName =
        lhs === "screen"
          ? "Main"
          : langMap[`screen.${lhs.slice("screen.".length)}`] ||
            humanizeOptionKey(lhs.slice("screen.".length));
      for (const token of rhs.split(/\s+/)) {
        if (!token || token.startsWith("[") || token.startsWith("<")) continue;
        registerOrdered(token, sectionName);
      }
    }
  }

  // Recursively resolve profile inheritance chains (e.g. profile.HIGH = profile.MEDIUM ...),
  // supporting both OptiFine/Iris `KEY=VALUE` and `KEY:VALUE` syntax plus `!BOOL_OPT`.
  const resolvedProfileCache = new Map<string, Record<string, string>>();
  const resolveProfileOverrides = (id: string, visiting: Set<string>): Record<string, string> => {
    const cached = resolvedProfileCache.get(id);
    if (cached) return cached;
    if (visiting.has(id)) return {};
    const tokens = rawProfileMap.get(id);
    if (!tokens) return {};

    visiting.add(id);
    const overrides: Record<string, string> = {};
    for (const token of tokens) {
      if (!token) continue;
      if (token.startsWith("profile.")) {
        const parentId = token.slice("profile.".length).trim();
        if (parentId) {
          Object.assign(overrides, resolveProfileOverrides(parentId, visiting));
        }
        continue;
      }
      if (token.startsWith("!")) {
        const key = token.slice(1).trim();
        if (key && /^[A-Za-z0-9_.-]+$/.test(key)) {
          overrides[key] = "false";
        }
        continue;
      }
      const sepIdx = token.search(/[=:]/);
      if (sepIdx > 0) {
        const k = token.slice(0, sepIdx).trim();
        const v = token.slice(sepIdx + 1).trim();
        if (k && /^[A-Za-z0-9_.-]+$/.test(k) && v !== "") {
          overrides[k] = v;
        }
        continue;
      }
      if (/^[A-Za-z0-9_]+$/.test(token)) {
        overrides[token] = "true";
      }
    }
    visiting.delete(id);
    resolvedProfileCache.set(id, overrides);
    return overrides;
  };

  const profiles: ShaderProfileDef[] = rawProfileDefs.map(({ id }) => ({
    id,
    label: langMap[`profile.${id}`] || humanizeOptionKey(id),
    overrides: { ...resolveProfileOverrides(id, new Set<string>()) },
  }));

  // Parse #define / const option definitions from GLSL headers
  const defineMap = new Map<
    string,
    { type: "boolean" | "enum" | "slider"; defaultValue: string; values?: string[]; comment?: string }
  >();

  for (const snippet of sources.shaderCodeSnippets ?? []) {
    for (const line of snippet.split(/\r?\n/)) {
      // Match `#define OPTION_NAME value // [v1 v2 v3]` or `//#define BOOL_OPT`
      const boolOffMatch = line.match(/^\s*\/\/\s*#define\s+([A-Z0-9_]{2,})\b(?:\s*\/\/\s*(.*))?$/);
      if (boolOffMatch) {
        const key = boolOffMatch[1];
        if (!defineMap.has(key)) {
          defineMap.set(key, {
            type: "boolean",
            defaultValue: "false",
            comment: boolOffMatch[2]?.trim() || undefined,
          });
        }
        continue;
      }

      const defMatch = line.match(/^\s*#define\s+([A-Z0-9_]{2,})(?:\s+([^\s/]+))?(?:\s*\/\/\s*(.*))?$/);
      if (defMatch) {
        const key = defMatch[1];
        const rawVal = defMatch[2];
        const trailing = defMatch[3] || "";
        const bracketMatch = trailing.match(/\[([^\]]+)\]/);
        const values = bracketMatch
          ? bracketMatch[1]
              .trim()
              .split(/\s+/)
              .filter(Boolean)
          : undefined;
        if (!rawVal) {
          defineMap.set(key, {
            type: "boolean",
            defaultValue: "true",
            comment: trailing.trim() || undefined,
          });
        } else if (values && values.length >= 2) {
          const isNumeric = values.every((v) => /^-?\d+(\.\d+)?$/.test(v));
          defineMap.set(key, {
            type: sliderKeys.has(key) || (isNumeric && values.length >= 4) ? "slider" : "enum",
            defaultValue: rawVal,
            values,
            comment: trailing.replace(/\[[^\]]+\]/, "").trim() || undefined,
          });
        } else if (rawVal === "true" || rawVal === "false") {
          defineMap.set(key, {
            type: "boolean",
            defaultValue: rawVal,
            comment: trailing.trim() || undefined,
          });
        }
        continue;
      }

      // Match `const int shadowMapResolution = 2048; // [512 1024 2048 4096]`
      const constMatch = line.match(
        /^\s*const\s+(?:int|float|bool)\s+([A-Za-z0-9_]{2,})\s*=\s*([^;]+);\s*(?:\/\/\s*(.*))?$/
      );
      if (constMatch) {
        const key = constMatch[1];
        const rawVal = constMatch[2].trim();
        const trailing = constMatch[3] || "";
        const bracketMatch = trailing.match(/\[([^\]]+)\]/);
        const values = bracketMatch
          ? bracketMatch[1]
              .trim()
              .split(/\s+/)
              .filter(Boolean)
          : undefined;
        if (values && values.length >= 2) {
          const isNumeric = values.every((v) => /^-?\d+(\.\d+)?$/.test(v));
          defineMap.set(key, {
            type: sliderKeys.has(key) || (isNumeric && values.length >= 4) ? "slider" : "enum",
            defaultValue: rawVal,
            values,
            comment: trailing.replace(/\[[^\]]+\]/, "").trim() || undefined,
          });
        }
      }
    }
  }

  // Merge ordered keys from shaders.properties + profile overrides + defineMap
  const allKeys = new Set<string>(discoveredOrder);
  for (const prof of profiles) {
    for (const key of Object.keys(prof.overrides)) {
      if (!allKeys.has(key)) {
        allKeys.add(key);
        optionSection.set(key, "Profiles");
      }
    }
  }
  for (const key of defineMap.keys()) {
    if (!allKeys.has(key) && allKeys.size < 160) {
      allKeys.add(key);
      optionSection.set(key, "General");
    }
  }

  const options: Omit<ShaderOptionDef, "value">[] = [];
  for (const key of allKeys) {
    const def = defineMap.get(key);
    const label = langMap[`option.${key}`] || humanizeOptionKey(key);
    const comment = langMap[`option.${key}.comment`] || def?.comment;
    const section = optionSection.get(key) || "General";

    if (def) {
      options.push({
        key,
        label,
        comment,
        type: def.type,
        defaultValue: def.defaultValue,
        values: def.values,
        section,
      });
    } else {
      // Infer from profile overrides or slider set
      const observedVals = new Set<string>();
      for (const p of profiles) {
        if (p.overrides[key] !== undefined) observedVals.add(p.overrides[key]);
      }
      const valsArr = Array.from(observedVals);
      const isBoolOnly =
        valsArr.length === 0 || valsArr.every((v) => v === "true" || v === "false");
      options.push({
        key,
        label,
        comment,
        type: isBoolOnly ? "boolean" : sliderKeys.has(key) ? "slider" : "enum",
        defaultValue: isBoolOnly ? "true" : valsArr[0] || "1",
        values: isBoolOnly ? undefined : valsArr,
        section,
      });
    }
  }

  return { profiles, options };
}

async function readShaderPackRawSources(packPath: string): Promise<{
  shadersProperties?: string;
  enUsLang?: string;
  shaderCodeSnippets: string[];
}> {
  const s = await stat(packPath);
  const snippets: string[] = [];

  if (s.isDirectory()) {
    const shadersDir = path.join(packPath, "shaders");
    let shadersProperties: string | undefined;
    let enUsLang: string | undefined;
    try {
      shadersProperties = await readFile(path.join(shadersDir, "shaders.properties"), "utf8");
    } catch {}
    try {
      enUsLang = await readFile(path.join(shadersDir, "lang", "en_us.lang"), "utf8");
    } catch {}

    const collectGlsl = async (dir: string, depth: number) => {
      if (depth > 2 || snippets.length >= 24) return;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (snippets.length >= 24) break;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "lang") continue;
          await collectGlsl(full, depth + 1);
        } else if (
          entry.isFile() &&
          /\.(glsl|fsh|vsh|csh|inc)$/i.test(entry.name) &&
          /(setting|option|common|config|shadow|gbuffers|composite|final)/i.test(entry.name)
        ) {
          try {
            const st = await stat(full);
            if (st.size <= 256 * 1024) {
              snippets.push(await readFile(full, "utf8"));
            }
          } catch {}
        }
      }
    };
    await collectGlsl(shadersDir, 0);
    return { shadersProperties, enUsLang, shaderCodeSnippets: snippets };
  }

  // Pure-Node ZIP Central Directory reader avoids unzipper FILE_ENDED failures on BSL and similar packs.
  let shadersProperties: string | undefined;
  let enUsLang: string | undefined;
  let snippetCount = 0;
  const extracted = await readZipEntries(
    packPath,
    (meta) => {
      const norm = meta.name.replace(/\\/g, "/");
      const lower = norm.toLowerCase();
      if (lower === "shaders/shaders.properties" || lower.endsWith("/shaders/shaders.properties")) {
        return true;
      }
      if (lower === "shaders/lang/en_us.lang" || lower.endsWith("/shaders/lang/en_us.lang")) {
        return true;
      }
      if (
        snippetCount < 28 &&
        /\.(glsl|fsh|vsh|csh|inc)$/i.test(norm) &&
        /(setting|option|common|config|shadow|gbuffers|composite|final)/i.test(path.basename(norm)) &&
        meta.uncompressedSize <= 384 * 1024
      ) {
        snippetCount++;
        return true;
      }
      return false;
    },
    { maxEntries: 36, maxUncompressedBytes: 512 * 1024 }
  );

  for (const file of extracted) {
    const lower = file.name.toLowerCase();
    const content = file.data.toString("utf8");
    if (lower === "shaders/shaders.properties" || lower.endsWith("/shaders/shaders.properties")) {
      shadersProperties = content;
    } else if (lower === "shaders/lang/en_us.lang" || lower.endsWith("/shaders/lang/en_us.lang")) {
      enUsLang = content;
    } else {
      snippets.push(content);
    }
  }
  return { shadersProperties, enUsLang, shaderCodeSnippets: snippets };
}

export function detectActiveShaderProfile(
  profiles: ShaderProfileDef[],
  options: Array<{ key: string; defaultValue: string; value: string }>,
  rawOverrides: Record<string, string>
): string | null {
  if (profiles.length === 0) return null;
  const defaults = new Map<string, string>();
  const current = new Map<string, string>();
  for (const opt of options) {
    defaults.set(opt.key, opt.defaultValue);
    current.set(opt.key, opt.value);
  }
  for (const [k, v] of Object.entries(rawOverrides)) {
    current.set(k, v);
  }

  for (const prof of profiles) {
    let matches = true;
    for (const [k, expected] of Object.entries(prof.overrides)) {
      const actual = current.get(k) ?? defaults.get(k);
      if (actual !== expected) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    // Ensure no extra override contradicts the profile's default state
    for (const [k, actual] of Object.entries(rawOverrides)) {
      if (prof.overrides[k] !== undefined) continue;
      const def = defaults.get(k);
      if (def !== undefined && actual !== def) {
        matches = false;
        break;
      }
    }
    if (matches) return prof.id;
  }
  return null;
}

export async function parseShaderPackOptions(
  instanceRoot: string,
  packName: string
): Promise<ParsedShaderPackDetails> {
  if (!instanceRoot) {
    throw new Error("Invalid shaderpack name");
  }
  const shaderpacksDir = path.resolve(instanceRoot, "shaderpacks");
  const packPath = resolveSafeShaderPackPath(shaderpacksDir, packName);
  const s = await stat(packPath);

  const cacheKey = packPath.toLowerCase();
  let cached = shaderParseCache.get(cacheKey);
  if (!cached || cached.mtimeMs !== s.mtimeMs || cached.size !== s.size) {
    const rawSources = await readShaderPackRawSources(packPath);
    const parsed = parseShaderMetadataSources(rawSources);
    cached = {
      mtimeMs: s.mtimeMs,
      size: s.size,
      profiles: parsed.profiles,
      options: parsed.options,
    };
    if (shaderParseCache.size >= MAX_SHADER_CACHE_ENTRIES) {
      const oldestKey = shaderParseCache.keys().next().value;
      if (oldestKey) shaderParseCache.delete(oldestKey);
    }
    shaderParseCache.set(cacheKey, cached);
  }

  let rawOverrides: Record<string, string> = {};
  const overridesPath = resolveSafeShaderPackPath(shaderpacksDir, packName, ".txt");
  try {
    rawOverrides = parseKeyValueLines(await readFile(overridesPath, "utf8"));
  } catch {}

  const options: ShaderOptionDef[] = cached.options.map((opt) => ({
    ...opt,
    value: rawOverrides[opt.key] ?? opt.defaultValue,
  }));

  const activeProfileId = detectActiveShaderProfile(cached.profiles, options, rawOverrides);

  return {
    packName,
    profiles: cached.profiles,
    options,
    rawOverrides,
    activeProfileId,
  };
}

export async function saveShaderSettingsAtomic(
  instanceRoot: string,
  payload: {
    stack: ShaderStackType;
    activePack: string;
    enabled: boolean;
    packName?: string;
    overrides?: Record<string, string>;
    replaceOverrides?: boolean;
  }
): Promise<{ success: boolean; propertiesPath: string; overridesPath?: string }> {
  const effectiveStack =
    payload.stack && payload.stack !== "none"
      ? payload.stack
      : detectShaderStackFromDisk(instanceRoot);
  const targetStack = effectiveStack === "none" ? "iris" : effectiveStack;
  const propPath = resolveStackPropertiesPath(instanceRoot, targetStack);

  let existingProps: Record<string, string> = {};
  try {
    existingProps = parseKeyValueLines(await readFile(propPath, "utf8"));
  } catch {}

  if (targetStack === "optifine") {
    existingProps.shaderPack = payload.enabled && payload.activePack ? payload.activePack : "(internal)";
  } else {
    existingProps.shaderPack = payload.activePack || "";
    existingProps.enableShaders = payload.enabled && Boolean(payload.activePack) ? "true" : "false";
  }

  await mkdir(path.dirname(propPath), { recursive: true });
  await writeFileAtomic(propPath, formatPropertiesFile(existingProps), "utf8");

  let overridesPath: string | undefined;
  if (payload.packName && payload.overrides) {
    const shaderpacksDir = path.resolve(instanceRoot, "shaderpacks");
    overridesPath = resolveSafeShaderPackPath(shaderpacksDir, payload.packName, ".txt");
    const sanitizedOverrides: Record<string, string> = {};
    for (const [k, v] of Object.entries(payload.overrides)) {
      if (!SHADER_OPTION_KEY_RE.test(k)) {
        throw new Error(`Invalid shader option key: ${k}`);
      }
      sanitizedOverrides[k] = String(v ?? "");
    }
    await mkdir(shaderpacksDir, { recursive: true });
    let finalOverrides: Record<string, string>;
    if (payload.replaceOverrides) {
      finalOverrides = { ...sanitizedOverrides };
    } else {
      let existingOverrides: Record<string, string> = {};
      try {
        existingOverrides = parseKeyValueLines(await readFile(overridesPath, "utf8"));
      } catch {}
      finalOverrides = { ...existingOverrides, ...sanitizedOverrides };
    }
    await writeFileAtomic(overridesPath, formatPropertiesFile(finalOverrides), "utf8");
  }

  return { success: true, propertiesPath: propPath, overridesPath };
}
