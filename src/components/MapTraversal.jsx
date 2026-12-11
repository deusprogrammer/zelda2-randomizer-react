import { useEffect, useMemo, useRef, useState } from "react";
import { useAtom } from "jotai";
import { romAtom } from "../atoms/rom.atom";
import { drawMap } from "../lib/zelda2/Z2Utils";
import { analyzeSideViewRoom, compareWithRoomMeta, findSideViewFallArrivals, TRAVERSAL_ASSUMPTIONS } from "../lib/zelda2/Z2Traversal";
import { getPalaceMarkers, PALACES, readScreenPresence } from "../lib/zelda2/Z2PalaceGraph";
import rooms from "../lib/zelda2/templates/z2-rooms.meta";

const CELL = 8;
const STATUS_LABELS = {
    match: "Matches",
    fairy: "Matches + Fairy",
    differs: "Differs",
    missing: "Not found",
    new: "Not in hand data"
};
const bufferCache = new WeakMap();

const renderLevel = (level, backMaps, graphics) => {
    let byGraphics = bufferCache.get(level);
    if (!byGraphics) bufferCache.set(level, byGraphics = new Map());
    if (!byGraphics.has(graphics)) byGraphics.set(graphics, drawMap(level, backMaps, -1, graphics));
    return byGraphics.get(graphics);
};

const cellColor = cell => cell.door ? "#eed36f" : cell.lava ? "#dd4e43" : cell.breakable ? "#956ac7" :
    cell.crumble ? "#b08a5a" : cell.elevator ? "#5aa0d8" : cell.item ? "#49b38c" : cell.solid ? "#c8d2dc" : "#10151b";

function ReachabilityPreview({ analysis }) {
    const canvas = useRef(null);
    const [entrance, setEntrance] = useState(analysis.entrances[0]);
    const [abilities, setAbilities] = useState([]);
    const selected = analysis.entrances.includes(entrance) ? entrance : analysis.entrances[0];
    const result = useMemo(() => selected ? analysis.explore(selected, abilities) : null,
        [analysis, selected, abilities]);
    const { grid } = analysis;

    useEffect(() => {
        const context = canvas.current?.getContext("2d");
        if (!context) return;
        context.clearRect(0, 0, grid.width * CELL, grid.height * CELL);
        grid.cells.forEach((cell, key) => {
            const x = (key % grid.width) * CELL;
            const y = Math.floor(key / grid.width) * CELL;
            context.fillStyle = result?.open?.has(key) ? "#2c2440" : cellColor(cell);
            context.fillRect(x, y, CELL, CELL);
            if (result?.fairyCells?.has(key) && !result.cells.has(key)) {
                context.fillStyle = "rgba(240, 130, 220, 0.45)";
                context.fillRect(x, y, CELL, CELL);
            }
            if (result?.cells.has(key)) {
                context.fillStyle = "rgba(90, 220, 140, 0.55)";
                context.fillRect(x, y, CELL, CELL);
            }
        });
    }, [grid, result]);

    if (!selected) return null;
    const toggle = literal => setAbilities(current => current.includes(literal) ?
        current.filter(value => value !== literal) : analysis.literals.filter(value => value === literal || current.includes(value)));

    return (
        <div className="traversal-preview">
            <div className="traversal-controls">
                <label>Start from
                    <select value={selected} onChange={event => setEntrance(event.target.value)}>
                        {analysis.entrances.map(value => <option key={value}>{value}</option>)}
                    </select>
                </label>
                {analysis.literals.map(literal => <label key={literal} className="toggle-control">
                    <input type="checkbox" checked={abilities.includes(literal)} onChange={() => toggle(literal)} />{literal}
                </label>)}
            </div>
            <div className="traversal-canvas-scroll" tabIndex={0} aria-label="Scrollable reachability preview">
                <canvas ref={canvas} width={grid.width * CELL} height={grid.height * CELL}
                    aria-label={`Cells Link can reach from ${selected}${abilities.length ? ` with ${abilities.join(", ")}` : ""}`} />
            </div>
            <p className="map-hint">
                <span className="traversal-swatch link" /> Link&apos;s body
                <span className="traversal-swatch fairy" /> Fairy only
                <span className="traversal-swatch broken" /> Broken blocks
                <span className="traversal-reached">Reached: {[...result.reached].filter(target => target !== selected).join(", ") || "nothing"}</span>
            </p>
        </div>
    );
}

