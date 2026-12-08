import { decodeTile, getSideViewContext, NES_COLORS, PALACE_APPEARANCES,
    readGraphicsByte as read, readFixedGraphicsByte as fixed } from "./Z2Graphics";
import { ENEMY_MAPPINGS } from "./Z2Data";
import { ENEMY_SPAWN_Y } from "./Z2Enemies";
import { ITEM_MAP } from "./Z2Utils";

// Static poses of the US drawing routines; tile numbers and palettes stay in the ROM.
// $EF11 dispatches through $6E65; $F1F4/$F216 draw pairs of 8x16 OAM sprites.
const BANK_POSES = {
    1: {
        0x9c6f: [0x00, 2], 0x9ca4: [0x24, 2], 0x9c43: [0x38, 1, -8],
        0x9d65: [0x1a, 2], 0x9d69: [0x1a, 2],
        0x9df1: [0x3c, 1], 0x9df6: [0x44, 1], 0x9dfb: [0x40, 1]
    },
    2: {
        0x9dac: [0x00, 2], 0x9dde: [0x0a, 1], 0x9deb: [0x0c, 1],
        0x9e01: [0x10, 1], 0x9ee1: [0x2c, 2], 0x9d32: [0x2c, 1]
    },
    4: {
        0x97cc: [0x7a, 2, 0, 1], 0xb38a: [0xb8, 2, 0, 1],
        0x97e1: [0x22, 2], 0xaf26: [0x22, 2],
        0x98ec: [0x18, 1, 0, 14], 0x9e45: [0x08, 2],
        0xb904: [0x16, 1], 0xbe7b: [0x1e, 2], 0xb42c: [0x1a, 2],
        0xbded: [0x2c, 2], 0xb833: [0x82, 1]
    },
    5: {
        0x9695: [0x4a, 1], 0x96a0: [0x46, 1],
        0x9fd4: [0x08, 2], 0xa05b: [0x20, 2]
    }
};

const part = (tile, x = 0, y = 0, attributes = 0) => ({ tile, x, y, attributes });
const hex = number => `$${number.toString(16).toUpperCase().padStart(2, "0")}`;
const NPC_NAMES = {
    0x00: "Lady", 0x08: "Lady with bowl", 0x10: "Lumberjack", 0x18: "Old woman",
    0x20: "Wise man", 0x2c: "Young lad", 0x34: "Little kid", 0x3c: "Woman",
    0x44: "River guard", 0x48: "Knight"
};

export const getSpriteContext = (graphics, level, palace) => {
    const context = getSideViewContext(graphics, level, palace);
    const paletteIndex = level.header.spritePalette || 0;
    const palette = Array.from({ length: 16 }, (_, i) =>
        read(graphics, context.bank, 0x809e + paletteIndex * 16 + i));
    if ((level.mapSetNumber === 5 || level.mapSetNumber === 6) && (paletteIndex === 1 || paletteIndex === 2)) {
        const appearance = PALACE_APPEARANCES[palace || "P1"];
        for (let i = 0; i < 4; i++) palette[12 + i] =
            read(graphics, 4, 0x84d8 + appearance.paletteIndex * 4 + i);
    }
    return { ...context, palette, table: level.mapSetNumber === 6 ? 0xa900 : 0x9400 };
};

const pair = (graphics, context, index, rows = 1, shared = false, x = 0, y = 0, attributes = 0) =>
    Array.from({ length: rows * 2 }, (_, i) => part(
        shared ? fixed(graphics, 0xee51 + index + i) :
            read(graphics, context.bank, context.table + 0x1d4 + index + i),
        x + (i % 2) * 8, y + Math.floor(i / 2) * 16, attributes));

const itemParts = (graphics, item) => {
    if (!Number.isInteger(item) || item < 0 || item > 21 || item === 9) return null;
    const attributes = item < 16 ? 1 : fixed(graphics, 0xf0fc + item);
    const left = fixed(graphics, 0xee7f + item * 2);
    const right = fixed(graphics, 0xee80 + item * 2);
    return [part(left, 0, 0, attributes), ...(right === 0xf5 ? [] : [part(right, 8, 0, attributes | 0x40)])];
};

const doorParts = () => [part(0x74, 0, 0, 1), part(0x76, 0, 16, 1), part(0x74, 0, 32, 1)];
const elevatorParts = (graphics, context) => {
    const parts = pair(graphics, context, 6, 1, true, 0, 0, 1);
    parts.push(...pair(graphics, context, 6, 1, true, 0, 40, 1));
    parts.push(part(0xac, 16, 0, 1), part(0xac, 16, 40, 1));
    return parts;
};

