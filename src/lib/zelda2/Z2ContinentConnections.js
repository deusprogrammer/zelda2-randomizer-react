import { LOCATION_MAPPING_FIELDS } from "./Z2MemoryMappings";
import { extractFields } from "../memory/HexTools";

export const CONTINENT_NAMES = ["West Hyrule", "Death Mountain", "East Hyrule", "Maze Island"];
export const LOCATION_TABLES = [0x462f, 0x610c, 0x862f, 0xa10c];
export const CONNECTOR_TYPES = [
    { kind: "BRIDGE", slot: 40, type: "BRIDGE" },
    { kind: "RAFT", slot: 41, type: "DOCK" },
    { kind: "CAVE_1", slot: 42, type: "CAVE" },
    { kind: "CAVE_2", slot: 43, type: "CAVE" },
];
export const CONNECTOR_KEYS = [
    ["WEST_CONNECTOR_BRIDGE", "RAFT_DOCK_W", "DM_ENTRANCE", "DM_EXIT"],
    ["DM_CONNECTOR_BRIDGE", "DM_CONNECTOR_RAFT", "CAVE_A", "CAVE_K"],
    ["MAZE_ISLAND_BRIDGE", "RAFT_DOCK_E", "EAST_CONNECTOR_CAVE_1", "EAST_CONNECTOR_CAVE_2"],
    ["EAST_HYRULE_BRIDGE", "MAZE_CONNECTOR_RAFT", "MAZE_CONNECTOR_CAVE_1", "MAZE_CONNECTOR_CAVE_2"],
];
export const VANILLA_CONNECTOR_KEYS = [
    "RAFT_DOCK_W", "DM_ENTRANCE", "DM_EXIT", "CAVE_A", "CAVE_K",
    "MAZE_ISLAND_BRIDGE", "RAFT_DOCK_E", "EAST_HYRULE_BRIDGE",
];
export const TEST_CONNECTIONS = [
    { kind: "CAVE_1", worlds: [0, 1] },
    { kind: "RAFT", worlds: [1, 2] },
    { kind: "BRIDGE", worlds: [2, 3] },
    { kind: "CAVE_2", worlds: [3, 0] },
];

export const connectorInfo = key => {
    for (let world = 0; world < 4; world++) {
        const index = CONNECTOR_KEYS[world].indexOf(key);
        if (index !== -1) return {
            ...CONNECTOR_TYPES[index], key, world, offset: LOCATION_TABLES[world] + CONNECTOR_TYPES[index].slot,
        };
    }
    return null;
};

export const connectionEndpoints = plan => {
    const kinds = new Set();
    const endpoints = [];
    for (const { kind, worlds } of plan) {
        const index = CONNECTOR_TYPES.findIndex(type => type.kind === kind);
        if (index < 0 || kinds.has(kind) || worlds.length !== 2 ||
            worlds.some(world => !Number.isInteger(world) || world < 0 || world > 3) || worlds[0] === worlds[1]) {
            throw new Error("Invalid continent connection plan.");
        }
        kinds.add(kind);
        worlds.forEach((world, i) => endpoints.push({
            ...connectorInfo(CONNECTOR_KEYS[world][index]),
            destination: worlds[1 - i],
            partner: CONNECTOR_KEYS[worlds[1 - i]][index],
        }));
    }
    if (kinds.size !== 4) throw new Error("A continent connection plan needs all four transport pairs.");
    const reached = new Set([0]);
    for (let i = 0; i < 4; i++) endpoints.forEach(endpoint => {
        if (reached.has(endpoint.world)) reached.add(endpoint.destination);
    });
    if (reached.size !== 4) throw new Error("Continent connections must reach all four continents.");
    return endpoints;
};

