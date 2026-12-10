import { getSideViewTileCode, readGraphicsByte } from "./Z2Graphics";
import { getSideViewFallExits, SIDE_VIEW_HEIGHT, SIDE_VIEW_WIDTH } from "./Z2Utils";

// Values below come from the FiendsOfTheElements z2disassembly. Each side-view PRG
// bank has the same $851A table layout and a solidity table compared at $8516.
const PRG_BANKS = [1, 1, 2, 2, 3, 4, 4, 5];
const SOLIDITY_TABLES = { 1: 0x93a9, 2: 0x938c, 3: 0x870e, 4: 0x83d9, 5: 0x834b };
const SPECIAL_TILE_TABLE = 0x851a;
const FALLBACK_COLLISION = {
    1: { thresholds: [0xbd, 0x52, 0x8f, 0xc9], breakable: 0x61, crumble: 0x60, lava: 0x80 },
    2: { thresholds: [0xbd, 0x52, 0x8f, 0xc9], breakable: 0x61, crumble: 0x60, lava: 0x80 },
    3: { thresholds: [0x42, 0x53, 0xff, 0xe5], breakable: null, crumble: null, lava: 0x92 },
    4: { thresholds: [0x5f, 0x4b, 0x85, 0xd1], breakable: 0x4c, crumble: 0x4e, lava: 0x83 },
    5: { thresholds: [0x5f, 0x4c, 0x88, 0xc5], breakable: 0x4e, crumble: 0x50, lava: 0x83 }
};

// Link physics from bank 0 $94C5 and bank 7 $D19B.
const JUMP_VELOCITY = { normal: -4, spell: -5 };
const JUMP_COUNTER = { normal: { slow: 0xf0, full: 0x80 }, spell: { slow: 0x80, full: 0x00 } };
const RISING_GRAVITY = 0x30;
const GRAVITY = 0x48;
const MAX_FALL_SPEED = 5;
const MAX_RUN_SPEED = 0x18;
const FULL_SPEED = 0x13;
// Link probe offsets from bank 7 $EAA0/$EAC0.
const SIDE_PROBE = { right: 0x17, left: 0x09 };
const SIDE_PROBE_Y = [-0x1a, -0x06];
const FOOT_PROBES = [0x0c, 0x14];
const HEAD_PROBE_Y = -0x20;
const LAVA_PROBE = 0x0f;
const MAX_SIM_FRAMES = 240;
const SWITCH_FRAMES = [6, 12, 20, 30];
const DIRECTIONS = [-1, 0, 1];

export const TRAVERSAL_LITERALS = ["JUMP", "FAIRY", "HANDY_GLOVE", "DOWNSTAB", "UPSTAB", "KEY"];

export const TRAVERSAL_ASSUMPTIONS = [
    "Collision uses the ROM's per-bank solidity thresholds; breakable, crumbling and lava tiles use each bank's special tile codes.",
    "Jumps are simulated frame by frame with the ROM's jump velocities and gravity while holding A, using a fixed set of left/right steering patterns.",
    "Link keeps running speed across one-tile steps, so a running jump can start from a step or ledge with floor just behind it.",
    "Side entrances use the game's entry-height search: start low at the edge and move up until Link fits.",
    "Fall arrivals keep Link's screen-relative X from the source room's open floor columns.",
    "HANDY_GLOVE breaks blocks Link can stab sideways; DOWNSTAB or UPSTAB is also needed for blocks only reachable from above or below.",
    "Blocks are broken only when Link touches them, and places he has already stood remain usable as launch points after nearby blocks break.",
    "Crumbling floors can be crossed and can also be used to drop through.",
    "The elevator is treated as usable at any height in its shaft, including landing on it from above. The Fairy cannot ride it.",
    "Side exit 63 (back to the overworld) is a real exit when that edge of the room is open.",
    "The Fairy can pass locked doors and is assumed able to collect items. Lava is treated as impassable for the Fairy.",
    "KEY means one palace key used on this room's door; key counting happens when the palace graph is reduced.",
    "Items are collected by touching them with Link's body or the Fairy; sword pickups are not assumed.",
    "Enemies, bosses, damage and magic costs are not modelled yet."
];

export const getSideViewCollision = (graphics, mapSetNumber) => {
    const bank = PRG_BANKS[mapSetNumber];
    if (!graphics?.rom) return FALLBACK_COLLISION[bank];
    const read = address => readGraphicsByte(graphics, bank, address);
    const special = offset => read(SPECIAL_TILE_TABLE + offset) || null;
    return {
        thresholds: [0, 1, 2, 3].map(group => read(SOLIDITY_TABLES[bank] + group - 1)),
        breakable: special(4),
        crumble: special(5),
        lava: special(6)
    };
};

export const itemNode = name => {
    const node = String(name || "ITEM").trim().toUpperCase().replace(/\s+/g, "_");
    return node === "GLOVE" ? "HANDY_GLOVE" : node;
};

