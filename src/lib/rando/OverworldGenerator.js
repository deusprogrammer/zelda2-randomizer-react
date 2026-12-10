import vanillaTemplate from "../zelda2/templates/z2-vanilla.template";
import vanillaMap from "../zelda2/templates/z2-vanilla.map";
import { randomSeed } from "./util";

// Overworld tile ids (see OVERWORLD_SPRITE_MAPPING).
export const TILE = {
    TOWN: 0, CAVE: 1, PALACE: 2, BRIDGE: 3, DESERT: 4, GRASS: 5, FOREST: 6, SWAMP: 7,
    CEMETARY: 8, ROAD: 9, LAVA: 10, MOUNTAIN: 11, WATER: 12, SHALLOWS: 13, ROCK: 14, SPIDER: 15,
};

export const MAP_WIDTH = 64;
export const MAP_HEIGHT = 75;
export const MAP_Y_OFFSET = 30;
export const MAP_RUN_BUDGET = 0x580;

export const OVERWORLD_STYLES = {
    CONTINENT: "Continent",
    ISLANDS: "Islands",
    CANYON: "Canyon",
    LAKES: "Lakes",
    MOUNTAINOUS: "Mountainous",
    CALDERA: "Caldera",
};

export const OVERWORLD_CLIMATES = {
    CLASSIC: "Classic",
    LUSH: "Lush / Wetlands",
    ARID: "Arid",
    HIGHLANDS: "Highlands",
    SWAMPLAND: "Swampland",
    CHAOS: "Chaos",
};

export const OVERWORLD_GATES = {
    BRIDGE: "Bridge",
    FORD: "Boots ford",
    BOULDER: "Hammer boulder",
    CAVE: "Passage cave",
    DOCK: "Coastal raft docks",
};

const { BRIDGE, DESERT, GRASS, FOREST, SWAMP, CEMETARY, ROAD, LAVA, MOUNTAIN, WATER, SHALLOWS, ROCK } = TILE;
const WALKABLE = new Set([BRIDGE, DESERT, GRASS, FOREST, SWAMP, CEMETARY, ROAD, LAVA]);
const COSMETIC = new Set([DESERT, GRASS, FOREST, SWAMP, CEMETARY, LAVA]);
const GATE_ITEMS = { [SHALLOWS]: "BOOTS", [ROCK]: "HAMMER" };
const LOCATION_TERRAIN = { FOREST, SWAMP, DESERT, CEMETARY, LAVA };

// The randomizer links isolation groups with a continent's own passage pairs
// (West: Parapa, Jump, Fairy cave, Life town, DM bridge; East: two Death Valley caves, Fire and Spell town caves).
export const MAX_GROUPS = { 0: 6, 2: 5 };

const MIN_AREA = 12;
const MIN_GROUP = 30;
const MIN_GROUP_NODES = 3;
const COAST_NODES = 4;
const MAX_ROAD_CELLS = 140;
const RUN_MARGIN = 24;

const CLIMATES = {
    CLASSIC: { weights: { GRASS: 4, FOREST: 3, DESERT: 1.4, SWAMP: 0.9, CEMETARY: 0.4 }, mountains: 1, water: 1, patches: 2, beach: 0.5 },
    LUSH: { weights: { GRASS: 4, FOREST: 5, SWAMP: 2, DESERT: 0.4, CEMETARY: 0.3 }, mountains: 0.8, water: 1.6, patches: 2, beach: 0.2 },
    ARID: { weights: { DESERT: 6, GRASS: 2, FOREST: 0.6, SWAMP: 0.2, CEMETARY: 0.8 }, mountains: 1.1, water: 0.5, patches: 2, beach: 0.9 },
    HIGHLANDS: { weights: { GRASS: 4, FOREST: 3, DESERT: 1, SWAMP: 0.4, CEMETARY: 0.6 }, mountains: 1.8, water: 0.8, patches: 2, beach: 0.3 },
    SWAMPLAND: { weights: { SWAMP: 5, GRASS: 2, FOREST: 2, CEMETARY: 1, DESERT: 0.3 }, mountains: 0.8, water: 1.5, patches: 2, beach: 0.2 },
    CHAOS: { weights: { GRASS: 1, FOREST: 1, DESERT: 1, SWAMP: 1, CEMETARY: 1, LAVA: 1 }, mountains: 1.2, water: 1.2, patches: 3, beach: 0.5, extraRegions: 4 },
};

const STYLES = {
    CONTINENT: { land: 0.72, regions: [10, 13], kinds: { open: 3, bridge: 2, ford: 1.2, boulder: 1, hard: 1.2 }, blocked: { river: 1, ridge: 1 } },
    LAKES: { land: 0.8, regions: [9, 12], kinds: { open: 3, bridge: 3, ford: 2, boulder: 0.5, hard: 0.8 }, blocked: { river: 2, ridge: 0.6 } },
    ISLANDS: { land: 0, regions: [9, 12], kinds: { open: 3, bridge: 2, ford: 1.5, boulder: 0.8, hard: 1 }, blocked: { river: 1.5, ridge: 1 } },
    CANYON: { land: 0.86, regions: [7, 9], kinds: { open: 3, bridge: 1, ford: 1, boulder: 2, hard: 1 }, blocked: { river: 0.5, ridge: 2 } },
    MOUNTAINOUS: { land: 0.78, regions: [8, 10], kinds: { open: 2.5, bridge: 0.8, ford: 0.8, boulder: 2, hard: 1.5 }, blocked: { river: 0.4, ridge: 2 } },
    CALDERA: { land: 0.78, regions: [9, 11], kinds: { open: 3, bridge: 1.5, ford: 1, boulder: 1.2, hard: 1 }, blocked: { river: 1, ridge: 1 } },
};

const idx = (x, y) => y * MAP_WIDTH + x;
const inBounds = (x, y) => x >= 0 && y >= 0 && x < MAP_WIDTH && y < MAP_HEIGHT;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const neighbors4 = (i) => {
    const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
    const result = [];
    DIRS.forEach(([dx, dy]) => {
        if (inBounds(x + dx, y + dy)) result.push(idx(x + dx, y + dy));
    });
    return result;
};

/**
 * Run-length encode a map the way the ROM stores it (runs of up to 16 tiles, never crossing a row).
 */
export const countMapRuns = (tiles) => {
    let runs = 0, current = null, length = 0;
    tiles.forEach((tile, i) => {
        if (tile !== current || length === 16 || i % MAP_WIDTH === 0) {
            runs++;
            current = tile;
            length = 0;
        }
        length++;
    });
    return runs;
};

class Random {
    constructor(seed) {
        this.next = randomSeed(seed >>> 0);
    }

    float = () => this.next();
    range = (min, max) => min + this.next() * (max - min);
    int = (min, max) => min + Math.floor(this.next() * (max - min + 1));
    chance = (p) => this.next() < p;
    pick = (list) => list[Math.floor(this.next() * list.length)];

    weighted = (weights) => {
        const entries = Object.entries(weights).filter(([, w]) => w > 0);
        let roll = this.next() * entries.reduce((sum, [, w]) => sum + w, 0);
        for (const [key, weight] of entries) {
            roll -= weight;
            if (roll <= 0) return key;
        }
        return entries[entries.length - 1][0];
    };

    shuffle = (list) => {
        const copy = [...list];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(this.next() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    };
}

const makeNoise = (random) => {
    const values = Array.from({ length: 256 }, () => random.float());
    const perm = random.shuffle([...Array(256).keys()]);
    const lattice = (x, y) => values[perm[(perm[x & 255] + y) & 255]];
    const smooth = (t) => t * t * (3 - 2 * t);
    const value = (x, y) => {
        const x0 = Math.floor(x), y0 = Math.floor(y);
        const tx = smooth(x - x0), ty = smooth(y - y0);
        const top = lattice(x0, y0) * (1 - tx) + lattice(x0 + 1, y0) * tx;
        const bottom = lattice(x0, y0 + 1) * (1 - tx) + lattice(x0 + 1, y0 + 1) * tx;
        return top * (1 - ty) + bottom * ty;
    };
    return (x, y, octaves = 3) => {
        let sum = 0, amplitude = 1, total = 0, frequency = 1;
        for (let o = 0; o < octaves; o++) {
            sum += value(x * frequency, y * frequency) * amplitude;
            total += amplitude;
            amplitude /= 2;
            frequency *= 2;
        }
        return sum / total;
    };
};

const quantile = (values, fraction) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(fraction * sorted.length)))];
};

