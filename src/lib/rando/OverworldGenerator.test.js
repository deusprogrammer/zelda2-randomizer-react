import {
    countMapRuns,
    decorateLocationTerrain,
    deriveConnectivity,
    generateOverworld,
    generateSpecialAreas,
    MAP_RUN_BUDGET,
    MAP_WIDTH,
    MAP_Y_OFFSET,
    MAX_GROUPS,
    OVERWORLD_CLIMATES,
    OVERWORLD_STYLES,
    TILE,
} from "./OverworldGenerator";
import { Z2Randomizer } from "./Z2Randomizer";
import meta from "../zelda2/templates/z2-location.meta";
import vanillaTemplate from "../zelda2/templates/z2-vanilla.template";
import vanillaMap from "../zelda2/templates/z2-vanilla.map";

const neighbours = (i) => [i - 1, i + 1, i - MAP_WIDTH, i + MAP_WIDTH];

const quietly = fn => {
    const { log, warn } = console;
    console.log = () => {};
    console.warn = () => {};
    try {
        return fn();
    } finally {
        console.log = log;
        console.warn = warn;
    }
};

const cellOf = ({ x, y }) => x + (y - MAP_Y_OFFSET) * MAP_WIDTH;

// Independent tile flood fill used to check the template the generator builds.
const reachableNodes = (tiles, nodes, startName, items) => {
    const nodeCells = new Map(nodes.map(([name, node]) => [cellOf(node), name]));
    const passable = (i) => tiles[i] <= TILE.LAVA || nodeCells.has(i) ||
        (tiles[i] === TILE.SHALLOWS && items.includes("BOOTS")) ||
        (tiles[i] === TILE.ROCK && items.includes("HAMMER"));
    const start = cellOf(Object.fromEntries(nodes)[startName]);
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
        const i = queue.pop();
        const x = i % MAP_WIDTH;
        [x > 0 ? i - 1 : -1, x < MAP_WIDTH - 1 ? i + 1 : -1, i - MAP_WIDTH, i + MAP_WIDTH].forEach((n) => {
            if (n >= 0 && n < tiles.length && !seen.has(n) && passable(n)) {
                seen.add(n);
                queue.push(n);
            }
        });
    }
    return new Set([...seen].filter((i) => nodeCells.has(i)).map((i) => nodeCells.get(i)));
};

const continentNodes = (template, continent) =>
    Object.entries(template).filter(([, node]) => node.continent === continent);

