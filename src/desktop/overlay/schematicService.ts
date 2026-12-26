import path from "node:path";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import zlib from "node:zlib";
import { promisify } from "node:util";
import writeFileAtomic from "write-file-atomic";
import { GLOBAL_CONFIG_DIR } from "../../constants.js";

const gunzipAsync = promisify(zlib.gunzip);

export type SchematicFormat = "litematic" | "schem" | "schematic";

export interface SchematicFileEntry {
  fileName: string;
  relPath: string;
  format: SchematicFormat;
  sizeBytes: number;
  mtimeMs: number;
}

export interface SchematicMaterialItem {
  blockId: string;
  displayName: string;
  color: [number, number, number];
  count: number;
  shulkers: number;
  stacks: number;
  remainder: number;
}

export interface ParsedSchematicData {
  fileName: string;
  relPath: string;
  name: string;
  author: string;
  format: SchematicFormat;
  width: number;
  height: number;
  length: number;
  regionCount: number;
  totalBlocks: number;
  nonAirBlocks: number;
  materials: SchematicMaterialItem[];
  /** Compact voxel volume for 2D Layer Slice & 3D WebGL Preview (0 = air, 1..N = palette index + 1) */
  previewWidth: number;
  previewHeight: number;
  previewLength: number;
  previewScale: number;
  palette: Array<{ blockId: string; displayName: string; color: [number, number, number] }>;
  voxels: number[];
}

export type SchematicChecklistState = Record<string, Record<string, boolean>>;

export const LITEMATICA_CHECKLISTS_PATH = path.join(GLOBAL_CONFIG_DIR, "litematica-checklists.json");

const MAX_SCHEMATIC_FILE_BYTES = 24 * 1024 * 1024;
const MAX_GUNZIP_OUTPUT_BYTES = 64 * 1024 * 1024;
const MAX_NBT_DEPTH = 64;
const MAX_PREVIEW_VOLUME = 320_000;
const parsedSchematicCache = new Map<string, { mtimeMs: number; size: number; data: ParsedSchematicData }>();
const MAX_SCHEMATIC_CACHE = 8;
const checklistWriteQueues = new Map<string, Promise<unknown>>();

export function clearSchematicCache(): void {
  parsedSchematicCache.clear();
}

type NbtCompound = Record<string, unknown>;

class NbtReader {
  private offset = 0;

  constructor(private readonly buf: Buffer) {}

  private ensure(bytes: number): void {
    if (bytes < 0 || this.offset + bytes > this.buf.length) {
      throw new Error("Unexpected end of NBT buffer");
    }
  }