// 4-connected components of the cells accepted by `test`.
const components = (tiles, test) => {
    const label = new Int32Array(tiles.length).fill(-1);
    const groups = [];
    for (let start = 0; start < tiles.length; start++) {
        if (label[start] !== -1 || !test(tiles[start], start)) continue;
        const id = groups.length, cells = [start];
        label[start] = id;
        for (let k = 0; k < cells.length; k++) {
            neighbors4(cells[k]).forEach((n) => {
                if (label[n] === -1 && test(tiles[n], n)) {
                    label[n] = id;
                    cells.push(n);
                }
            });
        }
        groups.push(cells);
    }
    return { label, groups };
};

const blob = (random, noise, cx, cy, radius, warp = 0.45) => {
    const cells = [];
    const offset = random.range(0, 500);
    const reach = Math.ceil(radius * (1 + warp)) + 1;
    for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(MAP_HEIGHT - 1, cy + reach); y++) {
        for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(MAP_WIDTH - 1, cx + reach); x++) {
            const wobble = 1 + (noise(x / 5 + offset, y / 5 + offset, 2) - 0.5) * 2 * warp;
            if (Math.hypot(x - cx, y - cy) <= radius * wobble) cells.push(idx(x, y));
        }
    }
    return cells;
};

const isEdge = (i, margin = 1) => {
    const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
    return x < margin || y < margin || x >= MAP_WIDTH - margin || y >= MAP_HEIGHT - margin;
};

/* ---------- Step 1: land and style features ---------- */

const shapeLand = (random, noise, styleName, style) => {
    const tiles = new Uint8Array(MAP_WIDTH * MAP_HEIGHT).fill(WATER);
    const cx = MAP_WIDTH / 2, cy = MAP_HEIGHT / 2;

    if (styleName === "ISLANDS") {
        const centers = [];
        const count = random.int(6, 8);
        for (let attempt = 0; centers.length < count && attempt < 400; attempt++) {
            const x = random.range(9, MAP_WIDTH - 9), y = random.range(9, MAP_HEIGHT - 9);
            if (centers.every((c) => Math.hypot(c.x - x, c.y - y) > 17)) centers.push({ x, y, r: random.range(6.5, 10) });
        }
        centers.forEach(({ x, y, r }) => blob(random, noise, x, y, r, 0.5).forEach((i) => { tiles[i] = GRASS; }));
    } else {
        const values = [];
        for (let y = 0; y < MAP_HEIGHT; y++) {
            for (let x = 0; x < MAP_WIDTH; x++) {
                const warp = 0.45;
                const dx = (x - cx) / (MAP_WIDTH / 2) + (noise(x / 14 + 101, y / 14, 2) - 0.5) * warp;
                const dy = (y - cy) / (MAP_HEIGHT / 2) + (noise(x / 14, y / 14 + 101, 2) - 0.5) * warp;
                values.push(noise(x / 16, y / 16, 4) + noise(x / 7 + 57, y / 7 + 57, 2) * 0.25 -
                    Math.pow(dx * dx + dy * dy, 1.3) * 0.75);
            }
        }
        const threshold = quantile(values, 1 - style.land);
        values.forEach((v, i) => { if (v >= threshold) tiles[i] = GRASS; });
    }

    // Keep a sea border so Link never walks off the map.
    for (let i = 0; i < tiles.length; i++) if (isEdge(i, 2)) tiles[i] = WATER;
    return tiles;
};

const sinkSmallLand = (tiles, minimum) => {
    components(tiles, (t) => t !== WATER).groups
        .filter((cells) => cells.length < minimum)
        .forEach((cells) => cells.forEach((i) => { tiles[i] = WATER; }));
};

const landCells = (tiles) => {
    const cells = [];
    tiles.forEach((t, i) => { if (t === GRASS && !isEdge(i, 3)) cells.push(i); });
    return cells;
};

const addLakes = (random, noise, tiles, count, minRadius, maxRadius) => {
    for (let n = 0; n < count; n++) {
        const cells = landCells(tiles);
        if (!cells.length) return;
        const center = random.pick(cells);
        blob(random, noise, center % MAP_WIDTH, (center / MAP_WIDTH) | 0, random.range(minRadius, maxRadius))
            .forEach((i) => { if (!isEdge(i, 3)) tiles[i] = WATER; });
    }
};

const addHills = (random, noise, tiles, count) => {
    for (let n = 0; n < count; n++) {
        const cells = landCells(tiles);
        if (!cells.length) return;
        const center = random.pick(cells);
        blob(random, noise, center % MAP_WIDTH, (center / MAP_WIDTH) | 0, random.range(1.2, 3.2))
            .forEach((i) => { if (tiles[i] === GRASS) tiles[i] = MOUNTAIN; });
    }
};

const carvePath = (random, tiles, from, to, width) => {
    let x = from % MAP_WIDTH, y = (from / MAP_WIDTH) | 0;
    const tx = to % MAP_WIDTH, ty = (to / MAP_WIDTH) | 0;
    for (let step = 0; step < 400 && (x !== tx || y !== ty); step++) {
        for (let dy = -width; dy <= width; dy++) {
            for (let dx = -width; dx <= width; dx++) {
                if (Math.abs(dx) + Math.abs(dy) <= width && inBounds(x + dx, y + dy) && !isEdge(idx(x + dx, y + dy), 3)) {
                    const i = idx(x + dx, y + dy);
                    if (tiles[i] === MOUNTAIN) tiles[i] = GRASS;
                }
            }
        }
        // Wander toward the target with some sideways drift.
        if (random.chance(0.3)) {
            const [dx, dy] = random.pick(DIRS);
            if (inBounds(x + dx, y + dy) && !isEdge(idx(x + dx, y + dy), 3)) { x += dx; y += dy; }
        } else if (Math.abs(tx - x) > Math.abs(ty - y) ? random.chance(0.8) : random.chance(0.2)) {
            x += Math.sign(tx - x);
        } else {
            y += Math.sign(ty - y);
        }
    }
};

const addStyleFeatures = (random, noise, tiles, styleName, climate) => {
    const water = climate.water, mountains = climate.mountains;
    const cx = MAP_WIDTH / 2 + random.range(-5, 5), cy = MAP_HEIGHT / 2 + random.range(-5, 5);
    let anchors = [];

    switch (styleName) {
        case "LAKES":
            addLakes(random, noise, tiles, Math.round(random.int(4, 6) * water), 3, 6.5);
            break;
        case "CANYON": {
            const land = landCells(tiles);
            land.forEach((i) => { tiles[i] = MOUNTAIN; });
            tiles.forEach((t, i) => { if (t === GRASS) tiles[i] = MOUNTAIN; });
            const count = random.int(7, 9);
            for (let attempt = 0; anchors.length < count && attempt < 400; attempt++) {
                const cell = random.pick(land);
                if (anchors.every((a) => Math.hypot(a % MAP_WIDTH - cell % MAP_WIDTH, ((a / MAP_WIDTH) | 0) - ((cell / MAP_WIDTH) | 0)) > 14)) {
                    anchors.push(cell);
                }
            }
            const linked = [anchors[0]];
            anchors.slice(1).forEach((anchor) => {
                const nearest = linked.reduce((best, other) => {
                    const d = Math.hypot(anchor % MAP_WIDTH - other % MAP_WIDTH, ((anchor / MAP_WIDTH) | 0) - ((other / MAP_WIDTH) | 0));
                    return d < best.d ? { other, d } : best;
                }, { other: linked[0], d: Infinity }).other;
                carvePath(random, tiles, anchor, nearest, random.int(1, 2));
                linked.push(anchor);
            });
            anchors.forEach((a) => blob(random, noise, a % MAP_WIDTH, (a / MAP_WIDTH) | 0, random.range(3, 5.5))
                .forEach((i) => { if (tiles[i] === MOUNTAIN && !isEdge(i, 3)) tiles[i] = GRASS; }));
            break;
        }
        case "MOUNTAINOUS": {
            const offset = random.range(0, 1000);
            const ridged = [];
            tiles.forEach((t, i) => {
                if (t !== GRASS) return;
                const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
                ridged.push([i, 1 - Math.abs(noise(x / 13 + offset, y / 13 + offset, 3) * 2 - 1)]);
            });
            const threshold = quantile(ridged.map(([, v]) => v), 1 - 0.2 * mountains);
            ridged.forEach(([i, v]) => { if (v >= threshold) tiles[i] = MOUNTAIN; });
            break;
        }
        case "CALDERA": {
            const radius = random.range(11, 14);
            const offset = random.range(0, 1000);
            tiles.forEach((t, i) => {
                const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
                const d = Math.hypot(x - cx, (y - cy) * 0.9) * (1 + (noise(x / 6 + offset, y / 6, 2) - 0.5) * 0.35);
                if (d < radius + 2.6) tiles[i] = Math.abs(d - radius) < 1.6 ? MOUNTAIN : (t === WATER && d < radius ? GRASS : t);
                if (d < radius * 0.3 && water >= 0.8) tiles[i] = WATER;
            });
            anchors = [idx(Math.round(cx + radius * 0.6), Math.round(cy))];
            break;
        }
        default:
            break;
    }

    if (styleName !== "LAKES" && styleName !== "CANYON") {
        addLakes(random, noise, tiles, Math.round(random.range(0.5, 2) * water), 2, 4);
    }
    if (styleName !== "CANYON") {
        addRanges(random, noise, tiles, (styleName === "MOUNTAINOUS" ? 0.06 : 0.11) * mountains);
        addHills(random, noise, tiles, Math.round(random.int(3, 6) * mountains));
    }
    return anchors;
};

