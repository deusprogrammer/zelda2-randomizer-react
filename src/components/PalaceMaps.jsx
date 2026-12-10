import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { drawMap } from "../lib/zelda2/Z2Utils";
import { PALACES } from "../lib/zelda2/Z2PalaceGraph";
import { layoutPalaceMap, renderSideViewRoom } from "../lib/zelda2/Z2PalaceMap";

const BASE = process.env.PUBLIC_URL;
const ROOM_WIDTH = 1024;
const ROOM_HEIGHT = 208;
const GAP_X = 96;
const GAP_Y = 64;
const ZOOMS = [0.125, 0.25, 0.5, 1];
const DIRECTION_NAMES = { L: "left", R: "right", U: "elevator up", D: "elevator down", FALL: "pit" };

const toDataUrl = ({ width, height, pixels }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const image = context.createImageData(width, height);
    image.data.set(pixels);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
};

// Where a connection leaves its room: the side it uses, or the bottom/top for pits and elevators.
const anchor = (room, direction, outgoing) => {
    const x = room.col * (ROOM_WIDTH + GAP_X);
    const y = room.row * (ROOM_HEIGHT + GAP_Y);
    const side = outgoing ? direction : { L: "R", R: "L", U: "D", D: "U", FALL: "U" }[direction];
    if (side === "L") return [x, y + ROOM_HEIGHT / 2];
    if (side === "R") return [x + ROOM_WIDTH, y + ROOM_HEIGHT / 2];
    if (side === "U") return [x + ROOM_WIDTH / 2, y];
    return [x + ROOM_WIDTH / 2, y + ROOM_HEIGHT];
};

