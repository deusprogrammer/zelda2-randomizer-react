import fs from "fs";
import { enemyDataStart, enemyFitsTerrain, enemyLevelsFromRom, ENEMY_SPAWN_Y, isCeilingHanger, randomizeEnemyLevels,
    readEnemyList, replacementY } from "./Z2Enemies";
import { enemyTerrainFromRom } from "./Z2EnemyTerrain";
import { ENEMY_POINTER_BANK_OFFSETS1, ENEMY_POINTER_BANK_OFFSETS2 } from "./Z2MemoryMappings";
import { ENEMY_MAPPINGS, ENEMY_RANDO_EXCLUSIONS } from "./Z2Data";
import { extractMapEnemyData } from "./Z2Utils";
import { ROM } from "../rando/ROM";
import { randomSeed } from "../rando/util";
import { difficultyWindow, ENEMY_DIFFICULTY } from "./Z2EnemyDifficulty";
import { enemyRoomProgress } from "./Z2EnemyProgress";

const makeRom = () => {
    const rom = new Uint8Array(0x40010);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x12, 0]);
    ENEMY_POINTER_BANK_OFFSETS1.forEach(table => {
        for (let room = 0; room < 63; room++) rom.set([0, 0x70], table + room * 2);
    });
    ENEMY_POINTER_BANK_OFFSETS2.filter((_, i) => i !== 2 && i !== 4).forEach(table => {
        for (let room = 0; room < 63; room++) rom.set([0, 0x71], table + room * 2);
    });
    [0, 2, 4, 5, 7].forEach(set => {
        rom[enemyDataStart(set)] = 1;
        rom[enemyDataStart(set) + 0x100] = 1;
    });
    rom.set([3, 0x59, 0x94], enemyDataStart(0));
    return rom;
};
const makeEnemy = (enemyNumber = 0x14, y = 5, mapSet = 0, mapNumber = 0, relativeOffset = 1) => ({
    enemyNumber, y, mapSet, mapNumber, x: 41, xLower: 9, xUpper: 2,
    _metadata: {
        y: {offset: enemyDataStart(mapSet) + relativeOffset},
        enemyNumber: {offset: enemyDataStart(mapSet) + relativeOffset + 1}
    }
});

test("rankings cover every eligible enemy exactly once in each active map set", () => {
    [0, 1, 2, 3, 5, 6, 7].forEach(set => {
        const ranked = ENEMY_DIFFICULTY[set].flat().sort((a, b) => a - b);
        const eligible = Object.keys(ENEMY_MAPPINGS[set]).map(Number)
            .filter(id => !ENEMY_RANDO_EXCLUSIONS[set].includes(id)).sort((a, b) => a - b);
        expect(ranked).toEqual(eligible);
    });
});

test("difficulty windows follow the documented thresholds", () => {
    expect([0, 0.199, 0.2, 0.4, 0.6, 0.8, 1].map(difficultyWindow)).toEqual([
        { min: 1, max: 1 }, { min: 1, max: 1 }, { min: 1, max: 2 },
        { min: 1, max: 3 }, { min: 2, max: 4 }, { min: 3, max: 5 }, { min: 3, max: 5 }
    ]);
    expect(() => difficultyWindow(-1)).toThrow(/Invalid/);
});

test("smoothing uses the earliest mapped stage for shared records", () => {
    const enemy = makeEnemy();
    const levels = { "0:0": { enemies: [enemy] }, "0:1": { enemies: [{ ...enemy, mapNumber: 1 }] } };
    randomizeEnemyLevels(levels, () => 0.99, { progress: new Map([["0:0", 1], ["0:1", 0]]) });
    const first = levels["0:0"].enemies[0], second = levels["0:1"].enemies[0];
    expect(ENEMY_DIFFICULTY[0][0]).toContain(first.enemyNumber);
    expect(second.enemyNumber).toBe(first.enemyNumber);
});

test("late locations draw from tiers three through five", () => {
    const levels = { "0:0": { enemies: [makeEnemy()] } };
    randomizeEnemyLevels(levels, () => 0, { progress: new Map([["0:0", 1]]) });
    expect(ENEMY_DIFFICULTY[0].slice(2).flat()).toContain(levels["0:0"].enemies[0].enemyNumber);
});

test("smoothing expands to the nearest compatible tier when the window cannot fit", () => {
    const levels = { "2:0": { enemies: [makeEnemy(0x1a, 7, 2)] } };
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        randomizeEnemyLevels(levels, () => 0, { progress: new Map([["2:0", 0]]) });
        expect(ENEMY_DIFFICULTY[2][3]).toContain(levels["2:0"].enemies[0].enemyNumber);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("windows expanded"));
    } finally {
        warn.mockRestore();
    }
});

