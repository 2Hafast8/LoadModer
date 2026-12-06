import unzipper from "unzipper";

export interface JarMetadata {
  modId?: string;
  name?: string;
  version?: string;
}

function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function extractTomlString(section: string, key: string): string | undefined {
  const regex = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, "m");
  const match = section.match(regex);
  return match?.[1]?.trim();
}

function getFirstModsTomlSection(tomlContent: string): string {
  const idx = tomlContent.search(/\[\[\s*mods\s*\]\]/i);
  if (idx === -1) return tomlContent;
  const after = tomlContent.slice(idx + 8);
  const nextSectionIdx = after.search(/^\s*\[\[/m);
  return nextSectionIdx === -1 ? after : after.slice(0, nextSectionIdx);
}

/**
 * Membaca metadata internal mod (.jar) dari manifest Fabric, Quilt, Forge, atau NeoForge.
 * Mengembalikan null bila berkas bukan arsip ZIP/JAR yang valid.
 */
export async function extractJarMetadata(jarPath: string): Promise<JarMetadata | null> {
  try {
    const zip = await unzipper.Open.file(jarPath);
    const findEntry = (target: string) =>
      zip.files.find((f: any) => f.path.toLowerCase() === target.toLowerCase());

    const fabricEntry = findEntry("fabric.mod.json");
    if (fabricEntry) {
      try {
        const raw = (await fabricEntry.buffer()).toString("utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            modId: typeof parsed.id === "string" ? parsed.id.trim() : undefined,
            name: typeof parsed.name === "string" ? parsed.name.trim() : undefined,
            version: typeof parsed.version === "string" ? parsed.version.trim() : undefined,
          };
        }
      } catch {}
    }

    const quiltEntry = findEntry("quilt.mod.json");
    if (quiltEntry) {
      try {
        const raw = (await quiltEntry.buffer()).toString("utf8");
        const parsed = JSON.parse(raw);
        const ql = parsed?.quilt_loader;
        if (ql && typeof ql === "object") {
          return {
            modId: typeof ql.id === "string" ? ql.id.trim() : undefined,
            name:
              typeof ql.metadata?.name === "string"
                ? ql.metadata.name.trim()
                : undefined,
            version: typeof ql.version === "string" ? ql.version.trim() : undefined,
          };
        }
      } catch {}
    }

    const tomlEntry =
      findEntry("META-INF/neoforge.mods.toml") ?? findEntry("META-INF/mods.toml");
    if (tomlEntry) {
      try {
        const raw = (await tomlEntry.buffer()).toString("utf8");
        const modSection = getFirstModsTomlSection(raw);
        const modId = extractTomlString(modSection, "modId");
        const name = extractTomlString(modSection, "displayName");
        let version = extractTomlString(modSection, "version");

        if (version && version.includes("${")) {
          const manifestEntry = findEntry("META-INF/MANIFEST.MF");
          if (manifestEntry) {
            const mf = (await manifestEntry.buffer()).toString("utf8");
            const implMatch = mf.match(/^Implementation-Version:\s*(.+)$/im);
            version = implMatch?.[1]?.trim();
          } else {
            version = undefined;
          }
        }

        if (modId || name || version) {
          return { modId, name, version };
        }
      } catch {}
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Menghasilkan kandidat slug/identifier yang dinormalisasi dari nama file dan metadata JAR.
 */
export function buildJarSlugCandidates(
  rawBaseName: string,
  metadata?: JarMetadata | null,
): string[] {
  const candidates = new Set<string>();
  const lowerRaw = rawBaseName.toLowerCase().trim();
  if (lowerRaw) {
    candidates.add(lowerRaw);
  }

  const normalizedRaw = normalizeSlug(lowerRaw);
  if (normalizedRaw) {
    candidates.add(normalizedRaw);
  }

  // Strip leading Minecraft version prefix such as "1.20.1-modname-1.0.0"
  const withoutLeadingMc = lowerRaw.replace(/^\d+\.\d+(?:\.\d+)?[-_+]/, "").trim();
  const variants = withoutLeadingMc && withoutLeadingMc !== lowerRaw
    ? [lowerRaw, withoutLeadingMc]
    : [lowerRaw];

  for (const base of variants) {
    const withoutVersion = base.replace(/[-_+](?:v|mc)?\d.*$/, "").trim();
    if (withoutVersion) {
      candidates.add(withoutVersion);
      const norm = normalizeSlug(withoutVersion);
      if (norm) candidates.add(norm);

      const withoutLoader = withoutVersion
        .replace(/[-_](fabric|forge|neoforge|quilt).*$/i, "")
        .trim();
      if (withoutLoader) {
        candidates.add(withoutLoader);
        const normLoader = normalizeSlug(withoutLoader);
        if (normLoader) candidates.add(normLoader);
      }
    }

    const firstToken = base.split(/[-_v0-9]/)[0].trim();
    if (firstToken.length >= 2) {
      candidates.add(firstToken);
    }
  }

  if (metadata?.modId) {
    const cleanId = metadata.modId.toLowerCase().trim();
    if (cleanId) {
      candidates.add(cleanId);
      const normId = normalizeSlug(cleanId);
      if (normId) candidates.add(normId);
      const withoutLibSuffix = normId.replace(/-v?\d+$/, "");
      if (withoutLibSuffix.length >= 2) {
        candidates.add(withoutLibSuffix);
      }
    }
  }

  if (metadata?.name) {
    const normName = normalizeSlug(metadata.name);
    if (normName.length >= 3) {
      candidates.add(normName);
    }
    const compactName = metadata.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (compactName.length >= 3) {
      candidates.add(compactName);
    }
  }

  return Array.from(candidates);
}
