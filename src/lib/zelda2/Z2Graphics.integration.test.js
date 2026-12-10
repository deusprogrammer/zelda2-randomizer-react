import fs from "fs";
import { parse } from "../Z2Parser";
import { createOverworldAtlas, createSideViewAtlas, getSideViewTileCode } from "./Z2Graphics";
import { drawMap, getSideViewFallExits } from "./Z2Utils";
import { createSideViewSpriteLayer, getSideViewEntities } from "./Z2Sprites";

// Opt-in local validation; no game data is bundled with the test suite.
const testRom = process.env.Z2_TEST_ROM ? test : test.skip;
testRom("finds the Great Palace room 45 hidden-floor connection to room 48", () => {
    const rom = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const { graphics, sideViewMaps, backMaps } = parse(rom);
    const level = sideViewMaps[7][45];
    expect(level.exits.downExit.mapNumber).toBe(0);
    expect(getSideViewFallExits(level, drawMap(level, backMaps, -1, graphics))).toEqual([
        expect.objectContaining({ screen: 2, slot: "upExit", mapNumber: 48, xCoord: 2 })
    ]);
});

testRom("renders graphics for every parsed room in a user-supplied local ROM", () => {
    const rom = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const before = rom.slice();
    const data = parse(rom);
    expect(createOverworldAtlas(data.graphics).pixels.some(value => value > 0)).toBe(true);
    let rooms = 0;
    let sprites = 0;
    data.sideViewMaps.forEach(levels => levels.forEach(level => {
        const atlas = createSideViewAtlas(data.graphics, level);
        expect(atlas.pixels.length).toBe(256 * 256 * 4);
        const tiles = drawMap(level, data.backMaps, -1, data.graphics);
        expect(tiles).toHaveLength(64 * 13);
        tiles.forEach((block, i) => {
            const code = getSideViewTileCode(data.graphics, level, block, i % 64, Math.floor(i / 64));
            expect(code === null || (Number.isInteger(code) && code >= 0 && code <= 255)).toBe(true);
        });

        const scene = getSideViewEntities(data.graphics, level, level.enemyData?.enemies || []);
        scene.entities.forEach(entity => {
            expect(Number.isFinite(entity.x) && Number.isFinite(entity.y)).toBe(true);
            expect(entity.parts?.length > 0 || !!entity.reason).toBe(true);
            entity.parts?.forEach(part => {
                expect(Number.isInteger(part.tile) && part.tile >= 0 && part.tile <= 255).toBe(true);
                sprites++;
            });
        });
        const overlay = createSideViewSpriteLayer(data.graphics, scene.context, scene.entities,
            (level.header.widthOfLevelInScreens + 1) * 256);
        expect(overlay.pixels).toHaveLength(overlay.width * 208 * 4);
        rooms++;
    }));
    expect(rooms).toBeGreaterThan(400);
    expect(sprites).toBeGreaterThan(0);
    expect(rom).toEqual(before);
});

testRom("resolves representative combatants, NPCs and objects in every drawing bank", () => {
    const rom = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const { graphics, sideViewMaps } = parse(rom);
    const expected = [
        [0, [0, 1, 2, 3, 4, 5, 6, 7, 10, 13, 14, 16, 17, 18, 19, 20, 23, 25, 28, 30, 31, 32, 34]],
        [2, [0, 3, 4, 6, 7, 10, 13, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]],
        [4, [0, 1, 2, 3, 4, 6, 7, 8, 13, 14, 15, 16, 17, 22, 24, 30]],
        [5, [0, 1, 2, 3, 4, 6, 7, 9, 10, 12, 13, 14, 16, 17, 19, 24, 28, 29, 30, 31, 35]],
        [6, [0, 1, 2, 3, 4, 6, 7, 9, 12, 13, 14, 17, 19, 24, 28, 29, 30, 31, 35]],
        [7, [0, 1, 2, 3, 4, 6, 7, 10, 16, 17, 18, 19, 20, 21, 22, 25, 26, 29]]
    ];
    expected.forEach(([mapSet, ids]) => {
        const enemies = ids.map(enemyNumber => ({ enemyNumber, x: 2, y: 7 }));
        const scene = getSideViewEntities(graphics, { ...sideViewMaps[mapSet][0], levelElements: [] }, enemies);
        const unresolved = scene.entities.filter(e => !e.parts).map(e => `${mapSet}:${e.id} ${e.reason}`);
        expect(unresolved).toEqual([]);
    });
});
