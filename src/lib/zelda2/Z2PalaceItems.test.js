import fs from "fs";
import { parse } from "../Z2Parser";
import { drawMap } from "./Z2Utils";
import { analyzePalace, PALACES, readScreenPresence, toLocationRequirements } from "./Z2PalaceGraph";
import { derivePalaceLogic, getPalaceAnalysis } from "./Z2PalaceAnalysis";
import {
    applyPalaceLayout, KEY_ID, layoutProblem, readPalaceLayout, shufflePalaceItems, slotLabel, writePalaceLayout
} from "./Z2PalaceItems";
import meta from "./templates/z2-location.meta";

const palace = { id: "PX", mapSet: 5 };
const slot = (mapNumber, screen, offset, fixed = false) => ({ mapNumber, screen, offset, fixed, label: slotLabel(offset),
    unit: `${mapNumber}:${screen}` });
const model = {
    palace,
    slots: [slot(2, 1, 0x100), slot(3, 0, 0x100), slot(3, 2, 0x200)],
    units: [{ key: "2:1", mapNumber: 2, screen: 1, locked: false, slots: [] },
        { key: "3:0", mapNumber: 3, screen: 0, locked: false, slots: [] },
        { key: "3:2", mapNumber: 3, screen: 2, locked: false, slots: [] }],
    warnings: []
};
const baseGraph = {
    items: [{ node: "2:SLOT_100", mapNumber: 2, name: "SLOT_100" }, { node: "3:SLOT_100", mapNumber: 3, name: "SLOT_100" },
        { node: "3:SLOT_200", mapNumber: 3, name: "SLOT_200" }, { node: "4:CRYSTAL", mapNumber: 4, name: "CRYSTAL", kind: "goal" }],
    warnings: []
};

describe("Z2PalaceItems", () => {
    test("a layout renames present slots to their item and drops absent ones", () => {
        const layout = { contents: new Map([[0x100, KEY_ID], [0x200, 0x0b]]),
            presence: new Map([["2:1@5", true], ["3:0@5", false], ["3:2@5", true]]) };
        const graph = applyPalaceLayout(baseGraph, model, layout);
        expect(graph.items.map(({ node, name, kind }) => [node, name, kind])).toEqual([
            ["2:SLOT_100", "KEY", "key"], ["3:SLOT_200", "100P_BAG", "minor"], ["4:CRYSTAL", "CRYSTAL", "goal"]]);
    });

    test("a shared byte holds the same item in every room that uses it", () => {
        const layout = { contents: new Map([[0x100, 0x0c], [0x200, 0x0b]]),
            presence: new Map([["2:1@5", true], ["3:0@5", true], ["3:2@5", false]]) };
        expect(applyPalaceLayout(baseGraph, model, layout).items.filter(item => item.name === "200P_BAG")).toHaveLength(2);
    });

    test("presence bits are written per room screen and read back", () => {
        const rom = new Uint8Array(0x18000);
        rom[0x17ba5 + 1] = 0b1111_0000;
        const layout = { contents: new Map([[0x100, KEY_ID], [0x200, 0x0b]]),
            presence: new Map([["2:1@5", true], ["3:0@5", false], ["3:2@5", true]]) };
        writePalaceLayout(rom, { layout, models: [model] });
        expect(rom[0x100]).toBe(KEY_ID);
        expect(rom[0x200]).toBe(0x0b);
        expect(readScreenPresence(rom, 5, 2)).toEqual([true, true, true, true]);
        expect(readScreenPresence(rom, 5, 3)).toEqual([false, false, true, false]);
        expect(readPalaceLayout(rom, [model]).presence).toEqual(layout.presence);
    });

    test("a layout must stay at least as easy as vanilla", () => {
        const vanilla = { completion: { guaranteed: [["HANDY_GLOVE"]] }, items: [{ guaranteed: [[]] }] };
        const reduction = (completion, item) => ({ completion: { guaranteed: completion, requirements: [] },
            items: [{ guaranteed: item, requirements: [] }] });
        expect(layoutProblem(reduction([["HANDY_GLOVE"]], [[]]), vanilla)).toBeNull();
        expect(layoutProblem(reduction([[]], [[]]), vanilla)).toBeNull();
        expect(layoutProblem(reduction([["HANDY_GLOVE", "FAIRY"]], [[]]), vanilla)).toBe("completion harder than vanilla");
        expect(layoutProblem(reduction([["HANDY_GLOVE"]], [["FAIRY"], ["MAGIC_KEY"]]), vanilla)).toBe("item harder than vanilla");
    });
});

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;
const requirementsOf = result => JSON.stringify(toLocationRequirements(result.reduction, {}));
const keyNodes = result => result.graph.items.filter(item => item.kind === "key").map(item => item.node).sort();

testRom("the ROM's own item layout reproduces the per-room palace analysis", async () => {
    const rom = parse(new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM)));
    const results = await getPalaceAnalysis(rom).promise;
    PALACES.forEach(candidate => {
        const cache = new Map();
        const render = level => {
            if (!cache.has(level)) cache.set(level, drawMap(level, rom.backMaps, -1, rom.graphics));
            return cache.get(level);
        };
        const direct = analyzePalace(candidate, rom.sideViewMaps[candidate.mapSet], render, rom.graphics, rom.rawBytes);
        const result = results.get(candidate.id);
        expect([candidate.id, result.graph.warnings]).toEqual([candidate.id, []]);
        expect([candidate.id, requirementsOf(result)]).toEqual([candidate.id, requirementsOf(direct)]);
        expect([candidate.id, result.reduction.keys]).toEqual([candidate.id, direct.reduction.keys]);
    });
}, 240000);

testRom("shuffled palace keys keep counts, stay as easy as vanilla, and survive a ROM round trip", async () => {
    const bytes = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const vanilla = await getPalaceAnalysis(bytes).promise;
    const countKeys = result => result.graph.items.filter(item => item.name === "KEY").length;
    for (let seed = 0; seed < 20; seed++) {
        const shuffled = shufflePalaceItems(vanilla, bytes, seed);
        expect(shuffled.fallbacks).toEqual({});
        ["P1", "P2", "P3", "P4", "P5", "P6"].forEach(id => {
            const result = shuffled.results.get(id);
            expect([seed, id, countKeys(result) > 0 || id === "P6"]).toEqual([seed, id, true]);
            expect([seed, id, layoutProblem(result.reduction, vanilla.get(id).reduction)]).toEqual([seed, id, null]);
        });
        expect(countKeys(shuffled.results.get("P6"))).toBe(0);
    }
    expect(shufflePalaceItems(vanilla, bytes, 7).layout).toEqual(shufflePalaceItems(vanilla, bytes, 7).layout);

    const { palaceItems, applied } = await derivePalaceLogic(bytes, meta, { shuffleItems: true, seed: 3 });
    expect(applied.P6.completionRequirements).toEqual(["FAIRY & HANDY_GLOVE"]);
    const patched = writePalaceLayout(new Uint8Array(bytes), palaceItems);
    expect(patched).not.toEqual(bytes);
    const reparsed = await getPalaceAnalysis(patched).promise;
    PALACES.forEach(({ id }) => {
        expect([id, requirementsOf(reparsed.get(id))]).toEqual([id, requirementsOf(palaceItems.results.get(id))]);
        expect([id, keyNodes(reparsed.get(id))]).toEqual([id, keyNodes(palaceItems.results.get(id))]);
    });
}, 240000);
