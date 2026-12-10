import itemMetaData from "./templates/z2-vanilla.items";
import { buildPalaceGraph, findPalaceRooms, PALACES, readScreenPresence, reducePalace } from "./Z2PalaceGraph";
import {
    applyPalaceLayout, buildPalaceItemModel, findRoomItemSlots, mergeGroupLayout, palaceTargets, readPalaceLayout,
    searchGroupLayout, seededRandom, shuffleList
} from "./Z2PalaceItems";

// Palace room shuffle. Rooms keep their map numbers (level data, enemies and presence bits stay put);
// only the exit table is rewired. Rooms of the palaces sharing a map set are pooled: P1/P2/P5, P3/P4/P6,
// and the Great Palace alone. Pits are one-way and land on a fixed screen of the room below, so a pit
// room stays bonded to its landing room.

const SLOTS = { L: "leftExit", R: "rightExit", U: "upExit", D: "downExit" };
const MATE = { L: "R", R: "L", U: "D", D: "U" };
const exitPresent = exit => !!exit && !(exit.mapNumber === 0 && exit.xCoord === 0);
const BIG_ITEM_PALACE = new Map(PALACES.filter(palace => itemMetaData[palace.id])
    .map(palace => [parseInt(itemMetaData[palace.id][0], 16), palace.id]));
const GROUPS = [5, 6, 7];
const hasSide = (analysis, name) => analysis.entrances.includes(name) || analysis.exits.includes(name);

/**
 * Describes the rooms of one map set's palaces: their open ports (exits to other rooms that can be
 * rewired), pits, and roles. Problems are vanilla exits the model cannot rewire safely.
 */
export const describeRoomGroup = (mapSet, results, levels) => {
    const rooms = new Map();
    const problems = [];
    PALACES.filter(palace => palace.mapSet === mapSet).forEach(palace => {
        const result = results.get(palace.id);
        if (!result?.analyses || result.error) {
            problems.push(`${palace.id} has no room analysis`);
            return;
        }
        result.rooms.forEach(mapNumber => {
            const analysis = result.analyses.get(mapNumber);
            const level = levels[mapNumber];
            const fallSlots = new Set(analysis.fallExits.map(exit => exit.slot));
            const ports = [];
            const unused = [];
            // Exit bytes behind a closed side or above/below a shaft that stops short are never used.
            const open = { L: hasSide(analysis, "LEFT"), R: hasSide(analysis, "RIGHT"),
                U: !!analysis.elevator?.up, D: !!analysis.elevator?.down };
            Object.entries(SLOTS).forEach(([side, slot]) => {
                const exit = level.exits[slot];
                if (fallSlots.has(slot) || !exitPresent(exit) || exit.mapNumber === 63) return;
                if (!open[side]) {
                    unused.push(slot);
                    return;
                }
                ports.push({ room: mapNumber, side, vanilla: exit.mapNumber });
            });
            const itemPalace = findRoomItemSlots(levels, mapNumber).slots
                .map(slot => BIG_ITEM_PALACE.get(slot.offset)).find(Boolean) || null;
            rooms.set(mapNumber, {
                mapNumber, home: palace.id, ports, unused, itemPalace,
                elevatorScreen: analysis.elevator ? analysis.elevator.col >> 4 : null,
                pits: analysis.fallExits.map(exit => exit.mapNumber),
                boss: analysis.items.some(name => name === "CRYSTAL" || name === "BOSS"),
                entrance: palace.entrance === mapNumber
            });
        });
    });
    rooms.forEach(room => room.ports.forEach(port => {
        const back = rooms.get(port.vanilla)?.ports.find(other => other.side === MATE[port.side]);
        if (!back || back.vanilla !== room.mapNumber) {
            problems.push(`${room.mapNumber} ${SLOTS[port.side]} to ${port.vanilla} is not matched by an exit back`);
        }
    }));
    return { mapSet, rooms, problems };
};

// The exit byte Link uses to arrive through `side` of the room he leaves.
export const arrivalScreen = (side, destination) =>
    side === "L" ? 3 : side === "R" ? 0 : destination.elevatorScreen;

const portKey = port => `${port.room}${port.side}`;

