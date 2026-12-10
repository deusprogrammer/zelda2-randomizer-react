import fs from "fs";
import { createHash } from "crypto";
import { parse } from "../Z2Parser";
import { clearTraversalCache, readTraversalCache, restorePalaceResults,
    traversalCacheKey, writeTraversalCache } from "./Z2TraversalCache";
import { forgetPalaceAnalysis, getPalaceAnalysis, derivePalaceLogic } from "./Z2PalaceAnalysis";
import { forgetLocationAnalysis, getLocationAnalysis } from "./Z2LocationAnalysis";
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
