import { Z2Randomizer } from "./Z2Randomizer";
import meta from "../zelda2/templates/z2-location.meta";
import template from "../zelda2/templates/z2-vanilla.template";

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

describe("Z2Randomizer requirement parsing", () => {
    const randomizer = quietly(() => new Z2Randomizer(template, meta, [], 1));

    test("expandRequirements splits both | and & into single remedies", () => {
        expect(randomizer.expandRequirements(["FAIRY & HANDY_GLOVE | HANDY_GLOVE & DOWNSTAB", "REFLECT"]))
            .toEqual(["FAIRY", "HANDY_GLOVE", "HANDY_GLOVE", "DOWNSTAB", "REFLECT"]);
    });

    test("evaluateRequirement gives & precedence over |", () => {
        const requirement = "FAIRY & HANDY_GLOVE | HANDY_GLOVE & DOWNSTAB";
        expect(randomizer.evaluateRequirement(requirement, ["HANDY_GLOVE"], ["FAIRY"], [])).toBe(true);
        expect(randomizer.evaluateRequirement(requirement, ["HANDY_GLOVE"], [], ["DOWNSTAB"])).toBe(true);
        expect(randomizer.evaluateRequirement(requirement, [], ["FAIRY"], ["DOWNSTAB"])).toBe(false);
    });

    test("placeRequirementRemedies places every part of the chosen alternative", () => {
        const placed = [];
        randomizer.placeIndividualRequirement = remedy => placed.push(remedy);
        randomizer.placeRequirementRemedies("FAIRY & HANDY_GLOVE | HANDY_GLOVE & MAGIC_KEY", []);
        expect(placed).toEqual(["FAIRY", "HANDY_GLOVE"]);
    });

    test("getNodeCountForRequirement counts every part of the chosen alternative", () => {
        randomizer.getNodeCountNeededForRemedy = () => [1, 1];
        expect(randomizer.getNodeCountForRequirement("FAIRY & HANDY_GLOVE | MAGIC_KEY", [])).toEqual([2, 2]);
    });
});

describe("Z2Randomizer item placement", () => {
    // Bagu's cabin is a fixed BAGU_SAUCE spot, so it is not a random item slot.
    const itemSlots = Object.entries(meta).filter(([name, location]) =>
        name !== "BAGUS_CABIN" && (location.items || []).length > 0);

    test("records the first reachable stage without changing it on revisits", () => {
        const instance = quietly(() => new Z2Randomizer(template, meta, [], 1, { difficultySmoothing: true }));
        const [a, b, c] = Object.keys(instance.graphData);
        instance.recordDifficultyStage([a, b]);
        instance.recordDifficultyStage([b]);
        instance.recordDifficultyStage([b, c]);
        expect([a, b, c].map(node => instance.graphData[node].difficultyStage)).toEqual([0, 0, 1]);
    });

    test("fills every item slot without dropping items", () => {
        const { error } = console;
        const errors = [];
        console.error = (...args) => errors.push(args.join(" "));
        try {
            [2, 6, 11].forEach(seed => {
                const randomizer = quietly(() => {
                    const instance = new Z2Randomizer(template, meta, [], seed);
                    instance.randomizeLocationsAndItems();
                    return instance;
                });
                const unfilled = itemSlots.filter(([name, location]) => {
                    const node = randomizer.getMappedLocationNodeName(name);
                    return (randomizer.graphData[node]?.mappedItems || []).length < location.items.length;
                }).map(([name]) => name);
                expect([seed, unfilled]).toEqual([seed, []]);
            });
            expect(errors.filter(message => message.startsWith("Can't place"))).toEqual([]);
        } finally {
            console.error = error;
        }
    });
});
