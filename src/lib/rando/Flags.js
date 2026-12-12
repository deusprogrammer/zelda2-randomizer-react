// Flag strings pack every option into a bit stream written as hex, after a one-character format version.
// Fields are stored relative to their default, so an all-default flag set is just the version and trailing
// zero digits are dropped. Lists are part of the format: changing or reordering one needs a new FLAGS_VERSION.
export const FLAGS_VERSION = 3;

export const START_ITEMS = ["CANDLE", "HANDY_GLOVE", "RAFT", "BOOTS", "RECORDER", "CROSS", "HAMMER", "MAGIC_KEY"];
export const START_SPELLS = ["SHIELD", "JUMP", "LIFE", "FAIRY", "FIRE", "REFLECT", "SPELL", "THUNDER"];
export const START_ABILITIES = ["DOWNSTAB", "UPSTAB"];

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const FLAG_FIELDS = [
    { key: "purpose", values: ["ADVENTURE", "ENEMY_TEST"] },
    { key: "overworld", values: ["VANILLA", "RANDOMIZED"] },
    { key: "overworldStyle", values: ["CONTINENT", "ISLANDS", "CANYON", "LAKES", "MOUNTAINOUS", "CALDERA", "LEGACY_CELLULAR", "LEGACY_ISLANDS"] },
    { key: "overworldClimate", values: ["CLASSIC", "LUSH", "ARID", "HIGHLANDS", "SWAMPLAND", "CHAOS"] },
    { key: "specialAreas", values: ["GENERATED", "VANILLA"] },
    { key: "spells", values: ["VANILLA", "SHUFFLED"] },
    { key: "monsters", values: ["VANILLA", "RANDOMIZED"] },
    { key: "palaceLogic", values: ["DERIVED", "META"] },
    { key: "palaceItems", values: ["SHUFFLED", "VANILLA"] },
    { key: "palaceRooms", values: ["VANILLA", "SHUFFLED"] },
    { key: "startAttack", values: range(1, 8) },
    { key: "startMagic", values: range(1, 8) },
    { key: "startLife", values: range(1, 8) },
    { key: "startHeartContainers", values: range(1, 8), default: 4 },
    { key: "startMagicContainers", values: range(4, 8) },
    { key: "startItems", set: START_ITEMS },
    { key: "startSpells", set: START_SPELLS },
    { key: "startAbilities", set: START_ABILITIES },
    { key: "continentConnections", values: ["VANILLA", "SHUFFLED"], since: 2 },
    { key: "difficultySmoothing", values: ["OFF", "ON"], since: 3 },
];

const defaultOf = (field) => field.set ? [] : field.default ?? field.values[0];

export const DEFAULT_FLAGS = Object.fromEntries(FLAG_FIELDS.map((field) => [field.key, defaultOf(field)]));

// Keep retired fields in the wire format so existing shared seeds still decode.
export const normalizeRandomizerOptions = flags => ({
    ...flags,
    specialAreas: "GENERATED",
    palaceLogic: "DERIVED",
    palaceItems: flags.palaceRooms === "SHUFFLED" ? "SHUFFLED" : flags.palaceItems,
});

const bitsFor = (count) => Math.max(1, Math.ceil(Math.log2(count)));

/** @returns {string} versioned hex flags; "3" represents all defaults */
export const encodeFlags = (flags) => {
    const bits = [];
    const push = (value, width) => {
        for (let bit = width - 1; bit >= 0; bit--) bits.push((value >> bit) & 1);
    };
    FLAG_FIELDS.forEach((field) => {
        const value = flags[field.key] ?? defaultOf(field);
        if (field.set) {
            push(field.set.reduce((mask, entry, i) => value.includes(entry) ? mask | (1 << i) : mask, 0), field.set.length);
            return;
        }
        const index = field.values.indexOf(value);
        if (index < 0) throw new Error(`Unknown ${field.key} flag value: ${value}`);
        const count = field.values.length;
        push((index - field.values.indexOf(defaultOf(field)) + count) % count, bitsFor(count));
    });
    while (bits.length % 4) bits.push(0);
    let hex = "";
    for (let i = 0; i < bits.length; i += 4) {
        hex += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16).toUpperCase();
    }
    return FLAGS_VERSION.toString(16).toUpperCase() + hex.replace(/0+$/, "");
};

/** @returns {object} full flag set; throws with a readable message when the string is not valid */
export const decodeFlags = (text) => {
    const hex = text.trim().toUpperCase();
    if (!/^[0-9A-F]+$/.test(hex)) throw new Error("Flags must be hex characters (0-9, A-F).");
    const version = parseInt(hex[0], 16);
    if (![1, 2, FLAGS_VERSION].includes(version)) throw new Error(`Unsupported flags version ${hex[0]}.`);
    const bits = [...hex.slice(1)].flatMap((digit) => {
        const value = parseInt(digit, 16);
        return [(value >> 3) & 1, (value >> 2) & 1, (value >> 1) & 1, value & 1];
    });
    let position = 0;
    const read = (width) => {
        let value = 0;
        for (let i = 0; i < width; i++) value = (value << 1) | (bits[position++] ?? 0);
        return value;
    };
    const flags = {};
    FLAG_FIELDS.forEach((field) => {
        if ((field.since || 1) > version) {
            flags[field.key] = defaultOf(field);
            return;
        }
        if (field.set) {
            const mask = read(field.set.length);
            flags[field.key] = field.set.filter((_, i) => mask & (1 << i));
            return;
        }
        const count = field.values.length;
        const offset = read(bitsFor(count));
        if (offset >= count) throw new Error(`Invalid ${field.key} flag value.`);
        flags[field.key] = field.values[(offset + field.values.indexOf(defaultOf(field))) % count];
    });
    if (bits.slice(position).some(Boolean)) throw new Error("Flags string is too long.");
    return flags;
};

/** "SEED#FLAGS" so a seed and its settings can be shared as one value. */
export const formatSeedAndFlags = (seed, flags) => `${seed}#${encodeFlags(flags)}`;

/** @returns {{seed: number, flags: object}} */
export const parseSeedAndFlags = (text) => {
    const [seedText, flagText, ...rest] = text.trim().split("#");
    if (rest.length) throw new Error("Use one # between the seed and the flags.");
    if (!/^\d+$/.test(seedText)) throw new Error("The seed must be a whole number.");
    const seed = Number(seedText);
    if (seed > 0xffffffff) throw new Error("The seed must be between 0 and 4294967295.");
    return { seed, flags: flagText === undefined ? null : decodeFlags(flagText) };
};