const enemyParts = (graphics, context, id) => {
    const routine = read(graphics, context.bank, context.table + 0x165 + id * 2) |
        (read(graphics, context.bank, context.table + 0x166 + id * 2) << 8);
    const palette = read(graphics, context.bank, context.table + 0xd5 + id) >> 6;
    let parts;
    switch (routine) {
        case 0xf0dd: return { parts: [part(0x68, 0, 8, 1)] };
        case 0xf112: {
            const init = read(graphics, context.bank, context.table + 0x45 + id * 2) |
                (read(graphics, context.bank, context.table + 0x46 + id * 2) << 8);
            const item = init === 0x9620 ? 17 : 0;
            return { parts: itemParts(graphics, item), name: ITEM_MAP[item] };
        }
        case 0xf13a: return { parts: doorParts(), yOffset: -1 };
        case 0xef47: return { parts: elevatorParts(graphics, context) };
        case 0xef91:
        case 0xefc2:
            parts = pair(graphics, context, routine === 0xef91 ? 0x26 : 0x2a, 1, true);
            parts[1].attributes |= 0x40;
            break;
        case 0xeff2:
            parts = pair(graphics, context, 0x1e, 1, true, 0, 0, 0xc0);
            [parts[0].tile, parts[1].tile] = [parts[1].tile, parts[0].tile];
            parts[1].x = 5;
            break;
        case 0xf17e:
            parts = pair(graphics, context, 0x16, 1, true, 0, 0, 0x80);
            parts[1].attributes |= 0x40;
            break;
        case 0xf027:
            parts = pair(graphics, context, 0x10, 1, true, 0, 0, 0xc0);
            [parts[0].tile, parts[1].tile] = [parts[1].tile, parts[0].tile];
            break;
        case 0xf0b9: parts = pair(graphics, context, 0x0c, 1, true); break;
        case 0xf0a8: parts = pair(graphics, context, 0x12, 1, true); break;
        case 0xefd2: parts = pair(graphics, context, 0x20, 1, true); break;
        default: {
            if ((context.bank === 4 && routine === 0xb7b0) || (context.bank === 5 && routine === 0x962c)) {
                parts = pair(graphics, context, 0x5a, 1, true);
                parts[1].attributes = 0x40;
                return { parts };
            }
            if (context.bank === 1 && routine === 0x9e0c) {
                parts = [0, 13, 26, 39, 51, 63].map((y, index) => part(index ? 0x64 : 0x62, 0, y));
                break;
            }
            if (context.bank === 2 && routine === 0x9e13) {
                parts = [...pair(graphics, context, 0x14, 1, false, 0, 16), part(0xdc, -8, 16)];
                break;
            }
            if (context.bank === 2 && routine === 0x9e84) {
                parts = [...pair(graphics, context, 0x20), ...pair(graphics, context, 0x1c, 1, false, 0, 16),
                    part(0xee, -8, 16)];
                break;
            }
            if (context.bank === 3 && (routine === 0x9ae8 || routine === 0x9ac8)) {
                const index = read(graphics, 3, 0x94d5 + id);
                parts = pair(graphics, context, index, 2);
                const attributes = read(graphics, 3, 0x94f9 + id) & 3;
                return { parts: parts.map(p => ({ ...p, attributes })), name: NPC_NAMES[index] || "Townsperson" };
            }
            if (routine === 0x95ad || routine === 0xaaad || routine === 0 || routine === 0xaca2) {
                return { reason: "Invisible generator, trigger, or hidden object; no standing sprite." };
            }
            const pose = BANK_POSES[context.bank]?.[routine];
            if (!pose) return { reason: `Runtime-dependent or unsupported drawing routine ${hex(routine)}.` };
            const [index, rows, x = 0, y = 0] = pose;
            parts = pair(graphics, context, index, rows, false, x, y);
            if (routine === 0xb833 || routine === 0x9695) {
                [parts[0].tile, parts[1].tile] = [parts[1].tile, parts[0].tile];
                parts.forEach(p => { p.attributes |= 0x40; });
            }
            if (context.bank === 2 && routine === 0x9deb) {
                parts[1].attributes |= 0x40;
            }
        }
    }
    return { parts: parts.map(p => ({ ...p, attributes: p.attributes | palette })) };
};

