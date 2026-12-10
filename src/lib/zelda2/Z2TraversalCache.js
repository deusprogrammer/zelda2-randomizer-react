// Bump when traversal physics, metadata, or serialized graph semantics change.
const VERSION = 1;
const keys = new WeakMap();

export const traversalCacheKey = bytes => {
    if (!keys.has(bytes)) keys.set(bytes, (async () => {
        if (typeof crypto === "undefined" || !crypto.subtle) {
            console.warn("Traversal caching requires Web Crypto; requirements will be extracted without persistent caching.");
            return null;
        }
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        return `traversal[${hash}]`;
    })());
    return keys.get(bytes);
};

const read = key => {
    const text = localStorage.getItem(key);
    if (!text) return { version: VERSION };
    const value = JSON.parse(text);
    if (value?.version !== VERSION) return { version: VERSION };
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid traversal cache.");
    return value;
};

export const readTraversalCache = async (bytes, section) => {
    try {
        const key = await traversalCacheKey(bytes);
        return key ? read(key)[section] : undefined;
    } catch (error) {
        console.warn("Unable to read traversal cache; extracting requirements again:", error);
        return undefined;
    }
};

export const writeTraversalCache = async (bytes, section, data) => {
    try {
        const key = await traversalCacheKey(bytes);
        if (!key) return;
        let value;
        try { value = read(key); } catch (error) {
            console.warn("Replacing invalid traversal cache:", error);
            value = { version: VERSION };
        }
        localStorage.setItem(key, JSON.stringify({ ...value, [section]: data }));
    } catch (error) {
        console.warn("Unable to save traversal cache; extracted requirements remain available in memory:", error);
    }
};

export const clearTraversalCache = async bytes => {
    const key = await traversalCacheKey(bytes);
    if (key) localStorage.removeItem(key);
};

export const serializePalaceResults = results => [...results].filter(([, result]) => !result.error)
    .map(([id, result]) => [id, { ...result, analyses: [...result.analyses].map(([room, analysis]) => [room, {
        entrances: analysis.entrances, exits: analysis.exits, items: analysis.items,
        connections: analysis.connections, fallExits: analysis.fallExits, fallEntrance: analysis.fallEntrance,
        elevator: analysis.elevator, grid: { cells: analysis.grid.cells.some(cell => cell.door) ? [{ door: true }] : [] }
    }]) }]);

export const restorePalaceResults = data => {
    if (!Array.isArray(data)) throw new Error("Invalid cached palace results.");
    return new Map(data.map(([id, result]) => {
        if (!result?.graph?.edges || !result.baseGraph?.edges || !result.itemModel?.slots ||
            !result.reduction || !Array.isArray(result.rooms) || !Array.isArray(result.analyses)) {
            throw new Error(`Invalid cached palace ${id}.`);
        }
        const analyses = new Map(result.analyses);
        if (result.rooms.some(room => {
            const analysis = analyses.get(room);
            return !analysis || !Array.isArray(analysis.entrances) || !Array.isArray(analysis.exits) ||
                !Array.isArray(analysis.items) || !Array.isArray(analysis.connections) ||
                !Array.isArray(analysis.fallExits) || !Array.isArray(analysis.grid?.cells);
        })) throw new Error(`Invalid cached room analysis for ${id}.`);
        return [id, { ...result, analyses }];
    }));
};
