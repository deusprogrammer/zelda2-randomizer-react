import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAtom } from "jotai";
import { toast } from "react-toastify";
import FileSaver from "file-saver";

import { cleanRomAtom } from "../atoms/rom.atom";
import { tileEditorSessionAtom } from "../atoms/tileset.atom";
import { NES_COLORS } from "../lib/zelda2/Z2Graphics";
import {
    applyPaletteChanges, buildPaletteCatalog, countModifiedTiles, extractChr, isLinkedLinkPaletteColor, nesColorCss, normalizeNesColor,
    quantizeToPalette, spritePaletteOffset, TILE_BYTES, USABLE_NES_COLORS
} from "../lib/zelda2/Z2Tiles";
import {
    copyBanks, createEdit, describeConflict, divergentBanks, editedBankCount, finishEdit, frameSize, importSheet,
    locateFramePixel, readFrame, readSheet, setFramePixel, sheetSize, SPRITE_CELL_HEIGHT, SPRITE_CELL_WIDTH, SPRITES
} from "../lib/zelda2/Z2SpriteFrames";
import { isQuotaError, saveTileset } from "../lib/zelda2/Z2TilesetStorage";

const EDIT_SIZE = 448;
const STRIP_SCALE = 2;
const MAX_UNDO = 200;
const MAX_LISTED_CONFLICTS = 20;
const TOOLS = [["pencil", "Pencil"], ["fill", "Fill"], ["picker", "Pick color"]];

const fileSafe = name => (name || "tileset").replace(/[^a-z0-9-_ ]+/gi, "").trim().replace(/\s+/g, "-") || "tileset";
const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, "0");

const paintImage = (canvas, pixels, width, height, colors) => {
    canvas.width = width;
    canvas.height = height;
    const image = new ImageData(width, height);
    const rgb = colors.map(color => NES_COLORS[normalizeNesColor(color)]);
    pixels.forEach((pixel, i) => { if (pixel) image.data.set([...rgb[pixel], 255], i * 4); });
    canvas.getContext("2d").putImageData(image, 0, 0);
};

const readImage = file => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Unable to read this image.")); };
    image.src = url;
});

const FrameThumb = ({ chr, sprite, frame, colors, revision, active, onSelect }) => {
    const canvas = useRef(null);
    const { width, height } = frameSize(sprite);
    useEffect(() => {
        paintImage(canvas.current, readFrame(chr, sprite, frame), width, height, colors);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chr, sprite, frame, colors.join(), revision]);
    return (
        <button className={`sprite-frame ${active ? "active" : ""}`} aria-pressed={active} onClick={onSelect} title={`Animation frame $${hex(frame.animationFrame, 2)}`}>
            <canvas ref={canvas} className="tile-canvas checkered" style={{ width: width * STRIP_SCALE, height: height * STRIP_SCALE }} />
            <span>{frame.name}</span>
        </button>
    );
};

