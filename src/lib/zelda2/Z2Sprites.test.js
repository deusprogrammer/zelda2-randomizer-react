import { extractGraphics } from "./Z2Graphics";
import { createSideViewSpriteLayer, describeEntity, getSideViewEntities, getSpriteContext } from "./Z2Sprites";
import { drawMap } from "./Z2Utils";

const makeRom = () => {
    const rom = new Uint8Array(0x40010);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x12, 0]);
    return rom;
};
const write = (rom, bank, address, bytes) =>
    rom.set(bytes, 16 + bank * 0x4000 + address - (bank === 7 ? 0xc000 : 0x8000));
const level = (mapSetNumber = 0, levelElements = []) => ({
    mapSetNumber, levelElements,
    header: { backgroundPalette: 0, spritePalette: 0, groundTiles: 0, noCeiling: 1,
        widthOfLevelInScreens: 0, initialFloorPosition: 0 }
});
const enemy = (enemyNumber, x = 2, y = 7) => ({ enemyNumber, x, y });
const routine = (rom, bank, id, address, base = 0x9400) =>
    write(rom, bank, base + 0x165 + id * 2, [address & 255, address >> 8]);

test("decodes 8x16 sprites using tile bit zero for CHR half, transparency, palettes, and both flips", () => {
    const rom = makeRom();
    const graphics = extractGraphics(rom);
    const context = { chrBank: 2, palette: Array(16).fill(0x30) };
    context.palette[5] = 0x16;
    const offset = graphics.chrOffset + 2 * 0x2000;
    rom[offset + 0x1000 + 2 * 16] = 0x80;
    rom[offset + 0x1000 + 3 * 16 + 7] = 1;
    rom[offset + 4 * 16] = 0x40;
    const entities = [{ x: 0, y: 0, parts: [{ tile: 3, x: 0, y: 0, attributes: 1 },
        { tile: 3, x: 8, y: 0, attributes: 0xc1 }, { tile: 4, x: 16, y: 0, attributes: 0 }] }];
    const image = createSideViewSpriteLayer(graphics, context, entities, 24, 16);
    const pixel = (x, y) => [...image.pixels.slice((y * 24 + x) * 4, (y * 24 + x) * 4 + 4)];
    expect(pixel(0, 0)).toEqual([181, 49, 32, 255]);
    expect(pixel(7, 15)).toEqual([181, 49, 32, 255]);
    expect(pixel(8, 0)).toEqual([181, 49, 32, 255]);
    expect(pixel(15, 15)).toEqual([181, 49, 32, 255]);
    expect(pixel(17, 0)).toEqual([255, 254, 255, 255]);
    expect(pixel(1, 0)).toEqual([0, 0, 0, 0]);
});

test("clips sprites to room bounds without wrapping and respects OAM priority on overlap", () => {
    const rom = makeRom();
    const graphics = extractGraphics(rom);
    rom.fill(255, graphics.chrOffset, graphics.chrOffset + 8);
    const context = { chrBank: 0, palette: [0, 0x16, 0, 0, 0, 0x30] };
    const entities = [{ x: -7, y: -1, parts: [{ tile: 0, x: 0, y: 0, attributes: 0 }] },
        { x: 0, y: 0, parts: [{ tile: 0, x: 0, y: 0, attributes: 1 }] }];
    const image = createSideViewSpriteLayer(graphics, context, entities, 8, 8);
    expect([...image.pixels.slice(0, 4)]).toEqual([181, 49, 32, 255]);
    expect([...image.pixels.slice(4, 8)]).toEqual([255, 254, 255, 255]);
    expect(image.pixels).toHaveLength(8 * 8 * 4);
});

test("selects sprite palettes independently of the background and honors palace boss palette overrides", () => {
    const rom = makeRom();
    write(rom, 7, 0xcd2e, [10]);
    write(rom, 4, 0x80be, [0, 0x30, 0x16, 0x2a]);
    write(rom, 4, 0x84e4, [0, 0x12, 0x22, 0x32]);
    const room = level(6);
    room.header.spritePalette = 2;
    const context = getSpriteContext(extractGraphics(rom), room, "P4");
    expect(context).toMatchObject({ bank: 4, chrBank: 10, table: 0xa900 });
    expect(context.palette.slice(0, 4)).toEqual([0, 0x30, 0x16, 0x2a]);
    expect(context.palette.slice(12)).toEqual([0, 0x12, 0x22, 0x32]);
});

test("reads bank-specific drawing pointers, frame tiles and attributes rather than estimating from enemy names", () => {
    const rom = makeRom();
    routine(rom, 4, 24, 0x9e45, 0xa900);
    write(rom, 4, 0xa9ed, [0x80]);
    write(rom, 4, 0xaadc, [1, 3, 5, 7]);
    const { entities } = getSideViewEntities(extractGraphics(rom), level(6), [enemy(24)]);
    expect(entities[0]).toMatchObject({ x: 32, y: 145 });
    expect(entities[0].parts.map(p => [p.tile, p.x, p.y, p.attributes]))
        .toEqual([[1, 0, 0, 2], [3, 8, 0, 2], [5, 0, 16, 2], [7, 8, 16, 2]]);
});

