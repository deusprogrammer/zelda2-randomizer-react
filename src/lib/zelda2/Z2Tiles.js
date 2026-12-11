// Address/layout reference: https://github.com/FiendsOfTheElements/z2disassembly
import { decodeTile, NES_COLORS, validateRom } from "./Z2Graphics";

export const CHR_OFFSET = 16 + 8 * 0x4000;
export const CHR_SIZE = 16 * 0x2000;
export const TILE_BYTES = 16;
export const TILE_COUNT = CHR_SIZE / TILE_BYTES;
export const TILES_PER_BANK = 0x2000 / TILE_BYTES;
export const TILES_PER_HALF = TILES_PER_BANK / 2;

export const CHR_BANKS = [
    "Title & intro", "West Hyrule", "East Hyrule", "Towns", "Palace 1", "Palace 2", "Great Palace",
    "Ending & credits", "Overworld", "Palace 3", "Palace 4", "Palace 5", "Palace 6",
    "Unused", "Unused", "Unused"
].map((name, bank) => ({ bank, name }));

// $0D produces an out-of-range "blacker than black" signal that can upset some TVs, and the
// remaining $xE/$xF entries (plus $1D variants) are duplicates of black, so they collapse to $0F.
const BLACK = 0x0f;
const DUPLICATE_BLACKS = new Set([0x0d, 0x0e, 0x1e, 0x1f, 0x2e, 0x2f, 0x3e, 0x3f]);
export const normalizeNesColor = color => {
    const value = color & 0x3f;
    return DUPLICATE_BLACKS.has(value) ? BLACK : value;
};
export const USABLE_NES_COLORS = Array.from({ length: 64 }, (_, i) => i).filter(i => !DUPLICATE_BLACKS.has(i));
export const nesColorCss = color => `rgb(${NES_COLORS[normalizeNesColor(color)].join(",")})`;

export const extractChr = rom => {
    validateRom(rom);
    return rom.slice(CHR_OFFSET, CHR_OFFSET + CHR_SIZE);
};

export const applyChr = (rom, chr) => {
    validateRom(rom);
    if (!(chr instanceof Uint8Array) || chr.length !== CHR_SIZE) throw new Error("Tileset CHR data must be exactly 128 KB.");
    const patched = new Uint8Array(rom);
    patched.set(chr, CHR_OFFSET);
    return patched;
};

export const getTilePixels = (chr, tile) => decodeTile(chr, tile * TILE_BYTES);

export const encodeTile = pixels => {
    const bytes = new Uint8Array(TILE_BYTES);
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const pixel = pixels[y * 8 + x] & 3;
            bytes[y] |= (pixel & 1) << (7 - x);
            bytes[y + 8] |= (pixel >> 1) << (7 - x);
        }
    }
    return bytes;
};

export const setTilePixels = (chr, tile, pixels) => chr.set(encodeTile(pixels), tile * TILE_BYTES);

export const tileIsModified = (chr, original, tile) => {
    const offset = tile * TILE_BYTES;
    for (let i = offset; i < offset + TILE_BYTES; i++) if (chr[i] !== original[i]) return true;
    return false;
};

export const countModifiedTiles = (chr, original) => {
    let count = 0;
    for (let tile = 0; tile < TILE_COUNT; tile++) if (tileIsModified(chr, original, tile)) count++;
    return count;
};

// 8x16 sprites use an even/odd tile pair stacked vertically, so that view shows tile 2n above 2n+1.
export const tileAt = (bank, half, arrangement, column, row) => {
    const base = bank * TILES_PER_BANK + half * TILES_PER_HALF;
    if (arrangement === "8x16") return base + ((row >> 1) * 16 + column) * 2 + (row & 1);
    return base + row * 16 + column;
};

export const getPixel = (chr, tile, x, y) => {
    const offset = tile * TILE_BYTES + y;
    const shift = 7 - x;
    return ((chr[offset] >> shift) & 1) | (((chr[offset + 8] >> shift) & 1) << 1);
};

export const setPixel = (chr, tile, x, y, value) => {
    const offset = tile * TILE_BYTES + y;
    const mask = 1 << (7 - x);
    chr[offset] = value & 1 ? chr[offset] | mask : chr[offset] & ~mask;
    chr[offset + 8] = value & 2 ? chr[offset + 8] | mask : chr[offset + 8] & ~mask;
};

// A region is a rectangle of sheet cells; its tiles follow the sheet arrangement.
export const regionTiles = (bank, half, arrangement, { x, y, width, height }) =>
    Array.from({ length: height }, (_, row) =>
        Array.from({ length: width }, (_, column) => tileAt(bank, half, arrangement, x + column, y + row)));

export const readRegionPixels = (chr, grid) => {
    const width = grid[0].length * 8;
    const pixels = new Uint8Array(width * grid.length * 8);
    grid.forEach((row, tileY) => row.forEach((tile, tileX) => {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
            pixels[(tileY * 8 + y) * width + tileX * 8 + x] = getPixel(chr, tile, x, y);
        }
    }));
    return pixels;
};