  readByte(): number {
    this.ensure(1);
    const v = this.buf.readInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readUByte(): number {
    this.ensure(1);
    const v = this.buf.readUInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readShort(): number {
    this.ensure(2);
    const v = this.buf.readInt16BE(this.offset);
    this.offset += 2;
    return v;
  }

  readUShort(): number {
    this.ensure(2);
    const v = this.buf.readUInt16BE(this.offset);
    this.offset += 2;
    return v;
  }

  readInt(): number {
    this.ensure(4);
    const v = this.buf.readInt32BE(this.offset);
    this.offset += 4;
    return v;
  }

  readLong(): bigint {
    this.ensure(8);
    const v = this.buf.readBigInt64BE(this.offset);
    this.offset += 8;
    return v;
  }

  readFloat(): number {
    this.ensure(4);
    const v = this.buf.readFloatBE(this.offset);
    this.offset += 4;
    return v;
  }

  readDouble(): number {
    this.ensure(8);
    const v = this.buf.readDoubleBE(this.offset);
    this.offset += 8;
    return v;
  }

  readString(): string {
    const len = this.readUShort();
    this.ensure(len);
    const s = this.buf.toString("utf8", this.offset, this.offset + len);
    this.offset += len;
    return s;
  }

  readPayload(tagType: number, depth = 0): unknown {
    if (depth > MAX_NBT_DEPTH) {
      throw new Error(`NBT nesting depth limit (${MAX_NBT_DEPTH}) exceeded`);
    }
    switch (tagType) {
      case 0:
        return null;
      case 1:
        return this.readByte();
      case 2:
        return this.readShort();
      case 3:
        return this.readInt();
      case 4:
        return this.readLong();
      case 5:
        return this.readFloat();
      case 6:
        return this.readDouble();
      case 7: {
        const len = this.readInt();
        if (len < 0) throw new Error("Invalid negative NBT byte array length");
        this.ensure(len);
        const slice = new Uint8Array(this.buf.buffer, this.buf.byteOffset + this.offset, len);
        this.offset += len;
        return Uint8Array.from(slice);
      }
      case 8:
        return this.readString();
      case 9: {
        const itemType = this.readUByte();
        const len = this.readInt();
        if (len < 0) throw new Error("Invalid negative NBT list length");
        if (itemType !== 0 && len > this.buf.length - this.offset) {
          throw new Error("NBT list length exceeds remaining buffer");
        }
        const list: unknown[] = [];
        for (let i = 0; i < len; i++) {
          list.push(this.readPayload(itemType, depth + 1));
        }
        return list;
      }
      case 10: {
        const compound: NbtCompound = {};
        while (this.offset < this.buf.length) {
          const childType = this.readUByte();
          if (childType === 0) break;
          const name = this.readString();
          compound[name] = this.readPayload(childType, depth + 1);
        }
        return compound;
      }
      case 11: {
        const len = this.readInt();
        if (len < 0) throw new Error("Invalid negative NBT int array length");
        this.ensure(len * 4);
        const arr = new Int32Array(len);
        for (let i = 0; i < len; i++) arr[i] = this.readInt();
        return arr;
      }
      case 12: {
        const len = this.readInt();
        if (len < 0) throw new Error("Invalid negative NBT long array length");
        this.ensure(len * 8);
        const arr = new BigInt64Array(len);
        for (let i = 0; i < len; i++) arr[i] = this.readLong();
        return arr;
      }
      default:
        throw new Error(`Unknown NBT tag type: ${tagType}`);
    }
  }

  readRoot(): { name: string; value: NbtCompound } {
    const rootType = this.readUByte();
    if (rootType !== 10) {
      throw new Error(`Expected NBT root compound (tag 10), got ${rootType}`);
    }
    const name = this.readString();
    const value = this.readPayload(10, 0) as NbtCompound;
    return { name, value };
  }
}

export async function parseNbtBuffer(raw: Buffer): Promise<NbtCompound> {
  let buf = raw;
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    buf = await gunzipAsync(raw, { maxOutputLength: MAX_GUNZIP_OUTPUT_BYTES });
  }
  const reader = new NbtReader(buf);
  return reader.readRoot().value;
}

const LEGACY_BLOCK_NAMES: Record<number, string> = {
  0: "minecraft:air",
  1: "minecraft:stone",
  2: "minecraft:grass_block",
  3: "minecraft:dirt",
  4: "minecraft:cobblestone",
  5: "minecraft:oak_planks",
  7: "minecraft:bedrock",
  8: "minecraft:water",
  9: "minecraft:water",
  10: "minecraft:lava",
  11: "minecraft:lava",
  12: "minecraft:sand",
  13: "minecraft:gravel",
  14: "minecraft:gold_ore",
  15: "minecraft:iron_ore",
  16: "minecraft:coal_ore",
  17: "minecraft:oak_log",
  18: "minecraft:oak_leaves",
  20: "minecraft:glass",
  24: "minecraft:sandstone",
  35: "minecraft:white_wool",
  41: "minecraft:gold_block",
  42: "minecraft:iron_block",
  43: "minecraft:smooth_stone_slab",
  44: "minecraft:stone_slab",
  45: "minecraft:bricks",
  47: "minecraft:bookshelf",
  48: "minecraft:mossy_cobblestone",
  49: "minecraft:obsidian",
  50: "minecraft:torch",
  53: "minecraft:oak_stairs",
  54: "minecraft:chest",
  57: "minecraft:diamond_block",
  58: "minecraft:crafting_table",
  61: "minecraft:furnace",
  67: "minecraft:cobblestone_stairs",
  79: "minecraft:ice",
  80: "minecraft:snow_block",
  82: "minecraft:clay",
  85: "minecraft:oak_fence",
  87: "minecraft:netherrack",
  89: "minecraft:glowstone",
  95: "minecraft:white_stained_glass",
  98: "minecraft:stone_bricks",
  102: "minecraft:glass_pane",
  112: "minecraft:nether_bricks",
  121: "minecraft:end_stone",
  123: "minecraft:redstone_lamp",
  133: "minecraft:emerald_block",
  152: "minecraft:redstone_block",
  155: "minecraft:quartz_block",
  159: "minecraft:terracotta",
  168: "minecraft:prismarine",
  169: "minecraft:sea_lantern",
  172: "minecraft:terracotta",
  173: "minecraft:coal_block",
  251: "minecraft:white_concrete",
};

export function isAirBlock(blockId: string): boolean {
  const clean = blockId.split("[")[0].trim().toLowerCase();
  return (
    clean === "minecraft:air" ||
    clean === "minecraft:cave_air" ||
    clean === "minecraft:void_air" ||
    clean === "air"
  );
}

export function formatBlockDisplayName(blockId: string): string {
  const base = blockId.split("[")[0].replace(/^[^:]+:/, "");
  return base
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function resolveBlockColor(blockId: string): [number, number, number] {
  const id = blockId.toLowerCase();
  if (id.includes("grass")) return [98, 168, 72];
  if (id.includes("leaves") || id.includes("moss") || id.includes("azalea") || id.includes("bamboo"))
    return [68, 138, 62];
  if (id.includes("water")) return [56, 128, 214];
  if (id.includes("lava") || id.includes("magma") || id.includes("fire")) return [232, 102, 34];
  if (id.includes("glass") || id.includes("ice")) return [165, 218, 236];
  if (id.includes("spruce") || id.includes("dark_oak")) return [104, 72, 46];
  if (id.includes("birch")) return [208, 192, 146];
  if (id.includes("oak") || id.includes("planks") || id.includes("wood") || id.includes("log") || id.includes("chest") || id.includes("barrel") || id.includes("fence"))
    return [168, 130, 82];
  if (id.includes("deepslate") || id.includes("blackstone") || id.includes("basalt") || id.includes("obsidian"))
    return [66, 70, 78];
  if (id.includes("brick") && id.includes("nether")) return [96, 42, 48];
  if (id.includes("brick")) return [164, 86, 68];
  if (id.includes("sand") || id.includes("end_stone")) return [218, 204, 152];
  if (id.includes("dirt") || id.includes("mud") || id.includes("soil")) return [134, 96, 67];
  if (id.includes("quartz") || id.includes("snow") || id.includes("white_") || id.includes("calcite"))
    return [232, 232, 228];
  if (id.includes("gold") || id.includes("yellow_") || id.includes("glowstone") || id.includes("honey"))
    return [234, 196, 64];
  if (id.includes("emerald") || id.includes("lime_") || id.includes("green_")) return [48, 196, 118];
  if (id.includes("diamond") || id.includes("cyan_") || id.includes("prismarine") || id.includes("warped"))
    return [78, 196, 198];
  if (id.includes("copper")) return [192, 114, 82];
  if (id.includes("redstone") || id.includes("red_") || id.includes("crimson") || id.includes("tnt"))
    return [196, 56, 56];
  if (id.includes("lapis") || id.includes("blue_")) return [56, 98, 196];
  if (id.includes("purple_") || id.includes("amethyst") || id.includes("purpur")) return [156, 96, 196];
  if (id.includes("iron") || id.includes("light_gray") || id.includes("andesite")) return [186, 190, 194];
  if (id.includes("stone") || id.includes("cobble") || id.includes("gravel") || id.includes("tuff"))
    return [132, 136, 140];

  // Deterministic pastel fallback hash for modded blocks
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return [90 + ((h >>> 0) % 130), 90 + ((h >>> 8) % 130), 90 + ((h >>> 16) % 130)];
}

export function formatMaterialStacks(count: number): { shulkers: number; stacks: number; remainder: number } {
  const safe = Math.max(0, Math.floor(count));
  const shulkers = Math.floor(safe / 1728);
  const afterShulkers = safe % 1728;
  const stacks = Math.floor(afterShulkers / 64);
  const remainder = afterShulkers % 64;
  return { shulkers, stacks, remainder };
}

function buildMaterialsList(counts: Map<string, number>): SchematicMaterialItem[] {
  const out: SchematicMaterialItem[] = [];
  for (const [blockId, count] of counts.entries()) {
    if (count <= 0 || isAirBlock(blockId)) continue;
    const { shulkers, stacks, remainder } = formatMaterialStacks(count);
    out.push({
      blockId,
      displayName: formatBlockDisplayName(blockId),
      color: resolveBlockColor(blockId),
      count,
      shulkers,
      stacks,
      remainder,
    });
  }
  return out.sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName));
}