export default function MapTraversal({ level, mapSet, mapNumber }) {
    const [romData] = useAtom(romAtom);
    const [state, setState] = useState({ status: "running" });
    const graphics = romData?.graphics;
    const backMaps = romData?.backMaps;
    const levels = romData?.sideViewMaps?.[mapSet];
    const rawBytes = romData?.rawBytes;
    const palaceRoom = PALACES.some(palace => palace.mapSet === mapSet);
    const meta = rooms[`${mapSet}:${mapNumber}`] || null;

    useEffect(() => {
        let cancelled = false;
        setState({ status: "running" });
        // Analysis can take up to a second on large breakable rooms, so let the map paint first.
        const timer = setTimeout(() => {
            const roomStarted = performance.now();
            let finished = false;
            console.info(`[Room analysis] Started ${mapSet}:${mapNumber} (no persistent traversal cache).`);
            try {
                const render = target => renderLevel(target, backMaps, graphics);
                const fallArrivals = levels?.[mapNumber] === level ? findSideViewFallArrivals(levels, mapNumber, render) : [];
                const started = performance.now();
                // Palace rooms use the ROM's starting door/item state and crystal/boss targets.
                const analysis = analyzeSideViewRoom(level, render(level), graphics, palaceRoom ? {
                    fallArrivals, markers: getPalaceMarkers(level), presence: readScreenPresence(rawBytes, mapSet, mapNumber)
                } : { fallArrivals });
                finished = true;
                if (!cancelled) setState({ status: "done", analysis, elapsed: performance.now() - started });
            } catch (error) {
                console.error("Unable to analyze room traversal:", error);
                if (!cancelled) setState({ status: "error", error: error.message });
            } finally {
                console.info(`[Room analysis] ${finished ? "Finished" : "Failed"} ${mapSet}:${mapNumber} in ${Math.round(performance.now() - roomStarted)} ms.`);
            }
        }, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [level, levels, mapSet, mapNumber, backMaps, graphics, rawBytes, palaceRoom]);

    const comparison = useMemo(() => state.analysis && meta ? compareWithRoomMeta(state.analysis, meta) : [],
        [state.analysis, meta]);
    const metaStatus = useMemo(() => new Map(comparison.map(row => [`${row.from}->${row.to}`, row])), [comparison]);

    return (
        <section className="map-panel traversal-panel" aria-label="Room traversal">
            <h2>Traversal</h2>
            <p className="map-hint">Requirements to move between this room&apos;s entrances, exits and items, using the
                overworld syntax: <code>|</code> means or, <code>&amp;</code> means and, and an empty list needs nothing.</p>
            {state.status === "running" && <p role="status">Analyzing room…</p>}
            {state.status === "error" && <p role="alert" className="graphics-error">Traversal analysis failed: {state.error}</p>}
            {state.status === "done" && <>
                {state.analysis.connections.length === 0 && !comparison.some(row => row.status === "missing") ?
                    <p>No connections were found between this room&apos;s exits.</p> : (
                    <div className="table-scroll">
                        <table className="traversal-table">
                            <thead><tr><th>From</th><th>To</th><th>Requirements</th>{meta && <th>Hand data</th>}</tr></thead>
                            <tbody>
                                {state.analysis.connections.map(connection => {
                                    const key = `${connection.from}->${connection.to}`;
                                    const row = metaStatus.get(key) || metaStatus.get(`${connection.to}->${connection.from}`);
                                    return <tr key={key}>
                                        <td>{connection.from}</td>
                                        <td>{connection.to}</td>
                                        <td><code>{JSON.stringify(connection.requirements)}</code></td>
                                        {meta && <td className={`traversal-status ${row?.status || "new"}`}>
                                            {STATUS_LABELS[row?.status || "new"]}
                                            {row?.expected && row.status !== "match" && <> <code>{JSON.stringify(row.expected)}</code></>}
                                        </td>}
                                    </tr>;
                                })}
                                {comparison.filter(row => row.status === "missing").map(row => <tr key={`missing-${row.from}-${row.to}`}>
                                    <td>{row.from}</td><td>{row.to}</td><td>Unreachable</td>
                                    <td className="traversal-status missing">{STATUS_LABELS.missing} <code>{JSON.stringify(row.expected)}</code></td>
                                </tr>)}
                            </tbody>
                        </table>
                    </div>
                )}
                {state.analysis.unreachable.length > 0 && <p className="map-hint">
                    Unreachable: {state.analysis.unreachable.map(({ from, to }) => `${from} → ${to}`).join(", ")}
                </p>}
                <ReachabilityPreview key={`${mapSet}:${mapNumber}`} analysis={state.analysis} />
                <details className="traversal-assumptions">
                    <summary>Assumptions ({TRAVERSAL_ASSUMPTIONS.length}) · analyzed in {Math.round(state.elapsed)} ms</summary>
                    <ul>{TRAVERSAL_ASSUMPTIONS.map(text => <li key={text}>{text}</li>)}</ul>
                </details>
            </>}
        </section>
    );
}