test("uses bank-specific NPC frame and palette codes instead of combat-enemy attributes", () => {
    const rom = makeRom();
    routine(rom, 3, 13, 0x9ae8);
    write(rom, 3, 0x94e2, [0x18]);
    write(rom, 3, 0x9506, [0x82]);
    write(rom, 3, 0x95ec, [2, 4, 6, 8]);
    const { entities } = getSideViewEntities(extractGraphics(rom), level(4), [enemy(13)]);
    expect(entities[0].parts.map(p => p.tile)).toEqual([2, 4, 6, 8]);
    expect(entities[0].parts.every(p => p.attributes === 2)).toBe(true);
    expect(entities[0].name).toBe("Old woman");
});

test("uses the shared drawing table, spawn-Y lookup, vertical flips and mirrored second halves", () => {
    const rom = makeRom();
    routine(rom, 1, 4, 0xef91);
    routine(rom, 1, 7, 0xf17e);
    write(rom, 1, 0x94d9, [0xc0]);
    write(rom, 7, 0xee77, [0xb2, 0xb2]);
    write(rom, 7, 0xee67, [0x4e, 0x4e]);
    const { entities } = getSideViewEntities(extractGraphics(rom), level(), [enemy(4, 2, 0), enemy(7)]);
    expect(entities[0].y).toBe(17);
    expect(entities[0].parts.map(p => [p.tile, p.attributes])).toEqual([[0xb2, 3], [0xb2, 0x43]]);
    expect(entities[1].parts.map(p => [p.tile, p.attributes])).toEqual([[0x4e, 0x80], [0x4e, 0xc0]]);
});

test("reads collectible/key tile pairs from the ROM, suppresses blank halves and preserves item offsets", () => {
    const rom = makeRom();
    write(rom, 7, 0xee8f, [0x66, 0xf5]);
    const elements = [{ yPosition: 5, advanceCursor: 3, objectNumber: 15, collectableObjectNumber: 8,
        _metadata: { collectableObjectNumber: { offset: 0x1234 } } }];
    const { entities } = getSideViewEntities(extractGraphics(rom), level(5, elements));
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({ id: 8, x: 51, y: 81, offset: 0x1234,
        parts: [{ tile: 0x66, x: 0, y: 0, attributes: 1 }] });
    expect(describeEntity(entities[0])).toContain("ROM $1234");
});

test("collects items even if later terrain overlaps their cell and respects object stepping and seeks", () => {
    const elements = [{ yPosition: 14, advanceCursor: 2, objectNumber: 0 },
        { yPosition: 4, advanceCursor: 3, objectNumber: 15, collectableObjectNumber: 0 },
        { yPosition: 4, advanceCursor: 0, objectNumber: 0x21 }];
    expect(getSideViewEntities(null, level(0, elements), [], 0).entities).toHaveLength(0);
    const scene = getSideViewEntities(null, level(0, elements), [], 1);
    expect(scene.entities[0]).toMatchObject({ x: 563, y: 65, reason: "No ROM loaded." });
});

test("places only the last object-generated door/elevator in the dedicated slots, at ASM positions", () => {
    const rom = makeRom();
    const elements = [{ yPosition: 3, advanceCursor: 1, objectNumber: 5 },
        { yPosition: 6, advanceCursor: 2, objectNumber: 6 },
        { yPosition: 15, advanceCursor: 2, objectNumber: 0x50 }];
    const { entities } = getSideViewEntities(extractGraphics(rom), level(5, elements));
    expect(entities).toHaveLength(2);
    expect(entities[0]).toMatchObject({ name: "Locked door", x: 48, y: 128 });
    expect(entities[0].parts.map(p => [p.tile, p.y])).toEqual([[0x74, 0], [0x76, 16], [0x74, 32]]);
    expect(entities[1]).toMatchObject({ x: 84, y: 121 });
    expect(entities[1].parts.map(p => [p.x, p.y])).toEqual([[0, 0], [8, 0], [0, 40], [8, 40], [16, 0], [16, 40]]);
});

test("retains terrain under sprite-only objects, and does not add duplicate sprites for background statues", () => {
    const rom = makeRom();
    const graphics = extractGraphics(rom);
    const room = level(5, [{ yPosition: 8, advanceCursor: 1, objectNumber: 5 },
        { yPosition: 3, advanceCursor: 1, objectNumber: 9 }]);
    const tiles = drawMap(room, null, -1, graphics);
    expect(tiles[8 * 64 + 1]).toHaveProperty("spriteUnderlay");
    expect(getSideViewEntities(graphics, room).entities).toHaveLength(1);
});

test("preserves overlapping enemies, invalid IDs and spawn flags as individually inspectable records", () => {
    const rom = makeRom();
    const before = rom.slice();
    const graphics = extractGraphics(rom);
    const { entities } = getSideViewEntities(graphics, level(), [enemy(11), enemy(99, 2, 15)]);
    expect(entities).toHaveLength(2);
    expect(entities[0].reason).toMatch(/Invisible/);
    expect(entities[1].reason).toMatch(/outside/);
    expect(entities[1].y).toBe(145);
    expect(describeEntity(entities[1])).toMatch(/already spawned/);
    expect(rom).toEqual(before);
});
