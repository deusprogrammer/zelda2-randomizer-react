import { createOverworldAtlas, createSideViewAtlas, decodeTile, extractGraphics, getSideViewContext, getSideViewTileCode, validateRom } from "./Z2Graphics";
import { drawMap } from "./Z2Utils";
import { parse } from "../Z2Parser";

const makeRom = () => {
    const rom = new Uint8Array(0x40010);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x12, 0]);
    return rom;
};
const write = (rom, bank, address, bytes) => rom.set(bytes, 16 + bank * 0x4000 + address - 0x8000);
const makeLevel = (mapSetNumber = 0) => ({
    mapSetNumber,
    header: { backgroundPalette: 0, objectSet: 0, groundTiles: 0, initialFloorPosition: 0, widthOfLevelInScreens: 0, noCeiling: 1 },
    levelElements: []
});

test("decodes both NES bitplanes, most significant pixel first", () => {
    const bytes = new Uint8Array(16);
    bytes[0] = 0b10100000;
    bytes[8] = 0b01100000;
    expect([...decodeTile(bytes, 0).slice(0, 8)]).toEqual([1, 2, 3, 0, 0, 0, 0, 0]);
    expect([...decodeTile(bytes, 0).slice(8)]).toEqual(Array(56).fill(0));
    expect(() => decodeTile(bytes, 1)).toThrow(/outside/);
    expect(() => decodeTile(bytes, -1)).toThrow(/outside/);
});

test("validates layout and file size before parsing", () => {
    const rom = makeRom();
    expect(() => validateRom(rom)).not.toThrow();
    rom[7] = 8;
    expect(() => validateRom(rom)).not.toThrow();
    expect(() => parse(rom.slice(0, 16))).toThrow(/truncated/i);
    rom[0] = 0;
    expect(() => validateRom(rom)).toThrow(/iNES/);
    rom[0] = 0x4e;
    rom[6] |= 4;
    expect(() => validateRom(rom)).toThrow(/trainer/);
    rom[6] = 0x22;
    expect(() => validateRom(rom)).toThrow(/Unsupported/);
    expect(() => parse(new Uint8Array(20))).toThrow(/iNES/);
});

test("builds overworld tiles using ROM definitions, column-major quadrants, bank 8, and ROM palettes", () => {
    const rom = makeRom();
    const graphics = extractGraphics(rom);
    write(rom, 0, 0x87a3, [0, 1, 2, 3]);
    write(rom, 0, 0x87e3, [1]);
    write(rom, 7, 0x845b, [0x0f, 0, 0, 0, 0x0f, 0x30, 0x16, 0x2a]);
    const base = graphics.chrOffset + 8 * 0x2000 + 0x1000;
    rom.fill(0xff, base + 16, base + 24);
    rom.fill(0xff, base + 40, base + 48);
    rom.fill(0xff, base + 48, base + 64);
    const atlas = createOverworldAtlas(graphics);
    const pixel = (x, y) => [...atlas.pixels.slice((y * atlas.width + x) * 4, (y * atlas.width + x) * 4 + 4)];
    expect([atlas.width, atlas.height, atlas.pixels.length]).toEqual([256, 16, 256 * 16 * 4]);
    expect(pixel(0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(0, 8)).toEqual([255, 254, 255, 255]);
    expect(pixel(8, 0)).toEqual([181, 49, 32, 255]);
    expect(pixel(8, 8)).toEqual([92, 228, 48, 255]);
    rom[base + 16] = 0;
    expect(createOverworldAtlas(graphics).pixels).not.toEqual(atlas.pixels);
});

test.each([[0, 1], [1, 1], [2, 2], [3, 2], [4, 3], [5, 4], [6, 4], [7, 5]])(
    "selects PRG bank %i for side-view map set context", (set, bank) => {
        const rom = makeRom();
        write(rom, 7, 0x8d2a, [4, 5, 9, 9, 10, 10, 10, 10, 11, 12, 6]);
        const context = getSideViewContext(extractGraphics(rom), makeLevel(set));
        expect(context.bank).toBe(bank);
        expect(context.chrBank).toBe(set === 7 ? 6 : set >= 5 ? 4 : bank);
    }
);

test("uses palace-specific graphics and palettes from the ROM", () => {
    const rom = makeRom();
    write(rom, 7, 0x8d2b, [5]);
    write(rom, 4, 0xbf10, [0x0f, 0x30, 0x12, 0x16]);
    const context = getSideViewContext(extractGraphics(rom), makeLevel(5), "P2");
    expect(context.chrBank).toBe(5);
    expect(context.palette.slice(0, 4)).toEqual([15, 48, 18, 22]);
});

test("follows side-view metatile pointer tables and ROM object tile codes", () => {
    const rom = makeRom();
    const graphics = extractGraphics(rom);
    const level = makeLevel();
    write(rom, 1, 0x8500, [0, 0x86, 0, 0x87, 0, 0x88, 0, 0x89]);
    write(rom, 1, 0x81b9, [0x8c, 0x8d]);
    const atlas = createSideViewAtlas(graphics, level);
    expect([atlas.width, atlas.height, atlas.pixels.length]).toEqual([256, 256, 256 * 256 * 4]);
    const block = { kind: "large", objectNumber: 2, type: "wide", height: 2, originY: 3 };
    expect(getSideViewTileCode(graphics, level, block, 0, 3)).toBe(0x8c);
    expect(getSideViewTileCode(graphics, level, block, 0, 4)).toBe(0x8d);
    const town = makeLevel(4);
    write(rom, 3, 0x814b, [0x80]);
    write(rom, 3, 0x8150, [0x81]);
    const building = { kind: "large", objectNumber: 5, originX: 2, size: 3 };
    expect(getSideViewTileCode(graphics, town, building, 2, 4)).toBe(0x80);
    expect(getSideViewTileCode(graphics, town, building, 5, 4)).toBe(0x81);
});

test("adds graphics placement information without changing logical room flags or width", () => {
    const level = makeLevel();
    level.levelElements = [{ yPosition: 3, advanceCursor: 2, objectNumber: 0x21 }];
    const buffer = drawMap(level);
    expect(buffer).toHaveLength(64 * 13);
    expect(buffer[3 * 64 + 2]).toMatchObject({
        kind: "large", objectNumber: 2, originX: 2, originY: 3,
        name: "forest ceiling", width: 1, height: 2
    });
});
