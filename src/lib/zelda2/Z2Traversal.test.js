import fs from "fs";
import { parse } from "../Z2Parser";
import { drawMap } from "./Z2Utils";
import { analyzeSideViewRoom, analyzeTraversalGrid, compareWithRoomMeta, findSideViewFallArrivals,
    formatRequirementSets, parseRequirements } from "./Z2Traversal";

const HEIGHT = 13;
const WIDTH = 32;
const EXITS = { leftExit: { mapNumber: 1, xCoord: 0 }, rightExit: { mapNumber: 2, xCoord: 0 } };

// '#' solid, '.' air, 'B' breakable, 'c' crumbling, 'L' lava, 'D' locked door, 'E' elevator, 'k' key item.
const grid = rows => ({
    width: rows[0].length,
    height: rows.length,
    cells: rows.join("").split("").map(c => ({
        solid: "#Bc".includes(c), breakable: c === "B", crumble: c === "c", lava: c === "L",
        door: c === "D", elevator: c === "E", item: c === "k" ? "KEY" : null
    }))
});

// Builds a room with a two-row floor; `paint(col, row)` may override any cell.
const room = (paint = () => null, width = WIDTH) => grid(Array.from({ length: HEIGHT }, (_, row) =>
    Array.from({ length: width }, (_, col) => paint(col, row) || (row >= 11 ? "#" : ".")).join("")));

const requirement = (analysis, from, to) =>
    analysis.connections.find(connection => connection.from === from && connection.to === to)?.requirements ?? null;

const doorRoomGrid = () => room((col, row) => col !== 16 || row >= 11 ? null : row >= 8 ? "D" : "#");
const wall = height => room((col, row) => col >= 15 && col <= 16 && row >= 11 - height ? "#" : null);
const gap = width => room((col, row) => row >= 11 && col >= 8 && col < 8 + width ? "." : null);

