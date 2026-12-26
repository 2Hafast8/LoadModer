import path from "node:path";
import { readdir, readFile, stat, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import writeFileAtomic from "write-file-atomic";

export type ModConfigFormat = "json" | "json5" | "toml" | "properties" | "text";

export interface ModConfigFileEntry {
  relPath: string;
  fileName: string;
  ext: string;
  format: ModConfigFormat;
  sizeBytes: number;
  mtimeMs: number;
  hasBackup: boolean;
}

export interface ConfigValidationResult {
  valid: boolean;
  error?: string;
  line?: number;
}

const ALLOWED_CONFIG_EXTS = new Set([
  ".json",
  ".json5",
  ".toml",
  ".properties",
  ".cfg",
  ".txt",
  ".yaml",
  ".yml",
]);

const MAX_CONFIG_FILE_BYTES = 512 * 1024;

export function detectConfigFormat(fileName: string): ModConfigFormat {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".json") return "json";
  if (ext === ".json5") return "json5";
  if (ext === ".toml") return "toml";
  if (ext === ".properties") return "properties";
  return "text";
}

export function resolveSafeConfigPath(instanceRoot: string, relPath: string): string {
  if (!instanceRoot || !relPath || relPath.includes("\0")) {
    throw new Error("Invalid config path");
  }
  const configDir = path.resolve(instanceRoot, "config");
  const normalizedRel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalizedRel.includes("..")) {
    throw new Error("Path traversal blocked");
  }
  const resolved = path.resolve(configDir, normalizedRel);
  const relCheck = path.relative(configDir, resolved);
  if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
    throw new Error("Path escapes instance config directory");
  }
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_CONFIG_EXTS.has(ext)) {
    throw new Error(`Unsupported config extension: ${ext || "(none)"}`);
  }
  return resolved;
}

async function walkConfigDir(
  baseConfigDir: string,
  currentDir: string,
  depth: number,
  out: ModConfigFileEntry[]
): Promise<void> {
  if (depth > 2) return;
  let entries;
  try {
    entries = await readdir(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= 400) break;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".")) continue;
      await walkConfigDir(baseConfigDir, fullPath, depth + 1, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_CONFIG_EXTS.has(ext)) continue;
      try {
        const s = await stat(fullPath);
        if (s.size > MAX_CONFIG_FILE_BYTES) continue;
        const relPath = path.relative(baseConfigDir, fullPath).replace(/\\/g, "/");
        out.push({
          relPath,
          fileName: entry.name,
          ext,
          format: detectConfigFormat(entry.name),
          sizeBytes: s.size,
          mtimeMs: s.mtimeMs,
          hasBackup: existsSync(`${fullPath}.lm-bak`),
        });
      } catch {}
    }
  }
}

export async function listModConfigFiles(
  instanceRoot: string,
  modId?: string
): Promise<ModConfigFileEntry[]> {
  if (!instanceRoot) return [];
  const configDir = path.resolve(instanceRoot, "config");
  if (!existsSync(configDir)) return [];

  const all: ModConfigFileEntry[] = [];
  await walkConfigDir(configDir, configDir, 0, all);

  if (!modId || !modId.trim()) {
    return all.sort((a, b) => a.relPath.localeCompare(b.relPath));
  }

  const rawId = modId.trim().toLowerCase();
  const compactId = rawId.replace(/[-_]/g, "");
  const tokens = rawId.split(/[-_]+/).filter((t) => t.length >= 3);

  const matched = all.filter((item) => {
    const lowerRel = item.relPath.toLowerCase();
    const lowerBase = path.basename(lowerRel, item.ext);
    const compactRel = lowerRel.replace(/[-_]/g, "");
    if (lowerBase === rawId || lowerRel.startsWith(`${rawId}/`)) return true;
    if (lowerBase.includes(rawId) || compactRel.includes(compactId)) return true;
    return tokens.some((tok) => lowerBase === tok || lowerRel.startsWith(`${tok}/`));
  });

  return matched.sort((a, b) => {
    const aExact = path.basename(a.relPath.toLowerCase(), a.ext) === rawId ? 0 : 1;
    const bExact = path.basename(b.relPath.toLowerCase(), b.ext) === rawId ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return a.relPath.localeCompare(b.relPath);
  });
}

function stripJson5ToJson(input: string): string {
  let out = "";
  let i = 0;
  const len = input.length;
  let inStr: '"' | "'" | null = null;

  while (i < len) {
    const ch = input[i];
    const next = input[i + 1];

    if (inStr) {
      if (ch === "\\" && i + 1 < len) {
        if (inStr === "'" && next === "'") {
          out += "'";
        } else {
          out += ch + next;
        }
        i += 2;
        continue;
      }
      if (ch === inStr) {
        out += '"';
        inStr = null;
        i++;
        continue;
      }
      if (inStr === "'" && ch === '"') {
        out += '\\"';
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += '"';
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && input[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(input[i] === "*" && input[i + 1] === "/")) {
        if (input[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }

  // Apply bare-key quoting and trailing-comma removal only outside double-quoted string literals.
  return out.replace(/"(?:[^"\\]|\\.)*"|[^"]+/g, (tok) => {
    if (tok.startsWith('"')) return tok;
    const quotedKeys = tok.replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$-]*)(\s*:)/g, '$1"$2"$3');
    return quotedKeys.replace(/,(\s*[}\]])/g, "$1");
  });
}

