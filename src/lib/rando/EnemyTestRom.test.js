import { applyTestLoadout, createTestHubs, TEST_REGIONS } from "./EnemyTestRom";
import { connectionEndpoints, TEST_CONNECTIONS } from "../zelda2/Z2ContinentConnections";
import template from "../zelda2/templates/z2-vanilla.template";
import { ROM } from "./ROM";

test("clusters every template entrance uniquely on each region with walkable approaches and unchanged North Castle spawn", () => {
    const {entrances, maps} = createTestHubs();
    expect(entrances).toHaveLength(Object.keys(template).length);
    expect(entrances.find(e => e.locationKey === "NORTH_CASTLE")).toMatchObject({x: 23, y: 52, continent: 0});
    TEST_REGIONS.forEach((_, continent) => {
        const region = entrances.filter(e => e.continent === continent);
        expect(new Set(region.map(({x, y}) => `${x},${y}`)).size).toBe(region.length);
        expect(maps[continent]).toHaveLength(4800);
        expect(maps[continent].filter(tile => tile === 11)).toHaveLength(2);
        region.forEach(({x, y}) => {
            expect(x).toBeGreaterThanOrEqual(20);
            expect(x).toBeLessThanOrEqual(47);
            expect(y).toBeGreaterThanOrEqual(49);
            expect(y).toBeLessThanOrEqual(73);
            const tile = (y - 30) * 64 + x;
            const entry = region.find(e => e.x === x && e.y === y);
            if (entry.connector) {
                expect(maps[continent][tile - 64]).toBe(11);
                expect(maps[continent][tile + 64]).toBe(9);
            } else {
                [-1, 1, -64, 64].forEach(delta => expect(maps[continent][tile + delta]).toBe(9));
            }
        });
        const visited = new Set([0]);
        const queue = [0];
        for (let i = 0; i < queue.length; i++) {
            const cell = queue[i];
            [cell % 64 > 0 ? cell - 1 : -1, cell % 64 < 63 ? cell + 1 : -1, cell - 64, cell + 64]
                .filter(next => next >= 0 && next < 4800 && maps[continent][next] === 9 && !visited.has(next))
                .forEach(next => { visited.add(next); queue.push(next); });
        }
        region.forEach(({x, y}) => expect(visited.has((y - 30) * 64 + x + 64)).toBe(true));
    });
    connectionEndpoints(TEST_CONNECTIONS).forEach(endpoint => {
        const entry = entrances.find(e => e.locationKey === endpoint.key);
        expect(entry).toMatchObject({continent: endpoint.world, destination: endpoint.destination, connector: true});
        expect(entry.x).toBe(endpoint.destination === (endpoint.world + 1) % 4 ? 23 : 24);
        expect(entry.y).toBe(49);
    });
});

test("patches the ASM new-save table, keeps levels in bounds and prevents extra container increments", () => {
    const rom = new Uint8Array(0x20010);
    rom.set([1, 1, 1, 0, ...Array(8).fill(0), 4, 4, ...Array(8).fill(0)], 0x17af3);
    rom.set([0xfe, 0x75, 0x07], 0x1e7dd);
    const writer = {rom,
        writeBytesToROM: (offset, bytes) => rom.set(bytes, offset),
        writeByteToROM: (offset, byte) => {rom[offset] = byte;}
    };
    applyTestLoadout(writer);
    expect([...rom.slice(0x17af3, 0x17af6)]).toEqual([8, 8, 8]);
    expect([...rom.slice(0x17af7, 0x17aff)]).toEqual(Array(8).fill(1));
    expect([...rom.slice(0x17aff, 0x17b01)]).toEqual([8, 8]);
    expect([...rom.slice(0x17b01, 0x17b09)]).toEqual(Array(8).fill(1));
    expect([...rom.slice(0x17b09, 0x17b0f)]).toEqual(Array(6).fill(1));
    expect(rom[0x17b10]).toBe(0);
    expect(rom[0x17b12]).toBe(0x14);
    expect([...rom.slice(0x1e7dd, 0x1e7e0)]).toEqual([0xea, 0xea, 0xea]);
    expect(() => applyTestLoadout(writer)).toThrow(/unmodified US/);
});

test("expanded-map writes reject oversized data before modifying ROM", () => {
    // Exercise the real map writer without requiring copyrighted game data.
    const rom = new Uint8Array(0x40010);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x12, 0]);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        const writer = new ROM(rom);
        const before = rom.slice();
        const maps = Array.from({length: 4}, () => Array.from({length: 4800}, (_, i) => i % 2));
        expect(() => writer.writeMaps(maps)).toThrow(/exceeds/);
        expect(rom).toEqual(before);
    } finally {
        warn.mockRestore();
    }
});