describe("OverworldGenerator", () => {
    const climates = Object.keys(OVERWORLD_CLIMATES);
    const cases = Object.keys(OVERWORLD_STYLES).map((style, n) => [style, climates[n % climates.length], 40 + n]);

    test("is deterministic for a seed", () => {
        const a = generateOverworld(7, { style: "LAKES", climate: "ARID" });
        const b = generateOverworld(7, { style: "LAKES", climate: "ARID" });
        expect(a.maps).toEqual(b.maps);
        expect(a.template).toEqual(b.template);
    });

    test.each(cases)("%s / %s builds maps that match their template", (style, climate, seed) => {
        const { maps, template, continents } = generateOverworld(seed, { style, climate });
        [0, 2].forEach((continent) => {
            const tiles = maps[continent];
            const nodes = continentNodes(template, continent);
            expect(tiles).toHaveLength(64 * 75);

            // Worst case once the ROM paints each location tile.
            const painted = Array.from(tiles);
            nodes.forEach(([, node], n) => { painted[cellOf(node)] = -1 - n; });
            expect(countMapRuns(painted)).toBeLessThanOrEqual(MAP_RUN_BUDGET);
            expect(continents[continent].groupCount).toBeLessThanOrEqual(MAX_GROUPS[continent]);

            nodes.forEach(([name, node]) => {
                const tile = tiles[cellOf(node)];
                const valid = node.isCave ? tile === TILE.MOUNTAIN : tile <= TILE.LAVA;
                expect([name, node.isCave, tile, valid]).toEqual([name, node.isCave, tile, true]);
            });

            // With every overworld item, a node reaches exactly the nodes of its isolation group.
            nodes.forEach(([name, node]) => {
                const expected = nodes.filter(([, other]) => other.isolationGroup === node.isolationGroup).map(([n]) => n).sort();
                expect([name, [...reachableNodes(tiles, nodes, name, ["BOOTS", "HAMMER"])].sort()]).toEqual([name, expected]);
            });

            // Connections without requirements really are open, and gated ones really need their items.
            nodes.forEach(([name, node]) => {
                const open = reachableNodes(tiles, nodes, name, []);
                node.connections.forEach((target) => {
                    const requirement = node.connectionRequirements[target];
                    const satisfiable = requirement
                        ? requirement[0].split("|").some((alternative) =>
                            reachableNodes(tiles, nodes, name, alternative.split("&").map((s) => s.trim())).has(target))
                        : open.has(target);
                    expect([name, target, requirement, satisfiable]).toEqual([name, target, requirement, true]);
                });
            });
        });
    });

    const dockPlacements = [];
    test.each(climates.map((climate, n) => [climate, 70 + n]))("Death Mountain and Maze Island (%s) match their template", (climate, seed) => {
        const { maps, template, continents } = generateOverworld(seed, { climate });
        [1, 3].forEach((continent) => {
            const tiles = maps[continent];
            const nodes = continentNodes(template, continent);
            expect(nodes).toHaveLength(continent === 1 ? 40 : 11);
            expect(tiles).not.toEqual(vanillaMap[continent]);

            const painted = Array.from(tiles);
            nodes.forEach(([, node], n) => { painted[cellOf(node)] = -1 - n; });
            expect(countMapRuns(painted)).toBeLessThanOrEqual(MAP_RUN_BUDGET);

            nodes.forEach(([name, node]) => {
                const tile = tiles[cellOf(node)];
                const valid = continent === 1 ? node.isCave && tile === TILE.MOUNTAIN : !node.isCave && tile <= TILE.LAVA;
                expect([name, tile, valid]).toEqual([name, tile, true]);
                const expected = nodes.filter(([, other]) => other.isolationGroup === node.isolationGroup).map(([n]) => n).sort();
                expect([name, [...reachableNodes(tiles, nodes, name, [])].sort()]).toEqual([name, expected]);
            });
        });
        // Same zone sizes as vanilla Death Mountain, so cave pairs and elevators link up just as reliably.
        const zoneSizes = (t) => Object.values(continentNodes(t, 1).reduce((counts, [, { isolationGroup }]) =>
            ({ ...counts, [isolationGroup]: (counts[isolationGroup] || 0) + 1 }), {})).sort();
        expect(zoneSizes(template)).toEqual(zoneSizes(vanillaTemplate));
        expect(continents[3].groupCount).toBe(1);

        const bridge = Object.values(template).find((node) => node.continent === 3 && node.coast);
        expect(neighbours(cellOf(bridge)).some((i) => maps[3][i] === TILE.BRIDGE)).toBe(true);
    });

    test("special areas can stay vanilla", () => {
        const { maps, template } = generateOverworld(5, { specialAreas: false });
        expect(maps[1]).toBe(vanillaMap[1]);
        expect(maps[3]).toBe(vanillaMap[3]);
        continentNodes(template, 1).forEach(([name, node]) => expect(node).toBe(vanillaTemplate[name]));
        expect(generateOverworld(5).maps[0]).toEqual(maps[0]);
    });

    test("special-area generation preserves an existing main-continent template for legacy styles", () => {
        const sourceTemplate = Object.fromEntries(Object.entries(vanillaTemplate).map(([name, node]) =>
            [name, node.continent % 2 === 0 ? {...node, x: node.x + 1} : node]));
        const { maps, template } = generateSpecialAreas(5, { sourceTemplate });
        const organic = generateOverworld(5);
        [0, 2].forEach(continent => {
            expect(maps[continent]).toBe(vanillaMap[continent]);
            continentNodes(sourceTemplate, continent).forEach(([name, node]) => expect(template[name]).toBe(node));
        });
        [1, 3].forEach(continent => {
            expect(maps[continent]).toEqual(organic.maps[continent]);
            expect(maps[continent]).not.toEqual(vanillaMap[continent]);
            expect(continentNodes(template, continent)).toEqual(continentNodes(organic.template, continent));
        });
    });

    test.each(cases)("%s / %s randomizes into a completable seed", (style, climate, seed) => {
        const { template } = generateOverworld(seed, { style, climate });
        const { result, graphData } = quietly(() => {
            const randomizer = new Z2Randomizer(template, meta, [], seed);
            randomizer.randomizeLocationsAndItems();
            return { result: randomizer.testRandomizedROM(), graphData: randomizer.graphData };
        });
        expect(result.success).toBe(true);
        ["RAFT_DOCK_W", "RAFT_DOCK_E"].forEach((dock) => {
            dockPlacements.push(Object.values(graphData).find(({ mappedLocation }) => mappedLocation === dock).coast);
        });
    });

    // Caves can use up a zone's coast nodes first, so this is a strong preference rather than a guarantee.
    test("raft docks mostly land on the coast", () => {
        expect(dockPlacements.filter(Boolean).length).toBeGreaterThanOrEqual(dockPlacements.length - 2);
    });

    test("decorateLocationTerrain only changes cosmetic tiles", () => {
        const { maps, template } = generateOverworld(3, { style: "CONTINENT", climate: "CLASSIC" });
        const randomizer = quietly(() => {
            const instance = new Z2Randomizer(template, meta, [], 3);
            instance.randomizeLocationsAndItems();
            return instance;
        });
        const decorated = decorateLocationTerrain(maps, randomizer.graphData, meta, 3);
        [0, 2].forEach((continent) => {
            const before = deriveConnectivity(Uint8Array.from(maps[continent]));
            const after = deriveConnectivity(Uint8Array.from(decorated[continent]));
            expect(after.area).toEqual(before.area);
            expect(after.group).toEqual(before.group);
            expect(countMapRuns(decorated[continent])).toBeLessThanOrEqual(MAP_RUN_BUDGET);
        });
        expect(decorated[1]).toBe(maps[1]);
        expect(decorated[3]).toBe(maps[3]);
    });

    test("rejects unknown options", () => {
        expect(() => generateOverworld(1, { style: "NOPE" })).toThrow();
        expect(() => generateOverworld(1, { climate: "NOPE" })).toThrow();
    });
});