// Rooms that must move together, with their open ports. Pits bond a room to its landing room, and in the
// Great Palace, Dark Link's room stays behind Thunderbird's.
const buildUnits = group => {
    const parent = new Map([...group.rooms.keys()].map(mapNumber => [mapNumber, mapNumber]));
    const find = mapNumber => parent.get(mapNumber) === mapNumber ? mapNumber : find(parent.get(mapNumber));
    const join = (a, b) => parent.has(b) && parent.set(find(a), find(b));
    const bonded = new Set();
    const bondedPairs = [];
    group.rooms.forEach(room => {
        room.pits.forEach(target => join(room.mapNumber, target));
        if (group.mapSet === 7 && room.boss) room.ports.filter(port => port.side === "R").forEach(port => {
            join(room.mapNumber, port.vanilla);
            bondedPairs.push([room.mapNumber, port.vanilla]);
            bonded.add(portKey(port));
            bonded.add(`${port.vanilla}L`);
        });
    });
    const units = new Map();
    const links = new Map([...group.rooms.values()].map(room => [room.mapNumber, [...room.pits]]));
    bondedPairs.forEach(([a, b]) => {
        links.get(a).push(b);
        links.get(b).push(a);
    });
    const reach = start => {
        const seen = new Set([start]);
        const queue = [start];
        while (queue.length) (links.get(queue.shift()) || []).forEach(next => {
            if (!seen.has(next)) {
                seen.add(next);
                queue.push(next);
            }
        });
        return seen;
    };
    group.rooms.forEach(room => {
        const root = find(room.mapNumber);
        if (!units.has(root)) units.set(root, { id: root, rooms: [], ports: [], palace: null, items: [], roots: [] });
        const unit = units.get(root);
        unit.rooms.push(room.mapNumber);
        unit.ports.push(...room.ports.filter(port => !bonded.has(portKey(port))));
        // Entrances are fixed by the overworld; bosses stay home since their sprites come from the palace's CHR.
        if (room.entrance || room.boss) unit.palace = unit.palace && unit.palace !== room.home ? "CONFLICT" : room.home;
        if (room.itemPalace) unit.items.push(room.itemPalace);
    });
    // Falls are one way, so Link must enter a bonded unit where he can still reach all of its rooms.
    units.forEach(unit => {
        unit.roots = unit.rooms.filter(mapNumber => unit.rooms.every(other => reach(mapNumber).has(other)));
    });
    return { units: [...units.values()], bonded };
};

// How far a palace's units are from wirable: ports must pair up, with enough pairs to connect every unit.
const imbalance = units => {
    const count = side => units.reduce((sum, unit) => sum + unit.ports.filter(port => port.side === side).length, 0);
    const pairs = (count("L") + count("R") + count("U") + count("D")) / 2;
    return Math.abs(count("L") - count("R")) + Math.abs(count("U") - count("D")) +
        Math.max(0, Math.ceil(units.length - 1 - pairs));
};

// Splits the units between the group's palaces: each keeps its vanilla room count, its entrance and boss,
// and gets exactly one big-item room. Swaps same-size units until every palace's ports pair up.
const partitionUnits = (units, palaces, sizes, random) => {
    const members = new Map(palaces.map(palace => [palace.id, []]));
    const size = id => members.get(id).reduce((sum, unit) => sum + unit.rooms.length, 0);
    const free = [];
    units.forEach(unit => (unit.palace ? members.get(unit.palace).push(unit) : free.push(unit)));
    const needItem = shuffleList(palaces.filter(palace => !members.get(palace.id).some(unit => unit.items.length))
        .map(palace => palace.id), random);
    const itemUnits = shuffleList(free.filter(unit => unit.items.length), random);
    if (itemUnits.length !== needItem.length) return null;
    itemUnits.forEach((unit, index) => members.get(needItem[index]).push(unit));
    for (const unit of shuffleList(free.filter(unit => !unit.items.length), random)) {
        const open = palaces.filter(palace => size(palace.id) + unit.rooms.length <= sizes.get(palace.id));
        if (!open.length) return null;
        members.get(open[Math.trunc(random() * open.length)].id).push(unit);
    }
    if (palaces.some(palace => size(palace.id) !== sizes.get(palace.id))) return null;
    const movable = unit => !unit.palace && !unit.items.length;
    const total = () => palaces.reduce((sum, palace) => sum + imbalance(members.get(palace.id)), 0);
    for (let step = 0; step < 4000 && total() > 0; step++) {
        const [a, b] = shuffleList(palaces, random).map(palace => members.get(palace.id));
        if (!b) break;
        const ua = a[Math.trunc(random() * a.length)];
        const ub = b[Math.trunc(random() * b.length)];
        if (!movable(ua) || !movable(ub) || ua.rooms.length !== ub.rooms.length) continue;
        const before = imbalance(a) + imbalance(b);
        a.splice(a.indexOf(ua), 1, ub);
        b.splice(b.indexOf(ub), 1, ua);
        if (imbalance(a) + imbalance(b) > before) {
            a.splice(a.indexOf(ub), 1, ua);
            b.splice(b.indexOf(ua), 1, ub);
        }
    }
    return total() === 0 ? members : null;
};

