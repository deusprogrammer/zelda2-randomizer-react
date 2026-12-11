import fs from "fs";
import { createHash } from "crypto";
import { parse } from "../Z2Parser";
import { clearTraversalCache, readTraversalCache, restorePalaceResults,
    traversalCacheKey, writeTraversalCache } from "./Z2TraversalCache";
import { forgetPalaceAnalysis, getPalaceAnalysis, derivePalaceLogic } from "./Z2PalaceAnalysis";
import { forgetLocationAnalysis, getLocationAnalysis, locationCatalog } from "./Z2LocationAnalysis";
import metadata from "./templates/z2-location.meta";

let originalCrypto;
beforeEach(() => {
    localStorage.clear();
    originalCrypto = Object.getOwnPropertyDescriptor(global, "crypto");
    Object.defineProperty(global, "crypto", { configurable: true, value: { subtle: {
        digest: jest.fn(async (_, bytes) => Uint8Array.from(createHash("sha256").update(Buffer.from(bytes)).digest()).buffer)
    } } });
});
afterEach(() => {
    if (originalCrypto) Object.defineProperty(global, "crypto", originalCrypto);
    else delete global.crypto;
});

test("cache key hashes the entire ROM and both sections coexist across byte-array identities", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const hash = createHash("sha256").update(Buffer.from(bytes)).digest("hex");
    expect(await traversalCacheKey(bytes)).toBe(`traversal[${hash}]`);
    await writeTraversalCache(bytes, "palaces", [["P1", { requirements: ["FAIRY"] }]]);
    await writeTraversalCache(bytes, "locations", [["CAVE", { actual: [] }]]);
    expect(await readTraversalCache(new Uint8Array(bytes), "palaces")).toEqual([["P1", { requirements: ["FAIRY"] }]]);
    expect(await readTraversalCache(bytes, "locations")).toEqual([["CAVE", { actual: [] }]]);
    expect(await traversalCacheKey(new Uint8Array([1, 2, 4]))).not.toBe(await traversalCacheKey(bytes));
    await clearTraversalCache(bytes);
    expect(localStorage.getItem(`traversal[${hash}]`)).toBeNull();
});

test("outdated and malformed caches are not used; storage failures are reported", async () => {
    const bytes = new Uint8Array([4]), key = await traversalCacheKey(bytes);
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        localStorage.setItem(key, JSON.stringify({ version: -1, palaces: "obsolete" }));
        expect(await readTraversalCache(bytes, "palaces")).toBeUndefined();
        localStorage.setItem(key, "{bad json");
        expect(await readTraversalCache(bytes, "palaces")).toBeUndefined();
        expect(warning).toHaveBeenCalled();
        const write = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
        await writeTraversalCache(bytes, "locations", []);
        expect(warning).toHaveBeenCalledWith(expect.stringMatching(/Unable to save/), expect.any(Error));
        write.mockRestore();
        expect(() => restorePalaceResults([["P1", {}]])).toThrow(/Invalid cached palace/);
    } finally { warning.mockRestore(); }
});

test("analysis logs distinguish persisted cache hits, misses, and in-memory reuse", async () => {
    const info = jest.spyOn(console, "info").mockImplementation(() => {});
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        const bytes = new Uint8Array([5]);
        const palace = { graph: { edges: [] }, baseGraph: { edges: [] }, itemModel: { slots: [] },
            reduction: {}, rooms: [], analyses: [] };
        await writeTraversalCache(bytes, "palaces", ["P1", "P2", "P3", "P4", "P5", "P6", "GP"].map(id => [id, palace]));
        await writeTraversalCache(bytes, "locations", [["JUMP_CAVE_N", { unsupported: "Cached report" }]]);
        const rom = { rawBytes: bytes };
        const run = getPalaceAnalysis(rom);
        await run.promise;
        expect(run.cached).toBe(true);
        expect(info).toHaveBeenCalledWith("[Palace analysis] Using localStorage cache.");
        expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[Palace analysis\] Finished in .*localStorage cache/));
        getPalaceAnalysis(rom);
        expect(info).toHaveBeenCalledWith("[Palace analysis] Reusing in-memory results.");

        const locations = getLocationAnalysis(rom);
        expect(await locations.analyze("JUMP_CAVE_N")).toMatchObject({ unsupported: "Cached report" });
        expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[Location analysis\] Finished JUMP_CAVE_N .*localStorage cache/));
        await locations.analyze("JUMP_CAVE_N");
        expect(info).toHaveBeenCalledWith("[Location analysis] Reusing in-memory result for JUMP_CAVE_N.");

        const missing = { rawBytes: new Uint8Array([6]), isExtendedRom: true };
        await getPalaceAnalysis(missing).promise;
        expect(info).toHaveBeenCalledWith("[Palace analysis] No usable localStorage cache; analyzing rooms.");
        expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[Palace analysis\] Finished in .*recomputed; 7 failed palaces/));
        await getLocationAnalysis(missing).analyze("JUMP_CAVE_N");
        expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[Location analysis\] Unsupported JUMP_CAVE_N .*uncached/));
    } finally {
        info.mockRestore();
        error.mockRestore();
    }
});

