import { applyChr, buildPaletteCatalog, CHR_OFFSET, CHR_SIZE, countModifiedTiles, encodeTile, extractChr, getTilePixels,
    normalizeNesColor, quantizeToPalette, readRegionPixels, regionTiles, tileAt, writeRegionPixels } from "./Z2Tiles";

const makeRom = () => {
    const rom = new Uint8Array(CHR_OFFSET + CHR_SIZE);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x10]);
    return rom;
};

test("encodes tiles as two NES bit planes and decodes them back", () => {
    const pixels = Uint8Array.from({ length: 64 }, (_, i) => (i * 7) & 3);
    const bytes = encodeTile(pixels);
    const chr = new Uint8Array(32);
    chr.set(bytes, 16);
    expect(getTilePixels(chr, 1)).toEqual(pixels);
    expect([...encodeTile(Uint8Array.from({ length: 64 }, (_, i) => (i < 8 ? [3, 1, 2, 0, 0, 0, 0, 1][i] : 0)))].slice(0, 9))
        .toEqual([0b11000001, 0, 0, 0, 0, 0, 0, 0, 0b10100000]);
});

test("maps 8x16 sprite pairs so each even tile sits above its odd partner", () => {
    expect(tileAt(2, 1, "8x8", 3, 4)).toBe(2 * 512 + 256 + 4 * 16 + 3);
    expect(tileAt(0, 0, "8x16", 0, 0)).toBe(0);
    expect(tileAt(0, 0, "8x16", 0, 1)).toBe(1);
    expect(tileAt(0, 0, "8x16", 1, 0)).toBe(2);
    expect(tileAt(0, 0, "8x16", 15, 3)).toBe(63);
});

test("regions round-trip pixels across several tiles", () => {
    const chr = new Uint8Array(CHR_SIZE);
    const grid = regionTiles(3, 0, "8x16", { x: 2, y: 2, width: 2, height: 2 });
    const pixels = Uint8Array.from({ length: 256 }, (_, i) => (i ^ (i >> 4)) & 3);
    writeRegionPixels(chr, grid, pixels);
    expect(readRegionPixels(chr, grid)).toEqual(pixels);
    expect(countModifiedTiles(chr, new Uint8Array(CHR_SIZE))).toBe(4);
});

test("extracts and applies CHR without changing the source ROM", () => {
    const rom = makeRom();
    const chr = extractChr(rom).fill(0x5a);
    const patched = applyChr(rom, chr);
    expect(patched[CHR_OFFSET]).toBe(0x5a);
    expect(rom[CHR_OFFSET]).toBe(0);
    expect(() => applyChr(rom, new Uint8Array(10))).toThrow("128 KB");
});

test("collapses unsafe and duplicate blacks to $0F", () => {
    expect([0x0d, 0x0e, 0x1f, 0x3e, 0x4f].map(normalizeNesColor)).toEqual([0x0f, 0x0f, 0x0f, 0x0f, 0x0f]);
    expect(normalizeNesColor(0x30)).toBe(0x30);
});

test("quantizes images to the four tile colors and keeps transparency for sprites", () => {
    const rgba = Uint8ClampedArray.from([0, 0, 0, 0, 255, 255, 255, 255, 250, 120, 112, 255, 0, 0, 0, 255]);
    expect([...quantizeToPalette(rgba, [0x0f, 0x30, 0x26, 0x0f], true)]).toEqual([0, 1, 2, 3]);
    expect([...quantizeToPalette(rgba, [0x0f, 0x30, 0x26, 0x16], false)]).toEqual([0, 1, 2, 0]);
});

test("builds preview palettes with a shared backdrop and transparent sprite color", () => {
    const rom = makeRom();
    const bank1 = 16 + 0x4000;
    rom.set([0x21, 0x30, 0x10, 0x00, 0x0d, 0x16, 0x27, 0x18], bank1 + 0x0e);
    rom.set([0xff, 0x30, 0x16, 0x0f], bank1 + 0x9e);
    const catalog = buildPaletteCatalog(rom);
    const background = catalog.find(entry => entry.id === "side-1-bg-0");
    expect(background.palettes[1]).toEqual([0x21, 0x16, 0x27, 0x18]);
    expect(catalog.find(entry => entry.id === "side-1-sprite-0").palettes[0]).toEqual([0x0f, 0x30, 0x16, 0x0f]);
});
