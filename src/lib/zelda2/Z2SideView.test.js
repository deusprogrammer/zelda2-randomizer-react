import { extractGraphics, getSideViewTileCode } from "./Z2Graphics";
import { drawMap, extractBackMapData, getSideViewFallExits } from "./Z2Utils";

const write = (rom, bank, address, bytes) =>
    rom.set(bytes, 16 + bank * 0x4000 + address - (bank === 7 ? 0xc000 : 0x8000));
const makeGraphics = () => {
    const rom = new Uint8Array(0x40010);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x12, 0]);
    write(rom, 7, 0xc735, [
        0xc1, 0x83, 0xc1, 0x87, 0xc1, 0x8f, 0xc1, 0x9f,
        0xc1, 0xbf, 0xc1, 0x7f, 0xc3, 0xff, 0xc7, 0xff,
        0xe0, 0x03, 0xf0, 0x03, 0xf8, 0x03, 0xfc, 0x03,
        0xfe, 0x83, 0xff, 0xc3, 0xff, 0xe3, 0xff, 0xff
    ]);
    write(rom, 7, 0xc4a7, [0x40, 0x83, 0x84, 0x4c, 0x40, 0x40, 0x40, 0x40]);
    write(rom, 7, 0xc4af, [0, 0x90, 0xa0, 0x20, 0, 0, 0, 0]);
    for (let bank = 1; bank <= 5; bank++) {
        const table = bank < 3 ? 0x819b : bank === 3 ? 0x8643 : bank === 4 ? 0x8165 : 0x8177;
        const address = bank === 3 ? 0x861f : 0x8153;
        write(rom, bank, table, [address & 255, address & 255]);
        write(rom, bank, address, [0x40, 0x40, 0x54, 0x52, 0x40, 0x40, 0x55, 0x53, 0x53]);
    }
    return extractGraphics(rom);
};
const makeLevel = (mapSetNumber = 0, header = {}, levelElements = []) => ({
    mapSetNumber,
    header: { objectSet: 0, initialFloorPosition: 0, noCeiling: 0, groundTiles: 1, backMap: 0, ...header },
    levelElements
});
const command = (yPosition, advanceCursor, objectNumber) => ({ yPosition, advanceCursor, objectNumber });
const codes = (graphics, level, background, steps = -1) =>
    drawMap(level, background, steps, graphics).map((block, i) =>
        getSideViewTileCode(graphics, level, block, i % 64, Math.floor(i / 64)));
const at = (tiles, x, y) => tiles[y * 64 + x];
const column = (tiles, x) => Array.from({ length: 13 }, (_, y) => at(tiles, x, y));

test("resolves floor drops by source screen instead of the elevator direction", () => {
    const level = {
        ...makeLevel(7, { widthOfLevelInScreens: 3 }),
        exits: {
            leftExit: { mapNumber: 44, xCoord: 3 },
            downExit: { mapNumber: 0, xCoord: 0 },
            upExit: { mapNumber: 48, xCoord: 2 },
            rightExit: { mapNumber: 46, xCoord: 0 }
        }
    };
    const buffer = Array.from({ length: 64 * 13 }, () => ({ solid: true }));
    buffer[12 * 64 + 36] = { clear: true };
    buffer[12 * 64 + 37] = { clear: true };
    expect(getSideViewFallExits(level, buffer)).toEqual([
        { ...level.exits.upExit, screen: 2, slot: "upExit" }
    ]);
    buffer[12 * 64 + 50] = { breakable: true, solid: true };
    expect(getSideViewFallExits(level, buffer).map(exit => exit.screen)).toEqual([2, 3]);
    level.header.widthOfLevelInScreens = 1;
    expect(getSideViewFallExits(level, buffer)).toEqual([]);
});

