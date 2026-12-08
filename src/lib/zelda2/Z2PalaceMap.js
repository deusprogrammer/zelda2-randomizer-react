import { createSideViewAtlas, getSideViewTileCode } from "./Z2Graphics";
import { createSideViewSpriteLayer, getSideViewEntities } from "./Z2Sprites";
import { drawMap, getSideViewFallExits, SIDE_VIEW_HEIGHT, SIDE_VIEW_WIDTH } from "./Z2Utils";
import { findPalaceRooms } from "./Z2PalaceGraph";

const SLOT_DIRECTIONS = { leftExit: "L", rightExit: "R", upExit: "U", downExit: "D" };
const STEP = { L: [-1, 0], R: [1, 0], U: [0, -1], D: [0, 1], FALL: [0, 1] };

const realExit = exit => !!exit && exit.mapNumber !== 63 && !(exit.mapNumber === 0 && exit.xCoord === 0);

/**
 * Lay a palace out on a grid by following its exits from the entrance: side exits step left or right, elevators
 * and pits step up or down. When the spot is taken (palaces are not drawn on a real grid), the room takes the
 * nearest free cell and its connection is drawn as a long line instead.
 * @param renderLevel level => drawMap buffer, used to tell pits from elevator exits
 */
export const layoutPalaceMap = (levels, entrance, renderLevel) => {
    const rooms = findPalaceRooms(levels, entrance);
    const inPalace = new Set(rooms);
    const edges = [];
    rooms.forEach(mapNumber => {
        const level = levels[mapNumber];
        const falls = new Set(renderLevel ? getSideViewFallExits(level, renderLevel(level)).map(fall => fall.slot) : []);
        Object.entries(SLOT_DIRECTIONS).forEach(([slot, direction]) => {
            const exit = level.exits?.[slot];
            if (!realExit(exit) || !inPalace.has(exit.mapNumber)) return;
            edges.push({ from: mapNumber, to: exit.mapNumber, slot, direction: falls.has(slot) ? "FALL" : direction });
        });
    });
    edges.forEach(edge => {
        const back = { L: "R", R: "L", U: "D", D: "U" }[edge.direction];
        edge.twoWay = !!back && edges.some(other => other.from === edge.to && other.to === edge.from &&
            other.direction === back);
    });

    const cells = new Map();
    const positions = new Map();
    const place = (mapNumber, col, row) => {
        positions.set(mapNumber, { col, row });
        cells.set(`${col},${row}`, mapNumber);
    };
    const free = (col, row) => !cells.has(`${col},${row}`);
    const nearestFree = (col, row, [dx, dy]) => {
        // Keep going the same way first, then search rings around the wanted cell.
        for (let i = 1; i <= 2; i++) if (free(col + dx * i, row + dy * i)) return [col + dx * i, row + dy * i];
        for (let radius = 1; ; radius++) {
            for (let y = row - radius; y <= row + radius; y++) {
                for (let x = col - radius; x <= col + radius; x++) {
                    if (Math.max(Math.abs(x - col), Math.abs(y - row)) === radius && free(x, y)) return [x, y];
                }
            }
        }
    };
    // Side and elevator connections first, so the main corridors stay straight; pits come last.
    const order = edge => (edge.direction === "FALL" ? 2 : edge.twoWay ? 0 : 1);
    const pending = [...rooms];
    while (pending.some(mapNumber => !positions.has(mapNumber))) {
        const root = positions.size ? pending.find(mapNumber => !positions.has(mapNumber)) : entrance;
        const base = positions.size ? Math.max(...[...positions.values()].map(p => p.row)) + 2 : 0;
        if (!positions.has(root)) place(root, 0, base);
        const queue = [root];
        while (queue.length) {
            const from = queue.shift();
            const { col, row } = positions.get(from);
            edges.filter(edge => edge.from === from && !positions.has(edge.to))
                .sort((a, b) => order(a) - order(b))
                .forEach(edge => {
                    if (positions.has(edge.to)) return;
                    const [dx, dy] = STEP[edge.direction];
                    const target = free(col + dx, row + dy) ? [col + dx, row + dy] :
                        nearestFree(col + dx, row + dy, [dx, dy]);
                    place(edge.to, ...target);
                    queue.push(edge.to);
                });
        }
    }

    const minCol = Math.min(...[...positions.values()].map(p => p.col));
    const minRow = Math.min(...[...positions.values()].map(p => p.row));
    const placed = rooms.map(mapNumber => {
        const { col, row } = positions.get(mapNumber);
        return { mapNumber, col: col - minCol, row: row - minRow };
    });
    const at = Object.fromEntries(placed.map(room => [room.mapNumber, room]));
    edges.forEach(edge => {
        const [dx, dy] = STEP[edge.direction];
        edge.adjacent = at[edge.to].col - at[edge.from].col === dx && at[edge.to].row - at[edge.from].row === dy;
    });
    return {
        rooms: placed,
        edges,
        cols: Math.max(...placed.map(room => room.col)) + 1,
        rows: Math.max(...placed.map(room => room.row)) + 1
    };
};

/** Full-resolution RGBA image of a side-view room: ROM tiles, then enemies, items, doors and elevators on top. */
export const renderSideViewRoom = (graphics, level, mapBuffer, palace, { entities = true } = {}) => {
    const columns = 16 * (level.header.widthOfLevelInScreens + 1);
    const width = columns * 16;
    const height = SIDE_VIEW_HEIGHT * 16;
    const atlas = createSideViewAtlas(graphics, level, palace);
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < SIDE_VIEW_HEIGHT; y++) {
        for (let x = 0; x < columns; x++) {
            let block = mapBuffer[y * SIDE_VIEW_WIDTH + x];
            while (block && "spriteUnderlay" in block) block = block.spriteUnderlay;
            const code = getSideViewTileCode(graphics, level, block, x, y) ?? 0x40;
            const sourceX = (code % 16) * 16;
            const sourceY = Math.floor(code / 16) * 16;
            for (let row = 0; row < 16; row++) {
                const source = ((sourceY + row) * atlas.width + sourceX) * 4;
                pixels.set(atlas.pixels.subarray(source, source + 64), ((y * 16 + row) * width + x * 16) * 4);
            }
        }
    }
    if (entities) {
        const scene = getSideViewEntities(graphics, level, level.enemyData?.enemies || [], -1, palace);
        if (scene.context) {
            const layer = createSideViewSpriteLayer(graphics, scene.context, scene.entities, width, height);
            for (let i = 0; i < layer.pixels.length; i += 4) {
                if (layer.pixels[i + 3]) pixels.set(layer.pixels.subarray(i, i + 4), i);
            }
        }
    }
    return { width, height, pixels };
};

export const renderRoomForPalace = (graphics, backMaps, level, palace, options) =>
    renderSideViewRoom(graphics, level, drawMap(level, backMaps, -1, graphics), palace, options);
