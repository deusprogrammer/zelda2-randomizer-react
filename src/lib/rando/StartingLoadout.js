import { DEFAULT_FLAGS, START_ABILITIES, START_ITEMS } from "./Flags";
import { SPELLS } from "./SpellShuffle";

// Bank 5 $BAE3 is copied into $0777 onwards when a new save is created (file offsets include the iNES header).
const START_LEVELS = 0x17af3; // attack, magic, life
const START_SPELLS = 0x17af7; // one byte per spell slot, in town order
const START_MAGIC_CONTAINERS = 0x17aff;
const START_HEART_CONTAINERS = 0x17b00;
const START_ITEMS_OFFSET = 0x17b01; // candle, glove, raft, boots, flute, cross, hammer, magic key
const START_TECHNIQUES = 0x17b12; // $0796: 0x10 downward thrust, 0x04 upward thrust
const START_MAGIC_FLAGS = 0x17b19; // $079D: the pickup routine sets 0x08 once Link has 7+ magic containers
const TECHNIQUE_BITS = { DOWNSTAB: 0x10, UPSTAB: 0x04 };

// Bank 7 $E7CD increments a container count with no upper limit. Starting with extra containers would let
// pickups go past eight, so the increment becomes a call to a capped version in unused space at $FEAA.
const CONTAINER_INCREMENT = 0x1e7dd;
const VANILLA_INCREMENT = [0xfe, 0x75, 0x07]; // INC $0775,X
const CAPPED_INCREMENT_CALL = [0x20, 0xaa, 0xfe]; // JSR $FEAA
const CAPPED_INCREMENT_ADDRESS = 0x1feba;
const CAPPED_INCREMENT = [
    0xbd, 0x75, 0x07, // LDA $0775,X
    0xc9, 0x08, //       CMP #8
    0xb0, 0x03, //       BCS +3
    0xfe, 0x75, 0x07, // INC $0775,X
    0x60, //             RTS
];

const matches = (rom, offset, bytes) => bytes.every((value, i) => rom[offset + i] === value);

export const capContainerPickups = (rom) => {
    if (matches(rom, CONTAINER_INCREMENT, CAPPED_INCREMENT_CALL)) return rom;
    if (!matches(rom, CONTAINER_INCREMENT, VANILLA_INCREMENT) ||
        rom.subarray(CAPPED_INCREMENT_ADDRESS, CAPPED_INCREMENT_ADDRESS + CAPPED_INCREMENT.length).some((value) => value !== 0xff)) {
        throw new Error("Unrecognized container pickup routine; cannot apply the starting loadout.");
    }
    rom.set(CAPPED_INCREMENT, CAPPED_INCREMENT_ADDRESS);
    rom.set(CAPPED_INCREMENT_CALL, CONTAINER_INCREMENT);
    return rom;
};

/** What the logic should treat Link as owning when the game starts. */
export const startingInventoryFromFlags = (flags) => ({
    items: [...(flags.startItems ?? [])],
    spells: [...(flags.startSpells ?? [])],
    abilities: [...(flags.startAbilities ?? [])],
    magicContainers: flags.startMagicContainers ?? DEFAULT_FLAGS.startMagicContainers,
    heartContainers: flags.startHeartContainers ?? DEFAULT_FLAGS.startHeartContainers,
});

/**
 * Write the starting levels, containers, items, spells and techniques into the new-save table.
 * @param {Uint8Array} rom
 * @param {object} flags
 * @param {number[]|null} spellOrder shuffled spell order, so a starting spell is set in the slot that now holds it
 */
export const writeStartingLoadout = (rom, flags, spellOrder = null) => {
    const start = { ...DEFAULT_FLAGS, ...flags };
    rom.set([start.startAttack, start.startMagic, start.startLife], START_LEVELS);
    start.startSpells.forEach((spell) => {
        const vanillaSlot = SPELLS.indexOf(spell);
        rom[START_SPELLS + (spellOrder ? spellOrder.indexOf(vanillaSlot) : vanillaSlot)] = 1;
    });
    rom[START_MAGIC_CONTAINERS] = start.startMagicContainers;
    rom[START_HEART_CONTAINERS] = start.startHeartContainers;
    start.startItems.forEach((item) => {
        rom[START_ITEMS_OFFSET + START_ITEMS.indexOf(item)] = 1;
    });
    start.startAbilities.forEach((ability) => {
        if (!START_ABILITIES.includes(ability)) throw new Error(`Unknown starting ability: ${ability}`);
        rom[START_TECHNIQUES] |= TECHNIQUE_BITS[ability];
    });
    if (start.startMagicContainers >= 7) rom[START_MAGIC_FLAGS] |= 0x08;
    return capContainerPickups(rom);
};
