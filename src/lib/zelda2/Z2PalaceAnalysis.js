import { parse } from "../Z2Parser";
import { drawMap } from "./Z2Utils";
import {
    analyzePalaceRoom, buildPalaceGraph, findPalaceRooms, PALACES, reducePalace, toLocationRequirements
} from "./Z2PalaceGraph";
import {
    applyPalaceLayout, buildPalaceItemModel, findRoomItemSlots, readPalaceLayout, shufflePalaceItems
} from "./Z2PalaceItems";
import { shufflePalaceRooms } from "./Z2PalaceRooms";
import { readTraversalCache, restorePalaceResults, serializePalaceResults, writeTraversalCache } from "./Z2TraversalCache";

// Background palace analysis shared by the palace page and the randomizer. One run per ROM
// (keyed by its raw bytes) analyzes every palace room by room, yielding between slices of work.
const runs = new WeakMap();
const SLICE_MS = 25;
const NOTIFY_MS = 250;
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

// Browsers clamp setTimeout to once per second in background tabs; message events are not throttled.
let channel = null;
const pending = [];
export const yieldThen = callback => {
    if (typeof MessageChannel === "undefined") {
        setTimeout(callback, 0);
        return;
    }
    if (!channel) {
        channel = new MessageChannel();
        channel.port1.onmessage = () => pending.shift()();
        channel.port1.unref?.();
    }
    pending.push(callback);
    channel.port2.postMessage(null);
};

const createRun = romData => {
    const started = now();
    console.info("[Palace analysis] Started; checking localStorage cache.");
    const { graphics, backMaps, rawBytes, sideViewMaps } = romData;
    const roomsFor = palace => {
        try {
            return findPalaceRooms(sideViewMaps[palace.mapSet], palace.entrance);
        } catch (error) {
            // Building the graph will fail too, so the palace falls back to the hand-written meta.
            return [];
        }
    };
    const roomsByPalace = new Map(PALACES.map(palace => [palace.id, roomsFor(palace)]));
    const results = new Map();
    const listeners = new Set();
    const queue = PALACES.map(palace => palace.id);
    let active = null;
    let roomsDone = 0;
    let resolve;

    const run = {
        rooms: id => roomsByPalace.get(id) || [],
        results,
        sideViewMaps,
        roomsDone: () => roomsDone,
        roomsTotal: [...roomsByPalace.values()].reduce((sum, rooms) => sum + rooms.length, 0),
        finished: false,
        promise: new Promise(done => { resolve = done; }),
        // Rooms of the palace finished so far, or null when the palace has not started yet.
        palaceProgress: id => results.has(id) ? run.rooms(id).length : active?.palace.id === id ? active.index : null,
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        prioritize: id => {
            const index = queue.indexOf(id);
            if (index > 0) queue.unshift(...queue.splice(index, 1));
        }
    };

    const start = id => {
        const palace = PALACES.find(candidate => candidate.id === id);
        const buffers = new Map();
        active = {
            palace, index: 0, analyses: new Map(), started: now(),
            levels: sideViewMaps?.[palace.mapSet],
            rooms: roomsByPalace.get(id),
            render: level => {
                if (!buffers.has(level)) buffers.set(level, drawMap(level, backMaps, -1, graphics));
                return buffers.get(level);
            }
        };
    };

    const step = () => {
        if (!active) start(queue.shift());
        const { palace, rooms, levels, analyses } = active;
        try {
            if (active.index < rooms.length) {
                const mapNumber = rooms[active.index];
                analyses.set(mapNumber, analyzePalaceRoom(levels, mapNumber, active.render, graphics, rawBytes,
                    findRoomItemSlots(levels, mapNumber).slots));
                active.index++;
                roomsDone++;
                return;
            }
            // Rooms are analyzed with every item slot present; the ROM's own layout gives the vanilla graph.
            const baseGraph = buildPalaceGraph(palace, levels, analyses);
            const itemModel = buildPalaceItemModel(palace, levels, rooms, baseGraph);
            const graph = applyPalaceLayout(baseGraph, itemModel, readPalaceLayout(rawBytes, [itemModel]));
            results.set(palace.id, { graph, baseGraph, itemModel, rooms, analyses, reduction: reducePalace(graph),
                elapsed: now() - active.started });
        } catch (error) {
            console.error(`Unable to analyze ${palace.id}:`, error);
            roomsDone += rooms.length - active.index;
            results.set(palace.id, { error: error.message, rooms });
        }
        active = null;
    };

    let notified = 0;
    const tick = () => {
        const sliceEnd = now() + SLICE_MS;
        const finishedBefore = results.size;
        do {
            step();
        } while ((active || queue.length) && now() < sliceEnd);
        if (!active && !queue.length) {
            run.finished = true;
            writeTraversalCache(rawBytes, "palaces", serializePalaceResults(results)).then(() => {
                const failures = [...results.values()].filter(result => result.error).length;
                console.info(`[Palace analysis] Finished in ${Math.round(now() - started)} ms (recomputed; ${failures} failed palaces).`);
                resolve(results);
            });
        } else {
            yieldThen(tick);
        }
        // Listeners usually re-render, so progress is reported a few times a second.
        if (run.finished || results.size > finishedBefore || now() - notified > NOTIFY_MS) {
            notified = now();
            listeners.forEach(listener => listener(run));
        }
    };
    readTraversalCache(rawBytes, "palaces").then(cached => {
        if (cached) {
            try {
                const restored = restorePalaceResults(cached);
                if (PALACES.every(palace => restored.has(palace.id))) {
                    console.info("[Palace analysis] Using localStorage cache.");
                    restored.forEach((result, id) => results.set(id, result));
                    roomsDone = run.roomsTotal;
                    run.finished = true;
                    run.cached = true;
                    console.info(`[Palace analysis] Finished in ${Math.round(now() - started)} ms (localStorage cache).`);
                    resolve(results);
                    listeners.forEach(listener => listener(run));
                    return;
                }
            } catch (error) {
                console.warn("Invalid cached palace traversal; extracting again:", error);
            }
        }
        console.info("[Palace analysis] No usable localStorage cache; analyzing rooms.");
        yieldThen(tick);
    });
    return run;
};