const unwrapTerrain = block => {
    let terrain = block;
    while (terrain && "spriteUnderlay" in terrain) terrain = terrain.spriteUnderlay;
    return terrain;
};

export const buildTraversalGrid = (level, mapBuffer, graphics, screen = null) => {
    if (screen !== null && (!Number.isInteger(screen) || screen < 0 || screen > 3)) {
        throw new Error("Traversal screen must be between 0 and 3.");
    }
    const width = screen === null ? 16 * (level.header.widthOfLevelInScreens + 1) : 16;
    const collision = getSideViewCollision(graphics, level.mapSetNumber);
    const cells = [];
    for (let y = 0; y < SIDE_VIEW_HEIGHT; y++) {
        for (let col = 0; col < width; col++) {
            const x = col + (screen === null ? 0 : screen * 16);
            const block = mapBuffer[y * SIDE_VIEW_WIDTH + x];
            const terrain = unwrapTerrain(block);
            const code = graphics ? getSideViewTileCode(graphics, level, terrain, x, y) : null;
            const cell = { door: !!block?.locked, elevator: block?.name === "elevator",
                item: block?.collectable ? itemNode(block.name) : null, code };
            if (Number.isInteger(code)) {
                cell.solid = code >= collision.thresholds[code >> 6];
                cell.breakable = code === collision.breakable;
                cell.crumble = code === collision.crumble;
                cell.lava = code === collision.lava;
            } else {
                cell.solid = !!terrain && !terrain.clear &&
                    !!(terrain.solid || terrain.breakable || terrain.collapsing);
                cell.breakable = !!terrain?.breakable;
                cell.crumble = !!terrain?.collapsing;
                cell.lava = terrain?.name === "lava";
            }
            cells.push(cell);
        }
    }
    return { width, height: SIDE_VIEW_HEIGHT, cells };
};

const exitPresent = exit => !!exit && exit.mapNumber !== 63 && !(exit.mapNumber === 0 && exit.xCoord === 0);
// Side exit 63 leaves the area for the overworld, so it is a real exit for palace entrances.
const sideExitPresent = exit => !!exit && !(exit.mapNumber === 0 && exit.xCoord === 0);

export const findSideViewFallArrivals = (levels, mapNumber, renderLevel) => {
    const arrivals = [];
    levels.forEach((level, sourceMap) => {
        if (!level || sourceMap === mapNumber) return;
        const buffer = renderLevel(level);
        getSideViewFallExits(level, buffer).forEach(exit => {
            if (exit.mapNumber !== mapNumber) return;
            const columns = [];
            for (let x = 0; x < 16; x++) {
                const terrain = unwrapTerrain(buffer[12 * SIDE_VIEW_WIDTH + exit.screen * 16 + x]);
                if (!terrain || terrain.clear || terrain.breakable || terrain.collapsing) columns.push(x);
            }
            arrivals.push({ fromMap: sourceMap, sourceScreen: exit.screen, screen: exit.xCoord, columns });
        });
    });
    return arrivals;
};

// A world holds static terrain plus mutable state (open breakables, door state). Cached
// standing simulations remember which doors/breakables they probed so they can be reused
// whenever those cells are in the same state.
const createWorld = (grid, { jumpSpell, elevator }) => {
    const { width, height, cells } = grid;
    const index = (col, row) => row * width + col;
    const cellAt = (col, row) => (col < 0 || row < 0 || col >= width || row >= height) ? null : cells[index(col, row)];
    const world = { grid, width, height, index, cellAt, jumpSpell, elevator,
        open: new Set(), doorsOpen: false, extraOpen: -1, deps: null, standingCache: new Map() };
    const isOpen = key => world.open.has(key) || key === world.extraOpen;
    const solidCell = (col, row) => {
        if (col < 0 || row < 0 || col >= width || row >= height) return false;
        const key = row * width + col;
        const cell = cells[key];
        if (cell.breakable || cell.door) {
            if (world.deps) world.deps.add(key);
            if (isOpen(key)) return false;
            return cell.solid || (cell.door && !world.doorsOpen);
        }
        return cell.solid && key !== world.extraOpen;
    };
    const solidAt = (px, py) => solidCell(px >> 4, py >> 4);
    const bodyClear = (col, row) => !solidCell(col, row - 1) && !solidCell(col, row - 2);
    const elevatorFloor = (col, row) => !!elevator && elevator.cols.includes(col) &&
        row >= elevator.top + 2 && row <= Math.min(elevator.bottom + 1, height - 1) && bodyClear(col, row);
    const standable = (col, row) => col >= 0 && col < width && row >= 0 && row < height &&
        ((solidCell(col, row) && bodyClear(col, row)) || elevatorFloor(col, row));
    const cellState = key => isOpen(key) || (cells[key].door && !cells[key].solid && world.doorsOpen);
    return Object.assign(world, { solidCell, solidAt, bodyClear, elevatorFloor, standable, cellState });
};

