import fs from "fs";
import { parse } from "../Z2Parser";
import metadata from "./templates/z2-location.meta";
import { WEST_HYRULE_LOCATION_MAPPINGS, DEATH_MOUNTAIN_LOCATION_MAPPINGS } from "./Z2MemoryMappings";
import { buildLocationReport, compareLocationRequirements, findLocationRooms,
    getLocationAnalysis, graphRequirements, locationCatalog } from "./Z2LocationAnalysis";

const free = [[]];
const edge = (from, to, sets = free) => ({ from, to, sets });
const exit = (mapNumber, xCoord = 0) => ({ mapNumber, xCoord });
const analysis = (connections, items = []) => ({
    entrances: ["LEFT", "RIGHT", ...items], exits: ["LEFT", "RIGHT"], items,
    connections, grid: { cells: [] }, fallExits: []
});
const baseOffset = table => Math.min(...Object.values(table).map(record => record.offset));
const record = (overrides = {}) => ({ _offset: baseOffset(WEST_HYRULE_LOCATION_MAPPINGS),
    mapSet: 0, mapNumber: 1, caveSeg: 0, reserved: 0, hPosEnt: 0, ...overrides });
const cave = (overrides = {}) => ({ id: "A", world: 0, index: 0, baseIndex: 0, mapSet: 0, mapNumber: 1,
    entrance: "LEFT", record: {}, meta: { items: [], links: ["B"], linkRequirements: { B: ["FAIRY"] } }, ...overrides });
const endpoints = entry => [entry, { id: "B", world: 0, index: 1 }];
const levels = [
    null,
    { mapNumber: 1, exits: { leftExit: exit(63), rightExit: exit(2) } },
    { mapNumber: 2, exits: { leftExit: exit(1, 3), rightExit: exit(63, 1) } }
];

test("minimal requirements compose across rooms and cycles without reversing edges", () => {
    const graph = { edges: [edge("A", "B", [["JUMP"], ["FAIRY"]]), edge("B", "C", [["HANDY_GLOVE"]]),
        edge("C", "B"), edge("A", "C", [["FAIRY"]])] };
    expect(graphRequirements(graph, "A").get("C")).toEqual([["FAIRY"], ["HANDY_GLOVE", "JUMP"]]);
    expect(graphRequirements(graph, "C").has("A")).toBe(false);
    expect(graphRequirements(graph, "A").get("A")).toEqual(free);
});

test("metadata AND/OR clauses retain scripted alternatives instead of treating them as free paths", () => {
    expect(compareLocationRequirements([["FAIRY"]], ["FAIRY | JUMP | BAGU_SAUCE"])).toEqual({
        actual: ["FAIRY"], expected: ["FAIRY | JUMP | BAGU_SAUCE"],
        comparison: "stricter", semantic: [["BAGU_SAUCE"]]
    });
    expect(compareLocationRequirements([["FAIRY"]], ["FAIRY | BAGU_SAUCE"]).comparison).toBe("match");
    expect(compareLocationRequirements(free, ["SPELL", "MAGIC7"])).toMatchObject({
        comparison: "semantic", semantic: [["MAGIC7", "SPELL"]]
    });
    expect(compareLocationRequirements(free, ["JUMP"]).comparison).toBe("easier");
    expect(compareLocationRequirements([], []).comparison).toBe("unreachable");
    expect(compareLocationRequirements([["JUMP"]], ["FAIRY"]).comparison).toBe("differs");
    expect(compareLocationRequirements([["HANDY_GLOVE"]], ["GLOVE"]).comparison).toBe("match");
});

test("entry decoding uses ROM flags and the physical continent, not the baseline's room guesses", () => {
    const rom = { overworld: [{ locations: { A: record({ hPosEnt: 3, caveSeg: 1,
        _offset: baseOffset(WEST_HYRULE_LOCATION_MAPPINGS) + 1 }) } },
        { locations: { C: record({ _offset: baseOffset(DEATH_MOUNTAIN_LOCATION_MAPPINGS), mapNumber: 15 }) } }] };
    const catalog = locationCatalog(rom, { A: { worldNumber: 0, mapNumber: 40 },
        C: { worldNumber: 1, mapSet: 0 }, P1: { worldNumber: 0 } });
    expect(catalog).toHaveLength(2);
    expect(catalog[0]).toMatchObject({ mapNumber: 1, entrance: "RIGHT", baseIndex: 0 });
    expect(catalog[1]).toMatchObject({ mapSet: 1, mapNumber: 15 });
    expect(locationCatalog({ overworld: [{ locations: { A: record({ fallInto: 1 }) } }] },
        { A: { worldNumber: 0 } })[0].entrance).toBe("OVERWORLD_FALL");
    expect(locationCatalog({ overworld: [{ locations: { A: record({ passThrough: 1, hPosEnt: 2 }) } }] },
        { A: { worldNumber: 0 } })[0].entrances).toEqual(["LEFT", "RIGHT"]);
});

