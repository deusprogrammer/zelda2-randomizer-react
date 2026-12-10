import itemMetaData from "./templates/z2-vanilla.items";
import { ITEM_MAP } from "./Z2Utils";
import { itemNode } from "./Z2Traversal";
import { itemKind, PALACES, PRESENCE_OFFSETS, readScreenPresence, reducePalace } from "./Z2PalaceGraph";

// Palace item slots. A slot is one collectable level object (object 15) in one palace room. Its item
// ID is a single byte in the room's level data, and that data is often shared by several rooms, even
// rooms in different palaces of the same map set, so contents are chosen per byte (offset). Whether
// the item is there at the start is a presence bit per room screen, so presence is chosen per room.

// Big-item slots are filled by the overworld randomizer and never shuffled here.
const RANDOMIZER_OFFSETS = new Set(Object.values(itemMetaData).flat().map(offset => parseInt(offset, 16)));
export const KEY_ID = 8;
export const slotLabel = offset => `SLOT_${offset.toString(16)}`;
export const itemNameForId = id => itemNode(ITEM_MAP[id] || `ITEM_${id}`);
const unitKey = (mapNumber, screen) => `${mapNumber}:${screen}`;

const isDoorObject = (level, element) => element.yPosition < 13 && (element.objectNumber === 5 ||
    (level.mapSetNumber >= 5 && level.mapSetNumber <= 6 && element.objectNumber === 6));

// Walks the room's level objects the way the engine does (and drawMap/Z2Sprites do).
export const findRoomItemSlots = (levels, mapNumber) => {
    const level = levels[mapNumber];
    const slots = [];
    const doorScreens = new Set();
    let x = 0;
    (level?.levelElements || []).forEach(element => {
        x = element.yPosition === 14 ? (element.advanceCursor & 3) * 16 : x + element.advanceCursor;
        if (isDoorObject(level, element)) doorScreens.add(x >> 4);
        const offset = element._metadata?.collectableObjectNumber?.offset;
        if (element.yPosition < 13 && element.objectNumber === 15 && Number.isInteger(offset)) {
            slots.push({ mapNumber, offset, col: x, row: element.yPosition, screen: x >> 4, label: slotLabel(offset),
                item: element.collectableObjectNumber });
        }
    });
    return { slots, doorScreens };
};

/**
 * Describes a palace's item slots, grouped into units (room screens) whose presence bit can change.
 * A unit is locked when it holds a big-item slot, shares its screen with a door (the bit is shared), or
 * belongs to the Great Palace.
 */
export const buildPalaceItemModel = (palace, levels, rooms, baseGraph) => {
    const slots = [];
    const units = new Map();
    rooms.forEach(mapNumber => {
        const { slots: roomSlots, doorScreens } = findRoomItemSlots(levels, mapNumber);
        roomSlots.forEach(slot => {
            const key = unitKey(mapNumber, slot.screen);
            const fixed = RANDOMIZER_OFFSETS.has(slot.offset);
            if (!units.has(key)) units.set(key, { key, mapNumber, screen: slot.screen, slots: [],
                locked: palace.mapSet === 7 || doorScreens.has(slot.screen) });
            const unit = units.get(key);
            unit.slots.push(slot);
            unit.locked = unit.locked || fixed;
            slots.push({ ...slot, fixed, unit: key });
        });
    });
    const slotNodes = new Set(slots.map(slot => `${slot.mapNumber}:${slot.label}`));
    const markers = new Set(["CRYSTAL", "BOSS", "BOSS_KEY"]);
    const warnings = (baseGraph?.items || []).filter(item => !slotNodes.has(item.node) && !markers.has(item.name))
        .map(item => `Item ${item.node} does not match a level object, so its layout cannot be controlled.`);
    return { palace, slots, units: [...units.values()], warnings };
};

/** The ROM's layout: item IDs by offset and presence by unit key. */
export const readPalaceLayout = (rawBytes, models) => {
    const contents = new Map();
    const presence = new Map();
    models.forEach(model => {
        model.slots.forEach(slot => contents.set(slot.offset, rawBytes[slot.offset]));
        model.units.forEach(unit => presence.set(unit.key + `@${model.palace.mapSet}`,
            !!readScreenPresence(rawBytes, model.palace.mapSet, unit.mapNumber)?.[unit.screen]));
    });
    return { contents, presence };
};

const isPresent = (layout, model, slot) => layout.presence.get(`${slot.unit}@${model.palace.mapSet}`);

/** Returns the palace graph with the layout's items: absent slots removed, others renamed to their item. */
export const applyPalaceLayout = (baseGraph, model, layout) => {
    const bySlotNode = new Map(model.slots.map(slot => [`${slot.mapNumber}:${slot.label}`, slot]));
    const items = baseGraph.items.flatMap(item => {
        const slot = bySlotNode.get(item.node);
        if (!slot) return [item];
        if (!isPresent(layout, model, slot)) return [];
        const id = layout.contents.get(slot.offset);
        const name = itemNameForId(id);
        return [{ ...item, name, kind: itemKind(name), offset: slot.offset, itemId: id }];
    });
    return { ...baseGraph, items, warnings: [...baseGraph.warnings, ...model.warnings] };
};

