import fs from "fs";
import { applySpellShuffle, describeSpellShuffle, shuffleSpells, SPELLS, SPELL_ORDER_ATTEMPTS, SPELL_TOWNS, writeSpellShuffle } from "./SpellShuffle";
import { Z2Randomizer } from "./Z2Randomizer";
import { z2BytesToString } from "../zelda2/Z2Utils";
import meta from "../zelda2/templates/z2-location.meta";
import template from "../zelda2/templates/z2-vanilla.template";

const testRom = process.env.Z2_TEST_ROM ? test : test.skip;

const quietly = (fn) => {
    const { log, warn } = console;
    console.log = () => {};
    console.warn = () => {};
    try {
        return fn();
    } finally {
        console.log = log;
        console.warn = warn;
    }
};

describe("SpellShuffle", () => {
    test("shuffles deterministically into a permutation", () => {
        const order = shuffleSpells(1234);
        expect(order).toEqual(shuffleSpells(1234));
        expect([...order].sort()).toEqual([...SPELLS.keys()]);
        const orders = new Set([...Array(20).keys()].map((seed) => shuffleSpells(seed).join()));
        expect(orders.size).toBeGreaterThan(15);
    });

    test("moves spells between towns but leaves town requirements alone", () => {
        const order = shuffleSpells(99);
        const shuffled = applySpellShuffle(meta, order);
        SPELL_TOWNS.forEach((town, slot) => {
            expect(shuffled[town].spell).toBe(SPELLS[order[slot]]);
            expect(shuffled[town].spellRequirements).toEqual(meta[town].spellRequirements);
            expect(shuffled[town].abilityRequirements).toEqual(meta[town].abilityRequirements);
        });
        expect(meta.SHIELD_TOWN.spell).toBe("SHIELD");
        expect(describeSpellShuffle(order).THUNDER_TOWN).toBe(SPELLS[order[7]]);
    });

    // A spell can land in a town Link cannot reach in time; the generator retries those with the next order.
    test.each([1, 2, 3, 4, 5, 6, 7, 8, 171, 192])("seed %d with shuffled spells is completable within the retry budget", (seed) => {
        const attempt = (n) => quietly(() => {
            try {
                const randomizer = new Z2Randomizer(template, applySpellShuffle(meta, shuffleSpells(seed, n)), [], seed);
                randomizer.randomizeLocationsAndItems();
                return randomizer.testRandomizedROM().success;
            } catch (error) {
                return false;
            }
        });
        expect([...Array(SPELL_ORDER_ATTEMPTS).keys()].some(attempt)).toBe(true);
        expect(shuffleSpells(seed, 1)).not.toEqual(shuffleSpells(seed, 0));
    });

    testRom("writes each spell's name, effect, cost and text into its new town", () => {
        const vanilla = new Uint8Array(fs.readFileSync(process.env.Z2_TEST_ROM));
        const order = shuffleSpells(7);
        const rom = writeSpellShuffle(Uint8Array.from(vanilla), order);
        const name = (bytes, slot) => z2BytesToString([...bytes.slice(0x1c3a + slot * 0xe, 0x1c3a + slot * 0xe + 7)]);
        const word = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
        const textPointers = [0xefec, 0xeffe, 0xf014, 0xf02a, 0xf05a, 0xf070, 0xf088, 0xf08e];
        order.forEach((source, slot) => {
            expect(name(rom, slot)).toBe(name(vanilla, source));
            expect(name(rom, slot).replace(/\./g, "").trim()).toBe(SPELLS[source]);
            expect(rom[0xdcb + slot]).toBe(vanilla[0xdcb + source]);
            expect(word(rom, 0xe58 + slot * 2)).toBe(word(vanilla, 0xe58 + source * 2));
            expect([...rom.slice(0xd8b + slot * 8, 0xd8b + slot * 8 + 8)]).toEqual([...vanilla.slice(0xd8b + source * 8, 0xd8b + source * 8 + 8)]);
            expect(word(rom, textPointers[slot])).toBe(word(vanilla, textPointers[source]));
        });
        // Nothing outside the spell tables changes.
        const changed = [...rom.keys()].filter((i) => rom[i] !== vanilla[i]);
        const inTables = (i) => (i >= 0x1c3a && i < 0x1c3a + 8 * 0xe) || (i >= 0xdcb && i < 0xdd3) || (i >= 0xe58 && i < 0xe68) ||
            (i >= 0xd8b && i < 0xdcb) || textPointers.some((p) => i === p || i === p + 1);
        expect(changed.every(inTables)).toBe(true);
    });
});
