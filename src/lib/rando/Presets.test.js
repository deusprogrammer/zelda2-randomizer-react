import { DEFAULT_FLAGS, decodeFlags, encodeFlags, FLAG_FIELDS } from "./Flags";
import { chaosFlags, fullRandomizationFlags, PRESET_CLIMATES, PRESET_STYLES } from "./Presets";
import { randomSeed } from "./util";

const fieldValues = key => FLAG_FIELDS.find(field => field.key === key).values;

test("full randomization turns every rando option on and resets the starting inventory", () => {
    const styles = new Set();
    const climates = new Set();
    for (let seed = 1; seed <= 200; seed++) {
        const flags = fullRandomizationFlags(randomSeed(seed));
        expect(flags).toMatchObject({
            purpose: "ADVENTURE", overworld: "RANDOMIZED", specialAreas: "GENERATED", spells: "SHUFFLED",
            monsters: "RANDOMIZED", palaceLogic: "DERIVED", palaceItems: "SHUFFLED", palaceRooms: "SHUFFLED",
            continentConnections: "SHUFFLED",
            startItems: [], startSpells: [], startAbilities: [],
            startHeartContainers: DEFAULT_FLAGS.startHeartContainers,
        });
        expect(PRESET_STYLES).toContain(flags.overworldStyle);
        styles.add(flags.overworldStyle);
        climates.add(flags.overworldClimate);
        expect(decodeFlags(encodeFlags(flags))).toEqual(flags);
    }
    expect([...styles].sort()).toEqual([...PRESET_STYLES].sort());
    expect([...climates].sort()).toEqual([...PRESET_CLIMATES].sort());
});

test("chaos also randomizes the starting levels, containers and gear within the flag ranges", () => {
    const seen = new Set();
    for (let seed = 1; seed <= 200; seed++) {
        const flags = chaosFlags(randomSeed(seed));
        expect(flags.overworld).toBe("RANDOMIZED");
        ["startAttack", "startMagic", "startLife", "startHeartContainers", "startMagicContainers"]
            .forEach(key => expect(fieldValues(key)).toContain(flags[key]));
        expect(decodeFlags(encodeFlags(flags))).toEqual(flags);
        seen.add(`${flags.startAttack}/${flags.startItems.join()}/${flags.startSpells.join()}`);
    }
    expect(seen.size).toBeGreaterThan(150);
});