function validateTomlSyntax(content: string): ConfigValidationResult {
  const lines = content.split(/\r?\n/);
  let bracketDepth = 0;
  let inMultilineBasic = false;
  let inMultilineLiteral = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (inMultilineBasic) {
      if (trimmed.includes('"""')) inMultilineBasic = false;
      continue;
    }
    if (inMultilineLiteral) {
      if (trimmed.includes("'''")) inMultilineLiteral = false;
      continue;
    }

    if (!trimmed || trimmed.startsWith("#")) continue;

    if (bracketDepth === 0 && trimmed.startsWith("[")) {
      const noComment = trimmed.replace(/#.*$/, "").trim();
      const isArrayTable = noComment.startsWith("[[") && noComment.endsWith("]]");
      const isTable = noComment.startsWith("[") && noComment.endsWith("]");
      if (!isArrayTable && !isTable) {
        return { valid: false, error: `Unclosed TOML table header at line ${lineNum}`, line: lineNum };
      }
      const inner = isArrayTable ? noComment.slice(2, -2).trim() : noComment.slice(1, -1).trim();
      if (!inner) {
        return { valid: false, error: `Empty TOML table header at line ${lineNum}`, line: lineNum };
      }
      continue;
    }

    if (bracketDepth === 0) {
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) {
        return { valid: false, error: `Expected 'key = value' at line ${lineNum}`, line: lineNum };
      }
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!key) {
        return { valid: false, error: `Missing key before '=' at line ${lineNum}`, line: lineNum };
      }
      if (!val) {
        return { valid: false, error: `Missing value after '=' at line ${lineNum}`, line: lineNum };
      }
      if (val.startsWith('"""') && (val.match(/"""/g)?.length ?? 0) === 1) {
        inMultilineBasic = true;
        continue;
      }
      if (val.startsWith("'''") && (val.match(/'''/g)?.length ?? 0) === 1) {
        inMultilineLiteral = true;
        continue;
      }
    }

    // Track balanced quotes & brackets on this line (ignoring strings & comments)
    let quote: '"' | "'" | null = null;
    for (let c = 0; c < rawLine.length; c++) {
      const ch = rawLine[c];
      if (quote) {
        if (quote === '"' && ch === "\\") {
          c++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === "#") break;
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "[" || ch === "{") {
        bracketDepth++;
      } else if (ch === "]" || ch === "}") {
        bracketDepth--;
        if (bracketDepth < 0) {
          return { valid: false, error: `Unexpected '${ch}' at line ${lineNum}`, line: lineNum };
        }
      }
    }
    if (quote !== null) {
      return { valid: false, error: `Unclosed string quote (${quote}) at line ${lineNum}`, line: lineNum };
    }
  }

  if (inMultilineBasic || inMultilineLiteral) {
    return { valid: false, error: "Unclosed multiline TOML string" };
  }
  if (bracketDepth !== 0) {
    return { valid: false, error: "Unclosed array or inline table bracket in TOML" };
  }
  return { valid: true };
}

export function validateConfigContent(
  format: ModConfigFormat,
  content: string
): ConfigValidationResult {
  if (format === "json") {
    try {
      JSON.parse(content);
      return { valid: true };
    } catch (err: any) {
      return { valid: false, error: err?.message || "Invalid JSON syntax" };
    }
  }
  if (format === "json5") {
    try {
      JSON.parse(stripJson5ToJson(content));
      return { valid: true };
    } catch (err: any) {
      return { valid: false, error: err?.message || "Invalid JSON5 syntax" };
    }
  }
  if (format === "toml") {
    return validateTomlSyntax(content);
  }
  if (format === "properties") {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
      if (!trimmed.includes("=") && !trimmed.includes(":")) {
        return {
          valid: false,
          error: `Expected 'key=value' or 'key:value' at line ${i + 1}`,
          line: i + 1,
        };
      }
    }
    return { valid: true };
  }
  return { valid: true };
}

export async function readModConfigFile(
  instanceRoot: string,
  relPath: string
): Promise<{
  relPath: string;
  format: ModConfigFormat;
  content: string;
  hasBackup: boolean;
}> {
  const fullPath = resolveSafeConfigPath(instanceRoot, relPath);
  const s = await stat(fullPath);
  if (s.size > MAX_CONFIG_FILE_BYTES) {
    throw new Error("Config file exceeds 512 KB safety limit");
  }
  const content = await readFile(fullPath, "utf8");
  return {
    relPath: relPath.replace(/\\/g, "/"),
    format: detectConfigFormat(fullPath),
    content,
    hasBackup: existsSync(`${fullPath}.lm-bak`),
  };
}

export async function saveModConfigFileAtomic(
  instanceRoot: string,
  relPath: string,
  content: string
): Promise<{ success: boolean; validation: ConfigValidationResult; hasBackup?: boolean }> {
  const fullPath = resolveSafeConfigPath(instanceRoot, relPath);
  const format = detectConfigFormat(fullPath);
  const validation = validateConfigContent(format, content);
  if (!validation.valid) {
    return { success: false, validation };
  }
  const backupPath = `${fullPath}.lm-bak`;
  if (existsSync(fullPath) && !existsSync(backupPath)) {
    await copyFile(fullPath, backupPath).catch(() => {});
  }
  await writeFileAtomic(fullPath, content, "utf8");
  return {
    success: true,
    validation,
    hasBackup: existsSync(backupPath),
  };
}

export async function restoreModConfigBackup(
  instanceRoot: string,
  relPath: string
): Promise<{ success: boolean; content?: string; error?: string }> {
  const fullPath = resolveSafeConfigPath(instanceRoot, relPath);
  const backupPath = `${fullPath}.lm-bak`;
  if (!existsSync(backupPath)) {
    return { success: false, error: "Backup file not found" };
  }
  const content = await readFile(backupPath, "utf8");
  await writeFileAtomic(fullPath, content, "utf8");
  return { success: true, content };
}
