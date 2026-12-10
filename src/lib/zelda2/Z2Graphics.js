// Address/layout reference: https://github.com/FiendsOfTheElements/z2disassembly
// All tile patterns, metatile definitions, and game palettes come from the loaded ROM.
export const NES_COLORS = [
    "666666", "002a88", "1412a7", "3b00a4", "5c007e", "6e0040", "6c0600", "561d00",
    "333500", "0b4800", "005200", "004f08", "00404d", "000000", "000000", "000000",
    "adadad", "155fd9", "4240ff", "7527fe", "a01acc", "b71e7b", "b53120", "994e00",
    "6b6d00", "388700", "0c9300", "008f32", "007c8d", "000000", "000000", "000000",
    "fffeff", "64b0ff", "9290ff", "c676ff", "f36aff", "fe6ecc", "fe8170", "ea9e22",
    "bcbe00", "88d800", "5ce430", "45e082", "48cdde", "4f4f4f", "000000", "000000",
    "fffeff", "c0dfff", "d3d2ff", "e8c8ff", "fbc2ff", "fec4ea", "feccc5", "f7d8a5",
    "e4e594", "cfef96", "bdf4ab", "b3f3cc", "b5ebf2", "b8b8b8", "000000", "000000"
].map(hex => [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16)));

export const PALACE_APPEARANCES = {
    P1: { bankIndex: 0, paletteIndex: 0 },
    P2: { bankIndex: 1, paletteIndex: 1 },
    P3: { bankIndex: 2, paletteIndex: 2 },
    P4: { bankIndex: 4, paletteIndex: 3 },
    P5: { bankIndex: 8, paletteIndex: 4 },
    P6: { bankIndex: 9, paletteIndex: 5 }
};

export const validateRom = (rom) => {
    if (!(rom instanceof Uint8Array) || rom.length < 16 ||
        rom[0] !== 0x4e || rom[1] !== 0x45 || rom[2] !== 0x53 || rom[3] !== 0x1a) {
        throw new Error("Please choose an iNES Zelda II ROM (.nes).");
    }
    const mapper = (rom[6] >> 4) | (rom[7] & 0xf0);
    const extendedHeader = (rom[7] & 0x0c) === 0x08;
    if (mapper !== 1 || rom[4] !== 8 || rom[5] !== 16 || (rom[6] & 4) ||
        (extendedHeader && (rom[8] !== 0 || rom[9] !== 0))) {
        throw new Error("Unsupported ROM layout. Use the US Zelda II iNES ROM with 128 KB PRG, 128 KB CHR, and no trainer.");
    }
    if (rom.length < 16 + rom[4] * 0x4000 + rom[5] * 0x2000) {
        throw new Error("This ROM is truncated. Please select a complete ROM.");
    }
};

export const extractGraphics = rom => {
    validateRom(rom);
    return { rom, chrOffset: 16 + rom[4] * 0x4000 };
};

export const decodeTile = (bytes, offset) => {
    if (!Number.isInteger(offset) || offset < 0 || offset + 16 > bytes.length) {
        throw new Error("CHR tile is outside the ROM.");
    }
    const pixels = new Uint8Array(64);
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const shift = 7 - x;
            pixels[y * 8 + x] = ((bytes[offset + y] >> shift) & 1) |
                (((bytes[offset + y + 8] >> shift) & 1) << 1);
        }
    }
    return pixels;
};

export const readGraphicsByte = (graphics, bank, address) => {
    if (!Number.isInteger(address) || address < 0x8000 || address >= 0xc000) {
        throw new Error(`Invalid graphics address: ${address.toString(16)}`);
    }
    return graphics.rom[16 + bank * 0x4000 + address - 0x8000];
};
const read = readGraphicsByte;

const pointer = (graphics, bank, address) =>
    read(graphics, bank, address) | (read(graphics, bank, address + 1) << 8);

export const readFixedGraphicsByte = (graphics, address) => graphics.rom[16 + 7 * 0x4000 + address - 0xc000];
const fixed = readFixedGraphicsByte;