export const writeRegionPixels = (chr, grid, pixels) => {
    const width = grid[0].length * 8;
    grid.forEach((row, tileY) => row.forEach((tile, tileX) => {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
            setPixel(chr, tile, x, y, pixels[(tileY * 8 + y) * width + tileX * 8 + x]);
        }
    }));
};

const prgByte = (rom, bank, address) => rom[16 + bank * 0x4000 + address - 0x8000];
const fixedByte = (rom, address) => prgByte(rom, 7, address - 0x4000);
const readColors = (read, address, count) => Array.from({ length: count }, (_, i) => read(address + i));
// Sprite tables store $FF as a placeholder for the transparent entry, and every background
// sub-palette shares the universal backdrop color in entry 0.
const toSubPalettes = (colors, sprite) => [0, 1, 2, 3].map(p => [0, 1, 2, 3].map(i =>
    i === 0 ? (sprite ? BLACK : normalizeNesColor(colors[0])) : normalizeNesColor(colors[p * 4 + i])));

const SIDE_VIEW_PRG_BANKS = [[1, "West Hyrule"], [2, "East Hyrule"], [3, "Towns"], [4, "Palaces 1, 2 & 5"], [5, "Palaces 3, 4, 6 & Great Palace"]];
const PALACE_NAMES = ["Palace 1", "Palace 2", "Palace 3", "Palace 4", "Palace 5", "Palace 6"];

const prgOffset = (bank, address) => 16 + bank * 0x4000 + address - 0x8000;
const fixedOffset = address => 16 + 7 * 0x4000 + address - 0xc000;
const spriteOffsets = (bank, address) => Array.from({ length: 16 }, (_, i) => prgOffset(bank, address + i));
const spritePaletteSources = () => {
    const sources = {
        "title-sprite": spriteOffsets(5, 0xaf50),
        "lives-sprite": Array.from({ length: 4 }, (_, i) => fixedOffset(0xc453 + i)),
        "overworld-sprite": Array.from({ length: 16 }, (_, i) => fixedOffset(0xc46b + i)),
        "fall-sprite": Array.from({ length: 4 }, (_, i) => prgOffset(0, 0xa849 + i))
    };
    for (const [bank] of SIDE_VIEW_PRG_BANKS) {
        for (let set = 0; set < 5; set++) sources[`side-${bank}-sprite-${set}`] = spriteOffsets(bank, 0x809e + set * 16);
    }
    PALACE_NAMES.forEach((_, index) => {
        const bank = [2, 3, 5].includes(index) ? 5 : 4;
        const offsets = spriteOffsets(bank, 0x809e + 16);
        offsets.splice(12, 4, ...Array.from({ length: 4 }, (_, i) => prgOffset(4, 0x84d8 + index * 4 + i)));
        sources[`palace-${index}-sprite`] = offsets;
    });
    return sources;
};
const SPRITE_PALETTE_SOURCES = spritePaletteSources();
const PALETTE_COLOR_OFFSETS = new Set(Object.values(SPRITE_PALETTE_SOURCES).flatMap(offsets =>
    offsets.filter((_, index) => index % 4 !== 0)));
const LINK_PALETTE_TARGETS = [
    "lives-sprite", "overworld-sprite", "fall-sprite",
    ...SIDE_VIEW_PRG_BANKS.flatMap(([bank]) => Array.from({ length: 5 }, (_, set) => `side-${bank}-sprite-${set}`))
].filter(id => id !== "side-1-sprite-0");
const LINK_PALETTE_TARGET_OFFSETS = new Set(LINK_PALETTE_TARGETS.flatMap(id =>
    SPRITE_PALETTE_SOURCES[id].slice(1, 4)));

export const isLinkedLinkPaletteColor = offset => LINK_PALETTE_TARGET_OFFSETS.has(offset);

export const spritePaletteOffset = (id, subPalette, color) => {
    const offsets = SPRITE_PALETTE_SOURCES[id];
    if (!offsets || !Number.isInteger(subPalette) || subPalette < 0 || subPalette * 4 >= offsets.length ||
        !Number.isInteger(color) || color < 1 || color > 3) {
        throw new Error("Invalid sprite palette color.");
    }
    return offsets[subPalette * 4 + color];
};

export const validatePaletteChanges = changes => {
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new Error("Invalid sprite palette changes.");
    for (const [offset, color] of Object.entries(changes)) {
        if (!/^(0|[1-9]\d*)$/.test(offset) || !PALETTE_COLOR_OFFSETS.has(Number(offset)) ||
            !Number.isInteger(color) || color < 0 || color > 0x3f) {
            throw new Error("Invalid sprite palette change.");
        }
    }
};

export const applyPaletteChanges = (rom, changes = {}) => {
    validatePaletteChanges(changes);
    const patched = new Uint8Array(rom);
    for (const [offset, color] of Object.entries(changes)) patched[Number(offset)] = color;
    const sourceOffsets = [1, 2, 3].map(color => spritePaletteOffset("side-1-sprite-0", 0, color));
    if (sourceOffsets.some(offset => changes[offset] !== undefined)) {
        for (const id of LINK_PALETTE_TARGETS) {
            for (let color = 1; color < 4; color++) {
                const target = spritePaletteOffset(id, 0, color);
                if (changes[target] === undefined) patched[target] = patched[sourceOffsets[color - 1]];
            }
        }
    }
    return patched;
};