// Grows a random spanning tree from the entrance, then pairs the leftover ports. Palaces are nearly trees
// (about one port pair per room), so rooms with several ports go first and dead ends are attached last.
// Returns port pairs, or why it got stuck.
const wirePalace = (units, entrance, random) => {
    const pairs = [];
    let frontier = [...entrance.ports];
    const remaining = units.filter(unit => unit !== entrance);
    while (remaining.length) {
        const current = frontier;
        const optionsFor = candidates => candidates.flatMap(unit => unit.ports.flatMap(port => current
            .filter(open => port.side === MATE[open.side] && unit.roots.includes(port.room) &&
                (current.length + unit.ports.length - 2 > 0 || remaining.length === 1))
            .map(open => ({ open, unit, port }))));
        let options = optionsFor(remaining.filter(unit => unit.ports.length > 1));
        if (!options.length) options = optionsFor(remaining);
        if (!options.length) return `stuck with ${frontier.length} open and ${remaining.length} rooms left`;
        const { open, unit, port } = options[Math.trunc(random() * options.length)];
        pairs.push([open, port]);
        frontier = [...frontier.filter(other => other !== open), ...unit.ports.filter(other => other !== port)];
        remaining.splice(remaining.indexOf(unit), 1);
    }
    for (const [side, mate] of [["L", "R"], ["D", "U"]]) {
        const ours = frontier.filter(port => port.side === side);
        const theirs = shuffleList(frontier.filter(port => port.side === mate), random);
        if (ours.length !== theirs.length) return "unbalanced";
        // A room may not lead into itself.
        for (let i = 0; i < ours.length; i++) {
            if (ours[i].room !== theirs[i].room) continue;
            const j = theirs.findIndex((other, index) => index !== i && other.room !== ours[i].room &&
                theirs[i].room !== ours[index].room);
            if (j < 0) return "self loop";
            [theirs[i], theirs[j]] = [theirs[j], theirs[i]];
        }
        ours.forEach((port, index) => pairs.push([port, theirs[index]]));
    }
    return pairs;
};

// Copies the levels with the pairs' exits rewritten (both directions).
const rewire = (levels, group, pairs) => {
    const copy = [...levels];
    const set = (from, to) => {
        const level = copy[from.room];
        const slot = SLOTS[from.side];
        copy[from.room] = { ...level, exits: { ...level.exits, [slot]: { ...level.exits[slot],
            mapNumber: to.room, xCoord: arrivalScreen(from.side, group.rooms.get(to.room)) } } };
    };
    pairs.forEach(([a, b]) => {
        set(a, b);
        set(b, a);
    });
    // Exit bytes behind closed sides would point into other palaces, so they become "no exit".
    group.rooms.forEach(room => room.unused.forEach(slot => {
        const level = copy[room.mapNumber];
        copy[room.mapNumber] = { ...level, exits: { ...level.exits, [slot]: { ...level.exits[slot], mapNumber: 0, xCoord: 0 } } };
    }));
    return copy;
};

const WIRING_TRIES = 25;
const GUARDED = ["MAGIC_KEY", "FAIRY"];

/**
 * Room shuffle acceptance: the palace must be completable with its item reachable, and must not newly need
 * MAGIC_KEY or the Fairy where vanilla had a way without it. Other abilities may become required; the
 * randomizer uses the derived requirements.
 */
export const roomLayoutProblem = (reduction, vanilla) => {
    if (!reduction.completion?.requirements) return "completion unreachable";
    if (reduction.items.length > 0 && !reduction.items[0].requirements) return "item unreachable";
    const targets = [["completion", reduction.completion, vanilla?.completion], ["item", reduction.items[0], vanilla?.items[0]]];
    for (const [name, target, base] of targets) {
        if (!target || !base) continue;
        const guarded = set => set.filter(literal => GUARDED.includes(literal));
        const covered = base.guaranteed.every(set => target.guaranteed.some(other =>
            guarded(other).every(literal => set.includes(literal))));
        if (!covered) return `${name} newly needs ${GUARDED.join(" or ")}`;
    }
    return null;
};