// Advances Link one frame; returns true when the trajectory has ended.
const step = (world, st, input, outcome) => {
    const { solidAt, cellAt, width, height } = world;
    const hit = (set, col, row) => {
        if (col >= 0 && row >= 0 && col < width && row < height) set.add(row * width + col);
    };
    if (input) {
        st.vx += input * (st.vx * input < 0 ? 2 : 1);
        if (st.vx > MAX_RUN_SPEED) st.vx = MAX_RUN_SPEED;
        else if (st.vx < -MAX_RUN_SPEED) st.vx = -MAX_RUN_SPEED;
    }
    if (st.vx) {
        const probe = ((st.subX + st.vx) >> 4) + (st.vx > 0 ? SIDE_PROBE.right : SIDE_PROBE.left);
        let blocked = false;
        for (let i = 0; i < SIDE_PROBE_Y.length; i++) {
            if (solidAt(probe, st.y + SIDE_PROBE_Y[i])) {
                blocked = true;
                hit(outcome.sideHits, probe >> 4, (st.y + SIDE_PROBE_Y[i]) >> 4);
            }
        }
        if (blocked) st.vx = 0;
        else st.subX += st.vx;
    }
    const x = st.subX >> 4;
    let bumped = false;
    if (st.vy < 0) {
        for (let i = 0; i < FOOT_PROBES.length; i++) {
            if (solidAt(x + FOOT_PROBES[i], st.y + HEAD_PROBE_Y)) {
                bumped = true;
                hit(outcome.upHits, (x + FOOT_PROBES[i]) >> 4, (st.y + HEAD_PROBE_Y) >> 4);
            }
        }
    }
    const gravity = st.vy < 0 ? RISING_GRAVITY : GRAVITY;
    if (bumped) {
        if (st.vy < -1) {
            st.vy = -1;
            st.counter = 0;
        }
    } else {
        st.y += st.vy;
    }
    st.counter += gravity;
    if (st.counter > 0xff) {
        st.counter &= 0xff;
        if (st.vy < MAX_FALL_SPEED) st.vy++;
    }
    const { y, vy } = st;

    const centerCol = (x + 16) >> 4;
    if (centerCol < 0 || centerCol >= width) {
        outcome.exits.add(centerCol < 0 ? "LEFT" : "RIGHT");
        return true;
    }
    const colA = (x + SIDE_PROBE.left) >> 4;
    const colB = (x + SIDE_PROBE.right) >> 4;
    for (let row = Math.max(0, (y - 31) >> 4); row <= Math.min(height - 1, (y - 1) >> 4); row++) {
        if (colA >= 0 && colA < width) outcome.cells.add(row * width + colA);
        if (colB !== colA && colB >= 0 && colB < width) outcome.cells.add(row * width + colB);
    }
    if (centerCol === 0) outcome.exits.add("LEFT");
    if (centerCol === width - 1) outcome.exits.add("RIGHT");

    // The elevator can be called to any height, so entering its shaft lands on it.
    if (vy >= 0 && world.elevator && (y & 15) <= vy) {
        const row = y >> 4;
        const col = [(x + FOOT_PROBES[0]) >> 4, (x + FOOT_PROBES[1]) >> 4]
            .find(candidate => world.elevatorFloor(candidate, row) && !world.solidCell(candidate, row));
        if (col !== undefined) {
            outcome.landings.add(row * width + col);
            return true;
        }
    }
    if (vy >= 0) {
        let landed = false;
        for (let i = 0; i < FOOT_PROBES.length; i++) {
            if (solidAt(x + FOOT_PROBES[i], y)) {
                landed = true;
                hit(outcome.downHits, (x + FOOT_PROBES[i]) >> 4, y >> 4);
            }
        }
        if (landed) {
            const row = y >> 4;
            const candidates = [centerCol, (x + FOOT_PROBES[0]) >> 4, (x + FOOT_PROBES[1]) >> 4];
            const col = candidates.find(candidate => world.standable(candidate, row) && world.solidCell(candidate, row));
            if (col !== undefined) outcome.landings.add(row * width + col);
            return true;
        }
    }
    if (cellAt((x + LAVA_PROBE) >> 4, y >> 4)?.lava) return true;
    if (y - 32 >= height * 16) {
        outcome.falls.add(centerCol);
        return true;
    }
    return false;
};

const startState = start => ({ subX: start.x * 16, y: start.y, vx: start.vx, vy: start.vy, counter: start.counter });

const simulate = (world, start, input, outcome) => {
    const st = startState(start);
    for (let frame = 0; frame < MAX_SIM_FRAMES; frame++) {
        if (step(world, st, input, outcome)) return;
    }
};