// Long ridged-noise mountain ranges plus broken mountain belts along the coast, like vanilla Hyrule.
const addRanges = (random, noise, tiles, fraction) => {
    const offset = random.range(0, 1000);
    const sea = seaMask(tiles);
    const coastDistance = new Int32Array(tiles.length).fill(-1);
    const queue = [];
    sea.forEach((s, i) => { if (s) { coastDistance[i] = 0; queue.push(i); } });
    for (let k = 0; k < queue.length; k++) {
        neighbors4(queue[k]).forEach((n) => {
            if (coastDistance[n] < 0) { coastDistance[n] = coastDistance[queue[k]] + 1; queue.push(n); }
        });
    }
    const scored = [];
    tiles.forEach((t, i) => {
        if (t !== GRASS || isEdge(i, 2)) return;
        const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
        const ridge = 1 - Math.abs(noise(x / 16 + offset, y / 16 + offset, 3) * 2 - 1);
        const coast = coastDistance[i] >= 1 && coastDistance[i] <= 2 ? 0.25 * noise(x / 5 + offset, y / 5, 2) : 0;
        scored.push([i, ridge + coast]);
    });
    if (!scored.length) return;
    const threshold = quantile(scored.map(([, v]) => v), 1 - fraction);
    const range = scored.filter(([, v]) => v >= threshold).map(([i]) => i);
    range.forEach((i) => { tiles[i] = MOUNTAIN; });
    // Thicken parts of each range so they read as massifs rather than thin walls.
    range.forEach((i) => {
        if (!random.chance(0.3)) return;
        const options = neighbors4(i).filter((n) => tiles[n] === GRASS && !isEdge(n, 2));
        if (options.length) tiles[random.pick(options)] = MOUNTAIN;
    });
};

/* ---------- Step 2: regions and the barriers between them ---------- */

const partitionRegions = (random, noise, tiles, count, anchors) => {
    const land = [];
    tiles.forEach((t, i) => { if (t === GRASS) land.push(i); });
    const seeds = [...anchors.filter((a) => tiles[a] === GRASS)];
    for (let attempt = 0; seeds.length < count && attempt < 2000; attempt++) {
        const cell = random.pick(land);
        const spacing = attempt < 1000 ? 9 : 5;
        if (seeds.every((s) => Math.hypot(s % MAP_WIDTH - cell % MAP_WIDTH, ((s / MAP_WIDTH) | 0) - ((cell / MAP_WIDTH) | 0)) > spacing)) {
            seeds.push(cell);
        }
    }
    const region = new Int32Array(tiles.length).fill(-1);
    const offset = random.range(0, 1000);
    land.forEach((i) => {
        const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
        const wx = x + (noise(x / 12 + offset, y / 12, 2) - 0.5) * 12;
        const wy = y + (noise(x / 12, y / 12 + offset, 2) - 0.5) * 12;
        let best = 0, bestDistance = Infinity;
        seeds.forEach((s, n) => {
            const d = (wx - s % MAP_WIDTH) ** 2 + (wy - ((s / MAP_WIDTH) | 0)) ** 2;
            if (d < bestDistance) { bestDistance = d; best = n; }
        });
        region[i] = best;
    });
    return { region, count: seeds.length };
};

const regionAdjacency = (tiles, region) => {
    const edges = new Map();
    tiles.forEach((t, i) => {
        if (region[i] < 0) return;
        neighbors4(i).forEach((n) => {
            if (region[n] >= 0 && region[n] > region[i]) {
                const key = `${region[i]}:${region[n]}`;
                edges.set(key, (edges.get(key) || 0) + 1);
            }
        });
    });
    return [...edges.entries()].map(([key, shared]) => {
        const [a, b] = key.split(":").map(Number);
        return { a, b, shared };
    });
};

const chooseBarriers = (random, edges, regionCount, style, gates, hardBudget) => {
    const parent = [...Array(regionCount).keys()];
    const find = (n) => (parent[n] === n ? n : (parent[n] = find(parent[n])));
    const kinds = { ...style.kinds };
    if (!gates.includes("BRIDGE")) kinds.bridge = 0;
    if (!gates.includes("FORD")) kinds.ford = 0;
    if (!gates.includes("BOULDER")) kinds.boulder = 0;
    if (!gates.includes("CAVE")) kinds.hard = 0;
    let hardLeft = hardBudget;

    return random.shuffle(edges).filter((e) => e.shared >= 2).map((edge) => {
        const rootA = find(edge.a), rootB = find(edge.b);
        if (rootA !== rootB) {
            parent[rootA] = rootB;
            const kind = random.weighted(hardLeft > 0 ? kinds : { ...kinds, hard: 0 });
            if (kind === "hard") hardLeft--;
            return { ...edge, kind };
        }
        const kind = random.weighted({ open: 1.2, ...Object.fromEntries(Object.entries(style.blocked).map(([k, w]) => [`blocked-${k}`, w])) });
        return { ...edge, kind };
    });
};

const drawBarriers = (random, tiles, region, barriers) => {
    const material = (kind) => {
        if (kind === "bridge" || kind === "ford" || kind === "blocked-river") return WATER;
        return MOUNTAIN;
    };
    const barrierCells = new Map();
    barriers.forEach((barrier) => {
        if (barrier.kind === "open") return;
        const tile = material(barrier.kind);
        const thick = tile === WATER && random.chance(0.4);
        const cells = [];
        tiles.forEach((t, i) => {
            if (region[i] !== barrier.a && !(thick && region[i] === barrier.b)) return;
            const other = region[i] === barrier.a ? barrier.b : barrier.a;
            if (neighbors4(i).some((n) => region[n] === other)) cells.push(i);
        });
        cells.forEach((i) => { tiles[i] = tile; });
        barrierCells.set(barrier, cells);
    });

    // Gates go in after every barrier exists, so a later barrier cannot seal a gate.
    barriers.forEach((barrier) => {
        if (!["bridge", "ford", "boulder"].includes(barrier.kind)) return;
        const cells = barrierCells.get(barrier) || [];
        const crossings = [];
        cells.forEach((start) => {
            DIRS.forEach(([dx, dy]) => {
                const sx = start % MAP_WIDTH, sy = (start / MAP_WIDTH) | 0;
                const before = idx(sx - dx, sy - dy);
                if (!inBounds(sx - dx, sy - dy) || !WALKABLE.has(tiles[before])) return;
                const path = [start];
                let x = sx + dx, y = sy + dy;
                while (inBounds(x, y) && path.length < 3 && (tiles[idx(x, y)] === tiles[start])) {
                    path.push(idx(x, y));
                    x += dx; y += dy;
                }
                if (!inBounds(x, y) || !WALKABLE.has(tiles[idx(x, y)])) return;
                const ends = [region[before], region[idx(x, y)]];
                if (ends.includes(barrier.a) && ends.includes(barrier.b)) crossings.push(path);
            });
        });
        if (!crossings.length) {
            barrier.kind = "hard";
            return;
        }
        const path = crossings[Math.floor(crossings.length / 4 + random.float() * crossings.length / 2)];
        path.forEach((i, n) => {
            if (barrier.kind === "bridge") tiles[i] = BRIDGE;
            else if (barrier.kind === "ford") tiles[i] = SHALLOWS;
            else tiles[i] = n === 0 ? ROCK : ROAD;
        });
        barrier.crossing = path;
    });
};

/* ---------- Step 3: biomes ---------- */

