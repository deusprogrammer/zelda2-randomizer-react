import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAtom } from "jotai";
import { toast } from "react-toastify";
import FileSaver from "file-saver";

import { cleanRomAtom } from "../atoms/rom.atom";
import { tileEditorSessionAtom } from "../atoms/tileset.atom";
import { NES_COLORS } from "../lib/zelda2/Z2Graphics";
import {
    applyPaletteChanges, applyTileset, buildPaletteCatalog, CHR_BANKS, CHR_OFFSET, countModifiedTiles, defaultPaletteFor, extractChr, getPixel,
    nesColorCss, normalizeNesColor, quantizeToPalette, readRegionPixels, regionTiles, setPixel, tileAt, TILE_BYTES,
    TILES_PER_BANK, USABLE_NES_COLORS, writeRegionPixels
} from "../lib/zelda2/Z2Tiles";
import {
    deleteTileset, exportTilesetJson, isQuotaError, listTilesets, loadTileset, parseTilesetFile, saveTileset
} from "../lib/zelda2/Z2TilesetStorage";

const SHEET_SIZE = 16;
const SHEET_SCALE = 3;
const EDIT_SIZE = 512;
const MAX_UNDO = 200;
const TOOLS = [["pencil", "Pencil"], ["fill", "Fill"], ["picker", "Pick color"]];

const rectBetween = (a, b) => ({
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1
});

const fileSafe = name => (name || "tileset").replace(/[^a-z0-9-_ ]+/gi, "").trim().replace(/\s+/g, "-") || "tileset";

const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, "0");

const paintImage = (canvas, pixels, width, height, colors, transparent) => {
    canvas.width = width;
    canvas.height = height;
    const image = new ImageData(width, height);
    const rgb = colors.map(color => NES_COLORS[normalizeNesColor(color)]);
    pixels.forEach((pixel, i) => {
        if (transparent && pixel === 0) return;
        image.data.set([...rgb[pixel], 255], i * 4);
    });
    canvas.getContext("2d").putImageData(image, 0, 0);
};

const readFile = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(new Uint8Array(reader.result)));
    reader.addEventListener("error", () => reject(new Error("Unable to read this file.")));
    reader.readAsArrayBuffer(file);
});

const readImage = file => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Unable to read this image.")); };
    image.src = url;
});

const Swatch = ({ color, transparent, className = "", ...props }) => (
    <button
        type="button"
        className={`tile-swatch ${transparent ? "transparent" : ""} ${className}`}
        style={transparent ? undefined : { background: nesColorCss(color) }}
        {...props}
    />
);