function PalaceMap({ romData, palace, zoom, entities }) {
    const { graphics, backMaps, sideViewMaps } = romData;
    const levels = sideViewMaps?.[palace.mapSet];
    const [images, setImages] = useState({});
    const layout = useMemo(() => {
        const buffers = new Map();
        const render = level => {
            if (!buffers.has(level)) buffers.set(level, drawMap(level, backMaps, -1, graphics));
            return buffers.get(level);
        };
        return { ...layoutPalaceMap(levels, palace.entrance, render), render };
    }, [levels, palace, backMaps, graphics]);

    // Rooms are rendered a few at a time so the page stays responsive.
    useEffect(() => {
        setImages({});
        if (!graphics) return undefined;
        let cancelled = false;
        const queue = layout.rooms.map(room => room.mapNumber);
        const work = () => {
            if (cancelled || !queue.length) return;
            const batch = queue.splice(0, 4);
            const rendered = {};
            batch.forEach(mapNumber => {
                const level = levels[mapNumber];
                try {
                    rendered[mapNumber] = toDataUrl(renderSideViewRoom(graphics, level, layout.render(level),
                        palace.id, { entities }));
                } catch (error) {
                    console.error(`Unable to render ${palace.id} room ${mapNumber}:`, error);
                }
            });
            setImages(current => ({ ...current, ...rendered }));
            setTimeout(work, 0);
        };
        const timer = setTimeout(work, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [layout, levels, graphics, palace, entities]);

    const at = Object.fromEntries(layout.rooms.map(room => [room.mapNumber, room]));
    const width = layout.cols * (ROOM_WIDTH + GAP_X) - GAP_X;
    const height = layout.rows * (ROOM_HEIGHT + GAP_Y) - GAP_Y;
    // A two-way connection is drawn once.
    const lines = layout.edges.filter(edge => !edge.twoWay || edge.from < edge.to ||
        !layout.edges.some(other => other.from === edge.to && other.to === edge.from && other.twoWay));
    const misplaced = layout.edges.filter(edge => !edge.adjacent).length;

    return <>
        <p className="map-hint">
            {layout.rooms.length} rooms. Solid lines join neighbouring rooms; orange lines are connections that could not
            be drawn side by side. Arrows mark one-way exits (pits, and exits with no matching way back).
            {misplaced > 0 && ` ${misplaced} connection${misplaced === 1 ? "" : "s"} drawn long.`} Click a room to open it.
        </p>
        <div className="palace-map-scroll">
            <div className="palace-map" style={{ width: width * zoom, height: height * zoom }}>
                <svg className="palace-map-lines" width={width * zoom} height={height * zoom}
                    viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
                    <defs>
                        <marker id={`arrow-${palace.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6"
                            markerHeight="6" orient="auto-start-reverse">
                            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
                        </marker>
                    </defs>
                    {lines.map(edge => {
                        const [x1, y1] = anchor(at[edge.from], edge.direction, true);
                        const [x2, y2] = anchor(at[edge.to], edge.direction, false);
                        return <line key={`${edge.from}-${edge.slot}`} x1={x1} y1={y1} x2={x2} y2={y2}
                            className={edge.adjacent ? "adjacent" : "long"}
                            strokeDasharray={edge.direction === "FALL" ? "24 16" : undefined}
                            markerEnd={edge.twoWay ? undefined : `url(#arrow-${palace.id})`}>
                            <title>{`${edge.from} → ${edge.to} (${DIRECTION_NAMES[edge.direction]})`}</title>
                        </line>;
                    })}
                </svg>
                {layout.rooms.map(room => {
                    const level = levels[room.mapNumber];
                    const roomWidth = 16 * 16 * (level.header.widthOfLevelInScreens + 1);
                    const exits = layout.edges.filter(edge => edge.from === room.mapNumber)
                        .map(edge => `${DIRECTION_NAMES[edge.direction]} → ${edge.to}`).join(", ");
                    return <Link key={room.mapNumber} className="palace-map-room"
                        to={`${BASE}/maps/${palace.mapSet}/${room.mapNumber}${palace.mapSet === 7 ? "" : `?palace=${palace.id}`}`}
                        title={`Room ${room.mapNumber}${room.mapNumber === palace.entrance ? " (entrance)" : ""}` +
                            (exits ? `: ${exits}` : "")}
                        style={{
                            left: room.col * (ROOM_WIDTH + GAP_X) * zoom,
                            top: room.row * (ROOM_HEIGHT + GAP_Y) * zoom,
                            width: roomWidth * zoom,
                            height: ROOM_HEIGHT * zoom
                        }}>
                        {images[room.mapNumber] ? <img src={images[room.mapNumber]} alt={`Room ${room.mapNumber}`} /> :
                            <span className="palace-map-loading" />}
                        <span className={`palace-map-label${room.mapNumber === palace.entrance ? " entrance" : ""}`}>
                            {room.mapNumber}{room.mapNumber === palace.entrance && " · entrance"}
                        </span>
                    </Link>;
                })}
            </div>
        </div>
    </>;
}

export default function PalaceMaps({ romData }) {
    const [palaceId, setPalaceId] = useState(PALACES[0].id);
    const [zoom, setZoom] = useState(0.25);
    const [entities, setEntities] = useState(true);
    const palace = PALACES.find(candidate => candidate.id === palaceId);

    if (!romData?.sideViewMaps) return null;
    return <section className="palace-maps" aria-label="Palace maps">
        <div className="palace-tabs" role="tablist" aria-label="Palace">
            {PALACES.map(candidate => <button key={candidate.id} type="button" role="tab"
                aria-selected={candidate.id === palaceId} className={candidate.id === palaceId ? "active" : undefined}
                onClick={() => setPalaceId(candidate.id)}>{candidate.id}</button>)}
        </div>
        <div className="map-toolbar">
            <strong>{palace.name}</strong>
            <label>Zoom{" "}
                <select value={zoom} onChange={event => setZoom(Number(event.target.value))}>
                    {ZOOMS.map(value => <option key={value} value={value}>{value * 100}%</option>)}
                </select>
            </label>
            <label className="toggle-control">
                <input type="checkbox" checked={entities} onChange={event => setEntities(event.target.checked)} />
                Enemies, items, doors and elevators
            </label>
            {!romData.graphics && <span className="muted">ROM graphics are unavailable.</span>}
        </div>
        <PalaceMap romData={romData} palace={palace} zoom={zoom} entities={entities} />
    </section>;
}
