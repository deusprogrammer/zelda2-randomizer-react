import fs from "fs";
import { parse } from "../Z2Parser";
import { ROM } from "./ROM";
import { generateEnemyTestRom, createTestHubs } from "./EnemyTestRom";
import { enemyLevelsFromRom, randomizeEnemyLevels } from "../zelda2/Z2Enemies";
import { CONTINENT_EXIT_MAPPINGS } from "../zelda2/Z2MemoryMappings";
import { randomSeed } from "./util";

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;
const readRom = () => new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
const offsets = data => {
    const records = data.enemyData.flatMap(maps => maps.flatMap(list => [...list.enemies, ...(list.strongEnemies || [])]));
    return new Set(records.flatMap(enemy => [enemy._metadata.y.offset, enemy._metadata.enemyNumber.offset]));
};

testRom("enemy-only writes stay inside verified records across seeds, including legacy phantom-list input", () => {
    const original = readRom();
    const source = parse(original);
    const allowed = offsets(source);
    for (const seed of [0, 1, 1234, 5678, 0xffffffff]) {
        const writer = new ROM(original.slice());
        const levels = randomizeEnemyLevels(enemyLevelsFromRom(writer.romData), randomSeed(seed));
        // Old generated templates contained 106 bogus records in this unused room.
        levels["2:21"].enemies.push({
            mapSet: 2, mapNumber: 21, enemyNumber: 4, y: 1,
            _metadata: {y: {offset: 0xa5a5}, enemyNumber: {offset: 0xa5a6}}
        });
        writer.patchEnemies(levels);
        let changed = 0;
        writer.rom.forEach((value, i) => {
            if (value !== original[i]) {
                expect(allowed.has(i)).toBe(true);
                changed++;
            }
        });
        expect(changed).toBeGreaterThan(300);
        expect(writer.rom.slice(0xa5a4, 0xa679)).toEqual(original.slice(0xa5a4, 0xa679));
        const written = new Map();
        Object.values(levels).forEach(({enemies}) => enemies.forEach(enemy => {
            if (enemy.mapSet === 2 && enemy.mapNumber === 21) return;
            const offset = enemy._metadata.y.offset;
            expect(writer.rom[offset] >> 4).toBe(enemy.y);
            expect(writer.rom[offset + 1] & 63).toBe(enemy.enemyNumber);
            if (written.has(offset)) expect(written.get(offset)).toEqual([enemy.y, enemy.enemyNumber]);
            written.set(offset, [enemy.y, enemy.enemyNumber]);
        }));
    }
    expect(readRom()).toEqual(original);
});

testRom("test ROM round-trips every hub and preserves room geometry, routing, CHR and original ROM bytes", () => {
    const original = readRom();
    const before = original.slice();
    const source = parse(original);
    const {rom, entrances} = generateEnemyTestRom(original, 1234);
    expect(rom).toEqual(generateEnemyTestRom(original, 1234).rom);
    const different = generateEnemyTestRom(original, 5678).rom;
    const allowed = offsets(source);
    let variations = 0;
    different.forEach((value, i) => {
        if (value !== rom[i]) {
            expect(allowed.has(i)).toBe(true);
            variations++;
        }
    });
    expect(variations).toBeGreaterThan(300);
    const result = parse(rom);
    const {maps} = createTestHubs();
    result.overworld.forEach((world, continent) => {
        const tiles = world.spriteMap.flatMap(({length, type}) => Array(length + 1).fill(type));
        expect(tiles.slice(0, 4800)).toEqual(maps[continent]);
    });
    entrances.forEach(({locationKey, continent, x, y}) => {
        const location = result.overworld[continent].locations[locationKey];
        const previous = source.overworld[continent].locations[locationKey];
        expect(location).toMatchObject({x, y, passThrough: 0});
        ["mapNumber", "mapSet", "continent", "hPosEnt", "caveSeg", "rightEnt", "fallInto"].forEach(field =>
            expect(location[field]).toBe(previous[field]));
        if (CONTINENT_EXIT_MAPPINGS[locationKey]) {
            expect(rom[CONTINENT_EXIT_MAPPINGS[locationKey].x]).toBe(x);
            expect(rom[CONTINENT_EXIT_MAPPINGS[locationKey].y]).toBe(y);
        }
    });
    source.sideViewMaps.forEach((maps, set) => maps.forEach((level, number) => {
        const after = result.sideViewMaps[set][number];
        expect(after.header).toEqual(level.header);
        expect(after.levelElements).toEqual(level.levelElements);
        expect(after.exits).toEqual(level.exits);
    }));
    expect(rom.slice(0x20010)).toEqual(original.slice(0x20010));
    expect(original).toEqual(before);
    expect(rom.length).toBe(original.length);
    expect(result.isExtendedRom).toBe(true);
    expect(result.enemyData[2][21].enemies).toEqual([]);
});