function computePreviewScale(w: number, h: number, l: number): number {
  let scale = 1;
  while (
    Math.ceil(w / scale) * Math.ceil(h / scale) * Math.ceil(l / scale) > MAX_PREVIEW_VOLUME &&
    scale < 8
  ) {
    scale++;
  }
  return scale;
}

function unpackLitematicIndex(
  states: BigInt64Array,
  bitsPerEntry: number,
  index: number
): number {
  const startBit = index * bitsPerEntry;
  const startLong = Math.floor(startBit / 64);
  const endLong = Math.floor((startBit + bitsPerEntry - 1) / 64);
  const bitOffset = BigInt(startBit % 64);
  const mask = (1n << BigInt(bitsPerEntry)) - 1n;

  if (startLong >= states.length) return 0;
  const low = BigInt.asUintN(64, states[startLong]);
  if (startLong === endLong) {
    return Number((low >> bitOffset) & mask);
  }
  const high = endLong < states.length ? BigInt.asUintN(64, states[endLong]) : 0n;
  const combined = (low >> bitOffset) | (high << (64n - bitOffset));
  return Number(combined & mask);
}

function decodeSpongeVarints(bytes: Uint8Array, expectedCount: number): Int32Array {
  const out = new Int32Array(expectedCount);
  let outIdx = 0;
  let i = 0;
  while (i < bytes.length && outIdx < expectedCount) {
    let value = 0;
    let shift = 0;
    while (i < bytes.length) {
      const b = bytes[i++];
      value |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    out[outIdx++] = value;
  }
  return out;
}

export async function parseSchematicBuffer(
  raw: Buffer,
  meta: { fileName: string; relPath: string; format: SchematicFormat }
): Promise<ParsedSchematicData> {
  const root = await parseNbtBuffer(raw);

  const counts = new Map<string, number>();
  const paletteIndexMap = new Map<string, number>();
  const palette: Array<{ blockId: string; displayName: string; color: [number, number, number] }> = [];
  const getPaletteSlot = (blockId: string): number => {
    const clean = blockId.split("[")[0];
    let idx = paletteIndexMap.get(clean);
    if (idx === undefined) {
      idx = palette.length + 1; // 0 is reserved for air
      paletteIndexMap.set(clean, idx);
      palette.push({
        blockId: clean,
        displayName: formatBlockDisplayName(clean),
        color: resolveBlockColor(clean),
      });
    }
    return idx;
  };

  let name = path.basename(meta.fileName, path.extname(meta.fileName));
  let author = "Unknown";
  let width = 1;
  let height = 1;
  let length = 1;
  let regionCount = 1;
  let nonAirBlocks = 0;

  if (meta.format === "litematic" || root.Regions) {
    const md = (root.Metadata as NbtCompound) || {};
    if (typeof md.Name === "string" && md.Name.trim()) name = md.Name.trim();
    if (typeof md.Author === "string" && md.Author.trim()) author = md.Author.trim();

    const regionsObj = (root.Regions as NbtCompound) || {};
    const regionEntries = Object.values(regionsObj).filter(
      (r): r is NbtCompound => Boolean(r && typeof r === "object")
    );
    regionCount = Math.max(1, regionEntries.length);

    // Compute overall enclosing bounding box across all regions
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    interface RegionSpec {
      ox: number;
      oy: number;
      oz: number;
      sx: number;
      sy: number;
      sz: number;
      paletteNames: string[];
      states: BigInt64Array;
    }
    const specs: RegionSpec[] = [];

    for (const reg of regionEntries) {
      const sizeObj = (reg.Size as NbtCompound) || {};
      const posObj = (reg.Position as NbtCompound) || {};
      const rx = Number(sizeObj.x ?? 0);
      const ry = Number(sizeObj.y ?? 0);
      const rz = Number(sizeObj.z ?? 0);
      const px = Number(posObj.x ?? 0);
      const py = Number(posObj.y ?? 0);
      const pz = Number(posObj.z ?? 0);

      const x0 = rx >= 0 ? px : px + rx + 1;
      const y0 = ry >= 0 ? py : py + ry + 1;
      const z0 = rz >= 0 ? pz : pz + rz + 1;
      const sx = Math.abs(rx);
      const sy = Math.abs(ry);
      const sz = Math.abs(rz);
      if (sx === 0 || sy === 0 || sz === 0) continue;

      minX = Math.min(minX, x0);
      minY = Math.min(minY, y0);
      minZ = Math.min(minZ, z0);
      maxX = Math.max(maxX, x0 + sx);
      maxY = Math.max(maxY, y0 + sy);
      maxZ = Math.max(maxZ, z0 + sz);

      const rawPalette = Array.isArray(reg.BlockStatePalette)
        ? (reg.BlockStatePalette as NbtCompound[])
        : [];
      const paletteNames = rawPalette.map((p) =>
        typeof p?.Name === "string" ? p.Name : "minecraft:air"
      );
      const states =
        reg.BlockStates instanceof BigInt64Array ? reg.BlockStates : new BigInt64Array(0);
      specs.push({ ox: x0, oy: y0, oz: z0, sx, sy, sz, paletteNames, states });
    }

    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      minZ = 0;
      maxX = 1;
      maxY = 1;
      maxZ = 1;
    }

    width = Math.max(1, maxX - minX);
    height = Math.max(1, maxY - minY);
    length = Math.max(1, maxZ - minZ);
    const previewScale = computePreviewScale(width, height, length);
    const pw = Math.max(1, Math.ceil(width / previewScale));
    const ph = Math.max(1, Math.ceil(height / previewScale));
    const pl = Math.max(1, Math.ceil(length / previewScale));
    const voxels = new Uint16Array(pw * ph * pl);

    for (const spec of specs) {
      const bits = Math.max(2, Math.ceil(Math.log2(Math.max(2, spec.paletteNames.length))));
      const volume = spec.sx * spec.sy * spec.sz;
      const layerSize = spec.sx * spec.sz;
      for (let i = 0; i < volume; i++) {
        const palIdx = unpackLitematicIndex(spec.states, bits, i);
        const blockName = spec.paletteNames[palIdx] || "minecraft:air";
        if (isAirBlock(blockName)) continue;

        const clean = blockName.split("[")[0];
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
        nonAirBlocks++;

        const ly = Math.floor(i / layerSize);
        const rem = i % layerSize;
        const lz = Math.floor(rem / spec.sx);
        const lx = rem % spec.sx;

        const gx = Math.floor((spec.ox + lx - minX) / previewScale);
        const gy = Math.floor((spec.oy + ly - minY) / previewScale);
        const gz = Math.floor((spec.oz + lz - minZ) / previewScale);
        const vIdx = (gy * pl + gz) * pw + gx;
        if (vIdx >= 0 && vIdx < voxels.length && voxels[vIdx] === 0) {
          voxels[vIdx] = getPaletteSlot(clean);
        }
      }
    }

    return {
      fileName: meta.fileName,
      relPath: meta.relPath,
      name,
      author,
      format: "litematic",
      width,
      height,
      length,
      regionCount,
      totalBlocks: width * height * length,
      nonAirBlocks,
      materials: buildMaterialsList(counts),
      previewWidth: pw,
      previewHeight: ph,
      previewLength: pl,
      previewScale,
      palette,
      voxels: Array.from(voxels),
    };
  }

  // Sponge .schem (v2 or v3)
  const schemRoot = (root.Schematic as NbtCompound) || root;
  const blocksCompound = schemRoot.Blocks as NbtCompound | undefined;
  const isSponge =
    Boolean(schemRoot.Palette && schemRoot.BlockData) ||
    Boolean(blocksCompound && blocksCompound.Palette && blocksCompound.Data);

  if (isSponge) {
    width = Math.max(1, Number(schemRoot.Width ?? 1));
    height = Math.max(1, Number(schemRoot.Height ?? 1));
    length = Math.max(1, Number(schemRoot.Length ?? 1));
    const md = (schemRoot.Metadata as NbtCompound) || {};
    if (typeof md.Name === "string" && md.Name.trim()) name = md.Name.trim();
    if (typeof md.Author === "string" && md.Author.trim()) author = md.Author.trim();

    const rawPaletteObj = (blocksCompound?.Palette ?? schemRoot.Palette) as NbtCompound;
    const rawDataBytes = (blocksCompound?.Data ?? schemRoot.BlockData) as Uint8Array;
    const idToBlock = new Map<number, string>();
    for (const [blockName, idxVal] of Object.entries(rawPaletteObj || {})) {
      idToBlock.set(Number(idxVal), blockName);
    }

    const volume = width * height * length;
    const decoded = decodeSpongeVarints(rawDataBytes || new Uint8Array(0), volume);
    const previewScale = computePreviewScale(width, height, length);
    const pw = Math.max(1, Math.ceil(width / previewScale));
    const ph = Math.max(1, Math.ceil(height / previewScale));
    const pl = Math.max(1, Math.ceil(length / previewScale));
    const voxels = new Uint16Array(pw * ph * pl);
    const layerSize = width * length;

    for (let i = 0; i < volume; i++) {
      const blockName = idToBlock.get(decoded[i]) || "minecraft:air";
      if (isAirBlock(blockName)) continue;
      const clean = blockName.split("[")[0];
      counts.set(clean, (counts.get(clean) ?? 0) + 1);
      nonAirBlocks++;

      const y = Math.floor(i / layerSize);
      const rem = i % layerSize;
      const z = Math.floor(rem / width);
      const x = rem % width;
      const gx = Math.floor(x / previewScale);
      const gy = Math.floor(y / previewScale);
      const gz = Math.floor(z / previewScale);
      const vIdx = (gy * pl + gz) * pw + gx;
      if (vIdx >= 0 && vIdx < voxels.length && voxels[vIdx] === 0) {
        voxels[vIdx] = getPaletteSlot(clean);
      }
    }

    return {
      fileName: meta.fileName,
      relPath: meta.relPath,
      name,
      author,
      format: "schem",
      width,
      height,
      length,
      regionCount: 1,
      totalBlocks: volume,
      nonAirBlocks,
      materials: buildMaterialsList(counts),
      previewWidth: pw,
      previewHeight: ph,
      previewLength: pl,
      previewScale,
      palette,
      voxels: Array.from(voxels),
    };
  }

  // Legacy MCEdit .schematic
  width = Math.max(1, Number(root.Width ?? 1));
  height = Math.max(1, Number(root.Height ?? 1));
  length = Math.max(1, Number(root.Length ?? 1));
  const legacyBlocks = root.Blocks instanceof Uint8Array ? root.Blocks : new Uint8Array(0);
  const volume = width * height * length;
  const previewScale = computePreviewScale(width, height, length);
  const pw = Math.max(1, Math.ceil(width / previewScale));
  const ph = Math.max(1, Math.ceil(height / previewScale));
  const pl = Math.max(1, Math.ceil(length / previewScale));
  const voxels = new Uint16Array(pw * ph * pl);
  const layerSize = width * length;

  for (let i = 0; i < Math.min(volume, legacyBlocks.length); i++) {
    const id = legacyBlocks[i] & 0xff;
    if (id === 0) continue;
    const blockName = LEGACY_BLOCK_NAMES[id] || `minecraft:legacy_block_${id}`;
    counts.set(blockName, (counts.get(blockName) ?? 0) + 1);
    nonAirBlocks++;

    const y = Math.floor(i / layerSize);
    const rem = i % layerSize;
    const z = Math.floor(rem / width);
    const x = rem % width;
    const gx = Math.floor(x / previewScale);
    const gy = Math.floor(y / previewScale);
    const gz = Math.floor(z / previewScale);
    const vIdx = (gy * pl + gz) * pw + gx;
    if (vIdx >= 0 && vIdx < voxels.length && voxels[vIdx] === 0) {
      voxels[vIdx] = getPaletteSlot(blockName);
    }
  }

  return {
    fileName: meta.fileName,
    relPath: meta.relPath,
    name,
    author,
    format: "schematic",
    width,
    height,
    length,
    regionCount: 1,
    totalBlocks: volume,
    nonAirBlocks,
    materials: buildMaterialsList(counts),
    previewWidth: pw,
    previewHeight: ph,
    previewLength: pl,
    previewScale,
    palette,
    voxels: Array.from(voxels),
  };
}