const paintBiomes = (random, noise, tiles, region, regionCount, climate, continent) => {
    const weights = { ...climate.weights };
    if (continent === 2 && !weights.LAVA) weights.LAVA = 0.5;
    // Graveyards and lava read best as small features unless the climate is chaotic.
    const primaryWeights = climate.extraRegions ? weights : { ...weights, CEMETARY: 0, LAVA: 0 };

    // Biomes come from their own warped Voronoi field, so they flow across region borders instead of filling them.
    const land = [];
    tiles.forEach((t, i) => { if (t === GRASS) land.push(i); });
    if (!land.length) return;
    const seedCount = Math.max(6, Math.round(land.length / 95));
    const seeds = [];
    for (let attempt = 0; seeds.length < seedCount && attempt < 3000; attempt++) {
        const cell = random.pick(land);
        if (seeds.every((s) => chebyshev(s, cell) > 5)) seeds.push(cell);
    }
    const kinds = seeds.map(() => TILE[random.weighted(primaryWeights)]);
    const offset = random.range(0, 1000);
    land.forEach((i) => {
        const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
        const wx = x + (noise(x / 7 + offset, y / 7, 3) - 0.5) * 10;
        const wy = y + (noise(x / 7, y / 7 + offset, 3) - 0.5) * 10;
        let best = 0, bestDistance = Infinity;
        seeds.forEach((s, n) => {
            const d = (wx - s % MAP_WIDTH) ** 2 + (wy - ((s / MAP_WIDTH) | 0)) ** 2;
            if (d < bestDistance) { bestDistance = d; best = n; }
        });
        tiles[i] = kinds[best];
    });

    const cosmetic = [];
    tiles.forEach((t, i) => { if (COSMETIC.has(t) && region[i] >= 0) cosmetic.push(i); });
    const patches = Math.round(random.range(0.6, 1) * climate.patches * regionCount);
    for (let n = 0; n < patches && cosmetic.length; n++) {
        const center = random.pick(cosmetic);
        const type = TILE[random.weighted({ ...weights, [Object.keys(TILE).find((k) => TILE[k] === tiles[center])]: 0 })];
        const radius = type === CEMETARY || type === LAVA ? random.range(1.2, 2.3) : random.range(1.8, 3.6);
        blob(random, noise, center % MAP_WIDTH, (center / MAP_WIDTH) | 0, radius)
            .forEach((i) => { if (COSMETIC.has(tiles[i])) tiles[i] = type; });
    }

    // Sandy beaches along parts of the sea coast.
    const sea = seaMask(tiles);
    const beachRegions = new Set([...Array(regionCount).keys()].filter(() => random.chance(climate.beach)));
    tiles.forEach((t, i) => {
        if (COSMETIC.has(t) && beachRegions.has(region[i]) && neighbors4(i).some((n) => sea[n])) tiles[i] = DESERT;
    });
};

const seaMask = (tiles) => {
    const sea = new Uint8Array(tiles.length);
    const queue = [];
    tiles.forEach((t, i) => { if (t === WATER && isEdge(i)) { sea[i] = 1; queue.push(i); } });
    for (let k = 0; k < queue.length; k++) {
        neighbors4(queue[k]).forEach((n) => {
            if (!sea[n] && tiles[n] === WATER) { sea[n] = 1; queue.push(n); }
        });
    }
    return sea;
};

// Merge cosmetic specks into their surroundings; this keeps the map organic and inside the RLE budget.
const smoothCosmetics = (tiles, passes = 2) => {
    for (let pass = 0; pass < passes; pass++) {
        const copy = Uint8Array.from(tiles);
        tiles.forEach((t, i) => {
            if (!COSMETIC.has(t)) return;
            const x = i % MAP_WIDTH, y = (i / MAP_WIDTH) | 0;
            const counts = {};
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if ((dx || dy) && inBounds(x + dx, y + dy) && COSMETIC.has(copy[idx(x + dx, y + dy)])) {
                        const n = copy[idx(x + dx, y + dy)];
                        counts[n] = (counts[n] || 0) + 1;
                    }
                }
            }
            const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];
            if (count >= 5 && Number(best) !== t) tiles[i] = Number(best);
        });
    }
    tiles.forEach((t, i) => {
        const x = i % MAP_WIDTH;
        if (!COSMETIC.has(t) || x === 0 || x === MAP_WIDTH - 1) return;
        const left = tiles[i - 1], right = tiles[i + 1];
        if (left === right && left !== t && COSMETIC.has(left)) tiles[i] = left;
    });
};

/* ---------- Step 4: connectivity derived from the finished tiles ---------- */

/**
 * Flood fill the map into walkable areas, then link areas through clusters of item-gated tiles
 * (shallows need BOOTS, boulders need HAMMER). Groups are areas joined by any gate; only passage caves
 * (placed later by the randomizer) join groups.
 */
export const deriveConnectivity = (tiles) => {
    const { label: area, groups: areaCells } = components(tiles, (t) => WALKABLE.has(t));
    const { groups: clusters } = components(tiles, (t) => t in GATE_ITEMS);
    const edges = [];
    clusters.forEach((cells) => {
        const items = [...new Set(cells.map((i) => GATE_ITEMS[tiles[i]]))].sort();
        const touching = new Set();
        cells.forEach((i) => neighbors4(i).forEach((n) => { if (area[n] >= 0) touching.add(area[n]); }));
        const list = [...touching];
        for (let a = 0; a < list.length; a++) {
            for (let b = a + 1; b < list.length; b++) edges.push({ from: list[a], to: list[b], items });
        }
    });
    const parent = areaCells.map((_, n) => n);
    const find = (n) => (parent[n] === n ? n : (parent[n] = find(parent[n])));
    edges.forEach(({ from, to }) => { parent[find(from)] = find(to); });
    const groupIds = new Map();
    const group = areaCells.map((_, n) => {
        const root = find(n);
        if (!groupIds.has(root)) groupIds.set(root, groupIds.size);
        return groupIds.get(root);
    });
    return { area, areaCells, edges, group, groupCount: groupIds.size };
};

const fillCells = (tiles, cells) => {
    cells.forEach((i) => {
        const around = neighbors4(i).map((n) => tiles[n]);
        tiles[i] = around.filter((t) => t === WATER).length > around.filter((t) => t === MOUNTAIN).length ? WATER : MOUNTAIN;
    });
};

// Join an extra group to its neighbor through the thinnest barrier; returns false if none is close enough.
const carveConnection = (random, tiles, connectivity, groupId, allowHammer) => {
    const { area, group } = connectivity;
    const inGroup = (i) => area[i] >= 0 && group[area[i]] === groupId;
    const previous = new Int32Array(tiles.length).fill(-2);
    const queue = [];
    tiles.forEach((t, i) => { if (inGroup(i)) { previous[i] = -1; queue.push(i); } });
    for (let k = 0; k < queue.length; k++) {
        const cell = queue[k];
        let steps = 0;
        for (let p = cell; previous[p] >= 0; p = previous[p]) steps++;
        if (steps > 8) continue;
        for (const n of random.shuffle(neighbors4(cell))) {
            if (previous[n] !== -2 || isEdge(n, 2)) continue;
            previous[n] = cell;
            if (area[n] >= 0 && !inGroup(n)) {
                const path = [];
                for (let p = cell; previous[p] >= 0; p = previous[p]) path.push(p);
                path.forEach((i, j) => {
                    if (tiles[i] === WATER) tiles[i] = BRIDGE;
                    else if (tiles[i] === MOUNTAIN) tiles[i] = allowHammer && j === 0 && random.chance(0.5) ? ROCK : ROAD;
                });
                return true;
            }
            if (!WALKABLE.has(tiles[n])) queue.push(n);
        }
    }
    return false;
};

/* ---------- Step 5: location nodes ---------- */

const chebyshev = (a, b) => Math.max(
    Math.abs(a % MAP_WIDTH - b % MAP_WIDTH),
    Math.abs(((a / MAP_WIDTH) | 0) - ((b / MAP_WIDTH) | 0)),
);

