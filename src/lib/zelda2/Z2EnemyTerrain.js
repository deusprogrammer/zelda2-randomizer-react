import { buildTraversalGrid } from "./Z2Traversal";
import { drawMap } from "./Z2Utils";

// Solid-cell lookup per side-view room, built lazily from the ROM's own collision rules.
export const enemyTerrainFromRom = romData => {
    const { sideViewMaps, backMaps, graphics } = romData || {};
    const grids = new Map();
    return (mapSet, mapNumber) => {
        const key = `${mapSet}:${mapNumber}`;
        if (!grids.has(key)) {
            const level = sideViewMaps?.[mapSet]?.[mapNumber];
            let grid = null;
            if (level?.header) {
                try {
                    grid = buildTraversalGrid(level, drawMap(level, backMaps, -1, graphics), graphics);
                } catch (e) {
                    grid = null;
                }
            }
            grids.set(key, grid && {
                width: grid.width,
                height: grid.height,
                solid: (col, row) => !!grid.cells[row * grid.width + col]?.solid
            });
        }
        return grids.get(key);
    };
};
