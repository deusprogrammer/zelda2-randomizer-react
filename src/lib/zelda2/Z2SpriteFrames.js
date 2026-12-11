// Sprite animation frames assembled from 8x16 OAM sprites, so frame pixels can be edited and
// written back to the CHR tiles they come from.
// Address/layout reference: https://github.com/FiendsOfTheElements/z2disassembly
import { getPixel, setPixel, TILE_BYTES, TILES_PER_BANK } from "./Z2Tiles";

export const SPRITE_CELL_WIDTH = 8;
export const SPRITE_CELL_HEIGHT = 16;

// Link's side-view frames come from the tile table at $EB25 (bank 7), indexed through the frame
// offsets at $EB97 by Link's animation frame ($80): two rows of three 8x16 sprites, with $F5
// hiding a sprite. The sword blade is a separate sprite drawn one column ahead of the frame
// (tile $32 on the top row for frame 5, tile $54 on the bottom row for frame 7), so every frame
// gets a leading blade column. Frames are stored facing left; the game mirrors them to face right.
const linkFrame = (id, name, animationFrame, top, bottom) => ({ id, name, animationFrame, cells: [top, bottom] });
const _ = null;

export const SPRITES = [{
    id: "link",
    name: "Link",
    description: "Link's side-view animation frames.",
    // Banks 0-12 each hold an identical copy of Link's tiles in the $0000 pattern table.
    banks: Array.from({ length: 13 }, (__, bank) => bank),
    primaryBank: 1,
    palette: { id: "side-1-sprite-0", subPalette: 0, colors: [0x0f, 0x18, 0x36, 0x2a] },
    frames: [
        linkFrame("walk-1", "Walk 1", 0x00, [_, _, 0x00, 0x02], [_, _, 0x04, 0x06]),
        linkFrame("walk-2", "Walk 2", 0x01, [_, _, 0x08, 0x0a], [_, _, 0x0c, 0x0e]),
        linkFrame("walk-3", "Walk 3", 0x02, [_, _, 0x00, 0x02], [_, _, 0x10, 0x12]),
        linkFrame("stand", "Standing", 0x03, [_, _, 0x00, 0x02], [_, _, 0x26, 0x06]),
        linkFrame("sword-raised", "Sword raised", 0x04, [_, 0x28, 0x2a, 0x30], [_, 0x2c, 0x2e, _]),
        linkFrame("strike", "Sword strike", 0x05, [0x32, 0x34, 0x36, 0x38], [_, _, 0x3a, 0x3c]),
        linkFrame("duck", "Ducking", 0x06, [_, _, 0x46, 0x48], [_, _, 0x4a, 0x4c]),
        linkFrame("duck-strike", "Ducking strike", 0x07, [_, 0x56, 0x58, _], [0x54, 0x5a, 0x5c, 0x5e]),
        linkFrame("up-stab", "Up stab", 0x08, [_, _, 0x1c, 0x1e], [_, _, 0x20, 0x22]),
        linkFrame("down-stab", "Down stab", 0x09, [_, _, 0x3e, 0x40], [_, _, 0x42, 0x44]),
        linkFrame("pose-0a", "Pose $0A", 0x0a, [_, _, 0x14, 0x16], [_, _, 0x18, 0x1a])
    ]
}];

export const findSprite = id => SPRITES.find(sprite => sprite.id === id);

const cellTile = cell => (cell === null || typeof cell === "number" ? cell : cell.tile);

export const frameSize = sprite => ({
    width: sprite.frames[0].cells[0].length * SPRITE_CELL_WIDTH,
    height: sprite.frames[0].cells.length * SPRITE_CELL_HEIGHT
});

export const sheetSize = sprite => {
    const { width, height } = frameSize(sprite);
    return { width: width * sprite.frames.length, height };
};

// Maps a frame pixel to the bank-relative $0000 tile and tile pixel it shows, or null when no
// sprite covers it. Cells may be { tile, flipX, flipY } for mirrored placements.
export const locateFramePixel = (frame, x, y) => {
    const cell = frame.cells[Math.floor(y / SPRITE_CELL_HEIGHT)]?.[Math.floor(x / SPRITE_CELL_WIDTH)];
    const tile = cellTile(cell ?? null);
    if (tile === null) return null;
    let cellX = x % SPRITE_CELL_WIDTH;
    let cellY = y % SPRITE_CELL_HEIGHT;
    if (cell.flipX) cellX = SPRITE_CELL_WIDTH - 1 - cellX;
    if (cell.flipY) cellY = SPRITE_CELL_HEIGHT - 1 - cellY;
    // An 8x16 sprite shows the even tile above the next odd tile.
    return { tile: (tile & 0xfe) + (cellY >> 3), x: cellX, y: cellY & 7 };
};

const globalTile = (bank, tile) => bank * TILES_PER_BANK + tile;