const placeNodes = (random, tiles, connectivity, nodeNames, caveCount, groupLimit) => {
    const { area, areaCells, group } = connectivity;
    const groupSizes = [];
    areaCells.forEach((cells, a) => { groupSizes[group[a]] = (groupSizes[group[a]] || 0) + cells.length; });
    const usableGroups = groupSizes.map((size, g) => ({ g, size }))
        .filter(({ size }) => size >= MIN_GROUP)
        .sort((x, y) => y.size - x.size)
        .slice(0, groupLimit)
        .map(({ g }) => g);
    const usable = new Set(usableGroups);

    const interior = areaCells.map((cells) => cells.filter((i) => COSMETIC.has(tiles[i]) && !isEdge(i, 2) &&
        neighbors4(i).every((n) => WALKABLE.has(tiles[n]) && area[n] === area[i])));
    const caves = areaCells.map(() => []);
    const sea = seaMask(tiles);
    // Shoreline spots let raft docks and bridges sit on the coast.
    const shore = areaCells.map((cells, a) => cells.filter((i) => COSMETIC.has(tiles[i]) && !isEdge(i, 2) &&
        neighbors4(i).some((n) => sea[n]) && neighbors4(i).filter((n) => area[n] === a).length >= 2));
    tiles.forEach((t, i) => {
        if (t !== MOUNTAIN || isEdge(i, 2)) return;
        const open = neighbors4(i).filter((n) => COSMETIC.has(tiles[n]) || tiles[n] === ROAD);
        const walls = neighbors4(i).filter((n) => tiles[n] === MOUNTAIN).length;
        if (open.length === 1 && walls >= 2) caves[area[open[0]]].push(i);
    });

    // Every usable area of a decent size gets a share of the nodes.
    const areas = areaCells.map((cells, a) => ({ a, size: cells.length }))
        .filter(({ a, size }) => usable.has(group[a]) && size >= MIN_AREA && (interior[a].length || caves[a].length));
    const totalSize = areas.reduce((sum, { size }) => sum + size, 0);
    const quota = new Map(areas.map(({ a, size }) => [a, Math.max(1, Math.floor(size / totalSize * nodeNames.length * 0.85))]));
    let assigned = [...quota.values()].reduce((s, q) => s + q, 0);
    while (assigned > nodeNames.length) {
        const [a] = [...quota.entries()].sort((x, y) => y[1] - x[1])[0];
        quota.set(a, quota.get(a) - 1);
        assigned--;
    }
    const weightedAreas = Object.fromEntries(areas.map(({ a, size }) => [a, size]));
    // The randomizer can only branch into a group through a spare node, so small groups still need a few.
    usableGroups.forEach((g) => {
        const members = areas.filter(({ a }) => group[a] === g).sort((x, y) => y.size - x.size);
        if (!members.length) return;
        let groupQuota = members.reduce((sum, { a }) => sum + quota.get(a), 0);
        while (groupQuota < MIN_GROUP_NODES && assigned > 0) {
            const donor = [...quota.entries()].filter(([a, q]) => q > 1 && group[a] !== g).sort((x, y) => y[1] - x[1])[0];
            if (assigned >= nodeNames.length) {
                if (!donor) break;
                quota.set(donor[0], donor[1] - 1);
                assigned--;
            }
            quota.set(members[0].a, quota.get(members[0].a) + 1);
            assigned++;
            groupQuota++;
        }
    });
    while (assigned < nodeNames.length && areas.length) {
        const a = Number(random.weighted(weightedAreas));
        quota.set(a, quota.get(a) + 1);
        assigned++;
    }

    // Caves: at least one per group when its mountains allow, then by available wall.
    const caveQuota = new Map();
    let cavesLeft = caveCount;
    usableGroups.forEach((g) => {
        const candidates = areas.filter(({ a }) => group[a] === g && caves[a].length);
        if (candidates.length && cavesLeft > 0) {
            const a = random.pick(candidates).a;
            caveQuota.set(a, (caveQuota.get(a) || 0) + 1);
            cavesLeft--;
        }
    });
    for (let guard = 0; cavesLeft > 0 && guard < 500; guard++) {
        const candidates = areas.filter(({ a }) => caves[a].length > (caveQuota.get(a) || 0) * 3);
        if (!candidates.length) break;
        const a = random.pick(candidates).a;
        caveQuota.set(a, (caveQuota.get(a) || 0) + 1);
        cavesLeft--;
    }

    const coastQuota = new Map();
    const coastGroups = random.shuffle([...usableGroups]);
    for (let round = 0; round < COAST_NODES; round++) {
        coastGroups.forEach((g) => {
            if ([...coastQuota.values()].reduce((s, q) => s + q, 0) >= COAST_NODES) return;
            const candidates = areas.filter(({ a }) => group[a] === g && shore[a].length > (coastQuota.get(a) || 0) * 6 &&
                quota.get(a) > (caveQuota.get(a) || 0) + (coastQuota.get(a) || 0));
            if (candidates.length) {
                const a = random.pick(candidates).a;
                coastQuota.set(a, (coastQuota.get(a) || 0) + 1);
            }
        });
    }

    const taken = [];
    const free = (i, spacing) => taken.every((t) => chebyshev(t, i) >= spacing);
    const choose = (candidates) => {
        for (const spacing of [4, 3, 2]) {
            const open = candidates.filter((i) => free(i, spacing));
            if (open.length) return random.pick(open);
        }
        return null;
    };
    const placements = [];
    areas.forEach(({ a }) => {
        const total = quota.get(a);
        const caveTarget = Math.min(caveQuota.get(a) || 0, total);
        const coastTarget = caveTarget + (coastQuota.get(a) || 0);
        for (let n = 0; n < total; n++) {
            const wantCave = n < caveTarget;
            let cell = choose(wantCave ? caves[a] : n < coastTarget ? shore[a] : interior[a]);
            let isCave = wantCave && cell !== null;
            if (cell === null && !wantCave) cell = choose(interior[a]);
            if (cell === null) {
                cell = choose(wantCave ? interior[a] : caves[a]);
                isCave = !wantCave && cell !== null;
            }
            if (cell === null) continue;
            taken.push(cell);
            placements.push({ cell, area: a, isCave });
        }
    });
    // Areas that ran out of room hand their leftover nodes to any area with space.
    while (placements.length < nodeNames.length) {
        const options = areas.flatMap(({ a }) => interior[a].filter((i) => free(i, 2)).map((cell) => ({ cell, area: a })));
        if (!options.length) break;
        const { cell, area: a } = random.pick(options);
        taken.push(cell);
        placements.push({ cell, area: a, isCave: false });
    }
    return { placements, usable, interior, caves };
};

/* ---------- Step 6: roads ---------- */

const addRoads = (random, tiles, connectivity, placements) => {
    const { area } = connectivity;
    const nodeCells = new Set(placements.map(({ cell }) => cell));
    const roads = [];
    let budget = MAX_ROAD_CELLS;
    const byArea = new Map();
    placements.forEach((p) => {
        const anchor = p.isCave ? neighbors4(p.cell).find((n) => area[n] === p.area) : p.cell;
        if (anchor === undefined) return;
        if (!byArea.has(p.area)) byArea.set(p.area, []);
        byArea.get(p.area).push(anchor);
    });
    byArea.forEach((anchors, a) => {
        if (anchors.length < 2) return;
        const linked = [anchors[0]];
        anchors.slice(1).forEach((anchor) => {
            const target = linked.reduce((best, other) => (chebyshev(anchor, other) < chebyshev(anchor, best) ? other : best), linked[0]);
            linked.push(anchor);
            if (!random.chance(0.65)) return;
            const previous = new Int32Array(tiles.length).fill(-2);
            previous[anchor] = -1;
            const queue = [anchor];
            for (let k = 0; k < queue.length && previous[target] === -2; k++) {
                neighbors4(queue[k]).forEach((n) => {
                    if (previous[n] === -2 && area[n] === a && (COSMETIC.has(tiles[n]) || tiles[n] === ROAD || nodeCells.has(n))) {
                        previous[n] = queue[k];
                        queue.push(n);
                    }
                });
            }
            if (previous[target] === -2) return;
            const path = [];
            for (let p = previous[target]; p !== anchor && p >= 0; p = previous[p]) {
                if (!nodeCells.has(p) && tiles[p] !== ROAD) path.push(p);
            }
            if (path.length > budget || path.length > 24) return;
            budget -= path.length;
            const restore = path.map((i) => [i, tiles[i]]);
            path.forEach((i) => { tiles[i] = ROAD; });
            roads.push(restore);
        });
    });
    return roads;
};

/* ---------- Step 7: the template the randomizer consumes ---------- */

const formatRequirement = (alternatives) => alternatives.map((items) => items.join(" & ")).join(" | ");

// Requirement alternatives between every pair of node-bearing areas, routed through areas without nodes.
const areaRequirements = (connectivity, nodeAreas) => {
    const { areaCells, edges } = connectivity;
    const adjacency = areaCells.map(() => []);
    edges.forEach(({ from, to, items }) => {
        adjacency[from].push({ to, items });
        adjacency[to].push({ to: from, items });
    });
    const result = [];
    nodeAreas.forEach((start) => {
        // Search over (area, items) states; stop at areas with nodes.
        const best = new Map();
        const queue = [{ a: start, items: [] }];
        best.set(start, [[]]);
        while (queue.length) {
            const { a, items } = queue.shift();
            if (a !== start && nodeAreas.has(a)) continue;
            adjacency[a].forEach(({ to, items: gate }) => {
                const combined = [...new Set([...items, ...gate])].sort();
                const known = best.get(to) || [];
                if (known.some((k) => k.every((item) => combined.includes(item)))) return;
                best.set(to, [...known.filter((k) => !combined.every((item) => k.includes(item))), combined]);
                queue.push({ a: to, items: combined });
            });
        }
        best.forEach((alternatives, to) => {
            if (to !== start && nodeAreas.has(to) && start < to) result.push({ from: start, to, alternatives });
        });
    });
    return result;
};