// Holds one direction and, at each switch frame, branches into the other directions.
// Sharing prefixes this way covers every first/then steering pattern far more cheaply.
const simulateSteering = (world, start, outcome) => {
    DIRECTIONS.forEach(first => {
        const st = startState(start);
        for (let frame = 0; frame < MAX_SIM_FRAMES; frame++) {
            if (SWITCH_FRAMES.includes(frame)) {
                DIRECTIONS.forEach(then => {
                    if (then === first) return;
                    const branch = { ...st };
                    for (let f = frame; f < MAX_SIM_FRAMES; f++) {
                        if (step(world, branch, then, outcome)) break;
                    }
                });
            }
            if (step(world, st, first, outcome)) return;
        }
    });
};

const newOutcome = () => ({ landings: new Set(), exits: new Set(), falls: new Set(), cells: new Set(),
    sideHits: new Set(), upHits: new Set(), downHits: new Set() });

const standingX = col => col * 16 - 8;

const simulateFall = (world, x, y, vx, outcome = newOutcome(), inputs = DIRECTIONS) => {
    inputs.forEach(input => simulate(world, { x, y, vx, vy: 0, counter: 0 }, input, outcome));
    return outcome;
};

const computeStanding = (world, col, row, onElevator) => {
    const outcome = newOutcome();
    const key = world.index(col, row);
    [-1, 1].forEach(direction => {
        const next = col + direction;
        if (next < 0 || next >= world.width || !world.bodyClear(next, row) || world.standable(next, row)) return;
        // Both foot probes must leave the ledge before Link starts falling.
        const start = standingX(col) + direction * 13;
        simulateFall(world, start, row * 16, direction * MAX_RUN_SPEED, outcome);
        simulateFall(world, start, row * 16, direction * 2, outcome, [0]);
    });
    if (onElevator) return outcome;
    if (world.grid.cells[key].crumble) {
        world.extraOpen = key;
        simulateFall(world, standingX(col), row * 16 + 1, 0, outcome);
        world.extraOpen = -1;
    }
    const y = row * 16;
    const kind = world.jumpSpell ? "spell" : "normal";
    // Running starts need only about 12 px. Link keeps his speed when he hops up or drops
    // down a one-tile step, so floor one row above or below also counts as runway.
    const starts = [{ x: standingX(col), vx: 0 }];
    [-1, 1].forEach(direction => {
        if (![row, row - 1, row + 1].some(r => world.standable(col - direction, r))) return;
        starts.push({ x: standingX(col), vx: direction * MAX_RUN_SPEED });
        if (!world.standable(col + direction, row)) starts.push({ x: standingX(col) + direction * 11, vx: direction * MAX_RUN_SPEED });
    });
    starts.forEach(start => {
        const full = Math.abs(start.vx) >= FULL_SPEED;
        simulateSteering(world, {
            x: start.x, y, vx: start.vx, vy: JUMP_VELOCITY[kind],
            counter: JUMP_COUNTER[kind][full ? "full" : "slow"]
        }, outcome);
    });
    return outcome;
};

const standingOutcome = (world, col, row, onElevator) => {
    const key = world.index(col, row) * 2 + (onElevator ? 1 : 0);
    let variants = world.standingCache.get(key);
    if (!variants) world.standingCache.set(key, variants = []);
    const cached = variants.find(variant => variant.deps.every(([cell, state]) => world.cellState(cell) === state));
    if (cached) return cached.outcome;
    world.deps = new Set();
    const outcome = computeStanding(world, col, row, onElevator);
    const deps = [...world.deps].map(cell => [cell, world.cellState(cell)]);
    world.deps = null;
    variants.push({ deps, outcome });
    return outcome;
};

const findElevator = (grid, exits) => {
    const position = grid.cells.findIndex(cell => cell.elevator);
    if (position < 0) return null;
    const col = position % grid.width;
    const startRow = Math.floor(position / grid.width);
    const open = row => row >= 0 && row < grid.height && !grid.cells[row * grid.width + col].solid;
    let top = startRow;
    let bottom = startRow;
    while (open(top - 1)) top--;
    while (open(bottom + 1)) bottom++;
    const shaftOpen = c => c >= 0 && c < grid.width && !grid.cells[bottom * grid.width + c].solid;
    const cols = [col, ...[col + 1, col - 1].filter(shaftOpen).slice(0, 1)];
    return { col, cols, top, bottom, up: top === 0 && exitPresent(exits.upExit), down: bottom === grid.height - 1 && exitPresent(exits.downExit) };
};