describe("Z2Traversal", () => {
    test("a flat corridor needs nothing in either direction", () => {
        const analysis = analyzeTraversalGrid(room(), { exits: EXITS });
        expect(requirement(analysis, "LEFT", "RIGHT")).toEqual([]);
        expect(requirement(analysis, "RIGHT", "LEFT")).toEqual([]);
    });

    test("screen-centered and falling overworld entries are not mistaken for side entrances", () => {
        const separated = wall(6);
        const analysis = analyzeTraversalGrid(separated, { exits: EXITS, entries: [{ name: "CENTER", screen: 1 }] });
        expect(requirement(analysis, "CENTER", "RIGHT")).toEqual([]);
        expect(requirement(analysis, "CENTER", "LEFT")).toEqual(["FAIRY"]);
        const highItem = room((col, row) => col === 24 && row === 1 ? "k" : null);
        const falling = analyzeTraversalGrid(highItem, { exits: EXITS,
            entries: [{ name: "FALL", screen: 1, fall: true }, { name: "CENTER", screen: 1 }] });
        expect(requirement(falling, "FALL", "KEY")).toEqual([]);
        expect(requirement(falling, "CENTER", "KEY")).toEqual(["FAIRY"]);
        expect(() => analyzeTraversalGrid(room(), { entries: [{ name: "BAD", screen: 2 }] })).toThrow(/outside/);
    });

    test("pickup-origin probes do not confuse reaching an item with being able to return", () => {
        const drop = room((col, row) => {
            if (col < 12 && row >= 5) return "#";
            if (col === 22 && row === 10) return "k";
            return null;
        });
        const analysis = analyzeTraversalGrid(drop, { exits: EXITS, itemEntrances: true });
        expect(requirement(analysis, "LEFT", "KEY")).toEqual([]);
        expect(requirement(analysis, "KEY", "LEFT")).toEqual(["FAIRY"]);
        expect(requirement(analysis, "KEY", "RIGHT")).toEqual([]);
    });

    test("fixed-screen analysis crops collision and pickup slot coordinates to the actual selected screen", () => {
        const buffer = Array.from({ length: 64 * HEIGHT }, (_, key) =>
            Math.floor(key / 64) >= 11 ? { name: "floor", solid: true } : null);
        buffer[9 * 64 + 44] = { name: "KEY", collectable: true };
        const level = { header: { widthOfLevelInScreens: 0 }, mapSetNumber: 0, exits: EXITS };
        const analysis = analyzeSideViewRoom(level, buffer, null, { screen: 2,
            entries: [{ name: "CENTER", screen: 0 }], itemSlots: [
                { col: 44, row: 9, label: "RIGHT_SLOT" }, { col: 20, row: 9, label: "OTHER_SCREEN" }
            ] });
        expect(analysis.grid.width).toBe(16);
        expect(analysis.items).toEqual(["RIGHT_SLOT"]);
        expect(requirement(analysis, "CENTER", "RIGHT_SLOT")).toEqual([]);
        expect(buffer[9 * 64 + 44].name).toBe("KEY");
    });

    test("wall heights follow the ROM jump physics", () => {
        expect(requirement(analyzeTraversalGrid(wall(3), { exits: EXITS }), "LEFT", "RIGHT")).toEqual([]);
        expect(requirement(analyzeTraversalGrid(wall(4), { exits: EXITS }), "LEFT", "RIGHT")).toEqual(["JUMP | FAIRY"]);
        expect(requirement(analyzeTraversalGrid(wall(5), { exits: EXITS }), "LEFT", "RIGHT")).toEqual(["JUMP | FAIRY"]);
        expect(requirement(analyzeTraversalGrid(wall(6), { exits: EXITS }), "LEFT", "RIGHT")).toEqual(["FAIRY"]);
    });

    test("gap widths follow running-jump distance", () => {
        expect(requirement(analyzeTraversalGrid(gap(4), { exits: EXITS }), "LEFT", "RIGHT")).toEqual([]);
        expect(requirement(analyzeTraversalGrid(gap(5), { exits: EXITS }), "LEFT", "RIGHT")).toEqual(["JUMP | FAIRY"]);
        expect(requirement(analyzeTraversalGrid(gap(7), { exits: EXITS }), "LEFT", "RIGHT")).toEqual(["FAIRY"]);
    });

    test("locked doors can be opened with a key or bypassed by the fairy", () => {
        const doorRoom = doorRoomGrid();
        const analysis = analyzeTraversalGrid(doorRoom, { exits: EXITS });
        expect(analysis.literals).toContain("KEY");
        expect(requirement(analysis, "LEFT", "RIGHT")).toEqual(["FAIRY | KEY"]);
    });

    test("breakable walls need the glove and stop the fairy", () => {
        const blocks = room((col, row) => col === 16 && row <= 10 ? "B" : null);
        expect(requirement(analyzeTraversalGrid(blocks, { exits: EXITS }), "LEFT", "RIGHT")).toEqual(["HANDY_GLOVE"]);
    });

    test("breakable floors need the downstab", () => {
        const fallExits = [{ screen: 1 }];
        const floor = room((col, row) => col >= 20 && col <= 21 && row >= 11 ? (row === 11 ? "B" : ".") : null);
        const analysis = analyzeTraversalGrid(floor, { exits: { leftExit: EXITS.leftExit }, fallExits });
        expect(requirement(analysis, "LEFT", "DOWN")).toEqual(["HANDY_GLOVE & DOWNSTAB"]);
    });

    test("pits fall to the down exit and lava pits kill", () => {
        const fallExits = [{ screen: 0 }];
        const pit = room((col, row) => row >= 11 && col >= 10 && col <= 11 ? "." : null);
        const pitAnalysis = analyzeTraversalGrid(pit, { exits: EXITS, fallExits });
        expect(requirement(pitAnalysis, "LEFT", "DOWN")).toEqual([]);

        const lava = room((col, row) => row === 11 && col >= 10 && col <= 11 ? "L" : row === 12 && col >= 10 && col <= 11 ? "." : null);
        const lavaAnalysis = analyzeTraversalGrid(lava, { exits: EXITS });
        expect(requirement(lavaAnalysis, "LEFT", "RIGHT")).toEqual([]);
        expect(lavaAnalysis.exits).not.toContain("DOWN");
    });

    test("elevators connect the room to its up and down exits", () => {
        const shaft = room((col, row) => {
            if (col === 7 && row === 10) return "E";
            if ((col === 7 || col === 8) && row >= 11) return ".";
            return null;
        });
        const analysis = analyzeTraversalGrid(shaft, { exits: { ...EXITS, downExit: { mapNumber: 3, xCoord: 0 } } });
        expect(analysis.entrances).toContain("DOWN");
        expect(requirement(analysis, "RIGHT", "DOWN")).toEqual([]);
        expect(requirement(analysis, "DOWN", "LEFT")).toEqual([]);
    });

    test("items on high ledges list every way to reach them", () => {
        const ledge = room((col, row) => {
            if (col >= 20 && col <= 23 && row === 7) return "#";
            if (col === 22 && row === 6) return "k";
            return null;
        });
        const analysis = analyzeTraversalGrid(ledge, { exits: EXITS });
        expect(analysis.items).toEqual(["KEY"]);
        expect(requirement(analysis, "LEFT", "KEY")).toEqual(["JUMP | FAIRY"]);
    });

    test("exits marked as missing are not traversal nodes", () => {
        const analysis = analyzeTraversalGrid(room(), { exits: { leftExit: EXITS.leftExit, rightExit: { mapNumber: 0, xCoord: 0 } } });
        expect(analysis.entrances).toEqual(["LEFT"]);
        expect(analysis.connections).toEqual([]);
    });

    test("requirement strings round-trip through the overworld syntax", () => {
        expect(parseRequirements(["JUMP | FAIRY", "KEY"])).toEqual([["JUMP", "KEY"], ["FAIRY", "KEY"]]);
        expect(parseRequirements(["GLOVE", "DOWNSTAB"])).toEqual([["HANDY_GLOVE", "DOWNSTAB"]]);
        expect(parseRequirements([])).toEqual([[]]);
        expect(formatRequirementSets([["JUMP", "KEY"], ["FAIRY"]])).toEqual(["JUMP & KEY | FAIRY"]);
        expect(formatRequirementSets([[]])).toEqual([]);
        expect(formatRequirementSets([])).toBeNull();
    });

    test("meta comparison separates fairy-only differences", () => {
        const doorRoom = doorRoomGrid();
        const analysis = analyzeTraversalGrid(doorRoom, { exits: EXITS });
        const rows = compareWithRoomMeta(analysis, { connections: [{ from: "LEFT", to: "RIGHT", requirements: ["KEY"] }] });
        expect(rows.find(row => row.from === "LEFT" && row.to === "RIGHT").status).toBe("fairy");
        // Hand-entered connections are listed once and cover both directions.
        expect(rows).toHaveLength(1);
    });
});