// Presence bits set on door screens across the rooms: the number of doors that start locked.
const lockedDoors = (levels, rawBytes, mapSet, rooms) => rooms.reduce((sum, mapNumber) => {
    const presence = readScreenPresence(rawBytes, mapSet, mapNumber) || [];
    return sum + [...findRoomItemSlots(levels, mapNumber).doorScreens].filter(screen => presence[screen]).length;
}, 0);

const sameRooms = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);

// One attempt at a group's room layout, with keys and items placed. Returns null when it fails.
const tryGroupLayout = (group, units, palaces, results, levels, rawBytes, random, options) => {
    const sizes = new Map(palaces.map(palace => [palace.id, results.get(palace.id).rooms.length]));
    const members = palaces.length === 1 ? new Map([[palaces[0].id, units]]) : partitionUnits(units, palaces, sizes, random);
    if (!members) return { failure: "partition" };
    const pairs = [];
    for (const palace of palaces) {
        const own = members.get(palace.id);
        const entrance = own.find(unit => unit.rooms.includes(palace.entrance));
        let wired = wirePalace(own, entrance, random);
        for (let tries = 1; tries < WIRING_TRIES && typeof wired === "string"; tries++) wired = wirePalace(own, entrance, random);
        if (typeof wired === "string") return { failure: `wiring: ${wired.replace(/\d+/g, "n")}` };
        pairs.push(...wired);
    }
    const newLevels = rewire(levels, group, pairs);
    const analyses = new Map(palaces.flatMap(palace => [...results.get(palace.id).analyses]));
    const entries = [];
    for (const palace of palaces) {
        const rooms = findPalaceRooms(newLevels, palace.entrance);
        if (!sameRooms(rooms, members.get(palace.id).flatMap(unit => unit.rooms).sort((a, b) => a - b))) {
            return { failure: "unreachable rooms" };
        }
        const baseGraph = buildPalaceGraph(palace, newLevels, new Map(rooms.map(mapNumber => [mapNumber, analyses.get(mapNumber)])));
        if (baseGraph.warnings.length) return { failure: "graph warnings" };
        const vanillaResult = results.get(palace.id);
        const vanillaTargets = palaceTargets(vanillaResult.itemModel, readPalaceLayout(rawBytes, [vanillaResult.itemModel]));
        const doorChange = lockedDoors(newLevels, rawBytes, palace.mapSet, rooms) -
            lockedDoors(levels, rawBytes, palace.mapSet, vanillaResult.rooms);
        entries.push({ palace, rooms, baseGraph, model: buildPalaceItemModel(palace, newLevels, rooms, baseGraph),
            baseline: vanillaResult.reduction,
            // Palaces with keys get one more or less per extra or missing locked door (P6 has none, as in vanilla).
            targets: { keys: vanillaTargets.keys && Math.max(0, vanillaTargets.keys + doorChange), fillers: vanillaTargets.fillers } });
    }
    const models = entries.map(entry => entry.model);
    const vanillaLayout = readPalaceLayout(rawBytes, models);
    let found;
    if (group.mapSet === 7) {
        // Great Palace items never move; only check the rewired palace.
        const graphs = new Map(entries.map(({ palace, baseGraph, model }) => [palace.id, applyPalaceLayout(baseGraph, model, vanillaLayout)]));
        if (entries.some(({ palace, baseline }) => roomLayoutProblem(reducePalace(graphs.get(palace.id)), baseline))) {
            return { failure: "requirements" };
        }
        found = { ...vanillaLayout, graphs };
    } else {
        found = searchGroupLayout(entries, vanillaLayout, random, { ...options, problem: roomLayoutProblem });
        if (!found) return { failure: "requirements" };
    }
    return { pairs, newLevels, entries, models, found };
};

/**
 * Shuffles palace rooms within each map set (P1/P2/P5, P3/P4/P6, Great Palace) and places keys and minor
 * items for the new layouts. Each palace keeps its entrance, boss, vanilla room count and one big-item room
 * (which may come from another palace of its group, so the randomizer's item offset moves with it). A group
 * keeps its vanilla rooms when no acceptable layout is found.
 * @param {Map} results palace analysis results (with analyses, baseGraph, itemModel), by palace ID
 * @param {Object} sideViewMaps parsed side view levels by map set
 * @param {Uint8Array} rawBytes the clean ROM
 * @param {{layout, models}} itemShuffle a shufflePalaceItems result for the groups that keep their rooms
 * @returns {{layout, models, results: Map, exits: Array, itemOffsets: Object, shuffled: string[],
 *   roomsShuffled: string[], fallbacks: Object, roomFallbacks: Object, attempts: Object}}
 */
