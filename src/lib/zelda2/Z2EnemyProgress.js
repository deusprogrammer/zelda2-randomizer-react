import { findLocationRooms } from "./Z2LocationAnalysis";
import { findPalaceRooms, PALACES } from "./Z2PalaceGraph";

// Several entrances, and sometimes several rooms, can share an enemy list.
export const enemyRoomProgress = (graph, metadata, romData, palaceResults) => {
    const stages = Object.values(graph).map(node => node.difficultyStage);
    if (!stages.length || stages.some(stage => !Number.isInteger(stage) || stage < 0)) {
        throw new Error("Cannot smooth enemies without a reachability stage for every graph node.");
    }
    const lastStage = Math.max(...stages);
    const rooms = new Map();
    const addRooms = (mapSet, numbers, stage) => numbers.forEach(mapNumber => {
        const key = `${mapSet}:${mapNumber}`;
        const progress = lastStage ? stage / lastStage : 0;
        rooms.set(key, Math.min(rooms.get(key) ?? 1, progress));
    });
    const palaces = new Map(PALACES.map(palace => [palace.id, palace]));
    Object.values(graph).forEach(node => {
        const id = node.mappedLocation;
        const meta = metadata[id];
        if (!id || !meta) throw new Error(`Missing location metadata for ${id || "unmapped node"}.`);
        const palace = palaces.get(id);
        if (palace) {
            const numbers = palaceResults?.get(id)?.rooms ??
                findPalaceRooms(romData.sideViewMaps[palace.mapSet], palace.entrance);
            if (!numbers.length) throw new Error(`No rooms found for ${id}.`);
            addRooms(palace.mapSet, numbers, node.difficultyStage);
            return;
        }
        if (meta.connector) return;
        const world = meta.worldNumber;
        const record = romData.overworld?.[world]?.locations?.[id];
        if (!record) throw new Error(`Missing ROM location record for ${id}.`);
        if (record.connector || (record.external && record.mapSet === 0)) return;
        const mapSet = record.mapSet === 0 ? world : record.mapSet <= 2 ? 4 : record.mapSet + 2;
        if (mapSet === 4) return;
        addRooms(mapSet, findLocationRooms(romData.sideViewMaps[mapSet], record.mapNumber), node.difficultyStage);
    });
    return rooms;
};