export function resolveSafeSchematicPath(instanceRoot: string, relPath: string): string {
  if (!instanceRoot || !relPath || relPath.includes("\0")) {
    throw new Error("Invalid schematic path");
  }
  const baseDir = path.resolve(instanceRoot, "schematics");
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.includes("..")) {
    throw new Error("Path traversal blocked");
  }
  const resolved = path.resolve(baseDir, normalized);
  const relCheck = path.relative(baseDir, resolved);
  if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
    throw new Error("Path escapes schematics directory");
  }
  const ext = path.extname(resolved).toLowerCase();
  if (ext !== ".litematic" && ext !== ".schem" && ext !== ".schematic") {
    throw new Error(`Unsupported schematic extension: ${ext}`);
  }
  return resolved;
}

export async function listSchematicsInInstance(instanceRoot: string): Promise<SchematicFileEntry[]> {
  if (!instanceRoot) return [];
  const baseDir = path.resolve(instanceRoot, "schematics");
  if (!existsSync(baseDir)) return [];

  const out: SchematicFileEntry[] = [];
  const walk = async (dir: string, depth: number) => {
    if (depth > 2 || out.length >= 200) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= 200) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".")) await walk(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext !== ".litematic" && ext !== ".schem" && ext !== ".schematic") continue;
        try {
          const s = await stat(full);
          if (s.size > MAX_SCHEMATIC_FILE_BYTES) continue;
          out.push({
            fileName: entry.name,
            relPath: path.relative(baseDir, full).replace(/\\/g, "/"),
            format: ext.slice(1) as SchematicFormat,
            sizeBytes: s.size,
            mtimeMs: s.mtimeMs,
          });
        } catch {}
      }
    }
  };

  await walk(baseDir, 0);
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export async function loadParsedSchematic(
  instanceRoot: string,
  relPath: string
): Promise<ParsedSchematicData> {
  const fullPath = resolveSafeSchematicPath(instanceRoot, relPath);
  const s = await stat(fullPath);
  if (s.size > MAX_SCHEMATIC_FILE_BYTES) {
    throw new Error("Schematic exceeds 24 MB safety limit");
  }
  const cacheKey = fullPath.toLowerCase();
  const cached = parsedSchematicCache.get(cacheKey);
  if (cached && cached.mtimeMs === s.mtimeMs && cached.size === s.size) {
    return cached.data;
  }

  const raw = await readFile(fullPath);
  const ext = path.extname(fullPath).toLowerCase().slice(1) as SchematicFormat;
  const parsed = await parseSchematicBuffer(raw, {
    fileName: path.basename(fullPath),
    relPath: relPath.replace(/\\/g, "/"),
    format: ext,
  });

  if (parsedSchematicCache.size >= MAX_SCHEMATIC_CACHE) {
    const oldest = parsedSchematicCache.keys().next().value;
    if (oldest) parsedSchematicCache.delete(oldest);
  }
  parsedSchematicCache.set(cacheKey, { mtimeMs: s.mtimeMs, size: s.size, data: parsed });
  return parsed;
}

