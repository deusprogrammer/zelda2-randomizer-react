import { randomSeed } from "./util";

// The game indexes spells by the town that teaches them, so slot i is both a town and that town's vanilla spell.
export const SPELL_TOWNS = [
    "SHIELD_TOWN", "JUMP_TOWN", "LIFE_TOWN_N", "FAIRY_TOWN", "FIRE_TOWN", "REFLECT_TOWN", "SPELL_TOWN", "THUNDER_TOWN",
];
export const SPELLS = ["SHIELD", "JUMP", "LIFE", "FAIRY", "FIRE", "REFLECT", "SPELL", "THUNDER"];

// A spell the early game needs (e.g. JUMP) can land in a town on the other continent; those seeds retry with the next order.
export const SPELL_ORDER_ATTEMPTS = 10;

// File offsets (including the 16 byte iNES header).
const NAMES = { offset: 0x1c3a, stride: 0xe, size: 7 };
const FUNCTION_BITS = { offset: 0xdcb, stride: 1, size: 1 };
const EFFECTS = { offset: 0xe58, stride: 2, size: 2 };
const COSTS = { offset: 0xd8b, stride: 8, size: 8 };
// Pointers to each town wise man's text, which names the spell he teaches.
const TEXT_POINTERS = [0xefec, 0xeffe, 0xf014, 0xf02a, 0xf05a, 0xf070, 0xf088, 0xf08e];

/**
 * @param {number} seed
 * @param {number} attempt retries of the same seed get a different, still deterministic, order
 * @returns {number[]} order where order[slot] is the vanilla slot of the spell that town now teaches.
 */
export const shuffleSpells = (seed, attempt = 0) => {
    const random = randomSeed((seed ^ 0x5be11 ^ Math.imul(attempt, 0x9e3779b1)) >>> 0);
    const order = [...SPELLS.keys()];
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
};

/** Copy of the location metadata with each spell town teaching its shuffled spell. Town requirements stay put. */
export const applySpellShuffle = (locationMeta, order) => {
    const copy = { ...locationMeta };
    SPELL_TOWNS.forEach((town, slot) => {
        copy[town] = { ...locationMeta[town], spell: SPELLS[order[slot]] };
    });
    return copy;
};

/** Write the shuffled spells into a ROM: names, effects, magic costs and the wise men's text all follow the spell. */
export const writeSpellShuffle = (romBytes, order) => {
    const original = Uint8Array.from(romBytes);
    [NAMES, FUNCTION_BITS, EFFECTS, COSTS].forEach(({ offset, stride, size }) => {
        order.forEach((source, slot) => {
            romBytes.set(original.subarray(offset + source * stride, offset + source * stride + size), offset + slot * stride);
        });
    });
    order.forEach((source, slot) => {
        romBytes[TEXT_POINTERS[slot]] = original[TEXT_POINTERS[source]];
        romBytes[TEXT_POINTERS[slot] + 1] = original[TEXT_POINTERS[source] + 1];
    });
    return romBytes;
};

export const describeSpellShuffle = (order) =>
    Object.fromEntries(SPELL_TOWNS.map((town, slot) => [town, SPELLS[order[slot]]]));
