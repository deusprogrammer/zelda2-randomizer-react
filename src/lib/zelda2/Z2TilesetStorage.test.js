import { CHR_OFFSET, CHR_SIZE } from "./Z2Tiles";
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
    expect(parseTilesetFile("hack.nes", rom)).toEqual({ name: "hack", chr: chr() });
});

test("rejects files that are not tilesets", () => {
    expect(() => parseTilesetFile("x.chr", new Uint8Array(100))).toThrow("Unsupported tileset file");
    const wrong = ascii(JSON.stringify({ format: "other" }));
    expect(() => parseTilesetFile("x.json", wrong)).toThrow("not a Zelda II Randomizer tileset");
});
