import { randomSeed } from "./util";
import {
    connectionEndpoints, CONNECTOR_TYPES, VANILLA_CONNECTOR_KEYS, CONTINENT_NAMES,
} from "../zelda2/Z2ContinentConnections";
import vanillaTemplate from "../zelda2/templates/z2-vanilla.template";
import { LOCATION_MAPPING_FIELDS } from "../zelda2/Z2MemoryMappings";
import { TILE } from "./OverworldGenerator";

export const shuffleContinentConnections = seed => {
    const random = randomSeed((seed ^ 0x434f4e4e) >>> 0);
    for (let attempt = 0; attempt < 256; attempt++) {
        const plan = CONNECTOR_TYPES.map(({ kind }) => {
            const first = Math.floor(random() * 4);
            const second = (first + 1 + Math.floor(random() * 3)) % 4;
            return { kind, worlds: [first, second] };
        });
        const reached = new Set([0]);
        for (let i = 0; i < 4; i++) plan.forEach(({ worlds: [a, b] }) => {
            if (reached.has(a)) reached.add(b);
            if (reached.has(b)) reached.add(a);
        });
        if (reached.size === 4) return plan;
    }
    throw new Error("Could not generate connected continents.");
};

export const applyContinentConnections = (locationMetadata, plan) => {
    const endpoints = connectionEndpoints(plan);
    const locationMeta = { ...locationMetadata };
    const template = Object.fromEntries(Object.entries(vanillaTemplate)
        .filter(([, node]) => !VANILLA_CONNECTOR_KEYS.includes(node.locationKey))
        .map(([key, node]) => [key, { ...node }]));
    VANILLA_CONNECTOR_KEYS.forEach(key => delete locationMeta[key]);
    let nodeIndex = Math.max(...Object.keys(vanillaTemplate).map(key => Number(key.slice(4)))) + 1;
    endpoints.forEach(({ key, world, destination, partner, slot, offset, kind, type }) => {
        locationMeta[key] = {
            ...locationMetadata.DM_ENTRANCE,
            id: key, type, worldNumber: world, continent: destination, mapSet: 0, mapNumber: slot,
            connector: true, transport: kind, links: [partner],
            linkRequirements: kind === "RAFT" ? { [partner]: ["RAFT"] } : {},
            romMetaData: { offset, fields: LOCATION_MAPPING_FIELDS },
        };
        const base = Object.values(vanillaTemplate).find(node => node.continent === world &&
            VANILLA_CONNECTOR_KEYS.includes(node.locationKey));
        template[`NODE${nodeIndex++}`] = {
            ...base, locationKey: key, type: type === "CAVE" ? "CAVE" : "WATER",
            continent: world, continentName: CONTINENT_NAMES[world], connections: [], connectionRequirements: {},
        };
    });
    const keys = new Set(Object.keys(template));
    Object.values(template).forEach(node => {
        node.connections = (node.connections || []).filter(key => keys.has(key));
        node.connectionRequirements = Object.fromEntries(Object.entries(node.connectionRequirements || [])
            .filter(([key]) => keys.has(key)));
    });
    return { template, locationMeta };
};

export const prepareConnectionSites = (template, maps) => {
    const nodes = Object.values(template);
    const occupied = maps.map((_, world) => new Set(nodes.filter(node => node.continent === world)
        .map(node => (node.y - 30) * 64 + node.x)));
    nodes.forEach(node => {
        const cell = (node.y - 30) * 64 + node.x;
        node.landingWater = [-1, 1].map(delta => cell + delta).find(neighbor =>
            !occupied[node.continent].has(neighbor) &&
            [TILE.MOUNTAIN, TILE.WATER].includes(maps[node.continent][neighbor]));
    });
};

export const decorateConnectionSites = (maps, graph, plan) => {
    connectionEndpoints(plan).filter(endpoint => endpoint.type !== "CAVE").forEach(endpoint => {
        const node = Object.values(graph).find(entry => entry.mappedLocation === endpoint.key);
        if (!node || !Number.isInteger(node.landingWater)) throw new Error(`No water landing for ${endpoint.key}.`);
        // A mountain-wall site becomes a small landing without joining its isolation zone to another.
        maps[endpoint.world][node.landingWater] = TILE.WATER;
    });
};
