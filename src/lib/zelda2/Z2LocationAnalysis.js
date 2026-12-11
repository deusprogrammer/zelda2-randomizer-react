import locations from "./templates/z2-location.meta";
import itemOffsets from "./templates/z2-vanilla.items";
import { drawMap } from "./Z2Utils";
import { analyzeSideViewRoom, findSideViewFallArrivals, formatRequirementSets, parseRequirements,
    TRAVERSAL_LITERALS } from "./Z2Traversal";
import { buildRoomGraph } from "./Z2PalaceGraph";
import { yieldThen } from "./Z2PalaceAnalysis";
import { readTraversalCache, writeTraversalCache } from "./Z2TraversalCache";
import { findRoomItemSlots, slotLabel } from "./Z2PalaceItems";
import { WEST_HYRULE_LOCATION_MAPPINGS, DEATH_MOUNTAIN_LOCATION_MAPPINGS,
    EAST_HYRULE_LOCATION_MAPPINGS, MAZE_ISLAND_LOCATION_MAPPINGS } from "./Z2MemoryMappings";

const TABLES = [WEST_HYRULE_LOCATION_MAPPINGS, DEATH_MOUNTAIN_LOCATION_MAPPINGS,
    EAST_HYRULE_LOCATION_MAPPINGS, MAZE_ISLAND_LOCATION_MAPPINGS];
const BASES = TABLES.map(table => Math.min(...Object.values(table).map(record => record.offset)));
const EXIT_NAMES = ["leftExit", "rightExit", "upExit", "downExit"];
const PALACE_ID = /^(P[1-6]|GP)$/;
const modeled = set => set.every(literal => TRAVERSAL_LITERALS.includes(literal));
const contains = (set, subset) => subset.every(literal => set.includes(literal));
const asRequirements = value => typeof value === "string" ? [value] : value || [];
const yieldToBrowser = () => new Promise(yieldThen);
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const runs = new WeakMap();

export const LOCATION_ASSUMPTIONS = [
    "Read-only comparison against vanilla location metadata. Nothing here changes placement, requirements, flags, or ROM bytes.",
    "Each direction is analyzed separately. Overworld return IDs use the native base location slot plus the exit's low two bits, not metadata links.",
    "Ground entries at position codes 1/2 start in that screen's center. Falling overworld entries start on screen 1 at X=$70, Y=$10 (bank 7 $CC40/$C6EF). Width-zero rooms use the selected fixed screen, not necessarily screen 0.",
    "Physical requirements use the existing room collision, jump, Fairy, elevator, and block-breaking model. Fairy is a valid route across Saria's water.",
    "NPCs, Bagu's permission, town scripts, reveals, quest rewards, container checks, combat, damage, and magic costs are not simulated. Their metadata is shown separately, never replaced.",
    "Pickup return probes start independently at fitting pickup-touch positions with fresh collision state. They are not a proof of escape from every possible arrival state or door-opening order.",
    "Locked-door key counting and merged fall-arrival contexts are not certified here; affected reports are marked partial. ROM hacks and extended/randomized ROMs are outside this vanilla validation."
];

export const locationCatalog = (romData, metadata = locations) => Object.entries(metadata)
    .filter(([id]) => !PALACE_ID.test(id))
    .map(([id, meta]) => {
        const world = meta.worldNumber;
        const record = romData.overworld?.[world]?.locations?.[id];
        const index = record ? record._offset - BASES[world] : NaN;
        const entry = { id, meta, world, record, index };
        if (!record) return { ...entry, unsupported: "No overworld entry record." };
        if (record.connector || (record.external && record.mapSet === 0)) {
            return { ...entry, unsupported: "External continent transport; not an ordinary side-view passage." };
        }
        const mapSet = record.mapSet === 0 ? world : record.mapSet <= 2 ? 4 : record.mapSet + 2;
        if (!Number.isInteger(index) || index < 0 || index >= 63) {
            return { ...entry, unsupported: "Entry has no valid native location-table slot." };
        }
        const baseIndex = index - record.caveSeg - 2 * record.reserved;
        if (!Number.isInteger(baseIndex) || baseIndex < 0) {
            return { ...entry, unsupported: "Entry segment points outside the native location table." };
        }
        if (record.rightEnt) return { ...entry, unsupported: "Alternate right-entry flag is not modeled." };
        const entrance = record.fallInto ? "OVERWORLD_FALL" : record.passThrough ? "LEFT / RIGHT" :
            record.hPosEnt === 0 ? "LEFT" : record.hPosEnt === 3 ? "RIGHT" : `SCREEN@${record.hPosEnt}`;
        return { ...entry, mapSet, mapNumber: record.mapNumber, index,
            baseIndex, entrance,
            entrances: entrance === "LEFT / RIGHT" ? ["LEFT", "RIGHT"] : [entrance] };
    });