export const spriteTiles = sprite => {
    const tiles = new Set();
    sprite.frames.forEach(frame => frame.cells.flat().map(cellTile).forEach(tile => {
        if (tile !== null) tiles.add(tile & 0xfe).add((tile & 0xfe) + 1);
    }));
    return [...tiles].sort((a, b) => a - b);
};

const sameTile = (chr, a, b) => {
    for (let i = 0; i < TILE_BYTES; i++) if (chr[a * TILE_BYTES + i] !== chr[b * TILE_BYTES + i]) return false;
    return true;
};

// Banks whose copy of a tile currently matches the primary bank's copy.
export const copyBanks = (chr, sprite, tile) => sprite.banks.filter(bank =>
    bank === sprite.primaryBank || sameTile(chr, globalTile(bank, tile), globalTile(sprite.primaryBank, tile)));

// Banks holding a different version of at least one of the sprite's tiles.
export const divergentBanks = (chr, sprite) => {
    const tiles = spriteTiles(sprite);
    return sprite.banks.filter(bank => tiles.some(tile =>
        !sameTile(chr, globalTile(bank, tile), globalTile(sprite.primaryBank, tile))));
};

export const readFrame = (chr, sprite, frame) => {
    const { width, height } = frameSize(sprite);
    const pixels = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const target = locateFramePixel(frame, x, y);
        if (target) pixels[y * width + x] = getPixel(chr, globalTile(sprite.primaryBank, target.tile), target.x, target.y);
    }
    return pixels;
};

export const readSheet = (chr, sprite) => {
    const frame = frameSize(sprite);
    const { width, height } = sheetSize(sprite);
    const pixels = new Uint8Array(width * height);
    sprite.frames.forEach((entry, index) => readFrame(chr, sprite, entry).forEach((pixel, i) => {
        pixels[Math.floor(i / frame.width) * width + index * frame.width + (i % frame.width)] = pixel;
    }));
    return pixels;
};

// An edit records the bytes of every CHR tile it touches so it can be undone. The first time a
// tile is touched, the banks holding an identical copy are captured; they all receive the edit.
export const createEdit = () => ({ banks: new Map(), before: new Map() });

const touchTile = (chr, sprite, edit, tile) => {
    if (!edit.banks.has(tile)) {
        const banks = copyBanks(chr, sprite, tile);
        edit.banks.set(tile, banks);
        banks.forEach(bank => {
            const target = globalTile(bank, tile);
            edit.before.set(target, chr.slice(target * TILE_BYTES, (target + 1) * TILE_BYTES));
        });
    }
    return edit.banks.get(tile);
};

const writeTilePixel = (chr, sprite, edit, { tile, x, y }, value) =>
    touchTile(chr, sprite, edit, tile).forEach(bank => setPixel(chr, globalTile(bank, tile), x, y, value));

export const setFramePixel = (chr, sprite, frame, x, y, value, edit) => {
    const target = locateFramePixel(frame, x, y);
    if (!target) return false;
    writeTilePixel(chr, sprite, edit, target, value & 3);
    return true;
};

export const finishEdit = (chr, edit) => [...edit.before].flatMap(([tile, before]) => {
    const after = chr.slice(tile * TILE_BYTES, (tile + 1) * TILE_BYTES);
    return after.some((byte, i) => byte !== before[i]) ? [{ tile, before, after }] : [];
});

export const editedBankCount = edits => new Set(edits.map(({ tile }) => Math.floor(tile / TILES_PER_BANK))).size;

// Pixels drawn more than once (shared or mirrored tiles) must agree; otherwise nothing is
// written and the conflicts are returned. Pixels outside the frames' sprites are ignored.
export const importSheet = (chr, sprite, width, height, indexes) => {
    const expected = sheetSize(sprite);
    if (width !== expected.width || height !== expected.height) {
        throw new Error(`${sprite.name}'s sprite sheet must be exactly ${expected.width}×${expected.height} pixels; this image is ${width}×${height}.`);
    }
    const frame = frameSize(sprite);
    const claims = new Map();
    const conflicts = [];
    sprite.frames.forEach((entry, index) => {
        for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) {
            const target = locateFramePixel(entry, x, y);
            if (!target) continue;
            const value = indexes[y * width + index * frame.width + x];
            const key = target.tile * 64 + target.y * 8 + target.x;
            const claim = claims.get(key);
            if (!claim) claims.set(key, { value, target, frame: entry, x, y });
            else if (claim.value !== value) conflicts.push({ tile: target.tile, first: claim, second: { value, frame: entry, x, y } });
        }
    });
    if (conflicts.length) return { conflicts, edits: [] };
    const edit = createEdit();
    claims.forEach(({ value, target }) => writeTilePixel(chr, sprite, edit, target, value));
    return { conflicts, edits: finishEdit(chr, edit) };
};

export const describeConflict = ({ tile, first, second }) =>
    `Tile $${tile.toString(16).toUpperCase().padStart(2, "0")}: ${first.frame.name} (${first.x}, ${first.y}) is color ${first.value}, ` +
    `but ${second.frame.name} (${second.x}, ${second.y}) is color ${second.value}.`;