export async function loadSchematicChecklist(
  schematicKey: string,
  storePath: string = LITEMATICA_CHECKLISTS_PATH
): Promise<Record<string, boolean>> {
  try {
    const all = JSON.parse(await readFile(storePath, "utf8")) as SchematicChecklistState;
    const entry = all?.[schematicKey];
    return entry && typeof entry === "object" ? { ...entry } : {};
  } catch {
    return {};
  }
}

export async function saveSchematicChecklistAtomic(
  schematicKey: string,
  checklist: Record<string, boolean>,
  storePath: string = LITEMATICA_CHECKLISTS_PATH
): Promise<Record<string, boolean>> {
  const queueKey = path.resolve(storePath);
  const prev = checklistWriteQueues.get(queueKey) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      let all: SchematicChecklistState = {};
      try {
        const parsed = JSON.parse(await readFile(storePath, "utf8"));
        if (parsed && typeof parsed === "object") {
          all = parsed as SchematicChecklistState;
        }
      } catch {}
      all[schematicKey] = { ...checklist };
      await mkdir(path.dirname(storePath), { recursive: true });
      await writeFileAtomic(storePath, JSON.stringify(all, null, 2) + "\n", "utf8");
      return { ...checklist };
    });
  checklistWriteQueues.set(queueKey, next);
  void next.finally(() => {
    if (checklistWriteQueues.get(queueKey) === next) {
      checklistWriteQueues.delete(queueKey);
    }
  });
  return next;
}