// Antichains keep only minimal sufficient ability sets at each node, including around cycles.
export const graphRequirements = (graph, start) => {
    const reached = new Map([[start, [[]]]]);
    const outgoing = new Map();
    graph.edges.forEach(edge => {
        if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
        outgoing.get(edge.from).push(edge);
    });
    const queue = [{ node: start, set: [] }];
    for (let head = 0; head < queue.length; head++) {
        const { node, set } = queue[head];
        (outgoing.get(node) || []).forEach(edge => edge.sets.forEach(requirements => {
            const next = [...new Set([...set, ...requirements])].sort();
            const known = reached.get(edge.to) || [];
            if (known.some(existing => contains(next, existing))) return;
            reached.set(edge.to, [...known.filter(existing => !contains(existing, next)), next]);
            queue.push({ node: edge.to, set: next });
        }));
    }
    return reached;
};

export const compareLocationRequirements = (actual, expected) => {
    const expectedSets = parseRequirements(asRequirements(expected));
    const physical = expectedSets.filter(modeled);
    const semantic = expectedSets.filter(set => !modeled(set));
    let comparison;
    if (!physical.length) comparison = "semantic";
    else {
        const covers = (a, b) => b.every(set => a.some(option => contains(set, option)));
        const permitsExpected = covers(actual, physical);
        const permitsActual = covers(physical, actual);
        comparison = permitsExpected && permitsActual ? "match" : permitsExpected ? "easier" :
            permitsActual ? "stricter" : "differs";
        if (!actual.length) comparison = "unreachable";
    }
    return { comparison, semantic, expected: asRequirements(expected), actual: formatRequirementSets(actual) };
};

export const findLocationRooms = (levels, entrance) => {
    const visited = new Set(), queue = [entrance];
    for (let head = 0; head < queue.length; head++) {
        const mapNumber = queue[head];
        if (visited.has(mapNumber)) continue;
        if (!levels?.[mapNumber]) throw new Error(`Missing side-view room ${mapNumber}.`);
        visited.add(mapNumber);
        EXIT_NAMES.forEach(name => {
            const exit = levels[mapNumber].exits?.[name];
            if (exit && exit.mapNumber !== 63 && (exit.mapNumber !== 0 || exit.xCoord !== 0)) queue.push(exit.mapNumber);
        });
    }
    return [...visited].sort((a, b) => a - b);
};

