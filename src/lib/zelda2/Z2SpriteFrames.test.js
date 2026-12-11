import { CHR_SIZE, getPixel, TILES_PER_BANK } from "./Z2Tiles";
import { copyBanks, createEdit, divergentBanks, finishEdit, findSprite, importSheet, readFrame, readSheet,
    setFramePixel, sheetSize } from "./Z2SpriteFrames";

const sprite = {
    id: "test", name: "Test", banks: [0, 1, 2], primaryBank: 1,
    frames: [
        { id: "a", name: "A", cells: [[0x10, null]] },
        { id: "b", name: "B", cells: [[{ tile: 0x10, flipX: true }, 0x12]] }
    ]
};

const tileIndex = (bank, tile) => bank * TILES_PER_BANK + tile;

const copiedChr = (banks, seed = 1) => {
    const chr = new Uint8Array(CHR_SIZE);
    const bankBytes = Uint8Array.from({ length: TILES_PER_BANK * 16 }, (_, i) => (i * 37 + seed) & 0xff);
    banks.forEach(bank => chr.set(bankBytes, bank * TILES_PER_BANK * 16));
    return chr;
};

test("frame edits follow mirrored placements and reach every identical bank copy", () => {
    const chr = copiedChr([0, 1, 2]);
    chr[tileIndex(2, 0x11) * 16] ^= 0xff;
    const divergentCopy = chr.slice(tileIndex(2, 0x11) * 16, tileIndex(2, 0x12) * 16);
    expect(copyBanks(chr, sprite, 0x11)).toEqual([0, 1]);
    expect(divergentBanks(chr, sprite)).toEqual([2]);

    const edit = createEdit();
    // Frame B mirrors tile $10, so its pixel (0, 9) is pixel (7, 1) of tile $11.
    expect(setFramePixel(chr, sprite, sprite.frames[1], 0, 9, 3, edit)).toBe(true);
    expect(setFramePixel(chr, sprite, sprite.frames[0], 9, 0, 3, edit)).toBe(false);
    [0, 1].forEach(bank => expect(getPixel(chr, tileIndex(bank, 0x11), 7, 1)).toBe(3));
    expect(readFrame(chr, sprite, sprite.frames[0])[9 * 16 + 7]).toBe(3);

    const edits = finishEdit(chr, edit);
    expect(edits.map(({ tile }) => tile).sort((a, b) => a - b)).toEqual([tileIndex(0, 0x11), tileIndex(1, 0x11)]);
    expect(chr.slice(tileIndex(2, 0x11) * 16, tileIndex(2, 0x12) * 16)).toEqual(divergentCopy);
});

test("sprite sheets must match the original dimensions", () => {
    const { width, height } = sheetSize(sprite);
    expect([width, height]).toEqual([32, 16]);
    expect(() => importSheet(new Uint8Array(CHR_SIZE), sprite, width + 1, height, new Uint8Array((width + 1) * height)))
        .toThrow("must be exactly 32×16 pixels; this image is 33×16");
});

test("sheet imports reject conflicting shared pixels without writing anything", () => {
    const chr = copiedChr([0, 1, 2]);
    const before = chr.slice();
    const { width, height } = sheetSize(sprite);
    const sheet = readSheet(chr, sprite);
    // Frame A shows tile $10 unmirrored; frame B shows it mirrored starting at x = 16.
    sheet[0] = (sheet[0] + 1) & 3;
    const result = importSheet(chr, sprite, width, height, sheet);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({ tile: 0x10, first: { x: 0, y: 0 }, second: { x: 7, y: 0 } });
    expect(chr).toEqual(before);
});

test("sheet imports write consistent pixels to every copy and round-trip Link's frames", () => {
    const link = findSprite("link");
    const chr = copiedChr(link.banks);
    const { width, height } = sheetSize(link);
    expect(importSheet(chr, link, width, height, readSheet(chr, link)).edits).toEqual([]);

    const sheet = readSheet(chr, link);
    // Walk 1, Walk 3 and Standing share head tile $00 at the third column of the top row.
    const value = sheet[16] === 1 ? 2 : 1;
    [0, 2].forEach(frame => { sheet[frame * 32 + 16] = value; });
    expect(importSheet(chr, link, width, height, sheet).conflicts).toHaveLength(1);
    sheet[3 * 32 + 16] = value;
    const { conflicts, edits } = importSheet(chr, link, width, height, sheet);
    expect(conflicts).toEqual([]);
    expect(new Set(edits.map(({ tile }) => Math.floor(tile / TILES_PER_BANK)))).toEqual(new Set(link.banks));
    link.banks.forEach(bank => expect(getPixel(chr, tileIndex(bank, 0x00), 0, 0)).toBe(value));
});