const exploreLink = (world, seeds, room) => {
    const visited = new Set();
    const queue = [];
    const reached = new Set();
    const cells = new Set(seeds.cells || []);
    const hits = { side: new Set(), up: new Set(), down: new Set() };
    const { width, index, elevatorFloor } = world;
    const visit = key => {
        if (visited.has(key)) return;
        visited.add(key);
        queue.push(key);
    };
    const absorb = outcome => {
        outcome.landings.forEach(visit);
        outcome.exits.forEach(exit => room.sideTargets.includes(exit) && reached.add(exit));
        outcome.falls.forEach(col => {
            const target = room.fallTargetForColumn(col);
            if (target) reached.add(target);
        });
        outcome.cells.forEach(cell => cells.add(cell));
        outcome.sideHits.forEach(cell => hits.side.add(cell));
        outcome.upHits.forEach(cell => hits.up.add(cell));
        outcome.downHits.forEach(cell => hits.down.add(cell));
    };
    seeds.standing.forEach(visit);
    seeds.outcomes.forEach(absorb);

    for (let head = 0; head < queue.length; head++) {
        const key = queue[head];
        const col = key % width;
        const row = Math.floor(key / width);
        const onElevator = elevatorFloor(col, row) && !world.solidCell(col, row);
        if (row >= 1) cells.add(index(col, row - 1));
        if (row >= 2) cells.add(index(col, row - 2));
        if (col === 0 && room.sideTargets.includes("LEFT")) reached.add("LEFT");
        if (col === width - 1 && room.sideTargets.includes("RIGHT")) reached.add("RIGHT");

        if (onElevator) {
            const elevator = room.elevator;
            for (let r = elevator.top + 2; r < world.height && r <= elevator.bottom + 1; r++) {
                if (elevatorFloor(col, r)) visit(index(col, r));
            }
            if (row === elevator.top + 2 && elevator.up) reached.add("UP");
            if (row >= elevator.bottom && elevator.down) reached.add("DOWN");
        }

        [-1, 1].forEach(direction => {
            const next = col + direction;
            if (next < 0 || next >= width) return;
            if (!world.bodyClear(next, row)) {
                [row - 1, row - 2].forEach(r => r >= 0 && hits.side.add(index(next, r)));
                return;
            }
            if (world.standable(next, row)) visit(index(next, row));
        });
        absorb(standingOutcome(world, col, row, onElevator));
    }
    return { reached, cells, hits, standing: visited };
};

const exploreFairy = (world, seeds, room, reached) => {
    const { width, height, grid, index } = world;
    const passable = key => {
        const cell = grid.cells[key];
        if (cell.lava) return false;
        return !world.solidCell(key % width, Math.floor(key / width)) || (cell.door && !cell.solid);
    };
    const visited = new Set();
    const queue = [...seeds].filter(key => key >= 0 && key < grid.cells.length && passable(key));
    queue.forEach(key => visited.add(key));
    const cells = new Set();
    while (queue.length) {
        const key = queue.shift();
        cells.add(key);
        const col = key % width;
        const row = Math.floor(key / width);
        if (grid.cells[key].item) room.itemsAt(key).forEach(item => reached.add(item));
        if (col === 0 && room.sideTargets.includes("LEFT")) reached.add("LEFT");
        if (col === width - 1 && room.sideTargets.includes("RIGHT")) reached.add("RIGHT");
        if (row === height - 1) {
            const target = room.fallTargetForColumn(col);
            if (target) reached.add(target);
        }
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
            const nx = col + dx;
            const ny = row + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
            const next = index(nx, ny);
            if (visited.has(next) || !passable(next)) return;
            visited.add(next);
            queue.push(next);
        });
    }
    return cells;
};

const entrySeeds = (world, room, entrance) => {
    const { width, index } = world;
    const seeds = { standing: [], outcomes: [] };
    const entry = room.entries.find(candidate => candidate.name === entrance);
    if (entry) {
        const col = entry.screen * 16 + 8;
        const x = entry.screen * 256 + 0x70;
        if (entry.fall) {
            seeds.outcomes.push(simulateFall(world, x, 0x10, 0));
        } else {
            let row = 10;
            while (row > 1 && [row, row - 1, row - 2].some(r => world.solidCell(col, r))) row--;
            seeds.outcomes.push(simulateFall(world, x, (row + 1) * 16, 0));
        }
    }
    if (room.itemEntrances.includes(entrance)) {
        const cells = [...room.itemCells].filter(([, name]) => name === entrance).map(([key]) => key);
        // Independent return probes start at fitting pickup-touch positions, not at a room edge.
        seeds.cells = cells.filter(key => !world.solidCell(key % width, Math.floor(key / width)));
        cells.forEach(key => {
            const col = key % width, row = Math.floor(key / width);
            [row + 1, row + 2].forEach(feet => {
                if (world.bodyClear(col, feet)) {
                    seeds.outcomes.push(simulateFall(world, standingX(col), feet * 16, 0));
                }
            });
        });
    }
    if (entrance === "LEFT" || entrance === "RIGHT") {
        const col = entrance === "LEFT" ? 0 : width - 1;
        // bank 7 $E032: start at Y=$AF and move up a tile while Link collides.
        let row = 10;
        while (row > 1 && [row, row - 1, row - 2].some(r => world.solidCell(col, r))) row--;
        const floor = row + 1;
        if (world.standable(col, floor)) {
            seeds.standing.push(index(col, floor));
        } else {
            const direction = entrance === "LEFT" ? 1 : -1;
            seeds.outcomes.push(simulateFall(world, standingX(col), floor * 16, direction * 16));
        }
    } else if (room.elevator && ((entrance === "UP" && room.elevator.up) || (entrance === "DOWN" && room.elevator.down))) {
        for (let r = room.elevator.top + 2; r < world.height && r <= room.elevator.bottom + 1; r++) {
            if (world.elevatorFloor(room.elevator.col, r)) seeds.standing.push(index(room.elevator.col, r));
        }
    }
    if (entrance === room.fallEntrance) {
        room.fallArrivals.forEach(arrival => arrival.columns.forEach(column => {
            const col = arrival.screen * 16 + column;
            if (col < width) seeds.outcomes.push(simulateFall(world, standingX(col), 0, 0));
        }));
    }
    return seeds;
};

