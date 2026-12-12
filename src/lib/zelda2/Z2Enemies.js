import { ENEMY_MAPPINGS, ENEMY_RANDO_EXCLUSIONS } from "./Z2Data";
import { ENEMY_POINTER_BANK_OFFSETS1, ENEMY_POINTER_BANK_OFFSETS2, toFileAddr } from "./Z2MemoryMappings";
import { difficultyWindow, ENEMY_DIFFICULTY } from "./Z2EnemyDifficulty";

export const ENEMY_BANKS = [1, 1, 2, 2, 3, 4, 4, 5];
// Bank 7 $D5FB: index zero skips a row; bit 7 of the packed byte is a spawn flag.
export const ENEMY_SPAWN_Y = [0x30, 0x50, 0x60, 0x70, 0x80, 0x90, 0xa0, 0xb0];

export const enemyDataStart = mapSet => toFileAddr(0x88a0, ENEMY_BANKS[mapSet]);

export const isEnemyRecordInBank = enemy => {
    const start = enemyDataStart(enemy.mapSet);
    const y = enemy._metadata?.y?.offset;
    return Number.isInteger(y) && y > start && y + 1 < start + 0x400 &&
        enemy._metadata?.enemyNumber?.offset === y + 1;
};

export const readEnemyList = (buffer, mapSet, mapNumber) => {
    const bank = ENEMY_BANKS[mapSet] - 1;
    const secondList = [1, 3, 6].includes(mapSet);
    const table = (secondList ? ENEMY_POINTER_BANK_OFFSETS2 : ENEMY_POINTER_BANK_OFFSETS1)[bank];
    const entry = table + mapNumber * 2;
    const pointer = buffer[entry] | (buffer[entry + 1] << 8);
    const offset = enemyDataStart(mapSet) + pointer - 0x7000;
    const size = buffer[offset];
    let invalidReason = null;
    if (pointer < 0x7000 || pointer >= 0x7400) {
        invalidReason = `pointer $${pointer.toString(16)} is outside enemy RAM $7000-$73FF`;
    } else if (!Number.isInteger(size) || size < 1 || size % 2 !== 1 ||
        pointer + size > 0x7400 || offset + size > buffer.length) {
        invalidReason = `invalid enemy list length ${size} at $${pointer.toString(16)}`;
    }
    return { offset, size, invalidReason };
};

// Overworld encounter sets (West, DM, East, Maze) keep the strong-encounter list directly after the weak one.
export const hasStrongEncounterList = mapSet => mapSet >= 0 && mapSet <= 3;

export const readStrongEnemyList = (buffer, mapSet, weakList) => {
    if (!hasStrongEncounterList(mapSet) || weakList.invalidReason) return null;
    const offset = weakList.offset + weakList.size;
    const size = buffer[offset];
    const end = offset + (Number.isInteger(size) ? size : 0);
    const valid = Number.isInteger(size) && size >= 1 && size % 2 === 1 &&
        end <= enemyDataStart(mapSet) + 0x400 && end <= buffer.length;
    return valid ? { offset, size } : null;
};

export const replacementY = (y, originalHeight, replacementHeight) => {
    if (!Number.isInteger(y) || y < 0 || y > 15) throw new Error(`Invalid enemy Y: ${y}`);
    // Ceiling enemies/generators are not interchangeable with floor-positioned enemies.
    if ((originalHeight === 0) !== (replacementHeight === 0)) return null;
    if (originalHeight === 0) return y;
    const pixelY = ENEMY_SPAWN_Y[y & 7] + (originalHeight - replacementHeight) * 16;
    const index = ENEMY_SPAWN_Y.indexOf(pixelY);
    return index === -1 ? null : (y & 8) | index;
};

const spawnTopRow = y => (ENEMY_SPAWN_Y[y & 7] - 32) / 16;

// Vanilla enemies often start with their feet one tile into the floor; the engine lifts them onto it.
// A body is placeable if it is clear, or clear once lifted one tile.
export const enemyFitsTerrain = (grid, x, y, height) => {
    if (!grid || height <= 0) return true;
    if (!Number.isInteger(x) || x < 0 || x >= grid.width) return false;
    const top = spawnTopRow(y);
    const clear = (from, to) => {
        for (let row = from; row <= to; row++) {
            if (row >= grid.height || (row >= 0 && grid.solid(x, row))) return false;
        }
        return true;
    };
    return clear(top, top + height - 1) || clear(top - 1, top + height - 2);
};

// Ceiling hangers start at the top of the screen in vanilla; generators may sit anywhere, even in the floor.
const CEILING_HANGERS = ["Ache", "Acheman", "Red Deeler", "Blue Deeler"];
export const isCeilingHanger = entry => CEILING_HANGERS.includes(entry?.name);

// Replacement Y for a floor enemy that fits every room using the record, nearest the original feet.
const fittingY = (y, original, replacement, grids, x) => {
    const originalHeight = original.height;
    const replacementHeight = replacement.height;
    const preferred = replacementY(y, originalHeight, replacementHeight);
    if (preferred !== null && replacementHeight === 0 && isCeilingHanger(replacement) && !isCeilingHanger(original)) {
        return y & 8;
    }
    if (originalHeight === 0 || replacementHeight === 0 || !grids.length) return preferred;
    const feet = ENEMY_SPAWN_Y[y & 7] + originalHeight * 16;
    return ENEMY_SPAWN_Y.map((pixelY, index) => ({ index, distance: Math.abs(pixelY + replacementHeight * 16 - feet) }))
        .filter(({ distance }) => distance <= 48)
        .sort((a, b) => a.distance - b.distance || b.index - a.index)
        .map(({ index }) => (y & 8) | index)
        .find(candidate => grids.every(grid => enemyFitsTerrain(grid, x, candidate, replacementHeight))) ?? null;
};