// Every ability set that guarantees the target in vanilla must still guarantee it (possibly with less).
const covers = (sets, baseline) => baseline.every(base => sets.some(set => set.every(literal => base.includes(literal))));

/** Why a layout's reduction is rejected, or null. With a vanilla reduction, the layout must not be harder. */
export const layoutProblem = (reduction, vanilla = null) => {
    if (!reduction.completion?.requirements) return "completion unreachable";
    if (reduction.items.length > 0 && !reduction.items[0].requirements) return "item unreachable";
    if (vanilla?.completion && !covers(reduction.completion.guaranteed, vanilla.completion.guaranteed)) {
        return "completion harder than vanilla";
    }
    if (vanilla?.items[0] && reduction.items[0] && !covers(reduction.items[0].guaranteed, vanilla.items[0].guaranteed)) {
        return "item harder than vanilla";
    }
    return null;
};

export const shuffleList = (list, random) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.trunc(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

// Seeded generator (mulberry32), independent of the overworld randomizer's stream.
export const seededRandom = seed => {
    let state = (seed ^ 0x5a17ace) >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

const presenceKey = (model, unit) => `${unit.key}@${model.palace.mapSet}`;
const isKeyUnit = (unit, layout) => unit.slots.some(slot => layout.contents.get(slot.offset) === KEY_ID);
const PLACEHOLDER_MINOR = 0x0a;

// Vanilla counts of item screens per palace: screens holding keys (and their key total) and other item screens.
export const palaceTargets = (model, layout) => {
    const present = model.units.filter(unit => !unit.locked && layout.presence.get(presenceKey(model, unit)));
    const keyUnits = present.filter(unit => isKeyUnit(unit, layout));
    return { keys: keyUnits.reduce((sum, unit) => sum + unit.slots.length, 0), fillers: present.length - keyUnits.length };
};

// Picks key and filler screens for one palace. `fixed` maps offsets already decided (by other palaces
// sharing the byte) to whether they hold a key. Returns null if the key count cannot be met.
const pickUnits = (model, { keys, fillers }, fixed, random) => {
    const decided = new Map(fixed);
    const free = shuffleList(model.units.filter(unit => !unit.locked), random);
    const keyUnits = [];
    const fillerUnits = [];
    let keyTotal = 0;
    free.forEach(unit => {
        if (keyTotal + unit.slots.length > keys || unit.slots.some(slot => decided.get(slot.offset) === false)) return;
        unit.slots.forEach(slot => decided.set(slot.offset, true));
        keyUnits.push(unit);
        keyTotal += unit.slots.length;
    });
    if (keyTotal !== keys) return null;
    free.forEach(unit => {
        if (fillerUnits.length >= fillers || keyUnits.includes(unit) ||
            unit.slots.some(slot => decided.get(slot.offset) === true)) return;
        unit.slots.forEach(slot => decided.set(slot.offset, false));
        fillerUnits.push(unit);
    });
    return { keyUnits, fillerUnits, decided };
};

/**
 * Searches one map set's key and minor item layout. Each entry is a palace with its unshuffled-item graph
 * (`baseGraph`), item `model`, `targets` ({keys, fillers}) and `baseline` reduction the result must be no
 * harder than (by `problem`, layoutProblem by default). Palaces of a map set share level data, so a byte
 * that holds a key in one palace's present screen holds it in every room using that byte.
 * @param {{contents: Map, presence: Map}} vanilla the ROM's layout for these models
 * @returns {{contents: Map, presence: Map, graphs: Map}|null} contents and presence for this map set's
 *   slots and units, and each palace's graph with the layout applied
 */
export const searchGroupLayout = (entries, vanilla, random,
    { groupAttempts = 30, palaceAttempts = 60, problem = layoutProblem } = {}) => {
    // Bytes seen by screens that cannot change keep their vanilla item.
    const kept = new Map();
    entries.forEach(({ model }) => model.units.filter(unit => unit.locked &&
        vanilla.presence.get(presenceKey(model, unit))).forEach(unit => unit.slots.filter(slot => !slot.fixed)
        .forEach(slot => kept.set(slot.offset, vanilla.contents.get(slot.offset)))));
    const offsets = [...new Set(entries.flatMap(({ model }) => model.slots.filter(slot => !slot.fixed)
        .map(slot => slot.offset)))].filter(offset => !kept.has(offset)).sort((a, b) => a - b);
    const minorPool = offsets.map(offset => vanilla.contents.get(offset)).filter(id => id !== KEY_ID);
    for (let attempt = 0; attempt < groupAttempts; attempt++) {
        let decided = new Map([...kept].map(([offset, id]) => [offset, id === KEY_ID]));
        const presence = new Map(vanilla.presence);
        let solved = 0;
        for (const { baseGraph, model, targets, baseline } of shuffleList(entries, random)) {
            let found = null;
            for (let tries = 0; tries < palaceAttempts && !found; tries++) {
                const pick = pickUnits(model, targets, decided, random);
                if (!pick) continue;
                const trial = { contents: new Map(vanilla.contents), presence: new Map(presence) };
                pick.decided.forEach((isKey, offset) => {
                    if (!kept.has(offset)) trial.contents.set(offset, isKey ? KEY_ID : PLACEHOLDER_MINOR);
                });
                const chosen = new Set([...pick.keyUnits, ...pick.fillerUnits]);
                model.units.filter(unit => !unit.locked).forEach(unit =>
                    trial.presence.set(presenceKey(model, unit), chosen.has(unit)));
                if (!problem(reducePalace(applyPalaceLayout(baseGraph, model, trial)), baseline)) found = { pick, trial };
            }
            if (!found) break;
            decided = found.pick.decided;
            found.trial.presence.forEach((value, key) => presence.set(key, value));
            solved++;
        }
        if (solved < entries.length) continue;
        const minors = shuffleList(minorPool, random);
        const contents = new Map(vanilla.contents);
        offsets.forEach((offset, index) => contents.set(offset,
            decided.get(offset) === true ? KEY_ID : minors.length ? minors[index % minors.length] : PLACEHOLDER_MINOR));
        const layout = { contents, presence };
        return { ...layout, graphs: new Map(entries.map(({ palace, baseGraph, model }) =>
            [palace.id, applyPalaceLayout(baseGraph, model, layout)])) };
    }
    return null;
};

/** Copies a group search's contents and presence for one map set into a full layout. */
export const mergeGroupLayout = (layout, found, mapSet, models) => {
    models.filter(model => model.palace.mapSet === mapSet).forEach(model =>
        model.slots.forEach(slot => layout.contents.set(slot.offset, found.contents.get(slot.offset))));
    found.presence.forEach((value, key) => {
        if (key.endsWith(`@${mapSet}`)) layout.presence.set(key, value);
    });
};

/**
 * Shuffles keys and minor items between the palaces' item screens. Each palace keeps its vanilla number of
 * keys (P6 has none) and of other item screens; a layout is kept only if its guaranteed requirements are no
 * stricter than vanilla's (the vanilla reductions are in `results`). A map set falls back to the vanilla
 * layout when no layout is found.
 * @param {Map} results palace analysis results (with baseGraph and itemModel), by palace ID
 * @param {Uint8Array} rawBytes the clean ROM
 * @returns {{layout, models, results: Map, shuffled: string[], fallbacks: Object}}
 */
export const shufflePalaceItems = (results, rawBytes, seed, options = {}) => {
    const random = seededRandom(seed);
    const usable = PALACES.filter(palace => {
        const result = results.get(palace.id);
        return palace.mapSet !== 7 && result?.itemModel && !result.error && !result.graph.warnings.length;
    });
    const models = usable.map(palace => results.get(palace.id).itemModel);
    const vanilla = readPalaceLayout(rawBytes, models);
    const layout = { contents: new Map(vanilla.contents), presence: new Map(vanilla.presence) };
    const updated = new Map(results);
    const shuffled = [];
    const fallbacks = {};
    [5, 6].forEach(mapSet => {
        const group = usable.filter(palace => palace.mapSet === mapSet).map(palace => {
            const result = results.get(palace.id);
            return { palace, baseGraph: result.baseGraph, model: result.itemModel, baseline: result.reduction,
                targets: palaceTargets(result.itemModel, vanilla) };
        });
        if (!group.length) return;
        const found = searchGroupLayout(group, vanilla, random, options);
        if (!found) {
            group.forEach(({ palace }) => { fallbacks[palace.id] = "no item layout as easy as vanilla was found; kept vanilla"; });
            return;
        }
        mergeGroupLayout(layout, found, mapSet, models);
        group.forEach(({ palace }) => {
            const graph = found.graphs.get(palace.id);
            updated.set(palace.id, { ...results.get(palace.id), graph, reduction: reducePalace(graph), layoutShuffled: true });
            shuffled.push(palace.id);
        });
    });
    return { layout, models, results: updated, shuffled, fallbacks };
};

/** Writes a shuffle result's item IDs and presence bits for the palaces' changeable slots into ROM bytes. */
export const writePalaceLayout = (rom, { layout, models }) => {
    models.forEach(model => {
        model.slots.filter(slot => !slot.fixed).forEach(slot => {
            const id = layout.contents.get(slot.offset);
            if (Number.isInteger(id)) rom[slot.offset] = id;
        });
        model.units.filter(unit => !unit.locked).forEach(unit => {
            const offset = PRESENCE_OFFSETS[model.palace.mapSet] + (unit.mapNumber >> 1);
            const bit = (0x08 >> unit.screen) << (unit.mapNumber & 1 ? 0 : 4);
            const present = layout.presence.get(`${unit.key}@${model.palace.mapSet}`);
            rom[offset] = present ? rom[offset] | bit : rom[offset] & ~bit & 0xff;
        });
    });
    return rom;
};