const TileEditor = () => {
    const [cleanRom] = useAtom(cleanRomAtom);
    const [session, setSession] = useAtom(tileEditorSessionAtom);
    const vanillaChr = useMemo(() => {
        try { return cleanRom ? extractChr(cleanRom) : null; } catch { return null; }
    }, [cleanRom]);
    const catalog = useMemo(() => vanillaChr
        ? buildPaletteCatalog(applyPaletteChanges(cleanRom, session?.paletteChanges)) : [],
    [cleanRom, vanillaChr, session?.paletteChanges]);

    const [library, setLibrary] = useState(listTilesets);
    const [librarySelection, setLibrarySelection] = useState("");
    const [bank, setBank] = useState(1);
    const [half, setHalf] = useState(0);
    const [arrangement, setArrangement] = useState("8x16");
    const [paletteId, setPaletteId] = useState(defaultPaletteFor(1, 0));
    const [subPalette, setSubPalette] = useState(0);
    const [customColors, setCustomColors] = useState(null);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const [selection, setSelection] = useState({ x: 0, y: 0, width: 2, height: 2 });
    const [hoverCell, setHoverCell] = useState(null);
    const [tool, setTool] = useState("pencil");
    const [primary, setPrimary] = useState(1);
    const [secondary, setSecondary] = useState(0);
    const [showGrid, setShowGrid] = useState(true);
    const [revision, setRevision] = useState(0);

    const sheetCanvas = useRef(null);
    const editCanvas = useRef(null);
    const sheetAnchor = useRef(null);
    const stroke = useRef(null);
    const undoStack = useRef([]);
    const redoStack = useRef([]);
    const clipboard = useRef(null);
    const shortcuts = useRef({});
    const tilesetInput = useRef(null);
    const imageInput = useRef(null);

    const chr = session?.chr;

    useEffect(() => {
        if (vanillaChr && !session) setSession({ chr: vanillaChr.slice(), id: null, name: "Untitled tileset", dirty: false });
    }, [vanillaChr, session, setSession]);

    useEffect(() => {
        undoStack.current = [];
        redoStack.current = [];
        setRevision(value => value + 1);
    }, [chr]);

    useEffect(() => {
        if (!session?.dirty) return;
        const warn = event => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [session?.dirty]);

    const palette = catalog.find(entry => entry.id === paletteId) || catalog[0];
    const transparent = palette?.kind === "sprite";
    const colors = customColors || palette?.palettes[subPalette] || [0x0f, 0x00, 0x10, 0x30];
    const grid = useMemo(() => regionTiles(bank, half, arrangement, selection), [bank, half, arrangement, selection]);
    const regionWidth = selection.width * 8;
    const regionHeight = selection.height * 8;
    const scale = Math.max(2, Math.min(32, Math.floor(EDIT_SIZE / (Math.max(selection.width, selection.height) * 8))));
    const modifiedTiles = useMemo(
        () => (chr && vanillaChr ? countModifiedTiles(chr, vanillaChr) : 0),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [chr, vanillaChr, revision]
    );

    useEffect(() => {
        if (!chr || !sheetCanvas.current) return;
        const sheet = regionTiles(bank, half, arrangement, { x: 0, y: 0, width: SHEET_SIZE, height: SHEET_SIZE });
        paintImage(sheetCanvas.current, readRegionPixels(chr, sheet), SHEET_SIZE * 8, SHEET_SIZE * 8, colors, transparent);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chr, bank, half, arrangement, colors.join(), transparent, revision]);

    useEffect(() => {
        const canvas = editCanvas.current;
        if (!chr || !canvas) return;
        const source = document.createElement("canvas");
        paintImage(source, readRegionPixels(chr, grid), regionWidth, regionHeight, colors, transparent);
        canvas.width = regionWidth * scale;
        canvas.height = regionHeight * scale;
        const context = canvas.getContext("2d");
        context.imageSmoothingEnabled = false;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        if (!showGrid) return;
        const line = (x1, y1, x2, y2, style) => {
            context.strokeStyle = style;
            context.beginPath();
            context.moveTo(x1 + 0.5, y1 + 0.5);
            context.lineTo(x2 + 0.5, y2 + 0.5);
            context.stroke();
        };
        if (scale >= 8) {
            for (let x = 1; x < regionWidth; x++) if (x % 8) line(x * scale, 0, x * scale, canvas.height, "#ffffff22");
            for (let y = 1; y < regionHeight; y++) if (y % 8) line(0, y * scale, canvas.width, y * scale, "#ffffff22");
        }
        for (let x = 8; x < regionWidth; x += 8) line(x * scale, 0, x * scale, canvas.height, "#e8c37388");
        for (let y = 8; y < regionHeight; y += 8) {
            const pairEdge = arrangement === "8x16" && (y / 8) % 2 === 1;
            line(0, y * scale, canvas.width, y * scale, pairEdge ? "#e8c37333" : "#e8c37388");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chr, grid, colors.join(), transparent, scale, showGrid, revision]);

    const markDirty = useCallback(() => {
        setSession(current => (current.dirty ? current : { ...current, dirty: true }));
        setRevision(value => value + 1);
    }, [setSession]);

    const capture = (changes, tile) => {
        if (!changes.has(tile)) changes.set(tile, chr.slice(tile * TILE_BYTES, (tile + 1) * TILE_BYTES));
    };

    const commit = changes => {
        const edits = [];
        changes.forEach((before, tile) => {
            const after = chr.slice(tile * TILE_BYTES, (tile + 1) * TILE_BYTES);
            if (after.some((byte, i) => byte !== before[i])) edits.push({ tile, before, after });
        });
        if (!edits.length) return;
        undoStack.current.push(edits);
        if (undoStack.current.length > MAX_UNDO) undoStack.current.shift();
        redoStack.current = [];
        markDirty();
    };

    const editRegion = (targetGrid, transform) => {
        const changes = new Map();
        targetGrid.flat().forEach(tile => capture(changes, tile));
        const width = targetGrid[0].length * 8;
        const height = targetGrid.length * 8;
        writeRegionPixels(chr, targetGrid, transform(readRegionPixels(chr, targetGrid), width, height));
        commit(changes);
    };

    const replay = (from, to, key) => {
        const edits = from.current.pop();
        if (!edits) return;
        edits.forEach(edit => chr.set(edit[key], edit.tile * TILE_BYTES));
        to.current.push(edits);
        markDirty();
    };
    const undo = () => replay(undoStack, redoStack, "before");
    const redo = () => replay(redoStack, undoStack, "after");

    const copySelection = () => {
        clipboard.current = { width: selection.width, height: selection.height, pixels: readRegionPixels(chr, grid) };
        toast.info(`Copied ${selection.width * selection.height} tile${selection.width * selection.height === 1 ? "" : "s"}.`);
        setRevision(value => value + 1);
    };

    const pasteSelection = () => {
        const clip = clipboard.current;
        if (!clip) return;
        const target = {
            x: selection.x, y: selection.y,
            width: Math.min(clip.width, SHEET_SIZE - selection.x), height: Math.min(clip.height, SHEET_SIZE - selection.y)
        };
        const targetGrid = regionTiles(bank, half, arrangement, target);
        editRegion(targetGrid, (pixels, width, height) => pixels.map((_, i) =>
            clip.pixels[Math.floor(i / width) * clip.width * 8 + (i % width)]));
        setSelection(target);
    };

    shortcuts.current = { undo, redo, copySelection, pasteSelection };
    useEffect(() => {
        const onKey = event => {
            if (!(event.ctrlKey || event.metaKey) || event.target.closest("input, textarea, select")) return;
            const key = event.key.toLowerCase();
            const action = key === "z" ? (event.shiftKey ? "redo" : "undo") : { y: "redo", c: "copySelection", v: "pasteSelection" }[key];
            if (!action) return;
            event.preventDefault();
            shortcuts.current[action]();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const flip = horizontal => editRegion(grid, (pixels, width, height) => pixels.map((_, i) => {
        const x = i % width;
        const y = Math.floor(i / width);
        return horizontal ? pixels[y * width + width - 1 - x] : pixels[(height - 1 - y) * width + x];
    }));

    const clearSelection = () => editRegion(grid, pixels => pixels.fill(0));

    const revertSelection = () => {
        const changes = new Map();
        grid.flat().forEach(tile => {
            capture(changes, tile);
            chr.set(vanillaChr.subarray(tile * TILE_BYTES, (tile + 1) * TILE_BYTES), tile * TILE_BYTES);
        });
        commit(changes);
    };

    const exportPng = () => {
        const canvas = document.createElement("canvas");
        paintImage(canvas, readRegionPixels(chr, grid), regionWidth, regionHeight, colors, transparent);
        canvas.toBlob(blob => FileSaver.saveAs(blob, `${fileSafe(session.name)}-bank${bank}-${hex(tileAt(bank, half, arrangement, selection.x, selection.y) % TILES_PER_BANK, 3)}.png`));
    };

    const importPng = async file => {
        try {
            const image = await readImage(file);
            const width = Math.min(image.width, regionWidth);
            const height = Math.min(image.height, regionHeight);
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0);
            const indexes = quantizeToPalette(context.getImageData(0, 0, width, height).data, colors, transparent);
            editRegion(grid, (pixels, regionW) => pixels.map((pixel, i) => {
                const x = i % regionW;
                const y = Math.floor(i / regionW);
                return x < width && y < height ? indexes[y * width + x] : pixel;
            }));
            if (image.width > regionWidth || image.height > regionHeight) {
                toast.info(`The image was cropped to the ${regionWidth}x${regionHeight} selection.`);
            }
        } catch (error) {
            toast.error(error.message);
        }
    };

    const floodFill = (startX, startY, value) => editRegion(grid, (pixels, width, height) => {
        const target = pixels[startY * width + startX];
        if (target === value) return pixels;
        const stack = [[startX, startY]];
        while (stack.length) {
            const [x, y] = stack.pop();
            if (x < 0 || y < 0 || x >= width || y >= height || pixels[y * width + x] !== target) continue;
            pixels[y * width + x] = value;
            stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }
        return pixels;
    });

    const pixelFromEvent = event => {
        const rect = editCanvas.current.getBoundingClientRect();
        const x = Math.floor((event.clientX - rect.left) * regionWidth / rect.width);
        const y = Math.floor((event.clientY - rect.top) * regionHeight / rect.height);
        return x >= 0 && y >= 0 && x < regionWidth && y < regionHeight ? { x, y } : null;
    };

    const paint = (x, y, value) => {
        const tile = grid[y >> 3][x >> 3];
        capture(stroke.current.changes, tile);
        setPixel(chr, tile, x & 7, y & 7, value);
    };

    const paintLine = (from, to, value) => {
        const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
        for (let i = 0; i <= steps; i++) {
            paint(Math.round(from.x + (to.x - from.x) * i / steps), Math.round(from.y + (to.y - from.y) * i / steps), value);
        }
    };

    const onEditPointerDown = event => {
        event.preventDefault();
        const point = pixelFromEvent(event);
        if (!point) return;
        const value = event.button === 2 ? secondary : primary;
        if (tool === "picker") {
            const picked = getPixel(chr, grid[point.y >> 3][point.x >> 3], point.x & 7, point.y & 7);
            (event.button === 2 ? setSecondary : setPrimary)(picked);
        } else if (tool === "fill") {
            floodFill(point.x, point.y, value);
        } else {
            event.currentTarget.setPointerCapture(event.pointerId);
            stroke.current = { changes: new Map(), last: point, value };
            paint(point.x, point.y, value);
            setRevision(revisionValue => revisionValue + 1);
        }
    };

    const onEditPointerMove = event => {
        if (!stroke.current) return;
        const point = pixelFromEvent(event);
        if (!point) return;
        paintLine(stroke.current.last, point, stroke.current.value);
        stroke.current.last = point;
        setRevision(value => value + 1);
    };

    const endStroke = () => {
        if (!stroke.current) return;
        const { changes } = stroke.current;
        stroke.current = null;
        commit(changes);
    };

    const cellFromEvent = event => {
        const rect = sheetCanvas.current.getBoundingClientRect();
        const x = Math.floor((event.clientX - rect.left) * SHEET_SIZE / rect.width);
        const y = Math.floor((event.clientY - rect.top) * SHEET_SIZE / rect.height);
        return { x: Math.max(0, Math.min(SHEET_SIZE - 1, x)), y: Math.max(0, Math.min(SHEET_SIZE - 1, y)) };
    };

    const onSheetPointerDown = event => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        let cell = cellFromEvent(event);
        sheetAnchor.current = cell;
        // A single click in sprite view selects the whole 8x16 sprite.
        const end = arrangement === "8x16" ? { x: cell.x, y: cell.y | 1 } : cell;
        if (arrangement === "8x16") sheetAnchor.current = cell = { x: cell.x, y: cell.y & ~1 };
        setSelection(rectBetween(cell, end));
    };

    const onSheetPointerMove = event => {
        const cell = cellFromEvent(event);
        setHoverCell(cell);
        if (!sheetAnchor.current) return;
        const end = arrangement === "8x16" ? { x: cell.x, y: cell.y < sheetAnchor.current.y ? cell.y & ~1 : cell.y | 1 } : cell;
        const start = arrangement === "8x16" && cell.y < sheetAnchor.current.y
            ? { ...sheetAnchor.current, y: sheetAnchor.current.y | 1 } : sheetAnchor.current;
        setSelection(rectBetween(start, end));
    };

    const selectView = (nextBank, nextHalf) => {
        setBank(nextBank);
        setHalf(nextHalf);
        if (nextHalf !== half) {
            setArrangement(nextHalf === 0 ? "8x16" : "8x8");
            setSelection({ x: 0, y: 0, width: 2, height: 2 });
        }
        setPaletteId(defaultPaletteFor(nextBank, nextHalf));
        setSubPalette(0);
        setCustomColors(null);
    };

    const changeArrangement = next => {
        setArrangement(next);
        if (next === "8x16") {
            const y = selection.y & ~1;
            setSelection({ ...selection, y, height: Math.max(2, (selection.height + (selection.y - y) + 1) & ~1) });
        }
    };

    const setCustomColor = color => {
        if (transparent && primary === 0) return;
        const next = [...colors];
        next[primary] = color;
        setCustomColors(next);
    };

    const confirmDiscard = () => !session?.dirty || window.confirm("Discard unsaved tileset changes?");

    const openTileset = next => setSession({ ...next, dirty: next.dirty ?? false });

    const saveCurrent = asNew => {
        try {
            const entry = saveTileset({
                id: asNew ? null : session.id, name: session.name, chr, paletteChanges: session.paletteChanges,
                modifiedTiles: countModifiedTiles(chr, vanillaChr)
            });
            setSession(current => ({ ...current, id: entry.id, name: entry.name, dirty: false }));
            setLibrary(listTilesets());
            setLibrarySelection(entry.id);
            toast.success(`Saved "${entry.name}".`);
        } catch (error) {
            console.error("Unable to save tileset:", error);
            toast.error(isQuotaError(error)
                ? "Browser storage is full. Export this tileset to a file, or delete unused tilesets and try again."
                : `Unable to save tileset: ${error.message}`);
        }
    };

    const loadFromLibrary = () => {
        if (!librarySelection || !confirmDiscard()) return;
        try {
            const tileset = loadTileset(librarySelection);
            if (!tileset) throw new Error("That tileset is no longer saved.");
            openTileset({ chr: tileset.chr, id: tileset.id, name: tileset.name, paletteChanges: tileset.paletteChanges });
        } catch (error) {
            toast.error(error.message);
            setLibrary(listTilesets());
        }
    };

    const deleteFromLibrary = () => {
        const entry = library.find(item => item.id === librarySelection);
        if (!entry || !window.confirm(`Delete "${entry.name}" from this browser?`)) return;
        deleteTileset(entry.id);
        if (session.id === entry.id) setSession(current => ({ ...current, id: null, dirty: true }));
        setLibrary(listTilesets());
        setLibrarySelection("");
    };

    const newTileset = () => {
        if (!confirmDiscard()) return;
        openTileset({ chr: vanillaChr.slice(), id: null, name: "Untitled tileset" });
    };

    const importTileset = async file => {
        try {
            const tileset = parseTilesetFile(file.name, await readFile(file));
            if (!confirmDiscard()) return;
            openTileset({ chr: tileset.chr, id: null, name: tileset.name, paletteChanges: tileset.paletteChanges, dirty: true });
            toast.success(`Imported "${tileset.name}". Save it to keep it in this browser.`);
        } catch (error) {
            toast.error(error.message);
        }
    };

    const exportJson = () => FileSaver.saveAs(
        new Blob([exportTilesetJson({ ...session, chr })], { type: "application/json" }), `${fileSafe(session.name)}.z2tiles.json`);
    const exportChr = () => {
        if (Object.keys(session.paletteChanges || {}).length) toast.info("Raw CHR files cannot contain palette changes. Export JSON to keep them.");
        FileSaver.saveAs(new Blob([chr], { type: "application/octet-stream" }), `${fileSafe(session.name)}.chr`);
    };
    const exportRom = () => FileSaver.saveAs(
        new Blob([applyTileset(cleanRom, session)], { type: "application/octet-stream" }), `${fileSafe(session.name)}.nes`);

    if (!cleanRom) {
        return (
            <div className="page-heading">
                <p className="eyebrow">TILE EDITOR</p>
                <h1>Load a ROM first</h1>
                <p>The tile editor reads graphics from your Zelda II ROM. <Link to={`${process.env.PUBLIC_URL}/`}>Load a ROM</Link> to begin.</p>
            </div>
        );
    }
    if (!vanillaChr || !session) {
        return (
            <div className="page-heading">
                <p className="eyebrow">TILE EDITOR</p>
                <h1>Unsupported ROM</h1>
                <p>The tile editor needs a vanilla US Zelda II ROM with 128 KB of CHR graphics.</p>
            </div>
        );
    }

    const hoverTile = hoverCell && tileAt(bank, half, arrangement, hoverCell.x, hoverCell.y);
    const groups = [...new Set(catalog.map(entry => entry.group))];
    const firstTile = grid[0][0];

    return (
        <div className="tile-editor">
            <div className="page-heading">
                <p className="eyebrow">TILE EDITOR</p>
                <h1>Tiles &amp; Sprites</h1>
                <p>Edit every 8×8 tile in the ROM's 16 CHR banks. Tilesets are saved in this browser and can be used by the randomizer.</p>
            </div>

            <section className="tile-panel tileset-bar" aria-label="Tileset">
                <div className="tileset-name">
                    <label htmlFor="tileset-name">Tileset name</label>
                    <input
                        id="tileset-name"
                        value={session.name}
                        onChange={({ target: { value } }) => setSession(current => ({ ...current, name: value, dirty: true }))}
                    />
                    <span className="map-hint">
                        {session.dirty ? "Unsaved changes" : session.id ? "Saved" : "Not saved"} · {modifiedTiles} modified tile{modifiedTiles === 1 ? "" : "s"} ·{" "}
                        {Object.keys(session.paletteChanges || {}).length} palette overrides
                    </span>
                </div>
                <div className="tile-actions">
                    <button className="button-primary" onClick={() => saveCurrent(false)}>Save</button>
                    <button onClick={() => saveCurrent(true)} disabled={!session.id}>Save as new</button>
                    <button onClick={newTileset}>New from ROM</button>
                </div>
                <div className="tile-actions">
                    <select aria-label="Saved tilesets" value={librarySelection} onChange={({ target: { value } }) => setLibrarySelection(value)}>
                        <option value="">Saved tilesets ({library.length})</option>
                        {library.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                    </select>
                    <button onClick={loadFromLibrary} disabled={!librarySelection}>Open</button>
                    <button onClick={deleteFromLibrary} disabled={!librarySelection}>Delete</button>
                </div>
                <div className="tile-actions">
                    <button onClick={() => tilesetInput.current.click()}>Import file</button>
                    <button onClick={exportJson}>Export .json</button>
                    <button onClick={exportChr}>Export .chr</button>
                    <button onClick={exportRom} title="Vanilla ROM with this tileset, for testing in an emulator">Download test ROM</button>
                    <input
                        ref={tilesetInput}
                        type="file"
                        accept=".json,.chr,.nes"
                        hidden
                        onChange={event => { const [file] = event.target.files; event.target.value = ""; if (file) importTileset(file); }}
                    />
                </div>
            </section>

            <div className="tile-workspace">
                <section className="tile-panel" aria-label="Tile sheet">
                    <div className="tile-controls">
                        <div>
                            <label htmlFor="chr-bank">CHR bank</label>
                            <select id="chr-bank" value={bank} onChange={({ target: { value } }) => selectView(Number(value), half)}>
                                {CHR_BANKS.map(({ bank: value, name }) => <option key={value} value={value}>{value}: {name}</option>)}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="chr-half">Pattern table</label>
                            <select id="chr-half" value={half} onChange={({ target: { value } }) => selectView(bank, Number(value))}>
                                <option value={0}>$0000 (sprites)</option>
                                <option value={1}>$1000 (background)</option>
                            </select>
                        </div>
                        <div>
                            <label htmlFor="chr-arrangement">Layout</label>
                            <select id="chr-arrangement" value={arrangement} onChange={({ target: { value } }) => changeArrangement(value)}>
                                <option value="8x16">8×16 sprite pairs</option>
                                <option value="8x8">8×8 tiles</option>
                            </select>
                        </div>
                    </div>
                    <div className="tile-sheet" style={{ maxWidth: SHEET_SIZE * 8 * SHEET_SCALE }}>
                        <canvas
                            ref={sheetCanvas}
                            className={`tile-canvas ${transparent ? "checkered" : ""}`}
                            onPointerDown={onSheetPointerDown}
                            onPointerMove={onSheetPointerMove}
                            onPointerUp={() => { sheetAnchor.current = null; }}
                            onPointerLeave={() => setHoverCell(null)}
                        />
                        <div
                            className="tile-selection"
                            style={{
                                left: `${selection.x * 100 / SHEET_SIZE}%`, top: `${selection.y * 100 / SHEET_SIZE}%`,
                                width: `${selection.width * 100 / SHEET_SIZE}%`, height: `${selection.height * 100 / SHEET_SIZE}%`
                            }}
                        />
                    </div>
                    <p className="map-hint tile-info">
                        {hoverTile !== null
                            ? `Tile $${hex(hoverTile % 256, 2)} · CHR $${hex(hoverTile * TILE_BYTES, 5)} · ROM offset 0x${hex(CHR_OFFSET + hoverTile * TILE_BYTES, 5)}`
                            : "Drag across the sheet to select tiles."}
                    </p>
                </section>

                <section className="tile-panel" aria-label="Tile editor">
                    <div className="tile-controls">
                        <div className="tile-tools" role="group" aria-label="Tools">
                            {TOOLS.map(([value, label]) => (
                                <button key={value} className={tool === value ? "active" : ""} aria-pressed={tool === value} onClick={() => setTool(value)}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        <button onClick={undo} disabled={!undoStack.current.length} title="Ctrl+Z">Undo</button>
                        <button onClick={redo} disabled={!redoStack.current.length} title="Ctrl+Y">Redo</button>
                        <label className="toggle-control">
                            <input type="checkbox" checked={showGrid} onChange={() => setShowGrid(!showGrid)} /> Grid
                        </label>
                    </div>
                    <div className="tile-edit-area">
                        <canvas
                            ref={editCanvas}
                            className={`tile-canvas tile-edit-canvas ${transparent ? "checkered" : ""} tool-${tool}`}
                            onPointerDown={onEditPointerDown}
                            onPointerMove={onEditPointerMove}
                            onPointerUp={endStroke}
                            onPointerCancel={endStroke}
                            onContextMenu={event => event.preventDefault()}
                        />
                    </div>
                    <p className="map-hint tile-info">
                        Bank {bank}, tile ${hex(firstTile % 256, 2)} · {selection.width}×{selection.height} tile{selection.width * selection.height === 1 ? "" : "s"} ·
                        Left click paints color {primary}, right click paints color {secondary}.
                    </p>
                    <div className="tile-actions">
                        <button onClick={() => flip(true)}>Flip ↔</button>
                        <button onClick={() => flip(false)}>Flip ↕</button>
                        <button onClick={copySelection} title="Ctrl+C">Copy</button>
                        <button onClick={pasteSelection} disabled={!clipboard.current} title="Ctrl+V">Paste</button>
                        <button onClick={clearSelection}>Clear</button>
                        <button onClick={revertSelection}>Revert to ROM</button>
                        <button onClick={exportPng}>Export PNG</button>
                        <button onClick={() => imageInput.current.click()}>Import PNG</button>
                        <input
                            ref={imageInput}
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={event => { const [file] = event.target.files; event.target.value = ""; if (file) importPng(file); }}
                        />
                    </div>
                </section>

                <section className="tile-panel" aria-label="Palette">
                    <label htmlFor="preview-palette">Preview palette</label>
                    <select
                        id="preview-palette"
                        value={palette?.id}
                        onChange={({ target: { value } }) => { setPaletteId(value); setSubPalette(0); setCustomColors(null); }}
                    >
                        {groups.map(group => (
                            <optgroup key={group} label={group}>
                                {catalog.filter(entry => entry.group === group).map(entry =>
                                    <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                            </optgroup>
                        ))}
                    </select>
                    <div className="sub-palettes" role="group" aria-label="Sub-palettes">
                        {palette?.palettes.map((entry, index) => (
                            <button
                                key={index}
                                className={!customColors && subPalette === index ? "active" : ""}
                                aria-pressed={!customColors && subPalette === index}
                                onClick={() => { setSubPalette(index); setCustomColors(null); }}
                                title={`Sub-palette ${index}`}
                            >
                                {entry.map((color, i) => (
                                    <span key={i} className={`mini-swatch ${transparent && i === 0 ? "transparent" : ""}`}
                                        style={transparent && i === 0 ? undefined : { background: nesColorCss(color) }} />
                                ))}
                            </button>
                        ))}
                    </div>
                    <h4>Drawing colors</h4>
                    <div className="paint-colors">
                        {colors.map((color, index) => (
                            <div key={index} className="paint-color">
                                <Swatch
                                    color={color}
                                    transparent={transparent && index === 0}
                                    className={`${primary === index ? "primary" : ""} ${secondary === index ? "secondary" : ""}`}
                                    aria-label={`Color ${index}`}
                                    onClick={() => setPrimary(index)}
                                    onContextMenu={event => { event.preventDefault(); setSecondary(index); }}
                                />
                                <span>{index}{primary === index ? " L" : ""}{secondary === index ? " R" : ""}</span>
                                <span className="map-hint">{transparent && index === 0 ? "clear" : `$${hex(color, 2)}`}</span>
                            </div>
                        ))}
                    </div>
                    <p className="map-hint">
                        Click a color to paint with the left button; right-click it for the right button.
                    </p>
                    <div className="tile-actions">
                        <button onClick={() => setShowColorPicker(!showColorPicker)} aria-expanded={showColorPicker}>
                            {showColorPicker ? "Hide NES colors" : "Change preview colors"}
                        </button>
                        {customColors && <button onClick={() => setCustomColors(null)}>Reset colors</button>}
                    </div>
                    {showColorPicker && <>
                        <p className="map-hint">
                            {transparent && primary === 0
                                ? "Sprite color 0 is always transparent. Pick color 1, 2 or 3 to change it."
                                : `Choose a new preview color for color ${primary}.`}
                        </p>
                        <div className="nes-colors">
                            {USABLE_NES_COLORS.map(color => (
                                <Swatch
                                    key={color}
                                    color={color}
                                    title={`$${hex(color, 2)}`}
                                    aria-label={`NES color $${hex(color, 2)}`}
                                    disabled={transparent && primary === 0}
                                    className={colors[primary] === color ? "primary" : ""}
                                    onClick={() => setCustomColor(color)}
                                />
                            ))}
                        </div>
                    </>}
                    <p className="map-hint">
                        NES tiles store four color numbers (2 bits per pixel), so every tile uses at most four colors.
                        The game's palettes decide which NES colors those numbers show. Here the palette is only a preview.
                        Sprites treat color 0 as transparent. In background tiles, color 0 is the backdrop shared by every sub-palette.
                        Imported PNGs are matched to the four current colors.
                    </p>
                </section>
            </div>
        </div>
    );
};

export default TileEditor;
