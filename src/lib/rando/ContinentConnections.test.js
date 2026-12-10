import { applyContinentConnections, decorateConnectionSites, prepareConnectionSites, shuffleContinentConnections } from "./ContinentConnections";
import { connectionEndpoints, TEST_CONNECTIONS, VANILLA_CONNECTOR_KEYS } from "../zelda2/Z2ContinentConnections";
import { generateOverworld, OVERWORLD_CLIMATES, OVERWORLD_STYLES, TILE } from "./OverworldGenerator";
import meta from "../zelda2/templates/z2-location.meta";
import vanillaTemplate from "../zelda2/templates/z2-vanilla.template";
import { Z2Randomizer } from "./Z2Randomizer";
import { applySpellShuffle, shuffleSpells } from "./SpellShuffle";
import { startingInventoryFromFlags } from "./StartingLoadout";
import { chaosFlags } from "./Presets";
import { randomSeed } from "./util";

test("seeded topology uses all transport pairs, reaches every continent and varies its destinations", () => {
    const seen = new Set();
    for (let seed = 0; seed < 200; seed++) {
        const plan = shuffleContinentConnections(seed);
        expect(shuffleContinentConnections(seed)).toEqual(plan);
        expect(connectionEndpoints(plan)).toHaveLength(8);
        seen.add(JSON.stringify(plan));
    }
    expect(seen.size).toBeGreaterThan(100);
    expect(() => connectionEndpoints(TEST_CONNECTIONS.slice(1))).toThrow(/all four/);
    expect(() => connectionEndpoints(TEST_CONNECTIONS.map(edge => ({ ...edge, worlds: [0, 1] })))).toThrow(/all four continents/);
});

test("connection metadata changes only transport endpoints and carries the raft requirement in both directions", () => {
    const before = JSON.stringify({ meta, vanillaTemplate });
    const { template, locationMeta } = applyContinentConnections(meta, TEST_CONNECTIONS);
    expect(Object.keys(template)).toHaveLength(Object.keys(vanillaTemplate).length);
    Object.entries(meta).filter(([key]) => !VANILLA_CONNECTOR_KEYS.includes(key))
        .forEach(([key, value]) => expect(locationMeta[key]).toEqual(value));
    connectionEndpoints(TEST_CONNECTIONS).forEach(endpoint => {
        expect(locationMeta[endpoint.key]).toMatchObject({
            worldNumber: endpoint.world, continent: endpoint.destination,
            links: [endpoint.partner], mapNumber: endpoint.slot, mapSet: 0,
            linkRequirements: endpoint.kind === "RAFT" ? { [endpoint.partner]: ["RAFT"] } : {},
        });
        expect(Object.values(template).filter(node => node.locationKey === endpoint.key)).toHaveLength(1);
    });
    expect(JSON.stringify({ meta, vanillaTemplate })).toBe(before);
});

test("generated worlds and the item solver use the same shuffled connections", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        for (let seed = 1; seed <= 36; seed++) {
            let result;
            const failures = [];
            for (let attempt = 0; attempt < 10 && !result; attempt++) {
                const terrainSeed = (seed + attempt * 0x9e3779b1) >>> 0;
                try {
                    const plan = shuffleContinentConnections(terrainSeed);
                    const flags = chaosFlags(randomSeed(seed));
                    const spellMeta = seed % 2 ? meta : applySpellShuffle(meta, shuffleSpells(seed, attempt));
                    const { template: sourceTemplate, locationMeta } = applyContinentConnections(spellMeta, plan);
                    const { template, maps } = generateOverworld(terrainSeed, {
                        sourceTemplate,
                        style: Object.keys(OVERWORLD_STYLES)[seed % 6],
                        climate: Object.keys(OVERWORLD_CLIMATES)[Math.floor((seed - 1) / 6)],
                    });
                    prepareConnectionSites(template, maps);
                    const randomizer = new Z2Randomizer(template, locationMeta, [], seed,
                        seed % 3 ? undefined : { startingInventory: startingInventoryFromFlags(flags) });
                    const graph = randomizer.randomizeLocationsAndItems();
                    decorateConnectionSites(maps, graph, plan);
                    const completion = randomizer.testRandomizedROM();
                    if (!completion.success) throw new Error("Shuffled world is not completable.");
                    connectionEndpoints(plan).forEach(endpoint => {
                        const nodes = Object.values(graph).filter(node => node.mappedLocation === endpoint.key);
                        expect(nodes).toHaveLength(1);
                        expect(nodes[0].continent).toBe(endpoint.world);
                        if (endpoint.type !== "CAVE") {
                            const cell = (nodes[0].y - 30) * 64 + nodes[0].x;
                            expect([maps[endpoint.world][cell - 1], maps[endpoint.world][cell + 1]]).toContain(TILE.WATER);
                        }
                    });
                    result = completion;
                } catch (error) {
                    // Retry generation failures, not test assertion failures.
                    if (error.matcherResult) throw error;
                    failures.push(error.message);
                }
            }
            expect({ seed, success: result?.success, failures: result ? [] : failures })
                .toEqual({ seed, success: true, failures: [] });
        }
    } finally {
        log.mockRestore();
        warn.mockRestore();
    }
}, 120000);
