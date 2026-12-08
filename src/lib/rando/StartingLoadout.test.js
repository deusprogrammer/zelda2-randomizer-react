import fs from "fs";
import { DEFAULT_FLAGS } from "./Flags";
import { capContainerPickups, startingInventoryFromFlags, writeStartingLoadout } from "./StartingLoadout";
import { applySpellShuffle, shuffleSpells, SPELLS } from "./SpellShuffle";
import { Z2Randomizer } from "./Z2Randomizer";
import meta from "../zelda2/templates/z2-location.meta";
import template from "../zelda2/templates/z2-vanilla.template";

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;

const quietly = (fn) => {
    const { log, warn, error } = console;
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    try {
        return fn();
    } finally {
        Object.assign(console, { log, warn, error });
    }
};

// Just enough of a vanilla ROM for the loadout: the new-save table, the container increment and the free space.
const fakeRom = () => {
    const rom = new Uint8Array(0x20010);
    rom.set([1, 1, 1], 0x17af3);
    rom.set([4, 4], 0x17aff);
    rom[0x17b10] = 6;
    rom.set([0xfe, 0x75, 0x07], 0x1e7dd);
    rom.fill(0xff, 0x1feba, 0x1feba + 38);
    return rom;
};

describe("StartingLoadout", () => {
    test("writes levels, containers, items, spells and techniques into the new-save table", () => {
        const rom = writeStartingLoadout(fakeRom(), {
            ...DEFAULT_FLAGS,
            startAttack: 3, startMagic: 2, startLife: 5, startHeartContainers: 6, startMagicContainers: 7,
            startItems: ["CANDLE", "MAGIC_KEY"], startSpells: ["JUMP", "THUNDER"], startAbilities: ["UPSTAB"],
        });
        expect([...rom.slice(0x17af3, 0x17af6)]).toEqual([3, 2, 5]);
        expect([...rom.slice(0x17af7, 0x17aff)]).toEqual([0, 1, 0, 0, 0, 0, 0, 1]);
        expect([...rom.slice(0x17aff, 0x17b01)]).toEqual([7, 6]);
        expect([...rom.slice(0x17b01, 0x17b09)]).toEqual([1, 0, 0, 0, 0, 0, 0, 1]);
        expect(rom[0x17b10]).toBe(6);
        expect(rom[0x17b12]).toBe(0x04);
        expect(rom[0x17b19]).toBe(0x08);
    });

    test("default flags keep the vanilla loadout", () => {
        const rom = writeStartingLoadout(fakeRom(), DEFAULT_FLAGS);
        const vanilla = fakeRom();
        expect([...rom.slice(0x17af3, 0x17b20)]).toEqual([...vanilla.slice(0x17af3, 0x17b20)]);
    });

    test("a starting spell follows its spell into the shuffled slot", () => {
        const order = shuffleSpells(5);
        const rom = writeStartingLoadout(fakeRom(), { ...DEFAULT_FLAGS, startSpells: ["FIRE"] }, order);
        const slot = order.indexOf(SPELLS.indexOf("FIRE"));
        expect([...rom.slice(0x17af7, 0x17aff)]).toEqual(SPELLS.map((_, i) => i === slot ? 1 : 0));
    });

    test("container pickups call a routine capped at eight", () => {
        const rom = capContainerPickups(fakeRom());
        expect([...rom.slice(0x1e7dd, 0x1e7e0)]).toEqual([0x20, 0xaa, 0xfe]);
        expect([...rom.slice(0x1feba, 0x1fec5)]).toEqual([0xbd, 0x75, 0x07, 0xc9, 0x08, 0xb0, 0x03, 0xfe, 0x75, 0x07, 0x60]);
        expect([...capContainerPickups(Uint8Array.from(rom))]).toEqual([...rom]);
        const changed = fakeRom();
        changed[0x1feba] = 0;
        expect(() => capContainerPickups(changed)).toThrow("container pickup");
    });

    testRom("the real ROM has the expected table and free space", () => {
        const rom = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
        const vanilla = Uint8Array.from(rom);
        writeStartingLoadout(rom, { ...DEFAULT_FLAGS, startItems: ["HAMMER"] });
        const changed = [...rom.keys()].filter((i) => rom[i] !== vanilla[i]);
        expect(changed).toEqual([0x17b07, 0x1e7dd, 0x1e7de, 0x1e7df, ...Array.from({ length: 11 }, (_, i) => 0x1feba + i)]);
    });

    const loadout = startingInventoryFromFlags({
        ...DEFAULT_FLAGS, startHeartContainers: 7, startMagicContainers: 6,
        startItems: ["HAMMER", "RAFT", "CANDLE"], startSpells: ["JUMP", "FAIRY"], startAbilities: ["DOWNSTAB"],
    });

    test.each([1, 2, 3, 4, 5, 6])("seed %d with starting gear is completable and leaves the gear out of the pool", (seed) => {
        const { randomizer, result } = quietly(() => {
            const randomizer = new Z2Randomizer(template, meta, [], seed, { startingInventory: loadout });
            randomizer.randomizeLocationsAndItems();
            return { randomizer, result: randomizer.testRandomizedROM() };
        });
        expect(result.success).toBe(true);
        const placed = Object.values(randomizer.graphData).flatMap((node) => node.mappedItems ?? []);
        ["HAMMER", "RAFT", "CANDLE"].forEach((item) => expect(placed).not.toContain(item));
        expect(placed.filter((item) => item === "HEART_CONTAINER").length).toBeLessThanOrEqual(1);
        expect(placed.filter((item) => item === "MAGIC_CONTAINER").length).toBeLessThanOrEqual(2);
    });

    test("starting spells combine with shuffled spells", () => {
        const start = startingInventoryFromFlags({ ...DEFAULT_FLAGS, startSpells: ["JUMP"] });
        const results = [11, 12, 13].map((seed) => quietly(() => {
            const randomizer = new Z2Randomizer(template, applySpellShuffle(meta, shuffleSpells(seed)), [], seed, { startingInventory: start });
            randomizer.randomizeLocationsAndItems();
            return randomizer.testRandomizedROM().success;
        }));
        expect(results).toEqual([true, true, true]);
    });
});
