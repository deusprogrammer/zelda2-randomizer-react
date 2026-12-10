import { ENEMY_SPAWN_Y } from "./Z2Enemies";
import { analyzeSideViewRoom, findSideViewFallArrivals, formatRequirementSets, TRAVERSAL_LITERALS } from "./Z2Traversal";

export const PALACES = [
    { id: "P1", name: "Parapa Palace", mapSet: 5, entrance: 0 },
    { id: "P2", name: "Midoro Palace", mapSet: 5, entrance: 14 },
    { id: "P3", name: "Island Palace", mapSet: 6, entrance: 0 },
    { id: "P4", name: "Maze Island Palace", mapSet: 6, entrance: 15 },
    { id: "P5", name: "Palace on the Sea", mapSet: 5, entrance: 35 },
    { id: "P6", name: "Three-Eye Rock Palace", mapSet: 6, entrance: 36 },
    { id: "GP", name: "Great Palace", mapSet: 7, entrance: 0 }
];

export const PALACE_ASSUMPTIONS = [
    "A palace is every room reachable through room exits from its entrance room. Link enters from the overworld side (exit 63) of the entrance room.",
    "Leaving through a side exit enters the next room from the opposite side; elevators arrive on the other room's elevator; falls arrive from the top.",
    "Every key Link can reach is picked up. Each KEY in a room's requirements means that room's one locked door, which uses a key and stays open.",
    "The ROM's initial item presence bits are applied: a door on a screen whose bit is clear starts unlocked, and an item there starts collected (vanilla P1 pre-opens 4 of its 8 doors).",
    "The boss in a crystal statue room drops a key when beaten (it counts like any other key). Other key-dropping enemies, such as the Rebonack minibosses in P6, are not counted.",
    "MAGIC_KEY opens every locked door without using keys. The Fairy can fly past doors without using keys.",
    "Guaranteed requirements must hold for any order in which the player opens doors, and still hold if they also have extra abilities (more abilities can mean more doors to waste keys on).",
    "Palace completion means reaching the crystal statue, or Thunderbird in the Great Palace. Boss fights, the Great Palace barrier and combat spells are not derived.",
    "Point bags and 1UP dolls are minor items and do not count as the palace item."
];