export const buildLocationReport = (entry, catalog, levels, analyses, offsets = itemOffsets) => {
    const warnings = [];
    const entrances = entry.entrances || [entry.entrance];
    if (entrances.some(entrance => !analyses.get(entry.mapNumber)?.entrances.includes(entrance))) {
        throw new Error(`Room ${entry.mapNumber} has no modeled ${entry.entrance} arrival.`);
    }
    const returns = new Map();
    const graph = buildRoomGraph(levels, analyses, {
        screenEntries: true,
        outsideNode: exit => {
            const index = entry.baseIndex + exit.xCoord;
            const endpoint = catalog.find(candidate => candidate.world === entry.world && candidate.index === index);
            const name = endpoint?.id || `UNKNOWN_SLOT_${index}`;
            if (!endpoint) warnings.push(`Overworld return slot ${index} has no named location.`);
            const node = `RETURN:${name}`;
            returns.set(name, node);
            return node;
        }
    });
    warnings.push(...graph.warnings);
    if (graph.doors.length) warnings.push("Locked doors present: local KEY edges do not account for key supply or spending order.");
    // Pickup-origin probes are independent experiments, not shortcuts in a forward route.
    const pickupNodes = new Set(graph.items.map(item => item.node));
    const forwardGraph = { edges: graph.edges.filter(edge => !pickupNodes.has(edge.from)) };
    const arrivals = entrances.map(entrance =>
        ({ entrance, reached: graphRequirements(forwardGraph, `${entry.mapNumber}:${entrance}`) }));
    const rows = [];
    const addRow = (kind, label, node, expected, extra = {}) => {
        arrivals.forEach(({ entrance, reached }) => {
            const sets = reached.get(node) || [];
            rows.push({ kind, label, node, sets, arrival: entrance, ...compareLocationRequirements(sets, expected), ...extra });
        });
    };
    (entry.meta.links || []).forEach(id => {
        const target = catalog.find(candidate => candidate.id === id);
        if (target?.world !== entry.world) {
            rows.push({ kind: "link", label: id, comparison: "unsupported",
                reason: "Cross-continent transport is not a side-view connection." });
        } else {
            addRow("link", id, returns.get(id) || `RETURN:${id}`, entry.meta.linkRequirements?.[id]);
        }
    });
    (entry.meta.items || []).forEach((item, index) => {
        const offset = Number(offsets[entry.id]?.[index]);
        const matches = graph.items.filter(target => target.name === slotLabel(offset));
        if (!Number.isInteger(offset) || matches.length !== 1) {
            rows.push({ kind: "item", label: item, comparison: "unsupported",
                reason: Number.isInteger(offset) ? "Expected ROM pickup slot is missing or ambiguous; scripted/town-door access is not modeled." :
                    "Scripted reward; no collectible ROM object to analyze.",
                expected: asRequirements(entry.meta.itemRequirements?.[index]) });
            return;
        }
        const target = matches[0];
        const returnPaths = graphRequirements({ edges: [...forwardGraph.edges,
            ...graph.edges.filter(edge => edge.from === target.node)] }, target.node);
        const back = [...returns].map(([id, node]) => ({ id, sets: returnPaths.get(node) || [] }));
        addRow("item", item, target.node, entry.meta.itemRequirements?.[index], {
            offset, mapNumber: target.mapNumber, returns: back
        });
    });
    returns.forEach((node, id) => {
        if (!(entry.meta.links || []).includes(id)) arrivals.forEach(({ entrance, reached }) => {
            rows.push({ kind: "return", label: id, node, arrival: entrance,
                sets: reached.get(node) || [], actual: formatRequirementSets(reached.get(node) || []), comparison: "observed" });
        });
    });
    if (entry.record.passThrough) {
        [["LEFT", "RIGHT"], ["RIGHT", "LEFT"]].forEach(([from, to]) => {
            const analysis = analyses.get(entry.mapNumber);
            if (!analysis.entrances.includes(from) || !analysis.exits.includes(to)) return;
            const sets = graphRequirements(forwardGraph, `${entry.mapNumber}:${from}`).get(`${entry.mapNumber}:${to}`) || [];
            rows.push({ kind: "crossing", label: `${from} to ${to}`, sets,
                actual: formatRequirementSets(sets), comparison: "observed" });
        });
    }
    const semantics = {
        entry: entry.meta.entryRequirements || [], spell: entry.meta.spellRequirements || [],
        ability: entry.meta.abilityRequirements || [], completion: entry.meta.completionRequirements || []
    };
    const partial = warnings.length > 0 || entry.mapSet === 4 || Object.values(semantics).some(value => value.length) ||
        rows.some(row => row.semantic?.length || row.comparison === "unsupported");
    if (warnings.length) rows.forEach(row => {
        if (row.comparison === "unsupported") return;
        row.comparison = "incomplete";
        row.reason = "Unresolved room arrivals or key state; physical requirements are provisional.";
        if (!row.sets?.length) row.actual = undefined;
    });
    return { entry, rooms: [...analyses.keys()], rows, semantics, graph, warnings: [...new Set(warnings)], partial };
};