export const extractSpritePaletteChanges = rom => {
    validateRom(rom);
    const changes = {};
    PALETTE_COLOR_OFFSETS.forEach(offset => { changes[offset] = rom[offset]; });
    validatePaletteChanges(changes);
    for (let color = 1; color < 4; color++) {
        const source = spritePaletteOffset("side-1-sprite-0", 0, color);
        for (const id of LINK_PALETTE_TARGETS) {
            const target = spritePaletteOffset(id, 0, color);
            if (changes[source] === changes[target]) delete changes[target];
        }
    }
    return changes;
};

export const applyTileset = (rom, tileset) =>
    applyPaletteChanges(applyChr(rom, tileset.chr), tileset.paletteChanges);

export const buildPaletteCatalog = rom => {
    validateRom(rom);
    const catalog = [];
    const add = (id, group, label, kind, colors) =>
        catalog.push({ id, group, label, kind, palettes: toSubPalettes(colors, kind === "sprite") });

    const title = readColors(address => prgByte(rom, 5, address), 0xaf40, 32);
    add("title-bg", "Title", "Title background", "background", title.slice(0, 16));
    add("title-sprite", "Title", "Title sprites", "sprite", title.slice(16));
    add("overworld-bg", "Overworld", "Overworld background", "background", readColors(address => fixedByte(rom, address), 0xc45b, 16));
    catalog.push({
        id: "lives-sprite", group: "Lives screen", label: "Lives screen sprites", kind: "sprite",
        palettes: [toSubPalettes(readColors(address => fixedByte(rom, address), 0xc453, 4), true)[0]]
    });
    add("overworld-sprite", "Overworld", "Overworld sprites", "sprite", readColors(address => fixedByte(rom, address), 0xc46b, 16));
    catalog.push({
        id: "fall-sprite", group: "Falling", label: "Falling screen sprites", kind: "sprite",
        palettes: [toSubPalettes(readColors(address => prgByte(rom, 0, address), 0xa849, 4), true)[0]]
    });

    for (const [bank, name] of SIDE_VIEW_PRG_BANKS) {
        const read = address => prgByte(rom, bank, address);
        for (let set = 0; set < 8; set++) add(`side-${bank}-bg-${set}`, name, `${name} background ${set}`, "background", readColors(read, 0x800e + set * 16, 16));
        for (let set = 0; set < 4; set++) add(`side-${bank}-sprite-${set}`, name, `${name} sprites ${set}`, "sprite", readColors(read, 0x809e + set * 16, 16));
        add(`side-${bank}-sprite-4`, name, `${name} sprites 4 (cave/alternate)`, "sprite", readColors(read, 0x80de, 16));
    }

    PALACE_NAMES.forEach((name, index) => {
        const read = address => prgByte(rom, 4, address);
        add(`palace-${index}-bg`, "Palaces", `${name} background`, "background", readColors(read, 0xbf00 + index * 16, 16));
        // Palaces 3, 4 and 6 run from PRG bank 5. Each palace overrides the last sub-palette of
        // sprite sets 1 and 2 with its own colors.
        const spriteBank = [2, 3, 5].includes(index) ? 5 : 4;
        const colors = readColors(address => prgByte(rom, spriteBank, address), 0x809e + 16, 16);
        colors.splice(12, 4, ...readColors(read, 0x84d8 + index * 4, 4));
        add(`palace-${index}-sprite`, "Palaces", `${name} sprites`, "sprite", colors);
    });
    return catalog;
};

export const DEFAULT_PALETTE_FOR_BANK = {
    0: "title-bg", 1: "side-1-bg-0", 2: "side-2-bg-0", 3: "side-3-bg-0", 4: "palace-0-bg", 5: "palace-1-bg",
    6: "side-5-bg-0", 7: "title-bg", 8: "overworld-bg", 9: "palace-2-bg", 10: "palace-3-bg", 11: "palace-4-bg", 12: "palace-5-bg"
};

export const defaultPaletteFor = (bank, half) => {
    if (half === 0) return bank === 0 || bank === 7 ? "title-sprite" : "side-1-sprite-0";
    return DEFAULT_PALETTE_FOR_BANK[bank] || "side-1-bg-0";
};

// Finds the closest of the four palette colors for each pixel; transparent pixels map to index 0.
export const quantizeToPalette = (rgba, colors, transparentIndexZero) => {
    const rgb = colors.map(color => NES_COLORS[normalizeNesColor(color)]);
    const result = new Uint8Array(rgba.length / 4);
    for (let i = 0; i < result.length; i++) {
        const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4);
        if (a < 128) { result[i] = 0; continue; }
        let best = transparentIndexZero ? 1 : 0;
        let bestDistance = Infinity;
        for (let index = transparentIndexZero ? 1 : 0; index < 4; index++) {
            const [cr, cg, cb] = rgb[index];
            const distance = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
            if (distance < bestDistance) { best = index; bestDistance = distance; }
        }
        result[i] = best;
    }
    return result;
};