test("maps linked rooms and shuffled palace rooms to the earliest reachable stage", () => {
    const graph = {
        a: { mappedLocation: "CAVE", difficultyStage: 0 },
        b: { mappedLocation: "P1", difficultyStage: 2 },
        c: { mappedLocation: "P2", difficultyStage: 1 }
    };
    const metadata = { CAVE: { worldNumber: 0 }, P1: {}, P2: {} };
    const sideViewMaps = Array.from({ length: 8 }, () => []);
    sideViewMaps[0][4] = { exits: { rightExit: { mapNumber: 5, xCoord: 0 } } };
    sideViewMaps[0][5] = { exits: {} };
    const rom = { sideViewMaps, overworld: [{ locations: { CAVE: { mapSet: 0, mapNumber: 4 } } }] };
    const palaces = new Map([["P1", { rooms: [9, 10] }], ["P2", { rooms: [10, 11] }]]);
    expect([...enemyRoomProgress(graph, metadata, rom, palaces)]).toEqual([
        ["0:4", 0], ["0:5", 0], ["5:9", 1], ["5:10", 0.5], ["5:11", 0.5]
    ]);
});

test("validates RAM pointers, pair framing and the full copied enemy block", () => {
    const rom = makeRom();
    const table = ENEMY_POINTER_BANK_OFFSETS1[1] + 21 * 2;
    rom.set([0xf4, 0x8c], table);
    expect(readEnemyList(rom, 2, 21).invalidReason).toMatch(/outside/);
    rom.set([0xff, 0x73], table);
    rom[enemyDataStart(2) + 0x3ff] = 3;
    expect(readEnemyList(rom, 2, 21).invalidReason).toMatch(/length/);
    rom.set([0, 0x70], table);
    rom[enemyDataStart(2)] = 4;
    expect(readEnemyList(rom, 2, 21).invalidReason).toMatch(/length/);
    rom[enemyDataStart(2)] = 3;
    expect(readEnemyList(rom, 2, 21).invalidReason).toBeNull();
    rom.set([0xfe, 0x73], table);
    rom[enemyDataStart(2) + 0x3fe] = 1;
    expect(readEnemyList(rom, 2, 21).invalidReason).toBeNull();
});

test("does not decode phantom enemies from an invalid unused room", () => {
    const rom = makeRom();
    rom.set([0xf4, 0x8c], ENEMY_POINTER_BANK_OFFSETS1[1] + 42);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        const lists = extractMapEnemyData(rom);
        expect(lists[2][21].enemies).toEqual([]);
        expect(lists[2][21].invalidReason).toMatch(/outside/);
        expect(lists[0][0].enemies[0]).toMatchObject({enemyNumber: 0x14, y: 5, x: 41});
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("2:21"));
    } finally {
        warn.mockRestore();
    }
});

test("uses pixel heights instead of assuming uniformly spaced spawn indices", () => {
    expect(replacementY(1, 1, 3)).toBe(0);
    expect(replacementY(1, 1, 2)).toBeNull(); // $40 has no entry in the game's table.
    expect(replacementY(0, 1, 2)).toBeNull();
    expect(replacementY(7, 2, 1)).toBeNull();
    expect(replacementY(3, 2, 1)).toBe(4);
    expect(replacementY(11, 2, 1)).toBe(12);
    expect(replacementY(5, 0, 0)).toBe(5);
    expect(replacementY(5, 0, 1)).toBeNull();
    expect(replacementY(5, 1, 0)).toBeNull();
    expect(() => replacementY(-1, 1, 1)).toThrow(/Invalid/);
});

test("rolls once per physical enemy and keeps aliases, names and numeric IDs consistent", () => {
    const a = makeEnemy();
    const levels = {"0:0": {enemies: [a]}, "0:1": {enemies: [{...a, mapNumber: 1}]}};
    const rng = jest.fn(() => 0.5);
    randomizeEnemyLevels(levels, rng);
    expect(rng).toHaveBeenCalledTimes(1);
    const [first, second] = Object.values(levels).map(l => l.enemies[0]);
    expect(first.enemyNumber).toBe(second.enemyNumber);
    expect(first.y).toBe(second.y);
    expect(typeof first.enemyNumber).toBe("number");
    expect(first.name).toBe(ENEMY_MAPPINGS[0][first.enemyNumber].name);
});

test("preserves protected string IDs, towns and records outside the enemy block", () => {
    const invalid = {...makeEnemy(), _metadata: {y: {offset: 0xa5a5}, enemyNumber: {offset: 0xa5a6}}};
    const levels = {test: {enemies: [makeEnemy("0"), makeEnemy(5, 5, 4), invalid]}};
    const before = JSON.parse(JSON.stringify(levels));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        randomizeEnemyLevels(levels, () => 0.99);
        randomizeEnemyLevels(levels, () => 0.5);
        expect(levels).toEqual(before);
        expect(warn).toHaveBeenCalled();
    } finally {
        warn.mockRestore();
    }
});