export const MINOR_ITEM = /(^\d+P_BAG|^1UP)(#\d+)?$/;
const KEY_ITEM = /^(BOSS_)?KEY(#\d+)?$/;
export const itemKind = name => KEY_ITEM.test(name) ? "key" : name === "CRYSTAL" || name === "BOSS" ? "goal" :
    MINOR_ITEM.test(name) ? "minor" : "major";

// Initial item presence bits (bank 5, copied to RAM $0680/$06A0/$06C0 on a new game). Each palace
// room has 4 bits, one per screen; a clear bit means that screen's door starts open and its item
// starts collected.
export const PRESENCE_OFFSETS = { 5: 0x17ba5, 6: 0x17bc5, 7: 0x17be5 };
export const readScreenPresence = (rawBytes, mapSet, mapNumber) => {
    const offset = PRESENCE_OFFSETS[mapSet];
    if (!rawBytes || offset === undefined || offset + (mapNumber >> 1) >= rawBytes.length) return null;
    const byte = rawBytes[offset + (mapNumber >> 1)];
    const nibble = mapNumber & 1 ? byte & 0x0f : byte >> 4;
    return [0, 1, 2, 3].map(screen => !!(nibble & (0x08 >> screen)));
};
const OUTSIDE = "OUTSIDE";
const exitPresent = exit => !!exit && !(exit.mapNumber === 0 && exit.xCoord === 0);

export const findPalaceRooms = (levels, entrance) => {
    const rooms = new Set();
    const queue = [entrance];
    while (queue.length) {
        const mapNumber = queue.shift();
        if (rooms.has(mapNumber) || mapNumber === 63 || !levels[mapNumber]) continue;
        rooms.add(mapNumber);
        Object.values(levels[mapNumber].exits || {}).forEach(exit => {
            if (exitPresent(exit) && exit.mapNumber !== 63) queue.push(exit.mapNumber);
        });
    }
    return [...rooms].sort((a, b) => a - b);
};

const ALL_ROWS = Array.from({ length: 13 }, (_, row) => row);
const isCrystalSlot = enemy => /crystal slot/i.test(enemy.name || "");

export const getPalaceMarkers = level => {
    const enemies = level.enemyData?.enemies || [];
    const bossRoom = enemies.some(isCrystalSlot);
    return enemies.flatMap(enemy => {
        if (isCrystalSlot(enemy)) {
            const spawnY = ENEMY_SPAWN_Y[enemy.y & 7];
            const rows = [];
            for (let row = Math.floor((spawnY - 31) / 16); row <= Math.floor((spawnY - 1) / 16); row++) rows.push(row);
            return [{ name: "CRYSTAL", col: enemy.x, rows }];
        }
        if (bossRoom) {
            // A beaten boss turns into a key in the middle of its screen.
            return [{ name: "BOSS_KEY", col: Math.floor(enemy.x / 16) * 16 + 7, rows: ALL_ROWS }];
        }
        if (level.mapSetNumber === 7 && /thunder bird/i.test(enemy.name || "")) {
            // Thunderbird flies around the arena, so reaching its column at any height counts.
            return [{ name: "BOSS", col: enemy.x, rows: ALL_ROWS }];
        }
        return [];
    });
};

// With itemSlots, every collectable stays present and is labeled by its slot (doors keep the ROM presence),
// so item layouts can be applied to the graph later without re-analyzing the room.
export const analyzePalaceRoom = (levels, mapNumber, renderLevel, graphics, rawBytes, itemSlots = null) => {
    const level = levels[mapNumber];
    const fallArrivals = findSideViewFallArrivals(levels, mapNumber, renderLevel);
    return analyzeSideViewRoom(level, renderLevel(level), graphics, { fallArrivals, markers: getPalaceMarkers(level),
        presence: readScreenPresence(rawBytes, level.mapSetNumber, mapNumber), itemPresence: !itemSlots, itemSlots });
};

const exitDestination = (analysis, level, target, destinations, outsideNode, screenEntries) => {
    const fall = analysis.fallExits.find(exit => exit.name === target);
    let exit;
    let arrive;
    if (fall) {
        exit = fall;
        arrive = dest => dest?.fallEntrance;
    } else if (target === "LEFT" || target === "RIGHT") {
        exit = level.exits[`${target.toLowerCase()}Exit`];
        arrive = () => screenEntries
            ? exit.xCoord === 0 ? "LEFT" : exit.xCoord === 3 ? "RIGHT" : `SCREEN@${exit.xCoord}`
            : target === "LEFT" ? "RIGHT" : "LEFT";
    } else if (target === "UP" || target === "DOWN") {
        exit = level.exits[`${target.toLowerCase()}Exit`];
        arrive = () => target === "UP" ? "DOWN" : "UP";
    }
    if (!exitPresent(exit)) return null;
    if (exit.mapNumber === 63) return { node: outsideNode(exit, level.mapNumber, target), mapNumber: 63 };
    const dest = destinations.get(exit.mapNumber);
    const node = arrive(dest);
    return { node: node ? `${exit.mapNumber}:${node}` : null, mapNumber: exit.mapNumber,
        valid: !!node && !!dest?.entrances.includes(node) };
};

// analyses: Map(mapNumber -> room analysis). Builds a node graph whose intra-room edges carry
// requirement sets and whose room-to-room edges are free.
export const buildRoomGraph = (levels, analyses, { outsideNode = () => OUTSIDE, screenEntries = false } = {}) => {
    const edges = [];
    const warnings = [];
    const items = [];
    const doors = [];
    analyses.forEach((analysis, mapNumber) => {
        const level = levels[mapNumber];
        analysis.connections.forEach(({ from, to, sets }) =>
            edges.push({ from: `${mapNumber}:${from}`, to: `${mapNumber}:${to}`, sets, room: mapNumber }));
        if (analysis.grid.cells.some(cell => cell.door)) doors.push(mapNumber);
        analysis.exits.forEach(target => {
            const destination = exitDestination(analysis, level, target, analyses, outsideNode, screenEntries);
            if (!destination) return;
            if (destination.mapNumber === 63 || destination.valid) {
                edges.push({ from: `${mapNumber}:${target}`, to: destination.node, sets: [[]], room: null });
            } else {
                warnings.push(`${mapNumber}:${target} leads to room ${destination.mapNumber}, ` +
                    `which has no matching ${destination.node ? destination.node.split(":")[1] : "fall"} entrance.`);
            }
        });
        analysis.items.forEach(item => items.push({ node: `${mapNumber}:${item}`, mapNumber, name: item, kind: itemKind(item) }));
    });
    const literals = TRAVERSAL_LITERALS.filter(literal => literal !== "KEY" &&
        edges.some(edge => edge.sets.some(set => set.includes(literal))));
    if (edges.some(edge => edge.sets.some(set => set.includes("KEY")))) literals.push("MAGIC_KEY");
    return { edges, items, doors, literals, warnings };
};

export const buildPalaceGraph = (palace, levels, analyses) => {
    const graph = buildRoomGraph(levels, analyses);
    const entranceLevel = levels[palace.entrance];
    const entranceAnalysis = analyses.get(palace.entrance);
    const side = ["LEFT", "RIGHT"].find(name => entranceLevel?.exits?.[`${name.toLowerCase()}Exit`]?.mapNumber === 63 &&
        entranceAnalysis?.entrances.includes(name));
    if (!side) graph.warnings.push(`Entrance room ${palace.entrance} has no open side leading to the overworld.`);
    return { ...graph, palace, start: side ? `${palace.entrance}:${side}` : null };
};

const validSubsets = literals => {
    const subsets = [[]];
    literals.forEach(literal => subsets.slice().forEach(subset => subsets.push([...subset, literal])));
    return subsets.filter(subset => !(subset.some(literal => literal === "DOWNSTAB" || literal === "UPSTAB") &&
        !subset.includes("HANDY_GLOVE")));
};

const minimalSets = sets => sets.filter(set => !sets.some(other => other !== set &&
    other.length < set.length && other.every(literal => set.includes(literal))));

// Explores every order of opening doors for one set of abilities. Returns, for each goal node,
// whether some order reaches it ("possible") and whether every order does ("guaranteed").
export const solvePalaceKeys = (graph, abilities, goals) => {
    const magicKey = abilities.includes("MAGIC_KEY");
    const outgoing = new Map();
    graph.edges.forEach(edge => {
        if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
        outgoing.get(edge.from).push(edge);
    });
    const hasAbilities = set => set.every(literal => literal === "KEY" || abilities.includes(literal));
    const passable = (edge, opened) => edge.sets.some(set => hasAbilities(set) &&
        (!set.includes("KEY") || magicKey || opened.has(edge.room)));
    const keyNodes = graph.items.filter(item => item.kind === "key").map(item => item.node);
    const expand = (reached, opened, queue) => {
        while (queue.length) {
            const node = queue.pop();
            (outgoing.get(node) || []).forEach(edge => {
                if (!reached.has(edge.to) && passable(edge, opened)) {
                    reached.add(edge.to);
                    queue.push(edge.to);
                }
            });
        }
        return reached;
    };
    const states = new Map();
    const stateFor = (opened, previous, door) => {
        const id = [...opened].sort((a, b) => a - b).join(",");
        if (states.has(id)) return states.get(id);
        let reached;
        if (previous) {
            reached = new Set(previous.reached);
            expand(reached, opened, [...reached].filter(node => node.startsWith(`${door}:`)));
        } else {
            reached = graph.start ? expand(new Set([graph.start]), opened, [graph.start]) : new Set();
        }
        const keys = keyNodes.filter(node => reached.has(node)).length - opened.size;
        const openable = magicKey || keys <= 0 ? [] : graph.doors.filter(room => !opened.has(room) &&
            [...reached].some(node => node.startsWith(`${room}:`) && (outgoing.get(node) || []).some(edge =>
                !reached.has(edge.to) && edge.sets.some(set => set.includes("KEY") && hasAbilities(set)))));
        const state = { reached, openable, opened };
        states.set(id, state);
        return state;
    };
    const results = new Map();
    goals.forEach(goal => {
        const memo = new Map();
        // Returns [possible, guaranteed] for the state reached after opening `opened`.
        const visit = (opened, previous, door) => {
            const state = stateFor(opened, previous, door);
            const id = [...opened].sort((a, b) => a - b).join(",");
            if (memo.has(id)) return memo.get(id);
            let result;
            if (state.reached.has(goal)) result = [true, true];
            else if (!state.openable.length) result = [false, false];
            else {
                const children = state.openable.map(room => visit(new Set([...opened, room]), state, room));
                result = [children.some(child => child[0]), children.every(child => child[1])];
            }
            memo.set(id, result);
            return result;
        };
        const [possible, guaranteed] = visit(new Set(), null, null);
        results.set(goal, { possible, guaranteed });
    });
    return { results, states: states.size };
};

export const reducePalace = graph => {
    const major = graph.items.filter(item => item.kind === "major");
    const completion = graph.items.find(item => item.name === "CRYSTAL") || graph.items.find(item => item.name === "BOSS");
    const goals = [...major.map(item => item.node), ...(completion ? [completion.node] : []), "OUTSIDE"];
    const subsets = validSubsets(graph.literals);
    const solved = subsets.map(subset => ({ subset, ...solvePalaceKeys(graph, subset, goals) }));
    const isSuperset = (set, base) => base.every(literal => set.includes(literal));
    const requirementsFor = goal => {
        const possible = minimalSets(solved.filter(({ results }) => results.get(goal).possible).map(({ subset }) => subset));
        // A guaranteed set must stay guaranteed with any extra abilities.
        const guaranteed = minimalSets(solved.filter(({ subset }) => solved.every(other =>
            !isSuperset(other.subset, subset) || other.results.get(goal).guaranteed)).map(({ subset }) => subset));
        return { possible, guaranteed, requirements: formatRequirementSets(guaranteed),
            keySensitive: possible.length !== guaranteed.length ||
                possible.some(set => !guaranteed.some(other => other.length === set.length && other.every(l => set.includes(l)))) };
    };
    const keyCount = graph.items.filter(item => item.kind === "key").length;
    return {
        items: major.map(item => ({ ...item, ...requirementsFor(item.node) })),
        completion: completion ? { ...completion, ...requirementsFor(completion.node) } : null,
        keys: keyCount,
        doors: graph.doors.length,
        maxStates: Math.max(...solved.map(({ states }) => states)),
        literals: graph.literals
    };
};

// Merges derived traversal requirements into the overworld location meta format. Literals the
// traversal does not model (THUNDER, REFLECT, CRYSTALS...) are kept from the existing meta.
export const toLocationRequirements = (reduction, locationMeta) => {
    const traversalLiterals = new Set([...TRAVERSAL_LITERALS, "MAGIC_KEY"]);
    const extra = (locationMeta?.completionRequirements || []).filter(requirement =>
        requirement.split(/[|&]/).every(literal => !traversalLiterals.has(literal.trim())));
    const item = reduction.items[0];
    return {
        itemRequirements: item ? item.requirements : null,
        completionRequirements: reduction.completion?.requirements ?
            [...reduction.completion.requirements, ...extra] : null
    };
};

export const analyzePalace = (palace, levels, renderLevel, graphics, rawBytes) => {
    const analyses = new Map();
    findPalaceRooms(levels, palace.entrance).forEach(mapNumber =>
        analyses.set(mapNumber, analyzePalaceRoom(levels, mapNumber, renderLevel, graphics, rawBytes)));
    const graph = buildPalaceGraph(palace, levels, analyses);
    return { graph, analyses, reduction: reducePalace(graph) };
};