const buildTemplate = (template, continent, nodeNames, placements, connectivity, sea, markCoast, sourceTemplate) => {
    const { group } = connectivity;
    const groupIndex = new Map();
    const hubs = new Map();
    const caveNames = nodeNames.filter((name) => sourceTemplate[name].type === "CAVE");
    const otherNames = nodeNames.filter((name) => sourceTemplate[name].type !== "CAVE");
    const assignments = placements.map((p) => ({ ...p, name: p.isCave ? caveNames.shift() || otherNames.shift() : otherNames.shift() || caveNames.shift() }));

    assignments.forEach(({ cell, area, isCave, name }) => {
        const g = group[area];
        if (!groupIndex.has(g)) groupIndex.set(g, groupIndex.size);
        const x = cell % MAP_WIDTH, y = (cell / MAP_WIDTH) | 0;
        const coast = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
            .some(([dx, dy]) => inBounds(x + dx, y + dy) && sea[idx(x + dx, y + dy)]);
        const base = sourceTemplate[name];
        template[name] = {
            locationKey: base.locationKey,
            type: isCave ? "CAVE" : (base.type === "CAVE" ? "ANY" : base.type),
            x,
            y: y + MAP_Y_OFFSET,
            isolationGroup: groupIndex.get(g),
            continent,
            continentName: base.continentName,
            connections: [],
            connectionRequirements: {},
            renderData: { area: continent === 0 ? 0 : 1, subArea: 0 },
            isCave,
            coast: markCoast && coast,
        };
        if (!hubs.has(area)) hubs.set(area, name);
        else template[hubs.get(area)].connections.push(name);
    });

    const links = areaRequirements(connectivity, new Set(hubs.keys()));
    links.forEach(({ from, to, alternatives }) => {
        const source = template[hubs.get(from)], target = hubs.get(to);
        source.connections.push(target);
        const requirement = formatRequirement(alternatives);
        if (requirement) source.connectionRequirements[target] = [requirement];
    });
    return { links, hubs };
};

const terrainCells = (tiles, connectivity) => {
    const rows = [];
    for (let y = 0; y < MAP_HEIGHT; y++) {
        const row = [];
        for (let x = 0; x < MAP_WIDTH; x++) {
            const i = idx(x, y), a = connectivity.area[i];
            const type = tiles[i];
            row.push({
                type, x, y: y + MAP_Y_OFFSET,
                isolationZone: a >= 0 ? a : undefined,
                hardIsolationZone: a >= 0 ? connectivity.group[a] : undefined,
                getType: () => type,
            });
        }
        rows.push(row);
    }
    return rows;
};

const LETTERS = { [GRASS]: "g", [WATER]: "w", [SHALLOWS]: "~", [MOUNTAIN]: "m", [FOREST]: "f", [DESERT]: "d", [SWAMP]: "s",
    [CEMETARY]: "c", [BRIDGE]: "b", [ROAD]: "r", [ROCK]: "o", [LAVA]: "l" };

const textDump = (tiles, placements) => {
    const nodes = new Set(placements.map(({ cell }) => cell));
    let text = "";
    for (let y = 0; y < MAP_HEIGHT; y++) {
        for (let x = 0; x < MAP_WIDTH; x++) {
            const letter = LETTERS[tiles[idx(x, y)]] || "?";
            text += nodes.has(idx(x, y)) ? letter.toUpperCase() : letter;
        }
        text += "\n";
    }
    return text;
};

/* ---------- Putting it together ---------- */

const generateContinentMap = (random, continent, styleName, climateName, gates, nodeNames, caveCount) => {
    const style = STYLES[styleName];
    const climate = CLIMATES[climateName];
    const noise = makeNoise(random);
    const groupLimit = gates.includes("CAVE") ? MAX_GROUPS[continent] : 1;

    const tiles = shapeLand(random, noise, styleName, style);
    sinkSmallLand(tiles, 40);
    const anchors = addStyleFeatures(random, noise, tiles, styleName, climate);
    sinkSmallLand(tiles, 20);

    const regionCount = random.int(...style.regions) + (climate.extraRegions || 0);
    const { region, count } = partitionRegions(random, noise, tiles, regionCount, anchors);
    const initialGroups = components(tiles, (t) => t === GRASS).groups.filter((c) => c.length >= MIN_GROUP).length;
    const barriers = chooseBarriers(random, regionAdjacency(tiles, region), count, style, gates, Math.max(0, groupLimit - initialGroups));
    drawBarriers(random, tiles, region, barriers);
    paintBiomes(random, noise, tiles, region, count, climate, continent);
    smoothCosmetics(tiles);

    let connectivity = deriveConnectivity(tiles);
    connectivity.areaCells.forEach((cells) => { if (cells.length < MIN_AREA) fillCells(tiles, cells); });
    connectivity = deriveConnectivity(tiles);

    const groupSize = (c, g) => c.areaCells.reduce((sum, cells, a) => sum + (c.group[a] === g ? cells.length : 0), 0);
    for (let guard = 0; guard < 12; guard++) {
        const current = connectivity;
        const sizes = [...Array(current.groupCount).keys()].map((g) => ({ g, size: groupSize(current, g) }))
            .filter(({ size }) => size >= MIN_GROUP)
            .sort((a, b) => a.size - b.size);
        if (sizes.length <= groupLimit) break;
        if (!sizes.some(({ g }) => carveConnection(random, tiles, current, g, gates.includes("BOULDER")))) break;
        connectivity = deriveConnectivity(tiles);
    }

    const { placements, usable, caves } = placeNodes(random, tiles, connectivity, nodeNames, caveCount, groupLimit);
    const roads = addRoads(random, tiles, connectivity, placements);
    // Each location tile can split a run in three when the ROM paints it.
    const runLimit = MAP_RUN_BUDGET - RUN_MARGIN - placements.length * 2;
    while (countMapRuns(tiles) > runLimit && roads.length) {
        roads.pop().forEach(([i, t]) => { tiles[i] = t; });
    }
    const nodesPerGroup = new Map();
    placements.forEach(({ area }) => nodesPerGroup.set(connectivity.group[area], (nodesPerGroup.get(connectivity.group[area]) || 0) + 1));
    const groupsOk = [...nodesPerGroup.values()].every((n) => n >= MIN_GROUP_NODES);
    return { tiles, connectivity, placements, usable, caves, groupsOk, runs: countMapRuns(tiles), runLimit, regionCount: count };
};

/* ---------- Death Mountain and Maze Island ---------- */

export const DEATH_MOUNTAIN = 1;
export const MAZE_ISLAND = 3;

// Valley floors per climate. Death Mountain keeps its roads; the climate adds the odd desert, forest or lava valley.
const DM_FLOORS = {
    CLASSIC: { ROAD: 5, DESERT: 1, FOREST: 0.6, CEMETARY: 0.4, LAVA: 0.3 },
    LUSH: { ROAD: 4, FOREST: 2, GRASS: 1.5, SWAMP: 0.6 },
    ARID: { ROAD: 3, DESERT: 3, CEMETARY: 0.6, LAVA: 0.5 },
    HIGHLANDS: { ROAD: 5, GRASS: 1, FOREST: 1, DESERT: 0.6 },
    SWAMPLAND: { ROAD: 3, SWAMP: 2, CEMETARY: 1, FOREST: 0.6 },
    CHAOS: { ROAD: 2, DESERT: 1, FOREST: 1, SWAMP: 1, CEMETARY: 1, LAVA: 1.5 },
};

const continentNodeNames = (continent, sourceTemplate = vanillaTemplate) => Object.keys(sourceTemplate)
    .filter((name) => sourceTemplate[name].continent === continent)
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));

// Node counts of the vanilla isolation zones. Reusing them keeps the randomizer's cave linking as reliable as vanilla.
const vanillaZoneSizes = (continent, sourceTemplate) => {
    const counts = new Map();
    continentNodeNames(continent, sourceTemplate).forEach((name) => {
        const group = sourceTemplate[name].isolationGroup;
        counts.set(group, (counts.get(group) || 0) + 1);
    });
    return [...counts.values()];
};

// Distance (4-neighbour steps through `passable` cells) from every cell to the nearest cell accepted by `test`.
const distanceTo = (tiles, test, passable = () => true) => {
    const distance = new Int32Array(tiles.length).fill(-1);
    const queue = [];
    tiles.forEach((t, i) => { if (test(t, i)) { distance[i] = 0; queue.push(i); } });
    for (let k = 0; k < queue.length; k++) {
        neighbors4(queue[k]).forEach((n) => {
            if (distance[n] === -1 && passable(tiles[n])) {
                distance[n] = distance[queue[k]] + 1;
                queue.push(n);
            }
        });
    }
    return distance;
};