// Opt-in local validation; no game data is bundled with the test suite.
const testRom = process.env.Z2_TEST_ROM ? test : test.skip;
testRom("analyzes real palace rooms from a user-supplied ROM", () => {
    const rom = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
    const { graphics, sideViewMaps, backMaps } = parse(rom);
    const analyze = (mapSet, mapNumber) => {
        const levels = sideViewMaps[mapSet];
        const buffers = new Map();
        const render = level => {
            if (!buffers.has(level)) buffers.set(level, drawMap(level, backMaps, -1, graphics));
            return buffers.get(level);
        };
        const level = levels[mapNumber];
        const fallArrivals = findSideViewFallArrivals(levels, mapNumber, render);
        return analyzeSideViewRoom(level, render(level), graphics, { fallArrivals });
    };

    // Parapa Palace: the key is on the right, the door blocks the elevator on the left.
    const parapa = analyze(5, 1);
    expect(requirement(parapa, "RIGHT", "KEY")).toEqual([]);
    expect(requirement(parapa, "RIGHT", "DOWN")).toEqual(["FAIRY | KEY"]);

    // Great Palace room 45: breakable blocks over the floor gap lead down to room 48,
    // and the fall from room 48's floor lands in the upper corridor.
    const greatPalace = analyze(7, 45);
    expect(requirement(greatPalace, "RIGHT", "DOWN")).toEqual(["HANDY_GLOVE"]);
    expect(requirement(greatPalace, "UP", "LEFT")).toEqual([]);
    expect(requirement(greatPalace, "LEFT", "RIGHT")).toBeNull();
});
