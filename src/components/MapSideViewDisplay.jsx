import { useCallback, useMemo, useState } from "react";
import { useAtom } from "jotai";
import { useNavigate, useSearchParams } from "react-router-dom";
import { romAtom } from "../atoms/rom.atom";
import { drawMap, getSideViewFallExits } from "../lib/zelda2/Z2Utils";
import { createSideViewAtlas, getSideViewTileCode } from "../lib/zelda2/Z2Graphics";
import { GraphicsControls, tileStyle, useTileAtlas } from "./RomGraphics";
import { ENEMY_SPAWN_Y } from "../lib/zelda2/Z2Enemies";
import { createSideViewSpriteLayer, describeEntity, getSideViewEntities } from "../lib/zelda2/Z2Sprites";

const EMPTY_ENEMIES = [];

export default function MapSideViewDisplay({ level, steps, enemyData }) {
    const navigate = useNavigate();
    const [search, setSearch] = useSearchParams();
    const [sprites, setSprites] = useState(true);
    const [entitiesVisible, setEntitiesVisible] = useState(true);
    const [boundsVisible, setBoundsVisible] = useState(true);
    const [romData] = useAtom(romAtom);
    const graphics = romData?.graphics;
    const { exits, mapSetNumber: mapSet, header } = level;
    const palaceOptions = mapSet === 6 ? ["P3", "P4", "P6"] : ["P1", "P2", "P5"];
    const palace = palaceOptions.includes(search.get("palace")) ? search.get("palace") : palaceOptions[0];
    const build = useCallback(() => createSideViewAtlas(graphics, level, palace), [graphics, level, palace]);
    const atlas = useTileAtlas(graphics, build);
    const showSprites = sprites && !!atlas.url;
    const width = 16 * (header.widthOfLevelInScreens + 1);
    const backMaps = romData?.backMaps;
    const fullMapBuffer = useMemo(() => drawMap(level, backMaps, -1, graphics), [level, backMaps, graphics]);
    const mapBuffer = useMemo(() => steps < 0 ? fullMapBuffer : drawMap(level, backMaps, steps, graphics),
        [level, backMaps, steps, graphics, fullMapBuffer]);
    const fallExits = getSideViewFallExits(level, fullMapBuffer);
    const hasElevator = fullMapBuffer.some(block => block?.name === "elevator");
    const enemies = enemyData?.enemies || level.enemyData?.enemies || EMPTY_ENEMIES;
    const scene = useMemo(() => getSideViewEntities(graphics, level, enemies, steps, palace),
        [graphics, level, enemies, steps, palace]);
    const buildEntities = useCallback(() =>
        createSideViewSpriteLayer(graphics, scene.context, scene.entities, width * 16),
    [graphics, scene, width]);
    const entityAtlas = useTileAtlas(graphics, buildEntities);
    const showEntityArt = showSprites && entitiesVisible && !!entityAtlas.url;
    const entityNotices = [...new Set(scene.entities.filter(entity => entity.reason)
        .map(entity => `${entity.name}: ${entity.reason}`))];
    let unsupported = new Set();
    const blocks = mapBuffer.map((block, index) => {
        // drawMap's logical buffer is always 64 tiles wide, even for shorter rooms.
        const x = index % 64;
        const y = Math.floor(index / 64);
        if (x >= width) return null;
        const cellEnemies = enemies.filter(({ x: ex, y: ey }) => ex === x && y === (ENEMY_SPAWN_Y[ey & 7] - 32) / 16);
        const enemy = entitiesVisible && cellEnemies.length > 0;
        let terrain = block;
        while (terrain && "spriteUnderlay" in terrain) terrain = terrain.spriteUnderlay;
        const code = showSprites ? getSideViewTileCode(graphics, level, terrain, x, y) : null;
        if (showSprites && code === null && block) unsupported.add(block.name || "Unnamed object");
        let backgroundColor = "#10151b";
        if (block && !block.clear) {
            backgroundColor = block.locked ? "#eed36f" : block.breakable ? "#956ac7" :
                block.solid ? "#c8d2dc" : block.name === "lava" ? "#dd4e43" :
                    block.collectable ? "#49b38c" : "#6a7a89";
        }
        return <div key={index}
            className={`side-view-block${enemy && boundsVisible ? " enemy-marker" : ""}${showSprites && code === null ? " diagnostic-marker" : ""}`}
            title={`${block?.name || "Empty"} (${x}, ${y})${enemy ? ` / ${cellEnemies.map(e => e.name).join(", ")}` : ""}`}
            style={{ backgroundColor, ...(showSprites ? tileStyle(atlas.url, code) : {}) }} />;
    });
    const exitButton = (direction, label, exit = exits[`${direction}Exit`], title) => {
        const disabled = exit.mapNumber === 63 || (exit.mapNumber === 0 && exit.xCoord === 0) ||
            (direction === "up" && fallExits.length > 0 && !hasElevator);
        return <button disabled={disabled} onClick={() =>
            navigate(`${process.env.PUBLIC_URL}/maps/${mapSet}/${exit.mapNumber}${search.toString() ? `?${search}` : ""}`)}
            title={title} className={`exit-${direction}`}>{label}</button>;
    };

    return (
        <section className="map-panel" aria-label="Side-view map">
            <GraphicsControls sprites={sprites} onChange={setSprites} available={!!graphics} error={atlas.error} />
            <div className="map-toolbar">
                <label className="toggle-control"><input type="checkbox" checked={entitiesVisible}
                    onChange={event => setEntitiesVisible(event.target.checked)} />Enemies and items</label>
                <label className="toggle-control"><input type="checkbox" checked={boundsVisible}
                    onChange={event => setBoundsVisible(event.target.checked)} />Entity outlines</label>
                {entityAtlas.error && <span role="alert" className="graphics-error">
                    Entity graphics unavailable: {entityAtlas.error}. Position markers remain available.
                </span>}
            </div>
            {(mapSet === 5 || mapSet === 6) && (
                <label className="palace-picker">Palace appearance
                    <select value={palace} onChange={event => {
                        const next = new URLSearchParams(search);
                        next.set("palace", event.target.value);
                        setSearch(next, { replace: true });
                    }}>{palaceOptions.map(value => <option key={value}>{value}</option>)}</select>
                </label>
            )}
            <p className="map-hint">ROM sprites show static poses, not live emulation. Gold marks enemy spawn positions; purple marks items and object-generated sprites.
                Hover or focus an outline to inspect it. Statues use the room artwork. Elevators show their initial position.</p>
            {showSprites && unsupported.size > 0 && <p className="graphics-notice" role="status">
                Diagnostic markers retained for: {[...unsupported].join(", ")}.
            </p>}
            {showSprites && entitiesVisible && entityNotices.length > 0 && <details className="graphics-notice">
                <summary>Entities using diagnostic markers ({entityNotices.length})</summary>
                <ul>{entityNotices.map(notice => <li key={notice}>{notice}</li>)}</ul>
            </details>}
            {entitiesVisible && <details className="entity-inspector">
                <summary>Room entities ({scene.entities.length})</summary>
                <ul>{scene.entities.map(entity => <li key={entity.key}>{describeEntity(entity)}</li>)}</ul>
            </details>}
            <div className="map-scroll" tabIndex={0} aria-label="Scrollable side-view room">
                <div className="side-view-map-grid" style={{ "--room-width": `${width * 16}px` }}>
                    {exitButton("up", "Up")}
                    {exitButton("left", "Left")}
                    <div className={`side-view${showSprites ? " rom-tiles" : ""}`}
                        style={{ gridTemplateColumns: `repeat(${width}, 16px)` }}>
                        {blocks}
                        {showEntityArt && <img className="entity-art" src={entityAtlas.url} alt="" aria-hidden="true" />}
                        {entitiesVisible && <div className="entity-overlay" aria-label="Room entity positions">
                            {scene.entities.map(entity => {
                                const description = describeEntity(entity);
                                return <span key={entity.key} role="img" tabIndex={0} title={description} aria-label={description}
                                    className={`entity-position ${entity.kind === "enemy" ? "enemy-position" : "object-position"}${boundsVisible || !entity.parts ? " outlined" : ""}${entity.reason ? " unresolved" : ""}`}
                                    style={{ left: entity.x, top: entity.y, width: 16, height: 16 }} />;
                            })}
                        </div>}
                    </div>
                    {exitButton("right", "Right")}
                    {fallExits.length === 0 ? exitButton("down", "Down") : (
                        <div className="exit-down fall-exits">
                            {hasElevator && exitButton("down", "Down")}
                            {fallExits.map(exit => <span key={exit.screen}>
                                {exitButton("down", fallExits.length === 1 && !hasElevator ? "Down" :
                                    `Down (fall, screen ${exit.screen + 1})`, exit,
                                `Fall through screen ${exit.screen + 1} to room ${exit.mapNumber} (destination screen ${exit.xCoord + 1})`)}
                            </span>)}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