/**
 * Shuffle enemies within each map set's enemy table.
 * @param {Function} terrain optional (mapSet, mapNumber) => grid from enemyTerrainFromRom; when given,
 *   replacements are placed so they do not start inside floors, walls or ceilings.
 */
export const randomizeEnemyLevels = (levels, random, { terrain, progress } = {}) => {
    const replacements = new Map();
    const skipped = new Set();
    const expanded = new Set();
    const roomsByRecord = new Map();
    const progressByRecord = new Map();
    if (progress) {
        Object.values(levels).forEach(level => level.enemies.forEach(enemy => {
            const offset = enemy._metadata?.y?.offset;
            const value = progress.get(`${enemy.mapSet}:${enemy.mapNumber}`);
            if (value !== undefined) progressByRecord.set(offset, Math.min(progressByRecord.get(offset) ?? 1, value));
        }));
    }
    if (terrain) {
        Object.values(levels).forEach(level => level.enemies.forEach(enemy => {
            const offset = enemy._metadata?.y?.offset;
            const grid = terrain(enemy.mapSet, enemy.mapNumber);
            if (!grid) return;
            if (!roomsByRecord.has(offset)) roomsByRecord.set(offset, new Set());
            roomsByRecord.get(offset).add(grid);
        }));
    }
    Object.entries(levels).forEach(([key, level]) => {
        level.enemies = level.enemies.map(enemy => {
            if (!isEnemyRecordInBank(enemy)) {
                skipped.add(key);
                return enemy;
            }
            const { mapSet, y } = enemy;
            const id = Number(enemy.enemyNumber);
            const original = ENEMY_MAPPINGS[mapSet]?.[id];
            if (mapSet === 4 || ENEMY_RANDO_EXCLUSIONS[mapSet]?.includes(id)) return enemy;
            if (!original) {
                skipped.add(key);
                return enemy;
            }
            const offset = enemy._metadata.y.offset;
            if (!replacements.has(offset)) {
                const grids = [...(roomsByRecord.get(offset) || [])];
                let candidates = Object.keys(ENEMY_MAPPINGS[mapSet]).map(Number)
                    .filter(candidate => !ENEMY_RANDO_EXCLUSIONS[mapSet].includes(candidate))
                    .map(candidate => ({
                        enemyNumber: candidate,
                        y: fittingY(y, original, ENEMY_MAPPINGS[mapSet][candidate], grids, enemy.x)
                    }))
                    .filter(candidate => candidate.y !== null);
                if (progress && candidates.length) {
                    // Unmapped rooms include region-wide overworld encounters.
                    const fallback = mapSet < 2 ? 0.1 : mapSet < 4 ? 0.5 : 0.9;
                    const value = progressByRecord.get(offset) ?? Math.min(1, fallback + (enemy.strongEncounter ? 0.2 : 0));
                    const { min, max } = difficultyWindow(value);
                    const tiers = ENEMY_DIFFICULTY[mapSet];
                    candidates = candidates.map(candidate => {
                        const tier = tiers.findIndex(ids => ids.includes(candidate.enemyNumber)) + 1;
                        if (!tier) throw new Error(`Missing difficulty for enemy ${mapSet}:${candidate.enemyNumber}`);
                        return { ...candidate, distance: Math.max(min - tier, tier - max, 0) };
                    });
                    const distance = Math.min(...candidates.map(candidate => candidate.distance));
                    if (distance) expanded.add(key);
                    candidates = candidates.filter(candidate => candidate.distance === distance);
                }
                if (!candidates.length && !grids.length) throw new Error(`No compatible enemies for ${key} at ${offset}`);
                // With terrain, a spot nothing fits (an enemy inside a wall, for example) keeps its enemy.
                if (progress && !candidates.length) expanded.add(key);
                const chosen = candidates.length ? candidates[Math.floor(random() * candidates.length)] : { enemyNumber: id, y };
                replacements.set(offset, { enemyNumber: chosen.enemyNumber, y: chosen.y });
            }
            const replacement = replacements.get(offset);
            return { ...enemy, ...replacement, ...ENEMY_MAPPINGS[mapSet][replacement.enemyNumber] };
        });
    });
    if (skipped.size) console.warn(`Enemy randomization preserved invalid/unknown records in: ${[...skipped].join(", ")}`);
    if (expanded.size) console.warn(`Enemy difficulty windows expanded or original enemies preserved for terrain in: ${[...expanded].join(", ")}`);
    return levels;
};

export const enemyLevelsFromRom = romData => Object.fromEntries(
    romData.enemyData.flatMap((maps, mapSet) => maps.map((list, mapNumber) => [
        `${mapSet}:${mapNumber}`,
        { enemies: [
            ...list.enemies.map(enemy => ({ ...enemy, mapSet, mapNumber })),
            ...(list.strongEnemies || []).map(enemy => ({ ...enemy, mapSet, mapNumber, strongEncounter: true }))
        ] }
    ]))
);