test("does not offer drops through solid floors, hazards or absent connections", () => {
    const level = {
        ...makeLevel(7, { widthOfLevelInScreens: 3 }),
        exits: {
            leftExit: { mapNumber: 63, xCoord: 1 },
            downExit: { mapNumber: 0, xCoord: 0 },
            upExit: { mapNumber: 48, xCoord: 2 },
            rightExit: { mapNumber: 46, xCoord: 0 }
        }
    };
    const buffer = Array.from({ length: 64 * 13 }, () => ({ solid: true }));
    buffer[12 * 64] = null;
    buffer[12 * 64 + 16] = { clear: true };
    buffer[12 * 64 + 32] = { name: "lava" };
    buffer[12 * 64 + 48] = { name: "water" };
    expect(getSideViewFallExits(level, buffer)).toEqual([]);
    buffer[12 * 64 + 32] = { spriteUnderlay: { clear: true } };
    expect(getSideViewFallExits(level, buffer)[0].mapNumber).toBe(48);
});

test("decodes overlapping floor-mask windows and the bottom row into exactly 13 rows", () => {
    const graphics = makeGraphics();
    const level = makeLevel();
    const tiles = codes(graphics, level);
    expect(tiles).toHaveLength(64 * 13);
    expect(column(tiles, 0)).toEqual([0x55, ...Array(10).fill(0x40), 0x52, 0x53]);
    expect(column(tiles, 63)).toEqual(column(tiles, 0));
    const ceiling = codes(graphics, makeLevel(0, { initialFloorPosition: 8 }));
    expect(column(ceiling, 0)).toEqual([0x53, 0x55, ...Array(9).fill(0x40), 0x52, 0x53]);
    expect(column(codes(graphics, makeLevel(0, { initialFloorPosition: 15 })), 0)).toEqual(Array(13).fill(0x53));
});

test("terrain commands start at their column, persist, and honor the last command at the same column", () => {
    const graphics = makeGraphics();
    const level = makeLevel(0, {}, [
        command(13, 3, 15), command(13, 2, 15), command(13, 0, 0x80)
    ]);
    const tiles = codes(graphics, level);
    expect(at(tiles, 2, 5)).toBe(0x40);
    expect(column(tiles, 3)).toEqual(Array(13).fill(0x53));
    expect(column(tiles, 4)).toEqual(Array(13).fill(0x53));
    expect(column(tiles, 5)).toEqual([...Array(11).fill(0x40), 0x52, 0x53]);
    expect(column(tiles, 63)).toEqual(column(tiles, 5));
    const first = codes(graphics, level, null, 0);
    expect(column(first, 3)).toEqual(Array(13).fill(0x53));
    expect(column(first, 5)).toEqual(Array(13).fill(0x53));
    expect(codes(graphics, level, null, 1)).toEqual(first);
    expect(codes(graphics, level, null, 2)).toEqual(tiles);
});

test("stepping back before a terrain command restores the initial floor without changing completed rendering", () => {
    const graphics = makeGraphics();
    const level = makeLevel(0, {}, [command(14, 1, 0), command(13, 0, 15)]);
    const complete = codes(graphics, level);
    const before = codes(graphics, level, null, 0);
    expect(column(before, 16)).toEqual(column(before, 0));
    expect(column(complete, 16)).toEqual(Array(13).fill(0x53));
    expect(codes(graphics, level, null, 1)).toEqual(complete);
    expect(codes(graphics, level)).toEqual(complete);
});

test("screen seeks use the low two bits and object sizes do not advance the cursor", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 1, 0x81b9, [0x8c, 0x8d]);
    const tiles = codes(graphics, makeLevel(0, {}, [
        command(14, 6, 0), command(3, 2, 0x21), command(6, 0, 0x21)
    ]));
    expect([at(tiles, 34, 3), at(tiles, 35, 3), at(tiles, 34, 4)]).toEqual([0x8c, 0x8c, 0x8d]);
    expect(at(tiles, 36, 3)).toBe(0x40);
    expect(at(tiles, 34, 6)).toBe(0x8c);
});

test("objects overwrite in file order rather than putting every small object in front", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 1, 0x81cf, [0x61, 0x61]);
    const small = command(3, 0, 3);
    const large = command(3, 0, 0xd0);
    expect(at(codes(graphics, makeLevel(0, {}, [small, large])), 0, 3)).toBe(0x61);
    expect(at(codes(graphics, makeLevel(0, {}, [large, small])), 0, 3)).toBe(0x5b);
    expect(at(codes(graphics, makeLevel(0, {}, [small, large]), null, 0), 0, 3)).toBe(0x5b);
});

