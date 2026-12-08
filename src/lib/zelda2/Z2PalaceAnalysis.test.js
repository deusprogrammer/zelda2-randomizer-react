import fs from "fs";
import { applyDerivedPalaceRequirements, deriveLocationMeta, derivePalaceLogic, getPalaceAnalysis } from "./Z2PalaceAnalysis";
import { Z2Randomizer } from "../rando/Z2Randomizer";
import { ROM } from "../rando/ROM";
import { enemyLevelsFromRom } from "./Z2Enemies";
import meta from "./templates/z2-location.meta";
import template from "./templates/z2-vanilla.template";

const result = (item, completion, warnings = []) => ({
    graph: { warnings },
    reduction: { items: item === undefined ? [] : [{ requirements: item }], completion: { requirements: completion } }
});

describe("applyDerivedPalaceRequirements", () => {
    test("replaces traversal requirements and keeps literals the traversal cannot see", () => {
        const results = new Map([
            ["P4", result(["FAIRY | HANDY_GLOVE"], ["FAIRY | HANDY_GLOVE"])],
            ["GP", result(undefined, ["HANDY_GLOVE & DOWNSTAB"])]
        ]);
        const { locationMeta, applied, fallbacks } = applyDerivedPalaceRequirements(meta, results);
        expect(locationMeta.P4.itemRequirements).toEqual(["FAIRY | HANDY_GLOVE"]);
        expect(locationMeta.P4.completionRequirements).toEqual(["FAIRY | HANDY_GLOVE", "REFLECT"]);
        expect(locationMeta.GP.itemRequirements).toEqual(meta.GP.itemRequirements);
        expect(locationMeta.GP.completionRequirements).toEqual(["HANDY_GLOVE & DOWNSTAB", "CRYSTALS", "THUNDER"]);
        expect(Object.keys(applied)).toEqual(["P4", "GP"]);
        expect(fallbacks.P1).toBe("not analyzed");
        expect(locationMeta.P1).toBe(meta.P1);
        expect(meta.P4.completionRequirements).toEqual(["REFLECT"]);
    });

    test("falls back to the meta for failed, warned or unreachable analyses", () => {
        const results = new Map([
            ["P1", { error: "boom" }],
            ["P2", result([], [], ["room 3 has no exits"])],
            ["P3", result([], null)],
            ["P5", result(null, ["FAIRY"])]
        ]);
        const { locationMeta, fallbacks } = applyDerivedPalaceRequirements(meta, results);
        expect(fallbacks.P1).toMatch(/failed/);
        expect(fallbacks.P2).toMatch(/warnings/);
        expect(fallbacks.P3).toBe("completion unreachable");
        expect(fallbacks.P5).toBe("item unreachable");
        ["P1", "P2", "P3", "P5"].forEach(id => expect(locationMeta[id]).toBe(meta[id]));
    });
});

test("a ROM without side-view data falls back to the meta for every palace", async () => {
    const { error } = console;
    console.error = () => {};
    try {
        const { locationMeta, fallbacks } = await deriveLocationMeta({ rawBytes: new Uint8Array(1) }, meta);
        expect(Object.keys(fallbacks)).toHaveLength(7);
        expect(locationMeta.P5).toBe(meta.P5);
    } finally {
        console.error = error;
    }
});

test("getPalaceAnalysis shares one run per ROM", () => {
    const rom = { rawBytes: new Uint8Array(1) };
    expect(getPalaceAnalysis(rom)).toBe(getPalaceAnalysis(rom.rawBytes));
});

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;

testRom("derived palace requirements produce beatable vanilla-overworld seeds", async () => {
    const bytes = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const { locationMeta, applied, fallbacks } = await deriveLocationMeta(bytes, meta);
    expect(fallbacks).toEqual({});
    expect(applied.P5.completionRequirements).toEqual(["FAIRY"]);
    expect(applied.P6.completionRequirements).toEqual(["FAIRY & HANDY_GLOVE"]);

    const levels = enemyLevelsFromRom(new ROM(new Uint8Array(bytes)).romData);
    const { log, warn } = console;
    console.log = () => {};
    console.warn = () => {};
    try {
        for (let seed = 1; seed <= 10; seed++) {
            const randomizer = new Z2Randomizer(template, locationMeta, levels, seed);
            randomizer.randomizeLocationsAndItems();
            expect([seed, randomizer.testRandomizedROM().success]).toEqual([seed, true]);
        }
        for (let seed = 1; seed <= 10; seed++) {
            const shuffled = await derivePalaceLogic(bytes, meta, { shuffleItems: true, seed });
            expect(shuffled.layoutFallbacks).toEqual({});
            const randomizer = new Z2Randomizer(template, shuffled.locationMeta, levels, seed);
            randomizer.randomizeLocationsAndItems();
            expect([seed, "shuffled", randomizer.testRandomizedROM().success]).toEqual([seed, "shuffled", true]);
        }
        for (let seed = 1; seed <= 10; seed++) {
            const shuffled = await derivePalaceLogic(bytes, meta, { shuffleItems: true, shuffleRooms: true, seed });
            const randomizer = new Z2Randomizer(template, shuffled.locationMeta, levels, seed);
            randomizer.randomizeLocationsAndItems();
            expect([seed, "rooms", randomizer.testRandomizedROM().success]).toEqual([seed, "rooms", true]);
        }
    } finally {
        console.log = log;
        console.warn = warn;
    }
}, 180000);