/**
 * Returns the (shared, cached) background analysis of every palace in a ROM, starting it if needed.
 * @param {Object|Uint8Array} rom parsed ROM data, or the raw ROM bytes (parsed only if no run exists)
 */
export const getPalaceAnalysis = rom => {
    const rawBytes = rom instanceof Uint8Array ? rom : rom.rawBytes;
    if (!runs.has(rawBytes)) runs.set(rawBytes, createRun(rom instanceof Uint8Array ? parse(rom) : rom));
    else console.info(`[Palace analysis] Reusing in-memory ${runs.get(rawBytes).finished ? "results" : "run in progress"}.`);
    return runs.get(rawBytes);
};

export const forgetPalaceAnalysis = bytes => runs.delete(bytes);

const fallbackReason = (palace, result, meta) => {
    if (!meta) return "no location meta";
    if (!result) return "not analyzed";
    if (result.error) return `analysis failed: ${result.error}`;
    if (result.graph.warnings.length) return `analysis warnings: ${result.graph.warnings.join("; ")}`;
    const { reduction } = result;
    if (!reduction.completion?.requirements) return "completion unreachable";
    if ((meta.items || []).length > 0 && !reduction.items[0]?.requirements) return "item unreachable";
    return null;
};

/**
 * Copies the location meta, replacing each palace's item and completion requirements with the ones
 * derived from the ROM. Palaces whose analysis is missing or unreliable keep the hand-written meta.
 * @returns {{locationMeta: Object, applied: Object, fallbacks: Object}}
 */
export const applyDerivedPalaceRequirements = (locationMeta, results) => {
    const copy = { ...locationMeta };
    const applied = {};
    const fallbacks = {};
    PALACES.forEach(palace => {
        const meta = locationMeta[palace.id];
        const result = results.get(palace.id);
        const reason = fallbackReason(palace, result, meta);
        if (reason) {
            fallbacks[palace.id] = reason;
            return;
        }
        const { itemRequirements, completionRequirements } = toLocationRequirements(result.reduction, meta);
        applied[palace.id] = {
            itemRequirements: (meta.items || []).length > 0 ? itemRequirements : meta.itemRequirements,
            completionRequirements
        };
        copy[palace.id] = { ...meta, ...applied[palace.id] };
    });
    return { locationMeta: copy, applied, fallbacks };
};

/**
 * Resolves to the location meta with derived palace requirements once the ROM's palace analysis finishes.
 */
export const deriveLocationMeta = async (rom, locationMeta) =>
    applyDerivedPalaceRequirements(locationMeta, await getPalaceAnalysis(rom).promise);

/**
 * Like deriveLocationMeta, optionally shuffling palace keys and minor items, and palace rooms (seeded). The
 * requirements then follow the shuffled layout, and `palaceItems` is what ROM.patchRom needs to write it.
 * Shuffled rooms always get freshly placed keys; palaces whose rooms stay vanilla follow `shuffleItems`.
 * @returns {Promise<{locationMeta, applied, fallbacks, palaceItems, layoutFallbacks, roomFallbacks}>}
 */
export const derivePalaceLogic = async (rom, locationMeta, { shuffleItems = false, shuffleRooms = false, seed = 0 } = {}) => {
    const run = getPalaceAnalysis(rom);
    const results = await run.promise;
    const rawBytes = rom instanceof Uint8Array ? rom : rom.rawBytes;
    if (!shuffleItems && !shuffleRooms) {
        return { ...applyDerivedPalaceRequirements(locationMeta, results), palaceItems: null, layoutFallbacks: {}, roomFallbacks: {} };
    }
    const itemShuffle = shuffleItems ? shufflePalaceItems(results, rawBytes, seed) : keepPalaceItems(results, rawBytes);
    const palaceItems = shuffleRooms ? shufflePalaceRooms(results, run.sideViewMaps, rawBytes, seed, itemShuffle) : itemShuffle;
    return { ...applyDerivedPalaceRequirements(locationMeta, palaceItems.results), palaceItems,
        layoutFallbacks: palaceItems.fallbacks, roomFallbacks: palaceItems.roomFallbacks || {} };
};

// The vanilla key layout in the shape of a shufflePalaceItems result.
const keepPalaceItems = (results, rawBytes) => {
    const models = [...results.values()].filter(result => result.itemModel && !result.error).map(result => result.itemModel);
    return { layout: readPalaceLayout(rawBytes, models), models, results, shuffled: [], fallbacks: {} };
};