export const extractContinentConnectors = (buffer, overworld) => {
    CONNECTOR_KEYS.forEach((keys, world) => keys.forEach(key => {
        const info = connectorInfo(key);
        const record = extractFields(LOCATION_MAPPING_FIELDS, buffer, info.offset);
        if (record.y && record.external && record.mapSet === 0 && record.mapNumber === info.slot) {
            overworld[world].locations[key] = {
                ...record, locationKey: key, connector: true, transport: info.kind,
                destinationName: CONTINENT_NAMES[record.continent],
            };
        }
    }));
};

// Vanilla chooses banks from the previous region and recognizes rafts by fixed coordinates.
// Keep native external-location routing, but select tables from the actual destination region
// and recognize the reserved raft slot on every continent.
const TRANSITION_PATCHES = [
    { offset: 0x1cd58, expected: [0xd0, 0x0f, 0xac, 0x06, 0x07, 0xf0, 0x0a, 0x88, 0xd0, 0x05, 0xac, 0x0a, 0x07, 0xf0, 0x02, 0xa9, 0x02, 0x8d, 0x69, 0x07, 0x20, 0xcc, 0xff],
        bytes: [0xd0, 0x06, 0xac, 0x06, 0x07, 0xb9, 0x59, 0xcd, 0x8d, 0x69, 0x07, 0x20, 0xcc, 0xff, 0x4c, 0x5f, 0xcd, 1, 1, 2, 2, 0xea, 0xea] },
    { offset: 0x1c516, expected: [0xc9, 1, 0xd0, 2, 0xa0, 4], bytes: [0x29, 1, 0x0a, 0x0a, 0xa8, 0xea] },
    { offset: 0x1cd94, expected: [0xc9, 1, 0xd0, 2, 0xa0, 4], bytes: [0x29, 1, 0x0a, 0x0a, 0xa8, 0xea] },
    { offset: 0x5a9, expected: [0xe0, 0x29, 0xd0, 0x0c, 0xad, 0x06, 0x07],
        bytes: [
            0xe0, 0x29, 0xf0, 0x06, 0x8e, 0x48, 0x07, 0x4c, 0xd5, 0x85,
            0xad, 0x87, 0x07, 0xf0, 0x59, 0x8e, 0x48, 0x07,
            0xa5, 0x74, 0xa2, 1, 0xc9, 20, 0xb0, 0x0a, 0xa2, 2, 0x4c, 0xbd, 0x85,
        ] },
    // Only the bridge slot should trigger the bridge music correction.
    { offset: 0x5e5, expected: [0xac, 0x06, 0x07, 0xf0, 0x11],
        bytes: [0xe0, 0x28, 0xd0, 0x12, 0xa9, 1, 0x8d, 0xad, 0x07, 0x4c, 0xeb, 0x85] },
];

export const writeContinentConnections = (rom, plan, entrances) => {
    const endpoints = connectionEndpoints(plan).map(endpoint => {
        const matches = entrances.filter(entry => (entry.mappedLocation || entry.locationKey) === endpoint.key &&
            entry.continent === endpoint.world);
        if (matches.length !== 1) throw new Error(`Missing or duplicate continent connector: ${endpoint.key}`);
        const { x, y } = matches[0];
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 62 || y < 31 || y > 103) {
            throw new Error(`Invalid continent connector position: ${endpoint.key}`);
        }
        return { ...endpoint, x, y };
    });
    TRANSITION_PATCHES.forEach(({ offset, expected }) => {
        if (expected.some((byte, i) => rom[offset + i] !== byte)) {
            throw new Error(`Unrecognized continent transition routine at $${offset.toString(16)}. Reload the original US ROM.`);
        }
    });
    TRANSITION_PATCHES.forEach(({ offset, bytes }) => rom.set(bytes, offset));
    LOCATION_TABLES.forEach(base => {
        for (let slot = 40; slot < 44; slot++) rom[base + slot] = 0;
    });
    endpoints.forEach(({ offset, slot, x, y, destination }) => {
        rom[offset] = y | 0x80;
        rom[offset + 0x3f] = x;
        rom[offset + 0x7e] = slot;
        rom[offset + 0xbd] = destination;
    });
    return endpoints;
};