test("all banks and spawn indices retain flags and exactly encodable, foot-aligned positions across seeds", () => {
    for (let seed = 0; seed < 100; seed++) {
        const levels = {};
        for (let set = 0; set < 8; set++) {
            levels[set] = {enemies: []};
            Object.keys(ENEMY_MAPPINGS[set]).map(Number).forEach(id => {
                for (let y = 0; y < 16; y++) {
                    if (ENEMY_RANDO_EXCLUSIONS[set].includes(id)) continue;
                    levels[set].enemies.push(makeEnemy(id, y, set, 0, levels[set].enemies.length * 2 + 1));
                }
            });
        }
        const before = JSON.parse(JSON.stringify(levels));
        Object.entries(levels).forEach(([set, level]) => randomizeEnemyLevels({[set]: level}, randomSeed(seed)));
        Object.values(levels).forEach((level, set) => level.enemies.forEach((enemy, index) => {
            const original = before[set].enemies[index];
            expect(enemy.y & 8).toBe(original.y & 8);
            expect(enemy.y).toBeGreaterThanOrEqual(0);
            expect(enemy.y).toBeLessThan(16);
            expect(ENEMY_RANDO_EXCLUSIONS[set]).not.toContain(enemy.enemyNumber);
            const from = ENEMY_MAPPINGS[set][original.enemyNumber].height;
            const to = ENEMY_MAPPINGS[set][enemy.enemyNumber].height;
            if (from === 0) expect(to).toBe(0);
            else expect(ENEMY_SPAWN_Y[enemy.y & 7] + to * 16).toBe(ENEMY_SPAWN_Y[original.y & 7] + from * 16);
        }));
    }
});

test("ROM writes preserve X bits and reject invalid fields or conflicting aliases before writing", () => {
    const rom = makeRom();
    const writer = new ROM(rom);
    const levels = enemyLevelsFromRom(writer.romData);
    randomizeEnemyLevels(levels, randomSeed(1234));
    writer.patchEnemies(levels);
    const start = enemyDataStart(0) + 1;
    expect(rom[start] & 15).toBe(9);
    expect(rom[start + 1] & 0xc0).toBe(0x80);
    const before = rom.slice();
    levels["0:0"].enemies[0].y = -1;
    expect(() => writer.patchEnemies(levels)).toThrow(/Invalid enemy/);
    expect(rom).toEqual(before);
    levels["0:0"].enemies[0].y = levels["0:1"].enemies[0].y;
    levels["0:0"].enemies[0].enemyNumber = 64;
    expect(() => writer.patchEnemies(levels)).toThrow(/Invalid enemy/);
    levels["0:0"].enemies[0].enemyNumber = 1;
    levels["0:1"].enemies[0].enemyNumber = 2;
    expect(() => writer.patchEnemies(levels)).toThrow(/Conflicting/);
    expect(rom).toEqual(before);
});

test("overworld strong-encounter lists after the weak list are read, randomized and patched", () => {
    const rom = makeRom();
    // Weak list [Orange Moblin] at $7000, strong list [Red Moblin, Blue Moblin] right after it.
    rom.set([5, 0x59, 0x95, 0x5c, 0x96], enemyDataStart(0) + 3);
    const strongStart = enemyDataStart(0) + 4;
    const writer = new ROM(rom);
    const lists = writer.romData.enemyData;
    expect(lists[0][0].strongEnemies.map(enemy => enemy.enemyNumber)).toEqual([0x15, 0x16]);
    expect(lists[2][0].strongEnemies).toEqual([]);
    expect(lists[5][0].strongEnemies).toEqual([]);

    const levels = enemyLevelsFromRom(writer.romData);
    expect(levels["0:0"].enemies.map(enemy => !!enemy.strongEncounter)).toEqual([false, true, true]);
    let changed = false;
    for (let seed = 1; seed <= 20 && !changed; seed++) {
        const randomized = randomizeEnemyLevels(enemyLevelsFromRom(writer.romData), randomSeed(seed));
        const strong = randomized["0:0"].enemies.filter(enemy => enemy.strongEncounter);
        if (strong.some(enemy => enemy.enemyNumber !== 0x15 && enemy.enemyNumber !== 0x16)) {
            writer.patchEnemies(randomized);
            expect([rom[strongStart + 1] & 0x3f, rom[strongStart + 3] & 0x3f])
                .toEqual(strong.map(enemy => enemy.enemyNumber));
            expect(rom[strongStart + 1] & 0xc0).toBe(0x80);
            changed = true;
        }
    }
    expect(changed).toBe(true);
});