export const getSideViewEntities = (graphics, level, enemies = [], steps = -1, palace = "P1") => {
    const context = graphics ? getSpriteContext(graphics, level, palace) : null;
    const entities = [];
    const add = entity => entities.push({ ...entity, key: entities.length });
    for (const enemy of enemies) {
        const id = Number(enemy.enemyNumber);
        const name = enemy.name || ENEMY_MAPPINGS[level.mapSetNumber]?.[id]?.name || "Unknown enemy";
        const valid = Number.isInteger(id) && id >= 0 && id < 36;
        const decoded = context && valid ? enemyParts(graphics, context, id) :
            { reason: graphics ? "Enemy ID is outside the game's drawing tables." : "No ROM loaded." };
        add({ ...decoded, name: decoded.name || name, kind: "enemy", id, x: enemy.x * 16,
            y: ENEMY_SPAWN_Y[enemy.y & 7] - 32 + 1 + (decoded.yOffset || 0),
            offset: enemy._metadata?.enemyNumber?.offset, spawnY: enemy.y });
    }
    let x = 0;
    let door;
    let elevator;
    for (const [step, element] of level.levelElements.entries()) {
        x = element.yPosition === 14 ? (element.advanceCursor & 3) * 16 : x + element.advanceCursor;
        if (steps >= 0 && step > steps) break;
        const { objectNumber: object, yPosition: y, collectableObjectNumber: item } = element;
        if (y < 13 && object === 15) {
            const parts = graphics ? itemParts(graphics, item) : null;
            add({ name: ITEM_MAP[item] || `Item ${item}`, kind: "item", id: item,
                x: x * 16 + 3, y: y * 16 + 1, parts,
                reason: parts ? null : graphics ? "Invalid or unsupported item ID." : "No ROM loaded.",
                offset: element._metadata?.collectableObjectNumber?.offset });
        } else if (level.mapSetNumber !== 4 && y < 13 &&
            (object === 5 || (level.mapSetNumber >= 5 && level.mapSetNumber <= 6 && object === 6))) {
            door = { name: "Locked door", kind: "object", x: x * 16, y: 128,
                parts: graphics ? doorParts() : null };
        } else if (level.mapSetNumber !== 4 && y === 15 && (object >> 4) === 5) {
            elevator = { name: "Elevator (initial position)", kind: "object", x: x * 16 + 4, y: 121,
                parts: graphics ? elevatorParts(graphics, context) : null };
        }
    }
    // The engine has one dedicated slot each for object-generated doors/elevators.
    if (door && door.x !== 0) add(door);
    if (elevator && elevator.x !== 4) add(elevator);
    return { context, entities };
};

export const describeEntity = entity => `${entity.name}${Number.isInteger(entity.id) ? ` [${hex(entity.id)}]` : ""}` +
    ` at (${entity.x}, ${entity.y}) px` +
    (entity.kind === "enemy" ? `; spawn Y ${hex(entity.spawnY)}${entity.spawnY & 8 ? " (already spawned)" : ""}` : "") +
    (Number.isInteger(entity.offset) ? `; ROM ${hex(entity.offset)}` : "") +
    (entity.reason ? `; ${entity.reason}` : "");

export const createSideViewSpriteLayer = (graphics, context, entities, width, height = 208) => {
    const pixels = new Uint8ClampedArray(width * height * 4);
    const cache = new Map();
    entities.forEach(entity => entity.parts?.forEach(({ tile, x: dx, y: dy, attributes }) => {
        // NES 8x16 sprites select the pattern-table half with tile bit 0.
        const offset = graphics.chrOffset + context.chrBank * 0x2000 +
            (tile & 1) * 0x1000 + (tile & 0xfe) * 16;
        if (!cache.has(offset)) {
            cache.set(offset, [...decodeTile(graphics.rom, offset), ...decodeTile(graphics.rom, offset + 16)]);
        }
        const source = cache.get(offset);
        for (let y = 0; y < 16; y++) {
            for (let x = 0; x < 8; x++) {
                const sx = attributes & 0x40 ? 7 - x : x;
                const sy = attributes & 0x80 ? 15 - y : y;
                const pixel = source[sy * 8 + sx];
                const tx = entity.x + dx + x;
                const ty = entity.y + dy + y;
                if (!pixel || tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
                const target = (ty * width + tx) * 4;
                if (pixels[target + 3]) continue;
                pixels.set([...NES_COLORS[context.palette[(attributes & 3) * 4 + pixel] & 63], 255], target);
            }
        }
    }));
    return { width, height, pixels };
};
