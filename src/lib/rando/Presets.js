import { DEFAULT_FLAGS, FLAG_FIELDS, START_ABILITIES, START_ITEMS, START_SPELLS } from "./Flags";

const valuesOf = key => FLAG_FIELDS.find(field => field.key === key).values;
const pick = (values, random) => values[Math.floor(random() * values.length)];
const subset = (values, chance, random) => values.filter(() => random() < chance);

export const PRESET_STYLES = valuesOf("overworldStyle").filter(style => !style.startsWith("LEGACY_"));
export const PRESET_CLIMATES = valuesOf("overworldClimate");

/** Every randomization option at its most random setting, with a random world style and climate. */
export const fullRandomizationFlags = (random = Math.random) => ({
    ...DEFAULT_FLAGS,
    purpose: "ADVENTURE",
    overworld: "RANDOMIZED",
    overworldStyle: pick(PRESET_STYLES, random),
    overworldClimate: pick(PRESET_CLIMATES, random),
    specialAreas: "GENERATED",
    spells: "SHUFFLED",
    monsters: "RANDOMIZED",
    palaceLogic: "DERIVED",
    palaceItems: "SHUFFLED",
    palaceRooms: "SHUFFLED",
    continentConnections: "SHUFFLED",
});

/** Full randomization plus a random starting level, containers, items, spells and techniques. */
export const chaosFlags = (random = Math.random) => ({
    ...fullRandomizationFlags(random),
    startAttack: pick(valuesOf("startAttack"), random),
    startMagic: pick(valuesOf("startMagic"), random),
    startLife: pick(valuesOf("startLife"), random),
    startHeartContainers: pick(valuesOf("startHeartContainers"), random),
    startMagicContainers: pick(valuesOf("startMagicContainers"), random),
    startItems: subset(START_ITEMS, 0.3, random),
    startSpells: subset(START_SPELLS, 0.3, random),
    startAbilities: subset(START_ABILITIES, 0.5, random),
});