test("room discovery follows only actual exit slots and diagnoses missing destinations", () => {
    const maps = [null, { exits: { ...levels[1].exits, _metadata: { mapNumber: 17 } } }, levels[2]];
    expect(findLocationRooms(maps, 1)).toEqual([1, 2]);
    expect(() => findLocationRooms([null, levels[1]], 1)).toThrow("Missing side-view room 2");
});

test("native outside slot numbers preserve named exits independently of metadata links", () => {
    const entry = cave();
    const maps = [null, { mapNumber: 1, exits: { leftExit: exit(63), rightExit: exit(63, 3) } }];
    const analyses = new Map([[1, analysis([edge("LEFT", "RIGHT")])]]);
    const report = buildLocationReport(entry, [...endpoints(entry), { id: "D", world: 0, index: 3 }], maps, analyses);
    expect(report.rows.find(row => row.label === "B")).toMatchObject({ comparison: "unreachable" });
    expect(report.rows.find(row => row.label === "D")).toMatchObject({ kind: "return", actual: [] });
    expect(report.graph.edges.some(connection => connection.to === "RETURN:D")).toBe(true);
    expect(report.graph.edges.some(connection => connection.to === "OUTSIDE")).toBe(false);
});

test("items match exact ROM offsets, and independent return probes cannot shortcut forward traversal", () => {
    const entry = cave({ meta: { links: ["B"], linkRequirements: { B: ["FAIRY"] },
        items: ["LARGE_ITEM"], itemRequirements: [] } });
    const first = analysis([edge("LEFT", "RIGHT")]);
    const second = analysis([edge("LEFT", "SLOT_64"), edge("LEFT", "RIGHT", [["FAIRY"]]),
        edge("SLOT_64", "RIGHT"), edge("SLOT_65", "LEFT")], ["SLOT_64", "SLOT_65"]);
    const analyses = new Map([[1, first], [2, second]]);
    const before = JSON.stringify({ entry, levels, analyses: [...analyses] });
    const report = buildLocationReport(entry, endpoints(entry), levels, analyses, { A: ["0x64"] });
    expect(report.rows.find(row => row.kind === "link")).toMatchObject({ actual: ["FAIRY"], comparison: "match" });
    expect(report.rows.find(row => row.kind === "item")).toMatchObject({
        node: "2:SLOT_64", offset: 100, actual: [], returns: [{ id: "A", sets: [] }, { id: "B", sets: free }]
    });

    expect(JSON.stringify({ entry, levels, analyses: [...analyses] })).toBe(before);
});

test("native entry codes, rather than opposite-side guesses, determine inter-room arrivals", () => {
    const entry = cave();
    const maps = [null, { mapNumber: 1, exits: { leftExit: exit(63), rightExit: exit(2, 3) } }, levels[2]];
    const analyses = new Map([[1, analysis([edge("LEFT", "RIGHT")])],
        [2, analysis([edge("LEFT", "RIGHT", [["FAIRY"]])])]]);
    const report = buildLocationReport(entry, endpoints(entry), maps, analyses);
    expect(report.rows.find(row => row.kind === "link")).toMatchObject({ actual: [], comparison: "easier" });
    expect(report.graph.edges).toContainEqual({ from: "1:RIGHT", to: "2:RIGHT", sets: free, room: null });
});

test("scripted rewards and missing room arrivals are explicitly partial, not free or unreachable assertions", () => {
    const entry = cave({ meta: { links: ["B"], items: ["BAGU_SAUCE"], itemRequirements: [] } });
    const analyses = new Map([[1, analysis([edge("LEFT", "RIGHT")])],
        [2, { ...analysis([]), entrances: ["RIGHT"] }]]);
    const report = buildLocationReport(entry, endpoints(entry), levels, analyses, {});
    expect(report.partial).toBe(true);
    expect(report.warnings.join(" ")).toMatch(/no matching/);
    expect(report.rows.find(row => row.kind === "link")).toMatchObject({ comparison: "incomplete", actual: undefined });
    expect(report.rows.find(row => row.kind === "item")).toMatchObject({ comparison: "unsupported",
        reason: expect.stringMatching(/Scripted reward/) });
});

test("on-demand analysis is cached by ROM bytes, and unsupported ROMs stay explicit", async () => {
    const rom = { rawBytes: new Uint8Array([1]), isExtendedRom: true };
    const run = getLocationAnalysis(rom), listener = jest.fn(), unsubscribe = run.subscribe(listener);
    expect(getLocationAnalysis({ ...rom })).toBe(run);
    const pending = run.analyze("JUMP_CAVE_N");
    expect(run.analyze("JUMP_CAVE_N")).toBe(pending);
    expect(run.results.size).toBe(0);
    expect(await pending).toMatchObject({ unsupported: expect.stringMatching(/vanilla ROM/) });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    await run.analyze("JUMP_CAVE_S");
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(run.analyze("INVALID")).rejects.toThrow("Unknown location");
});

