import { readFile } from "node:fs/promises";
import zlib from "node:zlib";

export interface ZipEntryMeta {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
}

export interface ZipExtractedEntry extends ZipEntryMeta {
  data: Buffer;
}

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

/**
 * Pure-Node ZIP Central Directory reader (Store=0 & Deflate=8).
 * Reliably handles trailing ZIP comments and non-standard padding that break `unzipper`
 * (e.g. BSL Shaders `.zip` and Fabric/NeoForge `.jar` archives).
 */
export function readZipBufferEntries(
  buf: Buffer,
  filter: (meta: ZipEntryMeta) => boolean,
  options?: { maxEntries?: number; maxUncompressedBytes?: number }
): ZipExtractedEntry[] {
  if (!buf || buf.length < 22) return [];

  const minEocdPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= minEocdPos; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen <= buf.length) {
        eocdPos = i;
        break;
      }
    }
  }
  if (eocdPos < 0) return [];

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (cdOffset + cdSize > buf.length) return [];

  const maxEntries = options?.maxEntries ?? 64;
  const maxUncompressed = options?.maxUncompressedBytes ?? 512 * 1024;
  const results: ZipExtractedEntry[] = [];

  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let idx = 0; idx < totalEntries && pos + 46 <= cdEnd; idx++) {
    if (results.length >= maxEntries) break;
    if (buf.readUInt32LE(pos) !== SIG_CEN) break;

    const compressionMethod = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);

    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    pos = nameEnd + extraLen + commentLen;
    if (nameEnd > cdEnd) break;

    const rawName = buf.subarray(nameStart, nameEnd).toString("utf8").replace(/\\/g, "/");
    if (rawName.endsWith("/")) continue;

    const meta: ZipEntryMeta = {
      name: rawName,
      compressedSize,
      uncompressedSize,
      compressionMethod,
    };

    if (!filter(meta)) continue;
    if (uncompressedSize > maxUncompressed) continue;
    if (localHeaderOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(localHeaderOffset) !== SIG_LOC) continue;

    const locNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const locExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + locNameLen + locExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) continue;

    const slice = buf.subarray(dataStart, dataEnd);
    try {
      let data: Buffer;
      if (compressionMethod === 0) {
        data = Buffer.from(slice);
      } else if (compressionMethod === 8) {
        data = zlib.inflateRawSync(slice, { maxOutputLength: maxUncompressed });
      } else {
        continue;
      }
      if (data.length <= maxUncompressed) {
        results.push({ ...meta, data });
      }
    } catch {
      // Skip malformed entry safely without aborting the rest of the archive
    }
  }

  return results;
}

export async function readZipEntries(
  filePath: string,
  filter: (meta: ZipEntryMeta) => boolean,
  options?: { maxEntries?: number; maxUncompressedBytes?: number }
): Promise<ZipExtractedEntry[]> {
  const buf = await readFile(filePath);
  return readZipBufferEntries(buf, filter, options);
}
