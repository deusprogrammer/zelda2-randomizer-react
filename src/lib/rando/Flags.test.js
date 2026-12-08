import { DEFAULT_FLAGS, FLAG_FIELDS, decodeFlags, encodeFlags, formatSeedAndFlags, parseSeedAndFlags, START_ITEMS, START_SPELLS } from "./Flags";
import { randomSeed } from "./util";

describe("Flags", () => {
    test("default flags are just the format version", () => {
        expect(encodeFlags(DEFAULT_FLAGS)).toBe("1");
        expect(decodeFlags("1")).toEqual(DEFAULT_FLAGS);
        expect(formatSeedAndFlags(1234, DEFAULT_FLAGS)).toBe("1234#1");
    });

    test("every combination of values round trips", () => {
        const random = randomSeed(42);
        const pick = (list) => list[Math.floor(random() * list.length)];
        for (let i = 0; i < 500; i++) {
            const flags = Object.fromEntries(FLAG_FIELDS.map((field) => [field.key, field.set
                ? field.set.filter(() => random() < 0.5)
                : pick(field.values)]));
            const encoded = encodeFlags(flags);
            expect(encoded).toMatch(/^1[0-9A-F]*$/);
            expect(decodeFlags(encoded)).toEqual(flags);
            expect(decodeFlags(encoded.toLowerCase())).toEqual(flags);
        }
    });

    test("booleans and sets are bit masks, so the string stays short", () => {
        const everything = { ...DEFAULT_FLAGS, startItems: START_ITEMS, startSpells: START_SPELLS, startAbilities: ["DOWNSTAB", "UPSTAB"] };
        const encoded = encodeFlags(everything);
        expect(encoded.length).toBeLessThanOrEqual(13);
        expect(decodeFlags(encoded).startItems).toEqual(START_ITEMS);
        expect(encodeFlags({ ...DEFAULT_FLAGS, spells: "SHUFFLED" })).not.toBe("1");
    });

    test("parses a seed with and without flags", () => {
        const flags = { ...DEFAULT_FLAGS, overworld: "RANDOMIZED", startHeartContainers: 6, startItems: ["HAMMER"] };
        expect(parseSeedAndFlags(` ${formatSeedAndFlags(987654321, flags)} `)).toEqual({ seed: 987654321, flags });
        expect(parseSeedAndFlags("55")).toEqual({ seed: 55, flags: null });
    });

    test.each([
        ["abc#1", "whole number"],
        ["4294967296#1", "between 0 and"],
        ["1#2", "Unsupported flags version"],
        ["1#1G", "hex"],
        ["1#1#1", "one #"],
        ["1#10000000000001", "too long"],
    ])("rejects %s", (text, message) => {
        expect(() => parseSeedAndFlags(text)).toThrow(message);
    });
});