export const getLocationAnalysis = romData => {
    if (runs.has(romData.rawBytes)) return runs.get(romData.rawBytes);
    const catalog = locationCatalog(romData);
    let batch = null, batchRunning = false;
    const results = new Map(), pending = new Map(), roomCache = new Map(), buffers = new Map(), listeners = new Set();
    console.info("[Location analysis] Checking localStorage cache.");
    const ready = readTraversalCache(romData.rawBytes, "locations").then(cached => {
        if (!cached) {
            console.info("[Location analysis] No localStorage cache; reports will be analyzed on demand.");
            return;
        }
        try {
            if (!Array.isArray(cached)) throw new Error("Invalid cached location reports.");
            const restored = cached.map(([id, report]) => {
                const entry = catalog.find(candidate => candidate.id === id);
                if (!entry || !report || (!report.unsupported &&
                    (!Array.isArray(report.rows) || !Array.isArray(report.rooms) || !Array.isArray(report.warnings)))) {
                    throw new Error(`Invalid cached location ${id}.`);
                }
                return [id, { ...report, entry }];
            });
            restored.forEach(([id, report]) => results.set(id, report));
            console.info(`[Location analysis] Restored ${restored.length} reports from localStorage cache.`);
        } catch (error) {
            console.warn("Invalid cached location traversal; extracting again:", error);
        }
    });
    const persist = () => writeTraversalCache(romData.rawBytes, "locations",
        [...results].filter(([, report]) => !report.error).map(([id, { entry, ...report }]) => [id, report]));
    const render = level => {
        if (!buffers.has(level)) buffers.set(level, drawMap(level, romData.backMaps, -1, romData.graphics));
        return buffers.get(level);
    };
    const roomAnalysis = async (mapSet, mapNumber, entry) => {
        const levels = romData.sideViewMaps[mapSet], level = levels[mapNumber];
        const screen = level.header.widthOfLevelInScreens === 0 ?
            (entry.record.fallInto ? 1 : entry.record.hPosEnt) : null;
        const key = `${mapSet}:${mapNumber}:${screen}`;
        if (!roomCache.has(key)) {
            roomCache.set(key, (async () => {
                await yieldToBrowser();
                if (screen !== null && (mapNumber !== entry.mapNumber || entry.record.passThrough ||
                    EXIT_NAMES.some(name => {
                        const exit = level.exits?.[name];
                        return exit && exit.mapNumber !== 63 && (exit.mapNumber !== 0 || exit.xCoord !== 0);
                    }))) throw new Error("Connected fixed-screen room requires a separate arrival context.");
                const entries = screen === null ? [1, 2].filter(page => page <= level.header.widthOfLevelInScreens)
                    .map(page => ({ name: `SCREEN@${page}`, screen: page })) :
                    [{ name: `SCREEN@${screen}`, screen: 0 }];
                if (screen === null && level.header.widthOfLevelInScreens >= 1) {
                    entries.push({ name: "OVERWORLD_FALL", screen: 1, fall: true });
                } else if (screen !== null && entry.record.fallInto) entries.push({ name: "OVERWORLD_FALL", screen: 0, fall: true });
                const fallArrivals = screen === null ? findSideViewFallArrivals(levels, mapNumber, render) : [];
                const analysis = analyzeSideViewRoom(level, render(level), romData.graphics, {
                    entries, fallArrivals, itemSlots: findRoomItemSlots(levels, mapNumber).slots, itemEntrances: true, screen
                });
                return { analysis, ambiguousFall: fallArrivals.length > 1 };
            })());
        }
        return roomCache.get(key);
    };
    const run = {
        catalog, results,
        subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
        analyze: id => {
            if (pending.has(id)) {
                if (!batchRunning) console.info(`[Location analysis] Reusing in-memory ${results.has(id) ? "result" : "run in progress"} for ${id}.`);
                return pending.get(id);
            }
            const entry = catalog.find(candidate => candidate.id === id);
            if (!entry) return Promise.reject(new Error(`Unknown location ${id}.`));
            const task = (async () => {
                const started = now();
                let source = "unknown", outcome = "Failed";
                const log = !batchRunning;
                if (log) console.info(`[Location analysis] Started ${id}.`);
                try {
                    await ready;
                    if (results.has(id)) {
                        source = "localStorage cache";
                        listeners.forEach(listener => listener());
                        outcome = "Finished";
                        return results.get(id);
                    }
                    source = "uncached";
                    await yieldToBrowser();
                    let result;
                    try {
                        if (romData.isExtendedRom) result = { entry, unsupported: "Use a vanilla ROM for this metadata comparison." };
                        else if (entry.unsupported) result = { entry, unsupported: entry.unsupported };
                        else {
                            const levels = romData.sideViewMaps[entry.mapSet];
                            const rooms = findLocationRooms(levels, entry.mapNumber), analyses = new Map(), ambiguous = [];
                            for (const mapNumber of rooms) {
                                const { analysis, ambiguousFall } = await roomAnalysis(entry.mapSet, mapNumber, entry);
                                analyses.set(mapNumber, analysis);
                                if (ambiguousFall) ambiguous.push(mapNumber);
                            }
                            result = buildLocationReport(entry, catalog, levels, analyses);
                            if (ambiguous.length) {
                                result.warnings.push(`Merged fall-arrival contexts in rooms ${ambiguous.join(", ")}; routes are not certified.`);
                                result.partial = true;
                                result.rows.forEach(row => {
                                    if (row.comparison !== "unsupported") {
                                        row.comparison = "incomplete";
                                        row.reason = "Merged fall-arrival contexts; requirements are provisional.";
                                        if (!row.sets?.length) row.actual = undefined;
                                    }
                                });
                            }
                        }
                    } catch (error) {
                        console.error(`Unable to analyze location ${id}:`, error);
                        result = { entry, error: error.message };
                    }
                    results.set(id, result);
                    await persist();
                    listeners.forEach(listener => listener());
                    outcome = result.error ? "Failed" : result.unsupported ? "Unsupported" : "Finished";
                    return result;
                } finally {
                    if (log) console.info(`[Location analysis] ${outcome} ${id} in ${Math.round(now() - started)} ms (${source}).`);
                }
            })();
            pending.set(id, task);
            return task;
        },
        analyzeAll: () => {
            if (!batch) {
                batchRunning = true;
                batch = (async () => {
                    const started = now();
                    const counts = { cached: 0, memory: 0, uncached: 0, failed: 0, unsupported: 0 };
                    let finished = false;
                    console.info(`[Location analysis] Started all ${catalog.length} location reports.`);
                    try {
                        await ready;
                        for (const { id } of catalog) {
                            const source = pending.has(id) ? "memory" : results.has(id) ? "cached" : "uncached";
                            const report = await run.analyze(id);
                            counts[source]++;
                            if (report.error) counts.failed++;
                            else if (report.unsupported) counts.unsupported++;
                        }
                        finished = true;
                        return results;
                    } finally {
                        batchRunning = false;
                        console.info(`[Location analysis] ${finished ? "Finished" : "Failed"} all reports in ${Math.round(now() - started)} ms ` +
                            `(${counts.cached} localStorage, ${counts.memory} in memory, ${counts.uncached} uncached, ` +
                            `${counts.failed} failed, ${counts.unsupported} unsupported).`);
                    }
                })();
            }
            return batch;
        },
        settled: () => Promise.all([...pending.values(), ...(batch ? [batch] : [])])
    };

    runs.set(romData.rawBytes, run);
    return run;
};

export const forgetLocationAnalysis = bytes => runs.delete(bytes);