export const shufflePalaceRooms = (results, sideViewMaps, rawBytes, seed, itemShuffle,
    { attempts = 300, groupAttempts = 4, palaceAttempts = 40 } = {}) => {
    const random = seededRandom(seed ^ 0x7007);
    const layout = { contents: new Map(itemShuffle.layout.contents), presence: new Map(itemShuffle.layout.presence) };
    let models = [...itemShuffle.models];
    const updated = new Map(itemShuffle.results);
    const exits = [];
    const itemOffsets = {};
    const roomsShuffled = [];
    const roomFallbacks = {};
    const tries = {};
    GROUPS.forEach(mapSet => {
        const palaces = PALACES.filter(palace => palace.mapSet === mapSet);
        const unusable = palaces.find(palace => {
            const result = results.get(palace.id);
            return !result?.analyses || result.error || result.graph.warnings.length;
        });
        const levels = sideViewMaps[mapSet];
        const group = describeRoomGroup(mapSet, results, levels);
        const { units } = buildUnits(group);
        const reason = unusable ? `${unusable.id} was not analyzed cleanly` : group.problems[0] ||
            (units.some(unit => unit.palace === "CONFLICT") ? "rooms of two palaces are bonded" : null);
        let layoutFound = null;
        const failures = {};
        tries[mapSet] = { attempts: 0, failures };
        for (let attempt = 0; !reason && attempt < attempts && !layoutFound; attempt++) {
            tries[mapSet].attempts = attempt + 1;
            const trial = tryGroupLayout(group, units, palaces, results, levels, rawBytes, random, { groupAttempts, palaceAttempts });
            if (!trial.failure) layoutFound = trial;
            else failures[trial.failure] = (failures[trial.failure] || 0) + 1;
        }
        if (!layoutFound) {
            palaces.forEach(palace => { roomFallbacks[palace.id] = reason || "no acceptable room layout was found; kept vanilla rooms"; });
            return;
        }
        const { pairs, newLevels, entries, found } = layoutFound;
        models = [...models.filter(model => model.palace.mapSet !== mapSet), ...entries.map(entry => entry.model)];
        mergeGroupLayout(layout, found, mapSet, models);
        const slots = [...pairs.flat().map(port => [port.room, SLOTS[port.side]]),
            ...[...group.rooms.values()].flatMap(room => room.unused.map(slot => [room.mapNumber, slot]))];
        slots.forEach(([mapNumber, slot]) => {
            const exit = newLevels[mapNumber].exits[slot];
            exits.push({ offset: exit._offset, value: (exit.mapNumber << 2) | exit.xCoord });
        });
        entries.forEach(({ palace, rooms, baseGraph, model }) => {
            const graph = found.graphs.get(palace.id);
            const offset = model.slots.find(slot => BIG_ITEM_PALACE.has(slot.offset))?.offset;
            if (itemMetaData[palace.id] && offset !== undefined) itemOffsets[palace.id] = [`0x${offset.toString(16)}`];
            updated.set(palace.id, { ...results.get(palace.id), rooms, baseGraph, itemModel: model, graph,
                reduction: reducePalace(graph), levels: newLevels, layoutShuffled: mapSet !== 7, roomsShuffled: true });
            roomsShuffled.push(palace.id);
        });
    });
    const shuffled = [...itemShuffle.shuffled.filter(id => !roomsShuffled.includes(id)),
        ...roomsShuffled.filter(id => id !== "GP")];
    const fallbacks = Object.fromEntries(Object.entries(itemShuffle.fallbacks).filter(([id]) => !roomsShuffled.includes(id)));
    return { layout, models, results: updated, exits, itemOffsets, shuffled, roomsShuffled, fallbacks, roomFallbacks,
        attempts: tries };
};

/** Writes a room shuffle's exit bytes into ROM bytes (keys and items are written by writePalaceLayout). */
export const writePalaceRooms = (rom, { exits = [] }) => {
    exits.forEach(({ offset, value }) => { rom[offset] = value; });
    return rom;
};
