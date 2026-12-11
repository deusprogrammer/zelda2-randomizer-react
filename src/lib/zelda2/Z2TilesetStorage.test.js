import { applyTileset, CHR_OFFSET, CHR_SIZE, spritePaletteOffset } from "./Z2Tiles";
import { deleteTileset, exportTilesetJson, listTilesets, loadTileset, parseTilesetFile, saveTileset,
    SELECTED_TILESET_KEY } from "./Z2TilesetStorage";

const ascii = text => Uint8Array.from(text, character => character.charCodeAt(0));
const chr = () => Uint8Array.from({ length: CHR_SIZE }, (_, i) => (i * 31) & 255);

beforeEach(() => localStorage.clear());

test("saves, renames, loads and deletes tilesets", () => {
    const entry = saveTileset({ name: "  Link Recolor ", chr: chr(), modifiedTiles: 3 });
    expect(listTilesets()).toEqual([expect.objectContaining({ id: entry.id, name: "Link Recolor", modifiedTiles: 3 })]);
    const updated = saveTileset({ id: entry.id, name: "Renamed", chr: chr() });
    expect(updated.id).toBe(entry.id);
    expect(listTilesets()).toHaveLength(1);
    expect(loadTileset(entry.id).chr).toEqual(chr());
    localStorage.setItem(SELECTED_TILESET_KEY, entry.id);
    deleteTileset(entry.id);
    expect(listTilesets()).toEqual([]);
    expect(loadTileset(entry.id)).toBeNull();
    expect(localStorage.getItem(SELECTED_TILESET_KEY)).toBeNull();
});

test("leaves the library unchanged when storage is full", () => {
    const entry = saveTileset({ name: "Kept", chr: chr() });
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
    });
    expect(() => saveTileset({ name: "New", chr: chr() })).toThrow("full");
    jest.restoreAllMocks();
    expect(listTilesets().map(item => item.id)).toEqual([entry.id]);
});

test("imports exported JSON, raw CHR and NES ROMs", () => {
    const json = ascii(exportTilesetJson({ name: "Shared", chr: chr() }));
    expect(parseTilesetFile("shared.z2tiles.json", json)).toEqual({ name: "Shared", chr: chr() });
    expect(parseTilesetFile("art.chr", chr())).toEqual({ name: "art", chr: chr() });
    const rom = new Uint8Array(CHR_OFFSET + CHR_SIZE);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x10]);
    rom.set(chr(), CHR_OFFSET);
    const importedRom = parseTilesetFile("hack.nes", rom);
    expect(importedRom).toEqual({ name: "hack", chr: chr(), paletteChanges: expect.any(Object) });
    expect(importedRom.paletteChanges[spritePaletteOffset("side-1-sprite-0", 0, 1)]).toBe(0);
});

test("saves and exports palette changes, while old tilesets remain compatible", () => {
    const offset = spritePaletteOffset("side-1-sprite-0", 0, 1);
    const paletteChanges = { [offset]: 0x21 };
    const entry = saveTileset({ name: "Recolored", chr: chr(), paletteChanges });
    expect(loadTileset(entry.id).paletteChanges).toEqual(paletteChanges);
    const imported = parseTilesetFile("recolored.json", ascii(exportTilesetJson(loadTileset(entry.id))));
    expect(imported.paletteChanges).toEqual(paletteChanges);
    const rom = new Uint8Array(CHR_OFFSET + CHR_SIZE);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x10]);
    const patched = applyTileset(rom, imported);
    expect(patched[offset]).toBe(0x21);
    expect(rom[offset]).toBe(0);
    expect(parseTilesetFile("roundtrip.nes", patched).paletteChanges[offset]).toBe(0x21);
    const old = parseTilesetFile("old.json", ascii(exportTilesetJson({ name: "Old", chr: chr() })));
    expect(applyTileset(rom, old)[offset]).toBe(0);
});

test("rejects malformed or non-palette ROM patches", () => {
    const offset = spritePaletteOffset("side-1-sprite-0", 0, 1);
    for (const paletteChanges of [{ 0: 1 }, { [offset]: 64 }, { [`0${offset}`]: 1 }, [], null]) {
        expect(() => exportTilesetJson({ name: "Bad", chr: chr(), paletteChanges })).toThrow("palette");
    }
    const document = { format: "z2r-tileset", version: 2, name: "Bad", chr: btoa("x"), paletteChanges: { 0: 1 } };
    expect(() => parseTilesetFile("bad.json", ascii(JSON.stringify(document)))).toThrow("palette");
});

test("existing tilesets recolor the lives screen and explicit lives colors survive ROM import", () => {
    const rom = new Uint8Array(CHR_OFFSET + CHR_SIZE);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x10]);
    const source = spritePaletteOffset("side-1-sprite-0", 0, 1);
    const lives = spritePaletteOffset("lives-sprite", 0, 1);
    rom[lives] = 0x18;
    const entry = saveTileset({ name: "Existing", chr: chr(), paletteChanges: { [source]: 0x21 } });
    expect(applyTileset(rom, loadTileset(entry.id))[lives]).toBe(0x21);
    const patched = applyTileset(rom, { chr: chr(), paletteChanges: { [source]: 0x21, [lives]: 0x18 } });
    const imported = parseTilesetFile("palette.nes", patched);
    expect(applyTileset(rom, imported)[lives]).toBe(0x18);
    expect(parseTilesetFile("palette.json", ascii(exportTilesetJson(imported))).paletteChanges[lives]).toBe(0x18);
    const linkedRom = applyTileset(rom, loadTileset(entry.id));
    const linkedImport = parseTilesetFile("linked.nes", linkedRom);
    expect(linkedImport.paletteChanges[lives]).toBeUndefined();
    linkedImport.paletteChanges[source] = 0x22;
    expect(applyTileset(rom, linkedImport)[lives]).toBe(0x22);
});

test("ROM imports retain differing Link colors and relink matching gameplay palettes", () => {
    const rom = new Uint8Array(CHR_OFFSET + CHR_SIZE);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x10]);
    const source = spritePaletteOffset("side-1-sprite-0", 0, 1);
    const east = spritePaletteOffset("side-2-sprite-2", 0, 1);
    const cave = spritePaletteOffset("side-1-sprite-4", 0, 1);
    const overworld = spritePaletteOffset("overworld-sprite", 0, 1);
    rom[source] = rom[east] = rom[overworld] = 0x18;
    rom[cave] = 0x01;
    const imported = parseTilesetFile("imported.nes", rom);
    expect(imported.paletteChanges[east]).toBeUndefined();
    expect(imported.paletteChanges[overworld]).toBeUndefined();
    expect(imported.paletteChanges[cave]).toBe(0x01);
    imported.paletteChanges[source] = 0x21;
    const patched = applyTileset(rom, imported);
    expect([patched[east], patched[overworld], patched[cave]]).toEqual([0x21, 0x21, 0x01]);
    delete imported.paletteChanges[cave];
    expect(applyTileset(rom, imported)[cave]).toBe(0x21);
});

test("rejects files that are not tilesets", () => {
    expect(() => parseTilesetFile("x.chr", new Uint8Array(100))).toThrow("Unsupported tileset file");
    const wrong = ascii(JSON.stringify({ format: "other" }));
    expect(() => parseTilesetFile("x.json", wrong)).toThrow("not a Zelda II Randomizer tileset");
});