test("pits erase previous objects through the bottom, and tall pairs repeat only their body", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 1, 0x81d1, [0x4c, 0x4b]);
    const tiles = codes(graphics, makeLevel(0, {}, [
        command(3, 2, 0xe2), command(4, 0, 8)
    ]));
    expect(at(tiles, 2, 3)).toBe(0x4c);
    expect(column(tiles, 2).slice(4)).toEqual(Array(9).fill(0x40));
    const tree = codes(graphics, makeLevel(0, {}, [command(3, 2, 0xe2)]));
    expect(column(tree, 2).slice(3, 7)).toEqual([0x4c, 0x4b, 0x4b, 0x40]);
});

test.each([
    [1, 0, 0, 9, 0x83], [0, 1, 0, 10, 0x84], [1, 1, 0, 2, 0x4c], [0, 0, 1, 0, 0x40]
])("the three extra-layer header bits select one row (%i,%i,%i)", (bushes, grass, reserved1, row, tile) => {
    const graphics = makeGraphics();
    const tiles = codes(graphics, makeLevel(0, { noCeiling: 1, bushes, grass, reserved1 }));
    expect(at(tiles, 0, row)).toBe(tile);
    expect(at(tiles, 63, row)).toBe(tile);
    expect(tiles.filter(code => code === 0x83 || code === 0x84 || code === 0x4c)).toHaveLength(tile === 0x40 ? 0 : 64);
});

test("small outdoor objects use the correct IDs and two-tile cloud and Zelda widths", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 1, 0x8356, [0xc3, 0xc4]);
    const tiles = codes(graphics, makeLevel(0, {}, [
        command(3, 2, 6), command(5, 3, 9), command(7, 3, 10)
    ]));
    expect([at(tiles, 2, 3), at(tiles, 3, 3)]).toEqual([0x4e, 0x4f]);
    expect([at(tiles, 5, 5), at(tiles, 6, 5)]).toEqual([0xc2, 0xc3]);
    expect([at(tiles, 8, 7), at(tiles, 9, 7)]).toEqual([0xc2, 0xc4]);
});

test("town facades stop at row ten, doors occupy four rows, and windows repeat with gaps", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 3, 0x814b, [0x80]);
    write(graphics.rom, 3, 0x8150, [0x81]);
    write(graphics.rom, 3, 0x8394, [0x70, 0x71, 0x72, 0x73]);
    write(graphics.rom, 3, 0x8186, [0x86]);
    write(graphics.rom, 3, 0x8189, [0x87]);
    const tiles = codes(graphics, makeLevel(4, {}, [
        command(3, 2, 0x55), command(4, 1, 0xaf), command(7, 2, 0)
    ]));
    expect(at(tiles, 2, 10)).toBe(0x80);
    expect(at(tiles, 7, 10)).toBe(0x81);
    expect(at(tiles, 2, 11)).toBe(0x52);
    expect(column(tiles, 5).slice(7, 11)).toEqual([0x73, 0x72, 0x71, 0x70]);
    expect(column(tiles, 3).slice(4, 10)).toEqual([0x86, 0x87, 0x80, 0x86, 0x87, 0x80]);
    expect(at(tiles, 4, 4)).toBe(0x80);
});

test.each([[5, 6, 2], [6, 6, 2], [7, 6, 1], [7, 8, 2]])(
    "palace set %i object %i has bank-specific height %i", (set, object, height) => {
        const graphics = makeGraphics();
        const bank = set === 7 ? 5 : 4;
        write(graphics.rom, bank, (bank === 5 ? 0x818f : 0x817b) + (object - 1) * 2, [0x48, 0x4d]);
        const tiles = codes(graphics, makeLevel(set, {}, [command(3, 2, (object << 4) | 2)]));
        expect([at(tiles, 2, 3), at(tiles, 4, 3), at(tiles, 5, 3)]).toEqual([0x48, 0x48, 0x40]);
        expect(at(tiles, 2, 4)).toBe(height === 2 ? 0x4d : 0x40);
    }
);