test("ROM writer refuses offsets not belonging to the claimed verified list", () => {
    const writer = new ROM(makeRom());
    const enemy = makeEnemy();
    enemy._metadata.y.offset += 2;
    enemy._metadata.enemyNumber.offset += 2;
    expect(() => writer.patchEnemies({test: {enemies: [enemy]}})).toThrow(/unverified/);
});

const gridOf = rows => ({
    width: rows[0].length,
    height: rows.length,
    solid: (col, row) => rows[row][col] === "#"
});

test("an enemy fits when its body is clear, or clear after the engine lifts its feet out of the floor", () => {
    // Spawn index 7 puts the body's top on row 9; index 4 on row 6.
    const floorAt10 = gridOf([...Array(10).fill("."), "#", "#", "#"]);
    expect(enemyFitsTerrain(floorAt10, 0, 7, 1)).toBe(true);
    expect(enemyFitsTerrain(floorAt10, 0, 7, 2)).toBe(true);
    expect(enemyFitsTerrain(floorAt10, 0, 7, 3)).toBe(false);
    const floorAt8 = gridOf([...Array(8).fill("."), "#", "#", "#", "#", "#"]);
    expect(enemyFitsTerrain(floorAt8, 0, 7, 1)).toBe(false);
    expect(enemyFitsTerrain(floorAt8, 0, 4, 2)).toBe(true);
    const ceiling = gridOf(["#", "#", "#", ...Array(10).fill(".")]);
    expect(enemyFitsTerrain(ceiling, 0, 0, 1)).toBe(false);
    expect(enemyFitsTerrain(ceiling, 0, 1, 1)).toBe(true);
    expect(enemyFitsTerrain(ceiling, 0, 0, 0)).toBe(true);
    expect(enemyFitsTerrain(ceiling, 5, 1, 1)).toBe(false);
});

test("terrain moves a replacement out of the ceiling and keeps a spot nothing fits", () => {
    const ceiling = gridOf(["#", "#", "#", ...Array(10).fill(".")]);
    const levels = {"0:0": {enemies: [{...makeEnemy(0x03, 0), x: 0}]}};
    randomizeEnemyLevels(levels, () => 0, {terrain: () => ceiling});
    const [enemy] = levels["0:0"].enemies;
    expect(enemyFitsTerrain(ceiling, 0, enemy.y, ENEMY_MAPPINGS[0][enemy.enemyNumber].height)).toBe(true);
    const wall = gridOf(Array(13).fill("#"));
    const walled = {"0:0": {enemies: [{...makeEnemy(0x03, 0), x: 0}]}};
    randomizeEnemyLevels(walled, () => 0.5, {terrain: () => wall});
    expect(walled["0:0"].enemies[0]).toMatchObject({enemyNumber: 0x03, y: 0});
});

test("ceiling hangers replacing a generator start at the top of the screen", () => {
    for (let seed = 0; seed < 40; seed++) {
        const levels = {"0:0": {enemies: [makeEnemy(0x0f, 7), makeEnemy(0x0f, 15, 0, 0, 3)]}};
        randomizeEnemyLevels(levels, randomSeed(seed));
        levels["0:0"].enemies.forEach((enemy, index) => {
            const hanger = isCeilingHanger(ENEMY_MAPPINGS[0][enemy.enemyNumber]);
            expect(enemy.y).toBe(hanger ? index * 8 : index ? 15 : 7);
        });
    }
});

const romPath = process.env.Z2_TEST_ROM;
(romPath && fs.existsSync(romPath) ? test : test.skip)("randomized enemies never start inside ROM terrain", () => {
    const romData = new ROM(new Uint8Array(fs.readFileSync(romPath))).romData;
    const terrain = enemyTerrainFromRom(romData);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        const misplaced = [];
        for (let seed = 1; seed <= 10; seed++) {
            const vanilla = enemyLevelsFromRom(romData);
            const levels = randomizeEnemyLevels(enemyLevelsFromRom(romData), randomSeed(seed), {terrain});
            Object.entries(levels).forEach(([key, level]) => level.enemies.forEach((enemy, index) => {
                const original = vanilla[key].enemies[index];
                if (enemy.enemyNumber === Number(original.enemyNumber) && enemy.y === original.y) return;
                const entry = ENEMY_MAPPINGS[enemy.mapSet][enemy.enemyNumber];
                const fits = enemyFitsTerrain(terrain(enemy.mapSet, enemy.mapNumber), enemy.x, enemy.y, entry.height);
                if (!fits || (isCeilingHanger(entry) && (enemy.y & 7) > 1)) {
                    misplaced.push(`seed ${seed} ${key} ${entry.name} x${enemy.x} y${enemy.y}`);
                }
            }));
        }
        expect(misplaced).toEqual([]);
    } finally {
        warn.mockRestore();
    }
});
