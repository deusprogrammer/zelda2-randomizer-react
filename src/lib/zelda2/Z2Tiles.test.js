import { applyChr, applyPaletteChanges, buildPaletteCatalog, CHR_OFFSET, CHR_SIZE, countModifiedTiles, encodeTile, extractChr, getTilePixels,
    normalizeNesColor, quantizeToPalette, readRegionPixels, regionTiles, spritePaletteOffset, tileAt, writeRegionPixels } from "./Z2Tiles";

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

test("palette changes follow shared palace source bytes but do not modify unrelated palettes", () => {
    const rom = makeRom();
    const shared = spritePaletteOffset("side-4-sprite-1", 0, 1);
    expect(spritePaletteOffset("palace-0-sprite", 0, 1)).toBe(shared);
    expect(spritePaletteOffset("palace-1-sprite", 0, 1)).toBe(shared);
    const palaceOnly = spritePaletteOffset("palace-0-sprite", 3, 1);
    expect(palaceOnly).not.toBe(spritePaletteOffset("side-4-sprite-1", 3, 1));
    const patched = applyPaletteChanges(rom, { [shared]: 0x21, [palaceOnly]: 0x16 });
    const catalog = buildPaletteCatalog(patched);
    expect(catalog.find(p => p.id === "palace-0-sprite").palettes[0][1]).toBe(0x21);
    expect(catalog.find(p => p.id === "palace-1-sprite").palettes[0][1]).toBe(0x21);
    expect(catalog.find(p => p.id === "palace-0-sprite").palettes[3][1]).toBe(0x16);
    expect(catalog.find(p => p.id === "palace-1-sprite").palettes[3][1]).toBe(0);
    expect(() => spritePaletteOffset("side-1-sprite-0", 0, 0)).toThrow("palette");
    expect(rom[shared]).toBe(0);
});

test("the lives screen follows Link's default palette unless its color is explicitly overridden", () => {
    const rom = makeRom();
    const source = spritePaletteOffset("side-1-sprite-0", 0, 1);
    const lives = spritePaletteOffset("lives-sprite", 0, 1);
    const unrelated = spritePaletteOffset("side-1-sprite-1", 0, 1);
    rom[lives] = 0x18;
    expect(applyPaletteChanges(rom, { [unrelated]: 0x25 })[lives]).toBe(0x18);
    const linked = applyPaletteChanges(rom, { [source]: 0x21 });
    expect(linked[lives]).toBe(0x21);
    expect(buildPaletteCatalog(linked).find(p => p.id === "lives-sprite").palettes).toEqual([[0x0f, 0x21, 0, 0]]);
    expect(applyPaletteChanges(rom, { [source]: 0x21, [lives]: 0x18 })[lives]).toBe(0x18);
    expect(() => spritePaletteOffset("lives-sprite", 1, 1)).toThrow("palette");
    expect(rom[lives]).toBe(0x18);
});

test("a Link palette edit propagates all three colors to gameplay and transition palettes, respecting overrides", () => {
    const rom = makeRom();
    const source = [1, 2, 3].map(color => spritePaletteOffset("side-1-sprite-0", 0, color));
    rom.set([0x18, 0x36, 0x2a], source[0]);
    const targets = ["lives-sprite", "overworld-sprite", "fall-sprite",
        ...[1, 2, 3, 4, 5].flatMap(bank => [0, 1, 2, 3, 4].map(set => `side-${bank}-sprite-${set}`))]
        .filter(id => id !== "side-1-sprite-0");
    const caveOverride = spritePaletteOffset("side-1-sprite-4", 0, 2);
    const otherSprite = spritePaletteOffset("side-2-sprite-0", 1, 1);
    rom[otherSprite] = 0x15;
    const patched = applyPaletteChanges(rom, { [source[0]]: 0x21, [caveOverride]: 0x11 });
    targets.forEach(id => {
        expect([1, 2, 3].map(color => patched[spritePaletteOffset(id, 0, color)]))
            .toEqual(id === "side-1-sprite-4" ? [0x21, 0x11, 0x2a] : [0x21, 0x36, 0x2a]);
    });
    for (const bank of [1, 2, 3, 4, 5]) {
        for (const set of [0, 1, 2, 3, 4]) {
            const offset = 0x10 + bank * 0x4000 + 0x9f + set * 16;
            expect(patched.slice(offset, offset + 3)).toEqual(
                Uint8Array.from(bank === 1 && set === 4 ? [0x21, 0x11, 0x2a] : [0x21, 0x36, 0x2a]));
        }
    }
    for (const offset of [0x1c464, 0x1c47c, 0x285a]) {
        expect(patched.slice(offset, offset + 3)).toEqual(Uint8Array.from([0x21, 0x36, 0x2a]));
    }
    expect(patched[otherSprite]).toBe(0x15);
    expect(rom[spritePaletteOffset("overworld-sprite", 0, 1)]).toBe(0);
    expect(applyPaletteChanges(rom, {})[spritePaletteOffset("side-1-sprite-4", 0, 1)]).toBe(0);
});
