import { ROM } from "./ROM";
import { randomSeed } from "./util";
import { enemyLevelsFromRom, randomizeEnemyLevels } from "../zelda2/Z2Enemies";
import { enemyTerrainFromRom } from "../zelda2/Z2EnemyTerrain";
import locationMetadata from "../zelda2/templates/z2-location.meta";
import { OVERWORLD_SPRITE_MAPPING } from "../zelda2/Z2MemoryMappings";
import { connectionEndpoints, TEST_CONNECTIONS, writeContinentConnections } from "../zelda2/Z2ContinentConnections";
import { applyContinentConnections } from "./ContinentConnections";

export const TEST_REGIONS = ["West Hyrule", "Death Mountain", "East Hyrule", "Maze Island"];
export const createTestHubs = () => {
    const { template: hubTemplate, locationMeta } = applyContinentConnections(locationMetadata, TEST_CONNECTIONS);
    const endpoints = connectionEndpoints(TEST_CONNECTIONS);
    const counts = [0, 0, 0, 0];
    const entrances = Object.values(hubTemplate).map(({locationKey, continent}) => {
        const endpoint = endpoints.find(entry => entry.key === locationKey);
        const index = endpoint ? 0 : counts[continent]++;
        const onward = endpoint && endpoint.destination === (continent + 1) % 4;
        const [x, y] = endpoint ? [onward ? 23 : 24, 49] : [23 + (index % 8) * 3, 52 + Math.floor(index / 8) * 3];
        return {locationKey, continent, x, y, ...(endpoint ? {
            connector: true, transport: endpoint.kind, destination: endpoint.destination,
        } : {})};
    });
    const maps = TEST_REGIONS.map(() => Array(64 * 75).fill(OVERWORLD_SPRITE_MAPPING.PATH));
    entrances.forEach(({locationKey, continent, x, y}) => {
        const type = OVERWORLD_SPRITE_MAPPING[locationMeta[locationKey].type];
        if (type === undefined) throw new Error(`Unknown test entrance terrain: ${locationKey}`);
        maps[continent][(y - 30) * 64 + x] = type;
        if (locationMeta[locationKey].connector) {
            maps[continent][(y - 31) * 64 + x] = OVERWORLD_SPRITE_MAPPING.MOUNTAIN;
        }
    });
    return {entrances, maps};
};

export const applyTestLoadout = writer => {
    // Bank 5 $BAE3 is copied into $0777 onwards when creating a new save.
    const base = 0x17af3;
    const expected = [1, 1, 1, 0, ...Array(8).fill(0), 4, 4, ...Array(8).fill(0)];
    if (expected.some((value, i) => writer.rom[base + i] !== value)) {
        throw new Error("Enemy test mode requires an unmodified US starting-stat table. Reload your original ROM.");
    }
    if ([0xfe, 0x75, 0x07].some((value, i) => writer.rom[0x1e7dd + i] !== value)) {
        throw new Error("Unrecognized container pickup routine; cannot safely enable the test loadout.");
    }
    writer.writeBytesToROM(base, [8, 8, 8]);
    writer.writeBytesToROM(0x17af7, Array(8).fill(1));
    writer.writeBytesToROM(0x17aff, [8, 8]);
    writer.writeBytesToROM(0x17b01, Array(8).fill(1));
    writer.writeBytesToROM(0x17b09, Array(6).fill(1));
    writer.writeByteToROM(0x17b10, 0); // No crystals remaining: Great Palace barrier permits entry.
    writer.writeByteToROM(0x17b12, 0x14);
    writer.writeByteToROM(0x17b19, 0x08);
    // Bank 7 $E7CD unconditionally increments container counts, even beyond eight.
    writer.writeBytesToROM(0x1e7dd, [0xea, 0xea, 0xea]);
};

export const generateEnemyTestRom = (cleanRom, seed) => {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
        throw new Error("Use an integer seed between 0 and 4294967295.");
    }
    const writer = new ROM(new Uint8Array(cleanRom));
    const {entrances, maps} = createTestHubs();
    const levels = randomizeEnemyLevels(enemyLevelsFromRom(writer.romData), randomSeed(seed),
        { terrain: enemyTerrainFromRom(writer.romData) });
    applyTestLoadout(writer);
    writer.extendMapSize();
    writer.disablePalaceTurningToStone();
    writer.disableFlashing();
    writer.upAController();
    // Hide dormant/non-template slots so they cannot intercept a relocated entrance.
    [0x462f, 0x610c, 0x862f, 0xa10c].forEach(base => writer.writeBytesToROM(base, Array(63).fill(0)));
    entrances.forEach(({locationKey, continent, x, y, connector}) => {
        if (connector) return;
        const location = writer.romData.overworld[continent].locations[locationKey];
        if (!location) throw new Error(`Missing test entrance: ${locationKey}`);
        location.x = x;
        location.y = y;
        location.passThrough = 0;
        ["x", "y", "passThrough"].forEach(field => writer.writeFieldToROM(location, field));
        if (locationKey === "P6" || locationKey === "SPELL_TOWN") {
            location.external = 1;
            writer.writeFieldToROM(location, "external");
        }
    });
    writeContinentConnections(writer.rom, TEST_CONNECTIONS, entrances);
    writer.writeMaps(maps);
    writer.patchEnemies(levels);
    return {rom: writer.rom, entrances};
};