test("analysis failures surface in the report and the error log", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        const run = getLocationAnalysis({ rawBytes: new Uint8Array([2]), sideViewMaps: [[]],
            overworld: [{ locations: { JUMP_CAVE_N: record({ mapNumber: 9 }) } }] });
        expect(await run.analyze("JUMP_CAVE_N")).toMatchObject({ error: "Missing side-view room 9." });
        expect(log).toHaveBeenCalledWith("Unable to analyze location JUMP_CAVE_N:", expect.any(Error));
    } finally { log.mockRestore(); }
});

const romPath = process.env.Z2_TEST_ROM;
(romPath ? describe : describe.skip)("vanilla location traversal", () => {
    let rom, run, originalBytes, originalMeta;
    beforeAll(() => {
        rom = parse(new Uint8Array(fs.readFileSync(romPath)));
        originalBytes = rom.rawBytes.slice();
        originalMeta = JSON.stringify(metadata);
        run = getLocationAnalysis(rom);
    });

    test("Jump and Fairy caves keep their asymmetric requirements and actual falling entry", async () => {
        const jumpNorth = await run.analyze("JUMP_CAVE_N"), jumpSouth = await run.analyze("JUMP_CAVE_S");
        expect(jumpNorth.rooms).toEqual([9, 10, 11]);
        expect(jumpNorth.rows.find(row => row.kind === "link")).toMatchObject({ comparison: "match",
            sets: expect.arrayContaining([["FAIRY"], ["JUMP"]]) });
        expect(jumpSouth.rows.find(row => row.kind === "link")).toMatchObject({ comparison: "match", actual: [] });
        const hole = await run.analyze("FAIRY_CAVE_HOLE"), exit = await run.analyze("FAIRY_CAVE");
        expect(hole.entry.entrance).toBe("OVERWORLD_FALL");
        expect(hole.rows.find(row => row.kind === "link")).toMatchObject({ comparison: "match", actual: ["FAIRY"] });
        expect(exit.rows.find(row => row.kind === "link")).toMatchObject({ comparison: "match", actual: [] });
    }, 120000);

    test("Medicine and Hammer are found in later rooms by ROM offset with independent pickup return probes", async () => {
        for (const [id, offset, mapNumber] of [["MEDICINE_CAVE", 0x5069, 15], ["HAMMER_CAVE", 0x6512, 21]]) {
            const report = await run.analyze(id), item = report.rows.find(row => row.kind === "item");
            expect(report.rooms.length).toBeGreaterThan(1);
            expect(item).toMatchObject({ offset, mapNumber, actual: [], comparison: "match" });
            expect(item.returns).toContainEqual({ id, sets: free });
        }
    }, 120000);

    test("Saria supports Fairy in both directions without erasing Bagu's permission or certifying scripts", async () => {
        for (const id of ["LIFE_TOWN_N", "LIFE_TOWN_S"]) {
            const report = await run.analyze(id), link = report.rows.find(row => row.kind === "link");
            expect(report.partial).toBe(true);
            expect(link.actual).toEqual(["FAIRY"]);
            expect(link.expected).toEqual(metadata[id].linkRequirements[link.label]);
        }
        expect(run.results.get("LIFE_TOWN_N").rows.find(row => row.kind === "link").semantic).toEqual([["BAGU_SAUCE"]]);
    }, 120000);

    test("width-zero rooms analyze the selected screen, while forced encounters analyze both directions", async () => {
        for (const id of ["P6_HEART", "DAZZLE_LIFE", "EX_LIFE_BEACH", "EX_LIFE_SWAMP_1"]) {
            const report = await run.analyze(id);
            expect(report.error).toBeUndefined();
            expect(report.rows.find(row => row.kind === "item")).toMatchObject({ comparison: "match", actual: [] });
        }
        const encounter = await run.analyze("BUBBLE_CLIFF");
        expect(encounter.entry.entrances).toEqual(["LEFT", "RIGHT"]);
        expect(encounter.rows.filter(row => row.kind === "crossing").map(row => row.label))
            .toEqual(["LEFT to RIGHT", "RIGHT to LEFT"]);
    }, 120000);

    test("every vanilla non-palace entry produces an explicit report without mutating ROM or metadata", async () => {
        const results = await run.analyzeAll();
        expect(results.size).toBe(130);
        expect([...results.values()].filter(result => result.error).map(result => [result.entry.id, result.error])).toEqual([]);
        const spellTown = results.get("SPELL_TOWN");
        expect(spellTown.partial).toBe(true);
        expect(spellTown.rows.filter(row => row.kind === "item").map(row => row.comparison)).toEqual(["unsupported", "unsupported"]);
        expect([...results.values()].every(result => result.unsupported || result.rows.length > 0)).toBe(true);
        expect(Buffer.compare(Buffer.from(rom.rawBytes), Buffer.from(originalBytes))).toBe(0);
        expect(JSON.stringify(metadata)).toBe(originalMeta);
    }, 120000);
});