export const getSideViewTerrainCode = (graphics, level, layerIndex) => {
    const bank = [1, 1, 2, 2, 3, 4, 4, 5][level.mapSetNumber];
    const table = bank < 3 ? 0x819b : bank === 3 ? 0x8643 : bank === 4 ? 0x8165 : 0x8177;
    const address = (bank === 3 ? 0x8600 : 0x8100) + read(graphics, bank, table + level.header.groundTiles);
    return read(graphics, bank, address + layerIndex);
};

export const getSideViewFloorMask = (graphics, shape, half) => fixed(graphics, 0xc735 + shape * 2 + half);

export const getSideViewExtraLayer = (graphics, header) => {
    const index = ((header.reserved1 || 0) << 2) | ((header.grass || 0) << 1) | (header.bushes || 0);
    return { row: fixed(graphics, 0xc4af + index) >> 4, tileCode: fixed(graphics, 0xc4a7 + index) };
};

export const getSideViewContext = (graphics, level, palace = "P1") => {
    const mapSet = level.mapSetNumber;
    const bank = [1, 1, 2, 2, 3, 4, 4, 5][mapSet];
    if (bank === undefined) {
        throw new Error(`Unsupported map set: ${mapSet}`);
    }
    let chrBank = bank;
    let paletteAddress = 0x800e + level.header.backgroundPalette * 16;
    if (mapSet === 5 || mapSet === 6) {
        const appearance = PALACE_APPEARANCES[palace];
        if (!appearance) {
            throw new Error(`Unknown palace appearance: ${palace}`);
        }
        chrBank = fixed(graphics, 0xcd2a + appearance.bankIndex);
        paletteAddress = 0xbf00 + appearance.paletteIndex * 16;
    } else if (mapSet === 7) {
        chrBank = fixed(graphics, 0xcd34);
    }
    return {
        bank, chrBank,
        palette: Array.from({ length: 16 }, (_, i) => read(graphics, bank, paletteAddress + i))
    };
};

const makeAtlas = (graphics, chrBank, definitions) => {
    const width = 256;
    const height = Math.ceil(definitions.length / 16) * 16;
    const pixels = new Uint8ClampedArray(width * height * 4);
    definitions.forEach(({ tiles, palette }, index) => {
        tiles.forEach((tile, quadrant) => {
            const tilePixels = decodeTile(graphics.rom, graphics.chrOffset + chrBank * 0x2000 + 0x1000 + tile * 16);
            // Zelda II stores quadrants in column order: TL, BL, TR, BR.
            const left = (index % 16) * 16 + (quadrant >> 1) * 8;
            const top = Math.floor(index / 16) * 16 + (quadrant % 2) * 8;
            tilePixels.forEach((pixel, i) => {
                const color = NES_COLORS[palette[pixel] & 0x3f];
                const target = ((top + (i >> 3)) * width + left + i % 8) * 4;
                pixels.set([...color, 255], target);
            });
        });
    });
    return { width, height, pixels };
};

export const createOverworldAtlas = graphics => makeAtlas(graphics, 8,
    Array.from({ length: 16 }, (_, type) => {
        const paletteNumber = read(graphics, 0, 0x87e3 + type) & 3;
        const background = fixed(graphics, 0xc45b);
        return {
            tiles: Array.from({ length: 4 }, (_, q) => read(graphics, 0, 0x87a3 + type * 4 + q)),
            palette: Array.from({ length: 4 }, (_, i) => i === 0 ? background :
                fixed(graphics, 0xc45b + paletteNumber * 4 + i))
        };
    })
);

export const createSideViewAtlas = (graphics, level, palace) => {
    const { bank, chrBank, palette } = getSideViewContext(graphics, level, palace);
    const tables = Array.from({ length: 4 }, (_, i) => pointer(graphics, bank, 0x8500 + i * 2));
    return makeAtlas(graphics, chrBank, Array.from({ length: 256 }, (_, code) => ({
        tiles: Array.from({ length: 4 }, (_, q) => read(graphics, bank, tables[code >> 6] + (code & 63) * 4 + q)),
        palette: Array.from({ length: 4 }, (_, i) => palette[i === 0 ? 0 : (code >> 6) * 4 + i])
    })));
};