const subsetsOf = literals => {
    const subsets = [[]];
    literals.forEach(literal => subsets.slice().forEach(subset => subsets.push([...subset, literal])));
    return subsets.filter(subset => !(subset.some(literal => literal === "DOWNSTAB" || literal === "UPSTAB") &&
        !subset.includes("HANDY_GLOVE")));
};

const minimalSets = sets => sets.filter(set => !sets.some(other => other !== set &&
    other.length < set.length && other.every(literal => set.includes(literal))));

export const formatRequirementSets = sets => {
    if (!sets.length) return null;
    if (sets.some(set => set.length === 0)) return [];
    return [sets.map(set => set.join(" & ")).join(" | ")];
};

export const parseRequirements = requirements => {
    // Array entries are ANDed; inside one entry, | binds looser than &.
    let sets = [[]];
    (requirements || []).forEach(requirement => {
        const options = requirement.split("|").map(option =>
            option.split("&").map(literal => literal.trim()).filter(Boolean)
                .map(literal => literal === "GLOVE" ? "HANDY_GLOVE" : literal));
        sets = sets.flatMap(set => options.map(option => [...new Set([...set, ...option])]));
    });
    return minimalSets(sets.map(set => TRAVERSAL_LITERALS.filter(literal => set.includes(literal))
        .concat(set.filter(literal => !TRAVERSAL_LITERALS.includes(literal)).sort())));
};

const sameSets = (a, b) => a.length === b.length &&
    a.every(set => b.some(other => other.length === set.length && other.every(literal => set.includes(literal))));

