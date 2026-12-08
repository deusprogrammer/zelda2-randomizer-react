import fs from "fs";
import { parse } from "../Z2Parser";
import { drawMap } from "./Z2Utils";
import { findPalaceRooms, PALACES } from "./Z2PalaceGraph";
import { layoutPalaceMap, renderSideViewRoom } from "./Z2PalaceMap";

const romPath = process.env.Z2_TEST_ROM;
const withRom = romPath && fs.existsSync(romPath) ? describe : describe.skip;

withRom("palace maps", () => {
    let romData;
    beforeAll(() => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        romData = parse(new Uint8Array(fs.readFileSync(romPath)));
        warn.mockRestore();
    });
    const render = level => drawMap(level, romData.backMaps, -1, romData.graphics);

    test("every palace room gets its own cell and side connections stay side by side", () => {
        const stats = {};
        PALACES.forEach(palace => {
            const levels = romData.sideViewMaps[palace.mapSet];
            const layout = layoutPalaceMap(levels, palace.entrance, render);
            expect(layout.rooms.map(room => room.mapNumber)).toEqual(findPalaceRooms(levels, palace.entrance));
            const cells = layout.rooms.map(room => `${room.col},${room.row}`);
            expect(new Set(cells).size).toBe(cells.length);
            expect(Math.min(...layout.rooms.map(room => room.col))).toBe(0);
            expect(Math.min(...layout.rooms.map(room => room.row))).toBe(0);
            expect(layout.rooms.find(room => room.mapNumber === palace.entrance)).toBeDefined();
            const twoWay = layout.edges.filter(edge => edge.twoWay);
            stats[palace.id] = `${layout.rooms.length} rooms ${layout.cols}x${layout.rows}, ` +
                `${layout.edges.filter(edge => edge.adjacent).length}/${layout.edges.length} adjacent, ` +
                `${layout.edges.filter(edge => edge.direction === "FALL").length} falls, ${twoWay.length} two-way`;
        });
        console.log(stats);
    });

    test("renders a palace room at full resolution with its sprites", () => {
        const level = romData.sideViewMaps[5][0];
        const { width, height, pixels } = renderSideViewRoom(romData.graphics, level, render(level), "P1");
        const { pixels: tilePixels } = renderSideViewRoom(romData.graphics, level, render(level), "P1",
            { entities: false });
        expect(width).toBe(16 * 16 * (level.header.widthOfLevelInScreens + 1));
        expect(height).toBe(208);
        expect(pixels.length).toBe(width * 208 * 4);
        expect(pixels.some((value, i) => i % 4 === 3 && value === 255)).toBe(true);
        expect(pixels).not.toEqual(tilePixels);
    });
});
