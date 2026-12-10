import fs from "fs";
import { parse } from "../Z2Parser";
import { drawMap } from "./Z2Utils";
import { applyScreenPresence } from "./Z2Traversal";
import {
    analyzePalace, getPalaceMarkers, PALACES, readScreenPresence, reducePalace, solvePalaceKeys, toLocationRequirements
} from "./Z2PalaceGraph";

const free = [[]];
const door = [["KEY"], ["FAIRY"]];
const edge = (from, to, sets = free, room = null) => ({ from, to, sets, room });
// Node names follow the palace graph format "<room>:<node>".
const graphOf = ({ edges, keys = [], goal = "1:G", doors, literals = ["FAIRY", "MAGIC_KEY"] }) => ({
    start: "0:S",
    edges,
    items: [...keys.map(node => ({ node, name: "KEY", kind: "key", mapNumber: 0 })),
        { node: goal, name: "CANDLE", kind: "major", mapNumber: 0 }],
    doors,
    literals
});

describe("Z2PalaceGraph", () => {
    test("a key in front of its door opens the way", () => {
        const reduction = reducePalace(graphOf({
            edges: [edge("0:S", "0:K"), edge("0:S", "1:L"), edge("1:L", "1:G", door, 1)], keys: ["0:K"], doors: [1]
        }));
        expect(reduction.items[0].requirements).toEqual([]);
        expect(reduction.items[0].keySensitive).toBe(false);
    });

    test("a door without a reachable key needs the Fairy or the Magic Key", () => {
        const reduction = reducePalace(graphOf({ edges: [edge("0:S", "1:L"), edge("1:L", "1:G", door, 1)], doors: [1] }));
        expect(reduction.items[0].requirements).toEqual(["FAIRY | MAGIC_KEY"]);
    });

    test("spending the only key on the wrong door is not guaranteed", () => {
        const graph = graphOf({
            edges: [edge("0:S", "0:K"), edge("0:S", "2:L"), edge("2:L", "2:DEAD", door, 2),
                edge("0:S", "1:L"), edge("1:L", "1:G", door, 1)], keys: ["0:K"], doors: [1, 2]
        });
        const solved = solvePalaceKeys(graph, [], ["1:G"]).results.get("1:G");
        expect(solved).toEqual({ possible: true, guaranteed: false });
        const item = reducePalace(graph).items[0];
        expect(item.possible).toEqual([[]]);
        expect(item.requirements).toEqual(["FAIRY | MAGIC_KEY"]);
        expect(item.keySensitive).toBe(true);
    });

    test("guaranteed requirements stay guaranteed when extra abilities expose more doors", () => {
        // With JUMP the player can also reach a second door and waste the only key on it.
        const graph = graphOf({
            edges: [edge("0:S", "0:K"), edge("0:S", "1:L"), edge("1:L", "1:G", door, 1),
                edge("0:S", "0:LEDGE", [["JUMP"]], 0), edge("0:LEDGE", "2:L"), edge("2:L", "2:DEAD", door, 2)],
            keys: ["0:K"], doors: [1, 2], literals: ["JUMP", "FAIRY", "MAGIC_KEY"]
        });
        expect(solvePalaceKeys(graph, [], ["1:G"]).results.get("1:G").guaranteed).toBe(true);
        expect(solvePalaceKeys(graph, ["JUMP"], ["1:G"]).results.get("1:G").guaranteed).toBe(false);
        expect(reducePalace(graph).items[0].requirements).toEqual(["FAIRY | MAGIC_KEY"]);
    });

    test("location requirements keep literals the traversal cannot see", () => {
        const reduction = { items: [{ requirements: [] }], completion: { requirements: ["HANDY_GLOVE"] } };
        expect(toLocationRequirements(reduction, { completionRequirements: ["DOWNSTAB", "THUNDER", "FAIRY | REFLECT"] }))
            .toEqual({ itemRequirements: [], completionRequirements: ["HANDY_GLOVE", "THUNDER"] });
    });

    test("presence bits are read per room and per screen", () => {
        const bytes = new Uint8Array(0x17ba5 + 2);
        bytes[0x17ba5] = 0xb6; // room 0: 1011, room 1: 0110
        expect(readScreenPresence(bytes, 5, 0)).toEqual([true, false, true, true]);
        expect(readScreenPresence(bytes, 5, 1)).toEqual([false, true, true, false]);
        expect(readScreenPresence(bytes, 2, 0)).toBeNull();
    });

    test("a cleared presence bit opens that screen's door and removes its item", () => {
        const cells = Array.from({ length: 64 }, (_, col) => ({
            door: col === 20 || col === 40, item: col === 21 || col === 50 ? "KEY" : null, solid: false
        }));
        const grid = applyScreenPresence({ width: 64, height: 1, cells }, [true, false, true, true]);
        expect(grid.cells[20]).toMatchObject({ door: false, item: null });
        expect(grid.cells[21]).toMatchObject({ door: false, item: null });
        expect(grid.cells[40].door).toBe(true);
        expect(grid.cells[50].item).toBe("KEY");
    });

    test("boss rooms mark the crystal statue and the boss key", () => {
        const markers = getPalaceMarkers({ mapSetNumber: 5, enemyData: { enemies: [
            { name: "Horse Head", x: 28, y: 6 }, { name: "Crystal Slot", x: 54, y: 6 }
        ] } });
        expect(markers.map(marker => marker.name)).toEqual(["BOSS_KEY", "CRYSTAL"]);
        expect(markers[0].col).toBe(23);
        expect(markers[1].col).toBe(54);
    });
});

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;

testRom("vanilla Parapa Palace needs nothing for the candle or the crystal", () => {
    const rom = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const { graphics, sideViewMaps, backMaps, rawBytes } = parse(rom);
    const palace = PALACES.find(candidate => candidate.id === "P1");
    const { graph, reduction } = analyzePalace(palace, sideViewMaps[palace.mapSet],
        level => drawMap(level, backMaps, -1, graphics), graphics, rawBytes);
    expect(graph.warnings).toEqual([]);
    expect(graph.doors).toEqual([5, 8, 12, 13]);
    expect(reduction.keys).toBe(4);
    expect(reduction.items.map(item => [item.name, item.requirements])).toEqual([["CANDLE", []]]);
    expect(reduction.completion.requirements).toEqual([]);
}, 60000);
