// Title screen layout reference: https://github.com/FiendsOfTheElements/z2disassembly (prg5.asm, prg7.asm)
// Bank 5 PPU macro #4 ($AF61) draws the title logo. The macro interpreter ($D2EC) reads
// [addrHi, addrLo, length, ...tiles] commands until $FF and treats $4C lo hi as a jump, so
// the version line lives in unused bank 5 space and jumps back to the original macro.
const BANK5_FILE_DELTA = 0x10 + 5 * 0x4000 - 0x8000;
const TITLE_MACRO_POINTER = 0x16618; // $A608: PPU macro table entry #4
const FREE_SPACE_START = 0x1655f; // $A54F-$A5FF: unused (all $FF in the vanilla ROM)
const FREE_SPACE_END = 0x16610;
const JUMP = 0x4c;

// The logo ends on nametable row 25 and the final title scroll is $60, so row 27 sits just
// below "LINK" and above the sprite-0 split. The sword sprite covers column 16, so the label
// is drawn to its left and the version to its right.
const TITLE_ROW = 27;
const LABEL_END_COLUMN = 14;
const VERSION_START_COLUMN = 18;
const VERSION_MAX_LENGTH = 30 - VERSION_START_COLUMN + 1;

const GLYPHS = { " ": 0xf4, ".": 0xcf, "-": 0xf6, "/": 0xce, ",": 0x9c, "!": 0x36, "?": 0x34 };
for (let i = 0; i < 10; i++) GLYPHS[String(i)] = 0xd0 + i;
for (let i = 0; i < 26; i++) GLYPHS[String.fromCharCode(65 + i)] = 0xda + i;

export const encodeTitleText = text => Array.from(String(text).toUpperCase(), character => GLYPHS[character] ?? GLYPHS[" "]);

const command = (row, column, tiles) => {
    const address = 0x2000 + row * 32 + column;
    return [address >> 8, address & 0xff, tiles.length, ...tiles];
};

const cpuAddress = offset => offset - BANK5_FILE_DELTA;

export const buildTitleVersionMacro = (version, returnAddress) => {
    const label = encodeTitleText("RANDOMIZER");
    const versionTiles = encodeTitleText(version).slice(0, VERSION_MAX_LENGTH);
    return [
        ...command(TITLE_ROW, LABEL_END_COLUMN - label.length + 1, label),
        ...(versionTiles.length ? command(TITLE_ROW, VERSION_START_COLUMN, versionTiles) : []),
        JUMP, returnAddress & 0xff, returnAddress >> 8,
    ];
};

/**
 * Adds "RANDOMIZER <version>" under the title logo. Safe to apply more than once.
 */
export const writeTitleScreenVersion = (rom, version) => {
    const ours = cpuAddress(FREE_SPACE_START);
    let target = rom[TITLE_MACRO_POINTER] | (rom[TITLE_MACRO_POINTER + 1] << 8);
    if (target === ours) {
        // Already patched: recover the original macro address from the existing jump.
        let offset = FREE_SPACE_START;
        while (offset < FREE_SPACE_END && rom[offset] !== JUMP) offset += 3 + rom[offset + 2];
        if (offset + 2 >= FREE_SPACE_END) throw new Error("The title screen patch area is corrupted.");
        target = rom[offset + 1] | (rom[offset + 2] << 8);
        rom.fill(0xff, FREE_SPACE_START, FREE_SPACE_END);
    } else if (rom.subarray(FREE_SPACE_START, FREE_SPACE_END).some(byte => byte !== 0xff)) {
        throw new Error("The title screen patch area is already in use.");
    }
    const macro = buildTitleVersionMacro(version, target);
    if (macro.length > FREE_SPACE_END - FREE_SPACE_START) throw new Error("Title screen text is too long.");
    rom.set(macro, FREE_SPACE_START);
    rom[TITLE_MACRO_POINTER] = ours & 0xff;
    rom[TITLE_MACRO_POINTER + 1] = ours >> 8;
    return rom;
};