// Pick up to `count` cells, greedily keeping them as far from each other (and from `avoid`) as possible.
const spreadPick = (random, candidates, count, minimum, avoid = []) => {
    const chosen = [];
    const pool = random.shuffle(candidates);
    while (chosen.length < count && pool.length) {
        let best = -1, bestScore = -1;
        pool.forEach((cell, n) => {
            const score = Math.min(99, ...[...chosen, ...avoid].map((c) => chebyshev(c, cell)));
            if (score > bestScore) { bestScore = score; best = n; }
        });
        if (bestScore < minimum) break;
        chosen.push(pool.splice(best, 1)[0]);
    }
    return chosen;
};

const generateDeathMountainMap = (random, noise, climateName, zoneSizes) => {
    const tiles = new Uint8Array(MAP_WIDTH * MAP_HEIGHT).fill(WATER);
    const cx = random.range(26, 38), cy = random.range(34, 41);
    const rx = random.range(21, 25), ry = random.range(27, 31);
    for (let y = 0; y < MAP_HEIGHT; y++) {
        for (let x = 0; x < MAP_WIDTH; x++) {
            const dx = (x - cx) / rx + (noise(x / 9 + 31, y / 9, 2) - 0.5) * 0.5;
            const dy = (y - cy) / ry + (noise(x / 9, y / 9 + 31, 2) - 0.5) * 0.5;
            if (dx * dx + dy * dy <= 1 && !isEdge(idx(x, y), 2)) tiles[idx(x, y)] = MOUNTAIN;
        }
    }
    sinkSmallLand(tiles, 200);
    const fromSea = distanceTo(tiles, (t) => t === WATER);

    // One valley per vanilla zone, kept at least two mountain tiles apart.
    const owner = new Int32Array(tiles.length).fill(-1);
    const inland = [];
    tiles.forEach((t, i) => { if (fromSea[i] >= 4 && !isEdge(i, 3)) inland.push(i); });
    const order = random.shuffle([...zoneSizes.keys()]);
    const seeds = [];
    for (let spacing = 10; spacing >= 5 && seeds.length < zoneSizes.length; spacing--) {
        for (let attempt = 0; attempt < 1500 && seeds.length < zoneSizes.length; attempt++) {
            const cell = random.pick(inland);
            if (seeds.every((s) => chebyshev(s, cell) >= spacing)) seeds.push(cell);
        }
    }
    if (seeds.length < zoneSizes.length) return null;

    const free = (cell, zone) => {
        if (tiles[cell] !== MOUNTAIN || fromSea[cell] < 3 || isEdge(cell, 3) || owner[cell] !== -1) return false;
        const x = cell % MAP_WIDTH, y = (cell / MAP_WIDTH) | 0;
        for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
                if (!inBounds(x + dx, y + dy)) continue;
                const other = owner[idx(x + dx, y + dy)];
                if (other !== -1 && other !== zone) return false;
            }
        }
        return true;
    };
    const floors = DM_FLOORS[climateName];
    // Reserve every valley's seed up front so earlier valleys grow around later ones.
    order.forEach((zone, n) => { owner[seeds[n]] = zone; });
    const zoneCells = order.map((zone, n) => {
        const cells = [seeds[n]];
        const claim = (cell) => { owner[cell] = zone; cells.push(cell); };
        // Winding roads: walkers that mostly keep going straight, with a few short side branches.
        const target = 7 + zoneSizes[zone] * 5 + random.int(0, 8);
        let walker = seeds[n], [dx, dy] = random.pick(DIRS);
        for (let step = 0; step < target * 12 && cells.length < target; step++) {
            if (random.chance(0.28)) [dx, dy] = random.pick(DIRS);
            if (random.chance(0.06)) walker = random.pick(cells);
            const x = walker % MAP_WIDTH + dx, y = ((walker / MAP_WIDTH) | 0) + dy;
            if (!inBounds(x, y)) continue;
            const next = idx(x, y);
            if (owner[next] === zone) walker = next;
            else if (free(next, zone)) { claim(next); walker = next; }
        }
        const floor = TILE[random.weighted(floors)];
        const accent = TILE[random.weighted(floors)];
        const accentCenter = random.pick(cells);
        cells.forEach((cell) => {
            tiles[cell] = accent !== floor && chebyshev(cell, accentCenter) <= 2 ? accent : floor;
        });
        return { zone, cells };
    });
    if (zoneCells.some((z) => z.cells.length < 4)) return null;

    // Caves sit in the valley walls: a mountain tile with a single open side, belonging to exactly one valley.
    const placements = [];
    for (const { zone, cells } of zoneCells) {
        const walls = new Set();
        cells.forEach((cell) => neighbors4(cell).forEach((n) => {
            if (tiles[n] !== MOUNTAIN || isEdge(n, 2)) return;
            const around = neighbors4(n);
            const open = around.filter((m) => WALKABLE.has(tiles[m]));
            if (open.length === 1 && around.every((m) => tiles[m] === MOUNTAIN || WALKABLE.has(tiles[m]))) walls.add(n);
        }));
        const chosen = spreadPick(random, [...walls], zoneSizes[zone], 2, placements.map((p) => p.cell));
        if (chosen.length < zoneSizes[zone]) return null;
        chosen.forEach((cell) => placements.push({ cell, zone, isCave: true, coast: false }));
    }
    return { tiles, placements, zoneCount: zoneSizes.length };
};

const generateMazeIslandMap = (random, noise, nodeCount) => {
    const tiles = new Uint8Array(MAP_WIDTH * MAP_HEIGHT).fill(WATER);
    const cw = random.int(9, 12), ch = random.int(10, 13);
    const w = cw * 2 + 1, h = ch * 2 + 1;
    const x0 = random.int(12, MAP_WIDTH - w - 12), y0 = random.int(10, MAP_HEIGHT - h - 10);
    const offset = random.range(0, 500);
    for (let y = y0 - 4; y < y0 + h + 4; y++) {
        for (let x = x0 - 4; x < x0 + w + 4; x++) {
            const outside = Math.max(x0 - x, x - (x0 + w - 1), y0 - y, y - (y0 + h - 1), 0);
            if (outside <= 1 + Math.round(noise(x / 4 + offset, y / 4, 2) * 2.4)) tiles[idx(x, y)] = MOUNTAIN;
        }
    }
    const cellTile = (cx, cy) => idx(x0 + 1 + cx * 2, y0 + 1 + cy * 2);
    const between = (a, b) => idx(((a % MAP_WIDTH) + (b % MAP_WIDTH)) / 2, (((a / MAP_WIDTH) | 0) + ((b / MAP_WIDTH) | 0)) / 2);
    const cellNeighbors = (cx, cy) => DIRS.map(([dx, dy]) => [cx + dx, cy + dy]).filter(([x, y]) => x >= 0 && y >= 0 && x < cw && y < ch);

    // Recursive backtracker, then a few extra openings so the maze has some loops.
    const visited = new Set([`0,0`]);
    const stack = [[0, 0]];
    tiles[cellTile(0, 0)] = ROAD;
    while (stack.length) {
        const [cx, cy] = stack[stack.length - 1];
        const options = cellNeighbors(cx, cy).filter(([x, y]) => !visited.has(`${x},${y}`));
        if (!options.length) { stack.pop(); continue; }
        const [nx, ny] = random.pick(options);
        visited.add(`${nx},${ny}`);
        tiles[between(cellTile(cx, cy), cellTile(nx, ny))] = ROAD;
        tiles[cellTile(nx, ny)] = ROAD;
        stack.push([nx, ny]);
    }
    for (let cy = 0; cy < ch; cy++) {
        for (let cx = 0; cx < cw; cx++) {
            if (!random.chance(0.08)) continue;
            const [nx, ny] = random.pick(cellNeighbors(cx, cy));
            tiles[between(cellTile(cx, cy), cellTile(nx, ny))] = ROAD;
        }
    }

    // The bridge to East Hyrule leaves from a random side of the island.
    const [sx, sy] = random.pick([[-1, 0], [1, 0], [0, -1], [0, 1]]);
    const along = sx ? random.int(1, ch - 2) : random.int(1, cw - 2);
    const start = sx ? cellTile(sx < 0 ? 0 : cw - 1, along) : cellTile(along, sy < 0 ? 0 : ch - 1);
    let x = start % MAP_WIDTH + sx, y = ((start / MAP_WIDTH) | 0) + sy;
    while (tiles[idx(x + sx, y + sy)] !== WATER) {
        tiles[idx(x, y)] = ROAD;
        x += sx; y += sy;
    }
    const bridgeNode = idx(x, y);
    tiles[bridgeNode] = ROAD;
    const bridgeLength = random.int(5, 8);
    for (let n = 1; n <= bridgeLength && !isEdge(idx(x + sx * n, y + sy * n), 2); n++) tiles[idx(x + sx * n, y + sy * n)] = BRIDGE;

    // Other locations go at the dead ends furthest from the bridge, then on other corridor cells.
    const fromBridge = distanceTo(tiles, (t, i) => i === bridgeNode, (t) => t === ROAD);
    const cells = [];
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) cells.push(cellTile(cx, cy));
    const reachable = cells.filter((c) => fromBridge[c] >= 8);
    const deadEnds = reachable.filter((c) => neighbors4(c).filter((n) => tiles[n] === ROAD).length === 1)
        .sort((a, b) => fromBridge[b] - fromBridge[a]);
    let chosen = spreadPick(random, deadEnds.slice(0, Math.max(nodeCount * 2, 14)), nodeCount - 1, 3, [bridgeNode]);
    if (chosen.length < nodeCount - 1) {
        chosen = [...chosen, ...spreadPick(random, reachable.filter((c) => !chosen.includes(c)), nodeCount - 1 - chosen.length, 2, [bridgeNode, ...chosen])];
    }
    if (chosen.length < nodeCount - 1) return null;
    const placements = [
        { cell: bridgeNode, zone: 0, isCave: false, coast: true },
        ...chosen.map((cell) => ({ cell, zone: 0, isCave: false, coast: false })),
    ];
    return { tiles, placements, zoneCount: 1 };
};