export const analyzeTraversalGrid = (grid,
    { exits = {}, fallExits = [], fallArrivals = [], entries = [], itemEntrances = false } = {}) => {
    entries.forEach(entry => {
        if (!entry.name || !Number.isInteger(entry.screen) || entry.screen < 0 || entry.screen * 16 + 8 >= grid.width) {
            throw new Error(`Entry ${entry.name || "(unnamed)"} is outside the room.`);
        }
    });
    const elevator = findElevator(grid, exits);
    const edgeOpen = col => Array.from({ length: grid.height - 2 }, (_, row) => grid.cells[row * grid.width + col])
        .some(cell => !cell.solid);
    const sideTargets = ["LEFT", "RIGHT"].filter(side => sideExitPresent(exits[`${side.toLowerCase()}Exit`]) &&
        edgeOpen(side === "LEFT" ? 0 : grid.width - 1));
    const fallNames = new Map();
    fallExits.forEach(exit => fallNames.set(exit.screen,
        fallExits.length === 1 && !elevator?.down ? "DOWN" : `DOWN@${exit.screen + 1}`));
    const fallEntrance = fallArrivals.length ? (elevator?.up ? "UP@FALL" : "UP") : null;
    const itemNames = new Map();
    const itemCells = new Map();
    const itemCounts = {};
    grid.cells.forEach((cell, key) => {
        if (!cell.item) return;
        const origin = [...itemCells.keys()].find(other => grid.cells[other].item === cell.item &&
            Math.abs((other % grid.width) - (key % grid.width)) <= 1 && Math.abs(Math.floor(other / grid.width) - Math.floor(key / grid.width)) <= 1);
        if (origin !== undefined) {
            itemCells.set(key, itemCells.get(origin));
            return;
        }
        itemCounts[cell.item] = (itemCounts[cell.item] || 0) + 1;
        const name = itemCounts[cell.item] > 1 ? `${cell.item}#${itemCounts[cell.item]}` : cell.item;
        itemNames.set(key, name);
        itemCells.set(key, name);
    });
    const items = [...new Set(itemNames.values())];
    const room = {
        elevator, sideTargets, fallArrivals, fallEntrance,
        entries, itemCells, itemEntrances: itemEntrances ? items : [],
        fallTargetForColumn: col => elevator?.cols.includes(col) ? null : fallNames.get(Math.floor(col / 16)) || null,
        itemsAt: key => itemCells.has(key) ? [itemCells.get(key)] : []
    };
    const entrances = [...sideTargets];
    if (elevator?.up) entrances.push("UP");
    if (elevator?.down) entrances.push("DOWN");
    if (fallEntrance) entrances.push(fallEntrance);
    entrances.push(...entries.map(entry => entry.name), ...room.itemEntrances);
    const exitTargets = [...sideTargets];
    if (elevator?.up) exitTargets.push("UP");
    if (elevator?.down) exitTargets.push("DOWN");
    exitTargets.push(...new Set(fallNames.values()));

    const hasBreakable = grid.cells.some(cell => cell.breakable);
    const hasDoor = grid.cells.some(cell => cell.door);
    const literals = TRAVERSAL_LITERALS.filter(literal =>
        literal === "JUMP" || literal === "FAIRY" ||
        (literal === "KEY" ? hasDoor : hasBreakable));
    const worlds = new Map();
    const worldFor = (open, abilities) => {
        const jumpSpell = abilities.includes("JUMP");
        if (!worlds.has(jumpSpell)) worlds.set(jumpSpell, createWorld(grid, { jumpSpell, elevator }));
        const world = worlds.get(jumpSpell);
        world.open = open;
        world.doorsOpen = abilities.includes("KEY");
        return world;
    };
    const linkCache = new Map();
    const exploreAsLink = (entrance, linkAbilities, extraStanding = []) => {
        const open = new Set();
        const reached = new Set();
        const cells = new Set();
        const standing = new Set();
        for (let pass = 0; pass < 16; pass++) {
            const world = worldFor(open, linkAbilities);
            const seeds = entrySeeds(world, room, entrance);
            // Spots reached before more blocks were broken stay usable as launch points.
            seeds.standing.push(...extraStanding, ...standing);
            const pass_ = exploreLink(world, seeds, room);
            pass_.reached.forEach(target => reached.add(target));
            pass_.cells.forEach(cell => cells.add(cell));
            pass_.standing.forEach(cell => standing.add(cell));
            if (!linkAbilities.includes("HANDY_GLOVE")) break;
            const breakable = key => grid.cells[key].breakable && !open.has(key);
            const broken = [...pass_.hits.side].filter(breakable);
            if (linkAbilities.includes("UPSTAB")) broken.push(...[...pass_.hits.up].filter(breakable));
            if (linkAbilities.includes("DOWNSTAB")) broken.push(...[...pass_.hits.down].filter(breakable));
            if (!broken.length) break;
            broken.forEach(key => open.add(key));
        }
        cells.forEach(key => room.itemsAt(key).forEach(item => reached.add(item)));
        return { reached, cells, standing, open };
    };
    const explore = (entrance, abilities) => {
        const fairy = abilities.includes("FAIRY");
        const linkAbilities = abilities.filter(literal => literal !== "FAIRY");
        const cacheKey = `${entrance}|${abilities.join(",")}`;
        if (linkCache.has(cacheKey)) return linkCache.get(cacheKey);
        let result = exploreAsLink(entrance, linkAbilities);
        if (fairy) {
            // The Fairy can turn back into Link anywhere he fits, so alternate until stable.
            for (let round = 0; round < 4; round++) {
                const world = worldFor(result.open, linkAbilities);
                const reached = new Set(result.reached);
                const fairyCells = exploreFairy(world, result.cells, room, reached);
                const { standing } = result;
                const landings = [...fairyCells].map(key => key + 2 * grid.width)
                    .filter(key => key < grid.cells.length && !standing.has(key) &&
                        world.standable(key % grid.width, Math.floor(key / grid.width)));
                result = { ...result, reached, fairyCells };
                if (!landings.length) break;
                const next = exploreAsLink(entrance, linkAbilities, [...result.standing, ...landings]);
                next.reached.forEach(target => reached.add(target));
                result = { ...next, reached, fairyCells };
            }
        }
        linkCache.set(cacheKey, result);
        return result;
    };

    const subsets = subsetsOf(literals).sort((a, b) => a.length - b.length);
    const targets = [...exitTargets, ...items];
    const found = new Map();
    const possible = new Map(entrances.map(entrance => [entrance, explore(entrance, literals).reached]));
    const covered = (entrance, subset) => targets.every(target => target === entrance ||
        !possible.get(entrance).has(target) ||
        (found.get(`${entrance}->${target}`) || []).some(set => set.every(literal => subset.includes(literal))));
    entrances.forEach(entrance => subsets.forEach(subset => {
        // Remedies only ever add options, so a subset whose targets are all covered adds nothing.
        if (subset.length && covered(entrance, subset)) return;
        explore(entrance, subset).reached.forEach(target => {
            if (target === entrance) return;
            const key = `${entrance}->${target}`;
            if (!found.has(key)) found.set(key, []);
            found.get(key).push(subset);
        });
    }));
    const connections = [];
    const unreachable = [];
    entrances.forEach(from => [...exitTargets, ...items].forEach(to => {
        if (from === to) return;
        const sets = minimalSets(found.get(`${from}->${to}`) || []);
        const requirements = formatRequirementSets(sets);
        if (requirements) connections.push({ from, to, requirements, sets });
        else unreachable.push({ from, to });
    }));
    return { entrances, exits: exitTargets, items, literals, connections, unreachable, elevator,
        fallExits: fallExits.map(exit => ({ ...exit, name: fallNames.get(exit.screen) })),
        fallEntrance, explore: (entrance, abilities) => explore(entrance, abilities) };
};