test("the all-location log summarizes cached, reused, and newly analyzed reports", async () => {
    const info = jest.spyOn(console, "info").mockImplementation(() => {});
    try {
        const rom = { rawBytes: new Uint8Array([7]) };
        const ids = locationCatalog(rom).map(entry => entry.id);
        await writeTraversalCache(rom.rawBytes, "locations", ids.slice(0, -1).map(id => [id, { unsupported: "Cached" }]));
        const run = getLocationAnalysis(rom);
        await run.analyze(ids[0]);
        await run.analyzeAll();
        expect(info).toHaveBeenCalledWith(`[Location analysis] Started all ${ids.length} location reports.`);
        expect(info).toHaveBeenCalledWith(expect.stringMatching(new RegExp(
            `Finished all reports in \\d+ ms \\(${ids.length - 2} localStorage, 1 in memory, 1 uncached, 0 failed, ${ids.length} unsupported\\)`
        )));
        await run.analyze(ids[1]);
        expect(info).toHaveBeenCalledWith(`[Location analysis] Reusing in-memory result for ${ids[1]}.`);
    } finally { info.mockRestore(); }
});

(process.env.Z2_TEST_ROM ? test : test.skip)("palace and location cache hits preserve requirements and palace shuffling after a fresh load", async () => {
    const bytes = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM)), rom = parse(bytes);
    const original = getPalaceAnalysis(rom), results = await original.promise;
    const locations = getLocationAnalysis(rom), cave = await locations.analyze("JUMP_CAVE_N");
    const key = await traversalCacheKey(bytes), stored = JSON.parse(localStorage.getItem(key));
    expect(stored.palaces).toHaveLength(7);
    expect(stored.locations).toHaveLength(1);
    expect(localStorage.getItem(key).length).toBeLessThan(2 * 1024 * 1024);
    const settings = { shuffleItems: true, shuffleRooms: true, seed: 1234 };
    const freshShuffle = await derivePalaceLogic(rom, metadata, settings);
    forgetPalaceAnalysis(bytes);
    forgetLocationAnalysis(bytes);
    const loadedRom = parse(new Uint8Array(bytes)), loaded = getPalaceAnalysis(loadedRom);
    const restored = await loaded.promise;
    expect(loaded.cached).toBe(true);
    expect([...restored].map(([id, value]) => [id, value.reduction]))
        .toEqual([...results].map(([id, value]) => [id, value.reduction]));
    expect(restored.get("P1").analyses.get(0).explore).toBeUndefined();
    const cachedCave = await getLocationAnalysis(loadedRom).analyze("JUMP_CAVE_N");
    expect(cachedCave.rows).toEqual(cave.rows);
    const cachedShuffle = await derivePalaceLogic(loadedRom, metadata, settings);
    expect(cachedShuffle.applied).toEqual(freshShuffle.applied);
    expect(cachedShuffle.roomFallbacks).toEqual(freshShuffle.roomFallbacks);
    expect(cachedShuffle.palaceItems.layout).toEqual(freshShuffle.palaceItems.layout);
}, 180000);