export const getSideViewTileCode = (graphics, level, block, x, y) => {
    if (!block) return 0x40;
    if (block.tileCode !== undefined) return block.tileCode;
    const bank = [1, 1, 2, 2, 3, 4, 4, 5][level.mapSetNumber];
    if (block.tileAddress !== undefined) return read(graphics, bank, block.tileAddress);
    if (block.terrainIndex !== undefined) return getSideViewTerrainCode(graphics, level, block.terrainIndex);
    const row = y - (block.originY || 0);
    const column = x - (block.originX || 0);
    const object = block.objectNumber;
    if (block.kind === "large") {
        if (bank === 3) {
            if (object >= 1 && object <= 4) return read(graphics, bank, 0x80fa + Math.max(0, object - 2) + (row % 2) * 4);
            if (object >= 5 && object <= 9) return read(graphics, bank, 0x814b + object - 5 + (column === block.size ? 5 : 0));
            if (object >= 10 && object <= 12) return read(graphics, bank, 0x8186 + object - 10 + (row % 2) * 3);
            if (object === 13) return read(graphics, bank, 0x80fd + (row % 2) * 4);
            if (object === 14) return row === 0 ? 0x94 : 0x93;
            if (object === 15) return 0x98;
            return 0x40;
        }
        const table = bank < 3 ? (level.header.objectSet ? 0x81d5 : 0x81b7) :
            bank === 4 ? 0x817b : 0x818f;
        const second = block.type === "tall" ? Math.min(row, 1) : row % Math.max(1, block.height);
        return read(graphics, bank, table + (object - 1) * 2 + Math.min(second, 1));
    }
    if (block.kind === "small") {
        if (bank < 3) {
            if (object < 3) return 0xc5 + object;
            if (object === 3) return row === 0 ? 0x5b : 0x5c;
            if (object === 4) return read(graphics, bank, 0x8304 + row * 5 + column);
            if (object === 5) return null;
            if (object === 6 || object === 7) return column === 0 ? 0x4e : 0x4f;
            if (object === 8) return 0x40;
            return column === 0 ? 0xc2 : read(graphics, bank, 0x8356 + (object === 9 ? 0 : 1));
        }
        if (bank === 3) {
            if (object < 4) return read(graphics, bank, 0x8394 + object * 4 + Math.max(0, 3 - row));
            if (object === 4) return 0x49;
            if (object === 5) return read(graphics, bank, 0x8681);
            if (object === 6 || object === 7) return column === 0 ? 0xc4 : read(graphics, bank, 0x8666 + (object === 6 ? 0 : 1));
            if (object === 8) return read(graphics, bank, 0x82ae + 3 - row * 2 - column);
            if (object === 9) return read(graphics, bank, 0x868e + 4 - column);
            if (object === 10) return read(graphics, bank, 0x8680);
            if (object === 11 || object === 12) return read(graphics, bank, 0x9c5a + object - 11);
            if (object === 13) return read(graphics, bank, 0x8682);
        }
        if (bank === 4) {
            if (object === 0 || object === 1 || object === 2 || object === 9) {
                const index = [0, 2, 1][object] ?? 3;
                return read(graphics, bank, 0x8265 + index + row * 4);
            }
            if (object === 3 || object === 4) return read(graphics, bank, 0x827e + row * 5 + column);
            if (object === 5 || object === 6) return null;
            return column === 0 ? 0xc2 : read(graphics, bank, 0x82d3 + (object === 7 ? 0 : 1));
        }
        if (bank === 5) {
            if (object <= 4 || object === 10) {
                const index = object === 10 ? 3 : Math.min(object, 2);
                return read(graphics, bank, 0x8276 + index + row * 4);
            }
            if (object === 5) return null;
            if (object === 6) return 0x40;
            if (object === 9) return column === 0 ? 0x86 : 0x87;
            return column === 0 ? 0xc2 : read(graphics, bank, 0x82b5 + (object === 7 ? 0 : 1));
        }
        // Complex decorations and sprite-based objects remain explicit diagnostic markers.
        return null;
    }
    if (block.name === "lava") return row === 0 ? (bank < 3 ? 0x80 : 0x83) : (bank < 3 ? 0x89 : 0x84);
    if (block.name === "grass") return 0x83;
    if (block.name === "bushes") return 0x84;
    return null;
};
