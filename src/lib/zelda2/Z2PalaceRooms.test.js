import fs from "fs";
import { parse } from "../Z2Parser";
import { PALACES } from "./Z2PalaceGraph";
import { derivePalaceLogic, getPalaceAnalysis } from "./Z2PalaceAnalysis";
import { writePalaceLayout } from "./Z2PalaceItems";
import { arrivalScreen, describeRoomGroup, roomLayoutProblem, writePalaceRooms } from "./Z2PalaceRooms";
import meta from "./templates/z2-location.meta";

const target = (...guaranteed) => ({ requirements: guaranteed.length ? ["x"] : null, guaranteed });

describe("roomLayoutProblem", () => {
    const vanilla = { completion: target([]), items: [target(["JUMP"])] };
    test("allows other abilities to become required", () => {
        expect(roomLayoutProblem({ completion: target(["HANDY_GLOVE"]), items: [target(["JUMP", "DOWNSTAB"])] }, vanilla))
            .toBeNull();
    });
    test("rejects layouts that newly need MAGIC_KEY or the Fairy, alone or together", () => {
        expect(roomLayoutProblem({ completion: target(["FAIRY"], ["MAGIC_KEY"]), items: [target([])] }, vanilla))
            .toMatch(/completion newly needs/);
        expect(roomLayoutProblem({ completion: target([]), items: [target(["JUMP", "MAGIC_KEY"])] }, vanilla))
            .toMatch(/item newly needs/);
    });
    test("keeps vanilla's MAGIC_KEY or Fairy needs acceptable", () => {
        const p6 = { completion: target(["FAIRY"], ["MAGIC_KEY", "HANDY_GLOVE"]), items: [] };
        expect(roomLayoutProblem({ completion: target(["FAIRY", "HANDY_GLOVE"], ["MAGIC_KEY"]), items: [] }, p6)).toBeNull();
        expect(roomLayoutProblem({ completion: target(), items: [] }, p6)).toBe("completion unreachable");
    });
});

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;
const SLOTS = { L: "leftExit", R: "rightExit", U: "upExit", D: "downExit" };
const MATE = { L: "R", R: "L", U: "D", D: "U" };

describe("palace room shuffle", () => {
    let bytes;
    let rom;
    let results;
    beforeAll(async () => {
        if (!process.env.Z2_TEST_ROM) return;
        bytes = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
        rom = parse(bytes);
        results = await getPalaceAnalysis(rom).promise;
    }, 180000);

    testRom("the vanilla exit table matches the room model", () => {
        [5, 6, 7].forEach(mapSet => {
            const levels = rom.sideViewMaps[mapSet];
            const group = describeRoomGroup(mapSet, results, levels);
            expect(group.problems).toEqual([]);
            group.rooms.forEach(room => room.ports.forEach(port => {
                const exit = levels[room.mapNumber].exits[SLOTS[port.side]];
                expect(arrivalScreen(port.side, group.rooms.get(port.vanilla))).toBe(exit.xCoord);
                expect(bytes[exit._offset]).toBe((exit.mapNumber << 2) | exit.xCoord);
            }));
        });
    });

    testRom("shuffled rooms keep each palace's roles and reciprocal exits", async () => {
        let roomFallbacks = 0;
        const vanilla = results;
        const sideViewMaps = rom.sideViewMaps;
        for (let seed = 1; seed <= 12; seed++) {
            const { palaceItems } = await derivePalaceLogic(bytes, meta, { shuffleItems: true, shuffleRooms: true, seed });
            roomFallbacks += Object.keys(palaceItems.roomFallbacks).length;
            palaceItems.roomsShuffled.forEach(id => {
                const palace = PALACES.find(candidate => candidate.id === id);
                const result = palaceItems.results.get(id);
                const group = describeRoomGroup(palace.mapSet, vanilla, sideViewMaps[palace.mapSet]);
                const rooms = result.rooms.map(mapNumber => group.rooms.get(mapNumber));
                expect(result.rooms.length).toBe(vanilla.get(id).rooms.length);
                expect(result.rooms).toContain(palace.entrance);
                expect(rooms.filter(room => room.boss).map(room => room.home)).toEqual([id]);
                if (id !== "GP") expect(rooms.filter(room => room.itemPalace)).toHaveLength(1);
                expect(result.graph.warnings).toEqual([]);
                expect(result.reduction.completion.requirements).toBeTruthy();
                rooms.forEach(room => room.ports.forEach(port => {
                    const exit = result.levels[room.mapNumber].exits[SLOTS[port.side]];
                    expect(result.rooms).toContain(exit.mapNumber);
                    expect(exit.mapNumber).not.toBe(room.mapNumber);
                    const back = result.levels[exit.mapNumber].exits[SLOTS[MATE[port.side]]];
                    expect([seed, id, back.mapNumber]).toEqual([seed, id, room.mapNumber]);
                }));
            });
        }
        // 12 seeds x 7 palaces; a few groups may keep vanilla rooms, but most must shuffle.
        expect(roomFallbacks).toBeLessThanOrEqual(12);
    }, 300000);

    testRom("a patched ROM re-analyzes to the shuffled layout", async () => {
        const { palaceItems } = await derivePalaceLogic(bytes, meta, { shuffleItems: true, shuffleRooms: true, seed: 3 });
        expect(palaceItems.roomsShuffled.length).toBeGreaterThan(0);
        const patched = new Uint8Array(bytes);
        writePalaceRooms(patched, palaceItems);
        writePalaceLayout(patched, palaceItems);
        const reparsed = await getPalaceAnalysis(parse(patched)).promise;
        palaceItems.roomsShuffled.forEach(id => {
            const expected = palaceItems.results.get(id);
            const actual = reparsed.get(id);
            expect([id, actual.rooms]).toEqual([id, expected.rooms]);
            expect([id, actual.graph.warnings]).toEqual([id, []]);
            expect([id, actual.reduction.completion?.requirements, actual.reduction.items[0]?.requirements])
                .toEqual([id, expected.reduction.completion?.requirements, expected.reduction.items[0]?.requirements]);
        });
    }, 300000);
});