test.each([[0, 10, 0x80, 0x89], [5, 11, 0x83, 0x84], [7, 10, 0x83, 0x84]])(
    "lava in set %i starts at row %i and reaches the bottom", (set, top, surface, body) => {
        const graphics = makeGraphics();
        const tiles = codes(graphics, makeLevel(set, {}, [command(15, 2, 0x22)]));
        expect(at(tiles, 2, top)).toBe(surface);
        expect(at(tiles, 4, 12)).toBe(body);
        expect(at(tiles, 5, top)).not.toBe(surface);
    }
);

test("background selectors are one-based, use the foreground bank/set, and do not recurse", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 2, 0x81b9, [0x8c, 0x8d]);
    write(graphics.rom, 2, 0x81d7, [0x52, 0x53]);
    const background = makeLevel(0, { backMap: 7, objectSet: 1, grass: 1 }, [command(3, 2, 0x21)]);
    const backMaps = [[], [background, null]];
    const level = makeLevel(3, { backMap: 1, initialFloorPosition: 8 });
    const tiles = codes(graphics, level, backMaps);
    expect(at(tiles, 2, 3)).toBe(0x52);
    expect(at(tiles, 2, 4)).toBe(0x53);
    expect(at(tiles, 2, 10)).toBe(0x40);
    expect(at(tiles, 2, 1)).toBe(0x55);
    expect(() => drawMap({ ...level, header: { ...level.header, backMap: 2 } }, backMaps)).toThrow(/Missing side-view background/);
});

test("background extraction keeps unused pointer slots empty without shifting selectors", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 2, 0x8002, [0x00, 0x90]);
    write(graphics.rom, 2, 0x9000, [4, 0, 0, 0]);
    const backgrounds = extractBackMapData(graphics.rom);
    expect(backgrounds).toHaveLength(5);
    expect(backgrounds[1][0]).toBeNull();
    expect(backgrounds[1][1]).toMatchObject({ mapSetNumber: 2, levelElements: [] });
    expect(backgrounds[1][2]).toBeNull();
});

test("objects crossing the buffer edges cannot wrap into unrelated columns or add rows", () => {
    const level = makeLevel(0, {}, [command(14, 3, 0), command(12, 15, 0x4f)]);
    const tiles = drawMap(level);
    expect(tiles).toHaveLength(64 * 13);
    expect(at(tiles, 63, 12)).toMatchObject({ kind: "large", originX: 63 });
    expect(at(tiles, 0, 12)?.kind).not.toBe("large");
});

test("East Hyrule palisades span the remaining screens with top/body columns", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 2, 0x81d1, [0x4c, 0x4b]);
    const tiles = codes(graphics, makeLevel(2, {}, [command(3, 4, 0x12)]));
    expect(column(tiles, 4).slice(3, 7)).toEqual([0x4c, 0x4b, 0x4b, 0x40]);
    expect(column(tiles, 63).slice(3, 7)).toEqual([0x4c, 0x4b, 0x4b, 0x40]);
    expect(at(tiles, 3, 3)).toBe(0x40);
});

test("outdoor cactus commands grow upward from row nine instead of creating lava", () => {
    const graphics = makeGraphics();
    const tiles = codes(graphics, makeLevel(0, {}, [command(15, 2, 0x32), command(15, 3, 0x41)]));
    expect(column(tiles, 2).slice(6, 11)).toEqual([0x40, 0x46, 0x47, 0x47, 0x40]);
    expect(column(tiles, 5).slice(7, 11)).toEqual([0x40, 0x48, 0x49, 0x40]);
});

test("town portal masks leave existing tiles visible and water starts below the grass", () => {
    const graphics = makeGraphics();
    write(graphics.rom, 3, 0x81fc, Array(27).fill(0x44));
    write(graphics.rom, 3, 0x8216, [0xd1]);
    const tiles = codes(graphics, makeLevel(4, {}, [
        command(2, 2, 0xf2), command(15, 0, 0), command(15, 4, 0x72)
    ]));
    expect(at(tiles, 2, 2)).toBe(0xd1);
    expect(at(tiles, 3, 2)).toBe(0x98);
    expect(at(tiles, 3, 3)).toBe(0x40);
    expect([at(tiles, 6, 10), at(tiles, 6, 11), at(tiles, 6, 12)]).toEqual([0x40, 0x40, 0x92]);
    expect(at(tiles, 9, 12)).toBe(0x53);
});