// Template entries for a continent whose zones are joined only by caves or not at all.
const buildZoneTemplate = (template, continent, nodeNames, placements, sourceTemplate) => {
    const hubs = new Map();
    placements.forEach(({ cell, zone, isCave, coast }, n) => {
        const name = nodeNames[n];
        const base = sourceTemplate[name];
        template[name] = {
            locationKey: base.locationKey,
            type: base.type,
            x: cell % MAP_WIDTH,
            y: ((cell / MAP_WIDTH) | 0) + MAP_Y_OFFSET,
            isolationGroup: zone,
            continent,
            continentName: base.continentName,
            connections: [],
            connectionRequirements: {},
            renderData: base.renderData,
            isCave,
            coast,
        };
        if (!hubs.has(zone)) hubs.set(zone, name);
        else template[hubs.get(zone)].connections.push(name);
    });
};

const generateSpecialContinent = (random, continent, climateName, sourceTemplate) => {
    const nodeNames = continentNodeNames(continent, sourceTemplate);
    for (let attempt = 0; attempt < 20; attempt++) {
        const noise = makeNoise(random);
        const result = continent === DEATH_MOUNTAIN
            ? generateDeathMountainMap(random, noise, climateName, vanillaZoneSizes(continent, sourceTemplate))
            : generateMazeIslandMap(random, noise, nodeNames.length);
        if (!result || result.placements.length !== nodeNames.length) continue;
        const runLimit = MAP_RUN_BUDGET - RUN_MARGIN - nodeNames.length * 2;
        const runs = countMapRuns(result.tiles);
        if (runs > runLimit) continue;
        return { ...result, nodeNames, runs, runLimit };
    }
    throw new Error(`Could not generate ${continent === DEATH_MOUNTAIN ? "Death Mountain" : "Maze Island"}`);
};

export const generateSpecialAreas = (seed, { climate = "CLASSIC", sourceTemplate = vanillaTemplate } = {}) => {
    if (!CLIMATES[climate]) throw new Error(`Unknown overworld climate ${climate}`);
    const template = { ...sourceTemplate };
    const maps = [...vanillaMap];
    const continents = [{}, {}, {}, {}];
    const specialRandom = new Random((seed ^ 0x0d3a2e) >>> 0);
    [DEATH_MOUNTAIN, MAZE_ISLAND].forEach((continent) => {
        const { tiles, placements, nodeNames, runs, zoneCount } = generateSpecialContinent(specialRandom, continent, climate, sourceTemplate);
        buildZoneTemplate(template, continent, nodeNames, placements, sourceTemplate);
        maps[continent] = Array.from(tiles);
        continents[continent] = {
            mapBlocks: maps[continent],
            groupCount: zoneCount,
            runs,
            textDump: textDump(tiles, placements),
        };
    });
    return { maps, template, continents };
};

/**
 * Generate West and East Hyrule, and optionally Death Mountain and Maze Island (otherwise they stay vanilla).
 * @param {number} seed
 * @param {{style?: string, climate?: string, gates?: string[], specialAreas?: boolean, sourceTemplate?: Object}} options
 * @returns {{maps: number[][], template: Object, continents: Object[]}}
 */
export const generateOverworld = (seed, { style = "CONTINENT", climate = "CLASSIC", gates = Object.keys(OVERWORLD_GATES), specialAreas = true, sourceTemplate = vanillaTemplate } = {}) => {
    if (!STYLES[style]) throw new Error(`Unknown overworld style ${style}`);
    if (!CLIMATES[climate]) throw new Error(`Unknown overworld climate ${climate}`);
    const random = new Random(seed);
    // Independent RNG streams keep the main continents unchanged by special-area generation.
    const { template, maps, continents } = specialAreas
        ? generateSpecialAreas(seed, { climate, sourceTemplate })
        : { template: { ...sourceTemplate }, maps: [...vanillaMap], continents: [{}, {}, {}, {}] };

    [0, 2].forEach((continent) => {
        const nodeNames = Object.keys(sourceTemplate)
            .filter((name) => sourceTemplate[name].continent === continent)
            .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
        const caveCount = nodeNames.filter((name) => sourceTemplate[name].type === "CAVE").length;
        let result;
        for (let attempt = 0; attempt < 12; attempt++) {
            result = generateContinentMap(random, continent, style, climate, gates, nodeNames, caveCount);
            if (result.placements.length === nodeNames.length && result.groupsOk && result.runs <= result.runLimit) break;
            result = null;
        }
        if (!result) throw new Error(`Could not generate continent ${continent} for seed ${seed}`);

        const { tiles, connectivity, placements, caves } = result;
        const sea = seaMask(tiles);
        const { links } = buildTemplate(template, continent, nodeNames, placements, connectivity, sea, gates.includes("DOCK"), sourceTemplate);
        const terrain = terrainCells(tiles, connectivity);
        maps[continent] = Array.from(tiles);
        continents[continent] = {
            mapBlocks: maps[continent],
            terrain,
            isolationZones: connectivity.areaCells.map((cells) => cells.map((i) => terrain[(i / MAP_WIDTH) | 0][i % MAP_WIDTH])),
            mountainBorders: caves.flat().map((i) => ({ x: i % MAP_WIDTH, y: ((i / MAP_WIDTH) | 0) + MAP_Y_OFFSET })),
            mountainRanges: [],
            connections: links.map(({ from, to, alternatives }) => ({ from, to, blockers: alternatives.flat() })),
            groupCount: new Set(placements.map(({ area }) => connectivity.group[area])).size,
            runs: result.runs,
            textDump: textDump(tiles, placements),
        };
    });

    return { maps, template, continents };
};

/**
 * Paint a little matching terrain around forest, swamp, desert, graveyard and lava locations once the randomizer
 * has mapped locations to nodes. Only interchangeable walkable tiles change, so connectivity is unaffected.
 * @returns the new maps, or the old ones for a continent whose map would no longer fit in the ROM.
 */
export const decorateLocationTerrain = (maps, graphData, locationMetadata, seed = 0) => {
    const random = new Random(seed ^ 0x5eed);
    const result = [...maps];
    [0, 2].forEach((continent) => {
        const tiles = Uint8Array.from(maps[continent]);
        const nodes = Object.values(graphData).filter((node) => node.continent === continent);
        const nodeCells = new Set(nodes.map(({ x, y }) => idx(x, y - MAP_Y_OFFSET)));
        nodes.forEach((node) => {
            const type = LOCATION_TERRAIN[locationMetadata[node.mappedLocation]?.type];
            if (type === undefined) return;
            const center = idx(node.x, node.y - MAP_Y_OFFSET);
            const cells = [center];
            for (let k = 0; k < cells.length && cells.length < 9; k++) {
                random.shuffle(neighbors4(cells[k])).forEach((n) => {
                    if (cells.length < 9 && !cells.includes(n) && COSMETIC.has(tiles[n]) && !nodeCells.has(n) && random.chance(0.75)) cells.push(n);
                });
            }
            cells.slice(1).forEach((i) => { tiles[i] = type; });
        });
        // Worst case for the ROM's own location painting: every location tile differs from its neighbors.
        const painted = Array.from(tiles);
        nodes.forEach(({ x, y }, n) => { painted[idx(x, y - MAP_Y_OFFSET)] = -1 - n; });
        if (countMapRuns(painted) <= MAP_RUN_BUDGET - 8) result[continent] = Array.from(tiles);
    });
    return result;
};