// Markers turn non-item spots (a crystal statue, a boss arena) into reachable targets.
// Each marker is { name, col, rows }; only non-solid cells are marked.
export const markTraversalTargets = (grid, markers = []) => {
    markers.forEach(({ name, col, rows }) => {
        const keys = [];
        [col, col + 1].filter(c => c >= 0 && c < grid.width).forEach(c => rows.forEach(row => {
            if (row < 0 || row >= grid.height) return;
            const key = row * grid.width + c;
            if (!grid.cells[key].solid && !grid.cells[key].item) keys.push(key);
        }));
        keys.forEach(key => { grid.cells[key] = { ...grid.cells[key], item: name }; });
    });
    return grid;
};

// presence[screen] === false means the game starts with that screen's door open and item gone
// (one RAM bit per screen is shared by its door and its item).
// With items: false only doors are affected (used when item presence is decided later).
export const applyScreenPresence = (grid, presence, { items = true } = {}) => {
    if (!presence) return grid;
    grid.cells.forEach((cell, key) => {
        if (presence[Math.floor((key % grid.width) / 16)] === false && (cell.door || (items && cell.item))) {
            grid.cells[key] = { ...cell, door: false, item: items ? null : cell.item };
        }
    });
    return grid;
};

// Renames the collectable at each { col, row, label } so every item slot becomes its own target.
export const labelItemSlots = (grid, slots) => {
    slots.forEach(({ col, row, label }) => {
        const key = row * grid.width + col;
        if (col >= 0 && col < grid.width && grid.cells[key]?.item) grid.cells[key] = { ...grid.cells[key], item: label };
    });
    return grid;
};

export const analyzeSideViewRoom = (level, mapBuffer, graphics,
    { fallArrivals = [], markers = [], presence = null, itemPresence = true, itemSlots = null,
        entries = [], itemEntrances = false, screen = null } = {}) => {
    const origin = screen === null ? 0 : screen * 16;
    let grid = applyScreenPresence(buildTraversalGrid(level, mapBuffer, graphics, screen),
        screen === null || !presence ? presence : [presence[screen]], { items: itemPresence });
    if (itemSlots) grid = labelItemSlots(grid, itemSlots.map(slot => ({ ...slot, col: slot.col - origin })));
    grid = markTraversalTargets(grid, markers.map(marker => ({ ...marker, col: marker.col - origin })));
    const fallExits = screen === null ? getSideViewFallExits(level, mapBuffer) : [];
    return { grid, ...analyzeTraversalGrid(grid, { exits: level.exits, fallExits, fallArrivals, entries, itemEntrances }) };
};

export const compareWithRoomMeta = (analysis, metaRoom) => {
    if (!metaRoom) return [];
    const ours = new Map(analysis.connections.map(connection => [`${connection.from}->${connection.to}`, connection]));
    const rows = [];
    const seen = new Set();
    (metaRoom.connections || []).forEach(({ from: rawFrom, to: rawTo, requirements }) => {
        const [from, to] = [rawFrom, rawTo].map(node => node === "GLOVE" ? "HANDY_GLOVE" : node);
        const expected = parseRequirements(requirements);
        const forward = ours.get(`${from}->${to}`);
        const backward = ours.get(`${to}->${from}`);
        const actual = forward || backward;
        if (forward) seen.add(`${from}->${to}`);
        if (backward) seen.add(`${to}->${from}`);
        rows.push({ from, to, expected: requirements, actual: actual?.requirements || null,
            status: !actual ? "missing" : sameSets(expected, actual.sets) ? "match" :
                sameSets(expected, actual.sets.filter(set => !set.includes("FAIRY"))) ? "fairy" : "differs" });
    });
    analysis.connections.forEach(connection => {
        const key = `${connection.from}->${connection.to}`;
        if (!seen.has(key)) rows.push({ from: connection.from, to: connection.to, expected: null,
            actual: connection.requirements, status: "new" });
    });
    return rows;
};