const SpriteEditor = () => {
    const [cleanRom] = useAtom(cleanRomAtom);
    const [session, setSession] = useAtom(tileEditorSessionAtom);
    const vanillaChr = useMemo(() => {
        try { return cleanRom ? extractChr(cleanRom) : null; } catch { return null; }
    }, [cleanRom]);
    const spritePalettes = useMemo(() => vanillaChr
        ? buildPaletteCatalog(applyPaletteChanges(cleanRom, session?.paletteChanges)).filter(entry => entry.kind === "sprite") : [],
    [cleanRom, vanillaChr, session?.paletteChanges]);

    const [spriteId, setSpriteId] = useState(SPRITES[0].id);
    const sprite = SPRITES.find(entry => entry.id === spriteId);
    const [frameIndex, setFrameIndex] = useState(0);
    const [paletteId, setPaletteId] = useState(sprite.palette.id);
    const [subPalette, setSubPalette] = useState(sprite.palette.subPalette);
    const [tool, setTool] = useState("pencil");
    const [primary, setPrimary] = useState(1);
    const [secondary, setSecondary] = useState(0);
    const [showGrid, setShowGrid] = useState(true);
    const [showColors, setShowColors] = useState(false);
    const [hover, setHover] = useState(null);
    const [conflicts, setConflicts] = useState([]);
    const [revision, setRevision] = useState(0);

    const editCanvas = useRef(null);
    const stroke = useRef(null);
    const undoStack = useRef([]);
    const redoStack = useRef([]);
    const shortcuts = useRef({});
    const sheetInput = useRef(null);

    const chr = session?.chr;
    const frame = sprite.frames[frameIndex];
    const { width, height } = frameSize(sprite);
    const scale = Math.floor(EDIT_SIZE / Math.max(width, height));
    const palette = spritePalettes.find(entry => entry.id === paletteId);
    const colors = palette?.palettes[subPalette] || sprite.palette.colors;

    useEffect(() => {
        if (vanillaChr && !session) setSession({ chr: vanillaChr.slice(), id: null, name: "Untitled tileset", dirty: false });
    }, [vanillaChr, session, setSession]);

    useEffect(() => {
        undoStack.current = [];
        redoStack.current = [];
        setConflicts([]);
        setRevision(value => value + 1);
    }, [chr]);

    useEffect(() => {
        if (!session?.dirty) return;
        const warn = event => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [session?.dirty]);

    const modifiedTiles = useMemo(
        () => (chr && vanillaChr ? countModifiedTiles(chr, vanillaChr) : 0),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [chr, vanillaChr, revision]
    );
    const divergent = useMemo(
        () => (chr ? divergentBanks(chr, sprite) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [chr, sprite, revision]
    );

    useEffect(() => {
        const canvas = editCanvas.current;
        if (!chr || !canvas) return;
        const source = document.createElement("canvas");
        paintImage(source, readFrame(chr, sprite, frame), width, height, colors);
        canvas.width = width * scale;
        canvas.height = height * scale;
        const context = canvas.getContext("2d");
        context.imageSmoothingEnabled = false;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        // Shade the slots with no sprite; they are not part of the frame.
        frame.cells.forEach((row, cellY) => row.forEach((cell, cellX) => {
            if (cell !== null) return;
            context.fillStyle = "#00000088";
            context.fillRect(cellX * SPRITE_CELL_WIDTH * scale, cellY * SPRITE_CELL_HEIGHT * scale, SPRITE_CELL_WIDTH * scale, SPRITE_CELL_HEIGHT * scale);
        }));
        if (!showGrid) return;
        const line = (x1, y1, x2, y2, style) => {
            context.strokeStyle = style;
            context.beginPath();
            context.moveTo(x1 + 0.5, y1 + 0.5);
            context.lineTo(x2 + 0.5, y2 + 0.5);
            context.stroke();
        };
        for (let x = 1; x < width; x++) line(x * scale, 0, x * scale, canvas.height, x % 8 ? "#ffffff22" : "#e8c37388");
        for (let y = 1; y < height; y++) {
            line(0, y * scale, canvas.width, y * scale, y % SPRITE_CELL_HEIGHT ? (y % 8 ? "#ffffff22" : "#e8c37333") : "#e8c37388");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chr, sprite, frame, colors.join(), scale, showGrid, revision]);

    const markDirty = useCallback(() => {
        setSession(current => (current.dirty ? current : { ...current, dirty: true }));
        setRevision(value => value + 1);
    }, [setSession]);

    const commit = edits => {
        if (!edits.length) return;
        undoStack.current.push(edits);
        if (undoStack.current.length > MAX_UNDO) undoStack.current.shift();
        redoStack.current = [];
        markDirty();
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

    shortcuts.current = { undo, redo };
    useEffect(() => {
        const onKey = event => {
            if (!(event.ctrlKey || event.metaKey) || event.target.closest("input, textarea, select")) return;
            const key = event.key.toLowerCase();
            const action = key === "z" ? (event.shiftKey ? "redo" : "undo") : key === "y" ? "redo" : null;
            if (!action) return;
            event.preventDefault();
            shortcuts.current[action]();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const pixelFromEvent = event => {
        const rect = editCanvas.current.getBoundingClientRect();
        const x = Math.floor((event.clientX - rect.left) * width / rect.width);
        const y = Math.floor((event.clientY - rect.top) * height / rect.height);
        return x >= 0 && y >= 0 && x < width && y < height ? { x, y } : null;
    };

    const floodFill = (startX, startY, value) => {
        const pixels = readFrame(chr, sprite, frame);
        const target = pixels[startY * width + startX];
        if (target === value) return;
        const edit = createEdit();
        const seen = new Uint8Array(width * height);
        const stack = [[startX, startY]];
        while (stack.length) {
            const [x, y] = stack.pop();
            if (x < 0 || y < 0 || x >= width || y >= height || seen[y * width + x]) continue;
            seen[y * width + x] = 1;
            if (pixels[y * width + x] !== target || !locateFramePixel(frame, x, y)) continue;
            setFramePixel(chr, sprite, frame, x, y, value, edit);
            stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }
        commit(finishEdit(chr, edit));
    };

    const paintLine = (from, to, value) => {
        const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
        for (let i = 0; i <= steps; i++) {
            setFramePixel(chr, sprite, frame, Math.round(from.x + (to.x - from.x) * i / steps),
                Math.round(from.y + (to.y - from.y) * i / steps), value, stroke.current.edit);
        }
    };

    const onPointerDown = event => {
        event.preventDefault();
        const point = pixelFromEvent(event);
        if (!point || !locateFramePixel(frame, point.x, point.y)) return;
        const value = event.button === 2 ? secondary : primary;
        if (tool === "picker") {
            (event.button === 2 ? setSecondary : setPrimary)(readFrame(chr, sprite, frame)[point.y * width + point.x]);
        } else if (tool === "fill") {
            floodFill(point.x, point.y, value);
        } else {
            event.currentTarget.setPointerCapture(event.pointerId);
            stroke.current = { edit: createEdit(), last: point, value };
            paintLine(point, point, value);
            setRevision(current => current + 1);
        }
    };

    const onPointerMove = event => {
        const point = pixelFromEvent(event);
        setHover(point);
        if (!stroke.current || !point) return;
        paintLine(stroke.current.last, point, stroke.current.value);
        stroke.current.last = point;
        setRevision(current => current + 1);
    };

    const endStroke = () => {
        if (!stroke.current) return;
        const { edit } = stroke.current;
        stroke.current = null;
        commit(finishEdit(chr, edit));
    };

    const exportSheet = () => {
        const { width: sheetWidth, height: sheetHeight } = sheetSize(sprite);
        const canvas = document.createElement("canvas");
        paintImage(canvas, readSheet(chr, sprite), sheetWidth, sheetHeight, colors);
        canvas.toBlob(blob => FileSaver.saveAs(blob, `${fileSafe(session.name)}-${sprite.id}-sheet.png`));
    };

    const importSheetFile = async file => {
        setConflicts([]);
        try {
            const image = await readImage(file);
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0);
            const indexes = quantizeToPalette(context.getImageData(0, 0, image.width, image.height).data, colors, true);
            const result = importSheet(chr, sprite, image.width, image.height, indexes);
            if (result.conflicts.length) {
                setConflicts(result.conflicts);
                toast.error(`The sheet was not imported: ${result.conflicts.length} pixel${result.conflicts.length === 1 ? "" : "s"} of shared tiles disagree.`);
                return;
            }
            commit(result.edits);
            toast.success(result.edits.length
                ? `Imported the ${sprite.name} sheet: updated ${result.edits.length} tiles across ${editedBankCount(result.edits)} CHR banks.`
                : "The sheet matches the current frames; nothing changed.");
        } catch (error) {
            toast.error(error.message);
        }
    };

    const saveCurrent = asNew => {
        try {
            const entry = saveTileset({ id: asNew ? null : session.id, name: session.name, chr,
                paletteChanges: session.paletteChanges, modifiedTiles });
            setSession(current => ({ ...current, id: entry.id, name: entry.name, dirty: false }));
            toast.success(`Saved "${entry.name}".`);
        } catch (error) {
            console.error("Unable to save tileset:", error);
            toast.error(isQuotaError(error)
                ? "Browser storage is full. Export this tileset from the Tile Editor, or delete unused tilesets and try again."
                : `Unable to save tileset: ${error.message}`);
        }
    };

    const setPaletteColor = color => {
        const offset = spritePaletteOffset(paletteId, subPalette, primary);
        setSession(current => {
            const paletteChanges = { ...current.paletteChanges };
            delete paletteChanges[offset];
            if (color !== applyPaletteChanges(cleanRom, paletteChanges)[offset]) paletteChanges[offset] = color;
            return { ...current, paletteChanges, dirty: true };
        });
    };

    const resetPaletteColor = () => {
        const offset = spritePaletteOffset(paletteId, subPalette, primary);
        setSession(current => {
            const paletteChanges = { ...current.paletteChanges };
            delete paletteChanges[offset];
            return { ...current, paletteChanges, dirty: true };
        });
    };

    if (!cleanRom || !vanillaChr || !session) {
        return (
            <div className="page-heading">
                <p className="eyebrow">SPRITE EDITOR</p>
                <h1>{cleanRom ? "Unsupported ROM" : "Load a ROM first"}</h1>
                <p>
                    {cleanRom
                        ? "The sprite editor needs a vanilla US Zelda II ROM with 128 KB of CHR graphics."
                        : <>The sprite editor reads graphics from your Zelda II ROM. <Link to={`${process.env.PUBLIC_URL}/`}>Load a ROM</Link> to begin.</>}
                </p>
            </div>
        );
    }

    const hoverTarget = hover && locateFramePixel(frame, hover.x, hover.y);
    const hoverCopies = hoverTarget && copyBanks(chr, sprite, hoverTarget.tile);
    const sharedWith = hoverTarget && sprite.frames.filter(entry => entry !== frame && entry.cells.flat().some(cell =>
        cell !== null && ((typeof cell === "number" ? cell : cell.tile) & 0xfe) === (hoverTarget.tile & 0xfe)));
    const sheet = sheetSize(sprite);

    return (
        <div className="tile-editor">
            <div className="page-heading">
                <p className="eyebrow">SPRITE EDITOR</p>
                <h1>Sprite Frames</h1>
                <p>
                    Edit whole animation frames. Changes go to the CHR tiles behind each frame, in every bank that holds a copy.
                    This uses the same tileset as the <Link to={`${process.env.PUBLIC_URL}/tiles`}>Tile Editor</Link>, which also opens,
                    imports and exports tilesets.
                </p>
            </div>

            <section className="tile-panel tileset-bar" aria-label="Tileset">
                <div className="tileset-name">
                    <label htmlFor="sprite-tileset-name">Tileset name</label>
                    <input
                        id="sprite-tileset-name"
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
                </div>
            </section>

            <section className="tile-panel" aria-label="Frames">
                <div className="tile-controls">
                    <div>
                        <label htmlFor="sprite-select">Sprite</label>
                        <select id="sprite-select" value={spriteId} onChange={({ target: { value } }) => {
                            const next = SPRITES.find(entry => entry.id === value);
                            setSpriteId(value);
                            setFrameIndex(0);
                            setPaletteId(next.palette.id);
                            setSubPalette(next.palette.subPalette);
                            setConflicts([]);
                        }}>
                            {SPRITES.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                        </select>
                    </div>
                    <div className="tile-actions">
                        <button onClick={exportSheet}>Export sprite sheet</button>
                        <button onClick={() => sheetInput.current.click()}>Import sprite sheet</button>
                        <input
                            ref={sheetInput}
                            type="file"
                            accept="image/png,image/*"
                            hidden
                            onChange={event => { const [file] = event.target.files; event.target.value = ""; if (file) importSheetFile(file); }}
                        />
                    </div>
                </div>
                <div className="sprite-frames" role="group" aria-label={`${sprite.name} frames`}>
                    {sprite.frames.map((entry, index) => (
                        <FrameThumb
                            key={entry.id}
                            chr={chr}
                            sprite={sprite}
                            frame={entry}
                            colors={colors}
                            revision={revision}
                            active={index === frameIndex}
                            onSelect={() => setFrameIndex(index)}
                        />
                    ))}
                </div>
                <p className="map-hint">
                    Sprite sheets are {sheet.width}×{sheet.height} PNGs with the frames side by side, {width}×{height} pixels each, in this order.
                    An imported sheet must be exactly that size. Its colors are matched to the preview palette, and transparent pixels become color 0.
                    Shaded areas have no sprite and are ignored. Frames share some tiles, so a sheet whose copies of a shared tile disagree is rejected.
                </p>
                {divergent.length > 0 && (
                    <p className="map-hint sprite-warning">
                        CHR bank{divergent.length === 1 ? "" : "s"} {divergent.join(", ")} hold{divergent.length === 1 ? "s" : ""} a different
                        version of some of {sprite.name}'s tiles, so edits here skip {divergent.length === 1 ? "that bank" : "those banks"} for those tiles.
                        Frames are shown from bank {sprite.primaryBank}.
                    </p>
                )}
                {conflicts.length > 0 && (
                    <div className="sprite-conflicts" role="alert">
                        <h4>Sheet not imported: {conflicts.length} conflicting pixel{conflicts.length === 1 ? "" : "s"}</h4>
                        <p className="map-hint">These frames show the same tile pixel in different colors. Make them match and import again.</p>
                        <ul>
                            {conflicts.slice(0, MAX_LISTED_CONFLICTS).map((conflict, index) => <li key={index}>{describeConflict(conflict)}</li>)}
                        </ul>
                        {conflicts.length > MAX_LISTED_CONFLICTS && <p className="map-hint">…and {conflicts.length - MAX_LISTED_CONFLICTS} more.</p>}
                        <button onClick={() => setConflicts([])}>Dismiss</button>
                    </div>
                )}
            </section>

            <div className="tile-workspace sprite-workspace">
                <section className="tile-panel" aria-label="Frame editor">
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
                            aria-label={`${frame.name} frame`}
                            className={`tile-canvas tile-edit-canvas checkered tool-${tool}`}
                            onPointerDown={onPointerDown}
                            onPointerMove={onPointerMove}
                            onPointerUp={endStroke}
                            onPointerCancel={endStroke}
                            onPointerLeave={() => setHover(null)}
                            onContextMenu={event => event.preventDefault()}
                        />
                    </div>
                    <p className="map-hint tile-info">
                        {hoverTarget
                            ? `Tile $${hex(hoverTarget.tile, 2)} pixel (${hoverTarget.x}, ${hoverTarget.y}) · written to bank${hoverCopies.length === 1 ? "" : "s"} ${hoverCopies.join(", ")}` +
                              (sharedWith.length ? ` · also in ${sharedWith.map(entry => entry.name).join(", ")}` : "")
                            : `${frame.name} (animation frame $${hex(frame.animationFrame, 2)}) · Left click paints color ${primary}, right click paints color ${secondary}.`}
                    </p>
                </section>

                <section className="tile-panel" aria-label="Palette">
                    <label htmlFor="sprite-palette">Sprite palette</label>
                    <select id="sprite-palette" value={paletteId} onChange={({ target: { value } }) => { setPaletteId(value); setSubPalette(0); }}>
                        {spritePalettes.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                    </select>
                    <div className="sub-palettes" role="group" aria-label="Sub-palettes">
                        {palette?.palettes.map((entry, index) => (
                            <button key={index} className={subPalette === index ? "active" : ""} aria-pressed={subPalette === index}
                                onClick={() => setSubPalette(index)} title={`Sub-palette ${index}`}>
                                {entry.map((color, i) => (
                                    <span key={i} className={`mini-swatch ${i === 0 ? "transparent" : ""}`}
                                        style={i === 0 ? undefined : { background: nesColorCss(color) }} />
                                ))}
                            </button>
                        ))}
                    </div>
                    <h4>Drawing colors</h4>
                    <div className="paint-colors">
                        {colors.map((color, index) => (
                            <div key={index} className="paint-color">
                                <button
                                    type="button"
                                    className={`tile-swatch ${index === 0 ? "transparent" : ""} ${primary === index ? "primary" : ""} ${secondary === index ? "secondary" : ""}`}
                                    style={index === 0 ? undefined : { background: nesColorCss(color) }}
                                    aria-label={`Color ${index}`}
                                    onClick={() => setPrimary(index)}
                                    onContextMenu={event => { event.preventDefault(); setSecondary(index); }}
                                />
                                <span>{index}{primary === index ? " L" : ""}{secondary === index ? " R" : ""}</span>
                                <span className="map-hint">{index === 0 ? "clear" : `$${hex(color, 2)}`}</span>
                            </div>
                        ))}
                    </div>
                    <p className="map-hint">
                        Color 0 is transparent. Link uses sub-palette 0 in side view. Changing a color affects every sprite using
                        this palette, and shared palette data can affect other areas. Editing West Hyrule sprites 0, sub-palette 0
                        links Link's colors across side-view areas, dark caves, the overworld, lives and falling screens. Colors edited
                        separately override the link. Dark caves no longer tint Link blue when linked.
                    </p>
                    <div className="tile-actions">
                        <button onClick={() => setShowColors(!showColors)} aria-expanded={showColors}>
                            {showColors ? "Hide NES colors" : "Change selected palette color"}
                        </button>
                        {primary !== 0 && session.paletteChanges?.[spritePaletteOffset(paletteId, subPalette, primary)] !== undefined &&
                            <button onClick={resetPaletteColor}>
                                {isLinkedLinkPaletteColor(spritePaletteOffset(paletteId, subPalette, primary)) ? "Use linked color" : "Restore selected color"}
                            </button>}
                    </div>
                    {showColors && <>
                        <p className="map-hint">
                            {primary === 0 ? "Color 0 is transparent; select color 1, 2 or 3." :
                                `Choose an NES color for ${palette?.label}, sub-palette ${subPalette}, color ${primary}.`}
                            {" "}Palette changes are saved with the tileset. Undo and redo apply to pixel edits only.
                        </p>
                        <div className="nes-colors" role="group" aria-label="NES palette colors">
                            {USABLE_NES_COLORS.map(color => (
                                <button key={color} type="button" className={`tile-swatch ${colors[primary] === color ? "primary" : ""}`}
                                    style={{ background: nesColorCss(color) }} title={`$${hex(color, 2)}`}
                                    aria-label={`NES color $${hex(color, 2)}`} disabled={primary === 0}
                                    onClick={() => setPaletteColor(color)} />
                            ))}
                        </div>
                    </>}
                </section>
            </div>
        </div>
    );
};

export default SpriteEditor;
