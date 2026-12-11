import { validateRom } from "./Z2Graphics";
import { CHR_OFFSET, CHR_SIZE, extractSpritePaletteChanges, validatePaletteChanges } from "./Z2Tiles";

export const TILESET_FORMAT = "z2r-tileset";
export const TILESET_INDEX_KEY = "z2r.tilesets";
export const TILESET_KEY_PREFIX = "z2r.tileset.";
export const SELECTED_TILESET_KEY = "z2r.selectedTileset";

export const bytesToBase64 = bytes => {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
};

export const base64ToBytes = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const readIndex = () => {
    try {
        const index = JSON.parse(localStorage.getItem(TILESET_INDEX_KEY) || "[]");
        return Array.isArray(index) ? index : [];
    } catch {
        return [];
    }
};

const writeIndex = index => localStorage.setItem(TILESET_INDEX_KEY, JSON.stringify(index));

export const listTilesets = () => readIndex().sort((a, b) => a.name.localeCompare(b.name));

const assertChr = chr => {
    if (!(chr instanceof Uint8Array) || chr.length !== CHR_SIZE) throw new Error("Tileset CHR data must be exactly 128 KB.");
};

const toDocument = ({ id, name, createdAt, updatedAt, chr, paletteChanges = {} }) => {
    validatePaletteChanges(paletteChanges);
    const hasPalettes = Object.keys(paletteChanges).length > 0;
    return {
        format: TILESET_FORMAT, version: hasPalettes ? 2 : 1, id, name, createdAt, updatedAt, chr: bytesToBase64(chr),
        ...(hasPalettes ? { paletteChanges } : {})
    };
};

const fromDocument = document => {
    if (!document || document.format !== TILESET_FORMAT || typeof document.chr !== "string") {
        throw new Error("This is not a Zelda II Randomizer tileset file.");
    }
    if (document.version !== 1 && document.version !== 2) throw new Error(`Unsupported tileset version: ${document.version}`);
    if (document.version === 2) validatePaletteChanges(document.paletteChanges);
    if (document.version === 1 && document.paletteChanges !== undefined) throw new Error("Invalid tileset palette version.");
    const chr = base64ToBytes(document.chr);
    assertChr(chr);
    return { ...document, name: String(document.name || "Imported tileset"), chr };
};

/**
 * Saves a tileset. Throws if localStorage is full so callers can report it.
 */
export const saveTileset = ({ id, name, chr, paletteChanges = {}, modifiedTiles = 0 }) => {
    assertChr(chr);
    const trimmed = String(name || "").trim() || "Untitled tileset";
    const index = readIndex();
    const existing = id && index.find(entry => entry.id === id);
    const now = new Date().toISOString();
    const tileset = { id: existing ? id : newId(), name: trimmed, createdAt: existing?.createdAt || now, updatedAt: now, chr, paletteChanges };
    localStorage.setItem(TILESET_KEY_PREFIX + tileset.id, JSON.stringify(toDocument(tileset)));
    const entry = { id: tileset.id, name: trimmed, createdAt: tileset.createdAt, updatedAt: now, modifiedTiles };
    try {
        writeIndex([...index.filter(item => item.id !== tileset.id), entry]);
    } catch (error) {
        if (!existing) localStorage.removeItem(TILESET_KEY_PREFIX + tileset.id);
        throw error;
    }
    return entry;
};

export const loadTileset = id => {
    const stored = localStorage.getItem(TILESET_KEY_PREFIX + id);
    if (stored === null) return null;
    return fromDocument(JSON.parse(stored));
};

export const deleteTileset = id => {
    localStorage.removeItem(TILESET_KEY_PREFIX + id);
    writeIndex(readIndex().filter(entry => entry.id !== id));
    if (localStorage.getItem(SELECTED_TILESET_KEY) === id) localStorage.removeItem(SELECTED_TILESET_KEY);
};

export const isQuotaError = error =>
    error?.name === "QuotaExceededError" || error?.name === "NS_ERROR_DOM_QUOTA_REACHED" || error?.code === 22;

export const exportTilesetJson = ({ id, name, createdAt, updatedAt, chr, paletteChanges = {} }) => {
    const now = new Date().toISOString();
    return JSON.stringify(toDocument({ id: id || newId(), name, createdAt: createdAt || now, updatedAt: updatedAt || now, chr, paletteChanges }));
};

const decodeText = bytes => {
    if (typeof TextDecoder !== "undefined") return new TextDecoder().decode(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return decodeURIComponent(escape(binary));
};

const baseName = fileName => String(fileName || "Imported tileset").replace(/\.[^.]+$/, "") || "Imported tileset";

/**
 * Accepts a tileset JSON export, a raw 128 KB .chr dump, or a Zelda II .nes ROM.
 */
export const parseTilesetFile = (fileName, bytes) => {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes[0] === 0x4e && bytes[1] === 0x45 && bytes[2] === 0x53 && bytes[3] === 0x1a) {
        validateRom(bytes);
        return { name: baseName(fileName), chr: bytes.slice(CHR_OFFSET, CHR_OFFSET + CHR_SIZE),
            paletteChanges: extractSpritePaletteChanges(bytes) };
    }
    if (bytes.length === CHR_SIZE) return { name: baseName(fileName), chr: new Uint8Array(bytes) };
    let document;
    try {
        document = JSON.parse(decodeText(bytes));
    } catch {
        throw new Error("Unsupported tileset file. Use a tileset .json, a 128 KB .chr, or a Zelda II .nes ROM.");
    }
    const { name, chr, paletteChanges } = fromDocument(document);
    return { name, chr, ...(paletteChanges ? { paletteChanges } : {}) };
};
