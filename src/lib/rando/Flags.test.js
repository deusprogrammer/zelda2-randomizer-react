import { DEFAULT_FLAGS, FLAG_FIELDS, decodeFlags, encodeFlags, formatSeedAndFlags, normalizeRandomizerOptions, parseSeedAndFlags, START_ITEMS, START_SPELLS } from "./Flags";
import { randomSeed } from "./util";

describe("Flags", () => {
    test("automatic options override retired flags without changing the legacy codec or unrelated settings", () => {
        const flags = {
            ...DEFAULT_FLAGS, overworld: "RANDOMIZED", specialAreas: "VANILLA", palaceLogic: "META",
            palaceItems: "VANILLA", palaceRooms: "SHUFFLED", startItems: ["HAMMER"],
        };
        expect(decodeFlags(encodeFlags(flags))).toEqual(flags);
        const normalized = normalizeRandomizerOptions(flags);
        expect(normalized).toEqual({...flags, specialAreas: "GENERATED", palaceLogic: "DERIVED", palaceItems: "SHUFFLED"});
        expect(normalizeRandomizerOptions(normalized)).toEqual(normalized);
        expect(flags.specialAreas).toBe("VANILLA");
        expect(normalizeRandomizerOptions({...flags, palaceRooms: "VANILLA"}).palaceItems).toBe("VANILLA");
    });

    test("default flags are just the format version", () => {
        expect(encodeFlags(DEFAULT_FLAGS)).toBe("3");
        expect(decodeFlags("3")).toEqual(DEFAULT_FLAGS);
        expect(decodeFlags("2")).toEqual(DEFAULT_FLAGS);
        expect(formatSeedAndFlags(1234, DEFAULT_FLAGS)).toBe("1234#3");
    });

    test("every combination of values round trips", () => {
        const random = randomSeed(42);
        const pick = (list) => list[Math.floor(random() * list.length)];
        for (let i = 0; i < 500; i++) {
            const flags = Object.fromEntries(FLAG_FIELDS.map((field) => [field.key, field.set
                ? field.set.filter(() => random() < 0.5)
                : pick(field.values)]));
            const encoded = encodeFlags(flags);
            expect(encoded).toMatch(/^3[0-9A-F]*$/);
            expect(decodeFlags(encoded)).toEqual(flags);
            expect(decodeFlags(encoded.toLowerCase())).toEqual(flags);
        }
    });

    test("booleans and sets are bit masks, so the string stays short", () => {
        const everything = { ...DEFAULT_FLAGS, startItems: START_ITEMS, startSpells: START_SPELLS, startAbilities: ["DOWNSTAB", "UPSTAB"] };
        const encoded = encodeFlags(everything);
        expect(encoded.length).toBeLessThanOrEqual(13);
        expect(decodeFlags(encoded).startItems).toEqual(START_ITEMS);
        expect(encodeFlags({ ...DEFAULT_FLAGS, spells: "SHUFFLED" })).not.toBe("3");
    });

    test("parses a seed with and without flags", () => {
        const flags = { ...DEFAULT_FLAGS, overworld: "RANDOMIZED", startHeartContainers: 6, startItems: ["HAMMER"] };
        expect(parseSeedAndFlags(` ${formatSeedAndFlags(987654321, flags)} `)).toEqual({ seed: 987654321, flags });
        expect(parseSeedAndFlags("55")).toEqual({ seed: 55, flags: null });
    });

    test.each([
        ["abc#1", "whole number"],
        ["4294967296#1", "between 0 and"],
        ["1#4", "Unsupported flags version"],
        ["1#1G", "hex"],
        ["1#1#1", "one #"],
        ["1#10000000000001", "too long"],
    ])("rejects %s", (text, message) => {
        expect(() => parseSeedAndFlags(text)).toThrow(message);
    });

    test("version 1 flags keep the original settings and vanilla continent connections", () => {
        expect(decodeFlags("1")).toEqual(DEFAULT_FLAGS);
        expect(parseSeedAndFlags("777#1404000820012")).toMatchObject({
            seed: 777, flags: {
                overworld: "RANDOMIZED", spells: "SHUFFLED", startHeartContainers: 6,
                startItems: ["HAMMER"], startSpells: ["JUMP"], startAbilities: ["DOWNSTAB"],
                continentConnections: "VANILLA",
            },
        });
    });

    test("version 2 flags preserve their settings with smoothing off", () => {
        const flags = { ...DEFAULT_FLAGS, monsters: "RANDOMIZED", continentConnections: "SHUFFLED", startItems: ["HAMMER"] };
        const oldFlags = "2" + encodeFlags(flags).slice(1);
        expect(decodeFlags(oldFlags)).toEqual(flags);
        expect(decodeFlags(encodeFlags({ ...flags, difficultySmoothing: "ON" })).difficultySmoothing).toBe("ON");
    });
});
