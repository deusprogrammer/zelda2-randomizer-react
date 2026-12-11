import { encodeTitleText, writeTitleScreenVersion } from "./Z2TitleScreen";

const POINTER = 0x16618;
const FREE = 0x1655f;

const makeRom = () => {
    const rom = new Uint8Array(0x40010);
    rom.fill(0xff, FREE, 0x16610);
    rom.set([0x61, 0xaf], POINTER);
    return rom;
};

test("encodes title text with the title font and replaces unsupported characters with spaces", () => {
    expect(encodeTitleText("3.0.0-rc")).toEqual([0xd3, 0xcf, 0xd0, 0xcf, 0xd0, 0xf6, 0xeb, 0xdc]);
    expect(encodeTitleText("A~Z")).toEqual([0xda, 0xf4, 0xf3]);
});

test("draws the label and version below the logo, then jumps to the original title macro", () => {
    const rom = writeTitleScreenVersion(makeRom(), "3.0.0-rc");
    expect([...rom.subarray(POINTER, POINTER + 2)]).toEqual([0x4f, 0xa5]);
    expect([...rom.subarray(FREE, FREE + 13)]).toEqual([0x23, 0x65, 10, ...encodeTitleText("RANDOMIZER")]);
    expect([...rom.subarray(FREE + 13, FREE + 16)]).toEqual([0x23, 0x72, 8]);
    expect([...rom.subarray(FREE + 24, FREE + 28)]).toEqual([0x4c, 0x61, 0xaf, 0xff]);
});

test("re-patching replaces the text but keeps the original jump target", () => {
    const rom = writeTitleScreenVersion(makeRom(), "3.0.0-rc");
    writeTitleScreenVersion(rom, "4");
    expect([...rom.subarray(FREE + 13, FREE + 20)]).toEqual([0x23, 0x72, 1, 0xd4, 0x4c, 0x61, 0xaf]);
    expect(rom[FREE + 20]).toBe(0xff);
    expect([...rom.subarray(POINTER, POINTER + 2)]).toEqual([0x4f, 0xa5]);
});

test("refuses to overwrite free space that something else is using", () => {
    const rom = makeRom();
    rom[FREE + 40] = 0;
    expect(() => writeTitleScreenVersion(rom, "1")).toThrow("already in use");
});
