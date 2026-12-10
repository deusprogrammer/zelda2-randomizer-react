import { useCallback, useMemo, useState } from "react";
import { useAtom } from "jotai";
import { useNavigate } from "react-router";
import { romAtom } from "../atoms/rom.atom";
import { explore, OVERWORLD_SPRITE_SYMBOLS } from "../lib/zelda2/Z2Utils";
import { createOverworldAtlas } from "../lib/zelda2/Z2Graphics";
import { GraphicsControls, tileStyle, useTileAtlas } from "./RomGraphics";

export default function MapDisplay({ maps, overworld: { locations, spriteMap, worldNumber }, terrainCells, mountainBorders }) {
    const [selectedSquare, setSelectedSquare] = useState(null);
    const [sprites, setSprites] = useState(true);
    const [romData] = useAtom(romAtom);
    const graphics = romData?.graphics;
    const build = useCallback(() => createOverworldAtlas(graphics), [graphics]);
    const atlas = useTileAtlas(graphics, build);
    const showSprites = sprites && !!atlas.url;
    const navigate = useNavigate();
    const locationIndex = useMemo(() => new Map(Object.entries(locations).map(([id, location]) =>
        [`${location.x},${location.y - 30}`, { id, ...location }])), [locations]);
    const borders = useMemo(() => new Set((mountainBorders || []).map(({ x, y }) => `${x},${y - 30}`)), [mountainBorders]);

    const mapBlocks = [];
    let index = 0;
    for (const sprite of spriteMap) {
        for (let j = 0; j <= sprite.length; j++, index++) {
            const x = index % 64;
            const y = Math.floor(index / 64);
            const key = `${x},${y}`;
            const location = locationIndex.get(key);
            const symbol = OVERWORLD_SPRITE_SYMBOLS[sprite.type];
            const { name = "Unknown", c = "?", color = "white", backgroundColor = "#424853" } = symbol || {};
            let mapSet = location?.mapSet;
            if (location) {
                if (mapSet === 0 && location.continent === 0) mapSet = worldNumber;
                else if (mapSet === 1 || mapSet === 2) mapSet = 4;
                else if (mapSet > 2) mapSet += 2;
            }
            const locationName = location?.connector
                ? `${location.transport.toLowerCase().replace("_", " ")} to ${location.destinationName}`
                : location?.locationKey || location?.id || name;
            const select = () => setSelectedSquare({
                id: location?.id || "", name: locationName, x, y: y + 30,
                isolationZone: terrainCells?.[y]?.[x]?.isolationZone || 0,
                items: location && !location.connector ? explore(maps, mapSet, location.mapNumber) : []
            });
            const openLocation = () => {
                if (location.connector) {
                    select();
                    return;
                }
                const palace = location.locationKey || location.id;
                const query = /^P[1-6]$/.test(palace) ? `?palace=${palace}` : "";
                navigate(`${process.env.PUBLIC_URL}/maps/${mapSet}/${location.mapNumber}${query}`);
            };
            const Tag = location ? "button" : "div";
            mapBlocks.push(
                <Tag key={key} type={location ? "button" : undefined}
                    className={`map-square${location ? " map-location" : ""}`}
                    title={`${locationName} (${x}, ${y + 30})`}
                    aria-label={location ? `${locationName} (${x}, ${y + 30})` : undefined}
                    style={{
                        color, backgroundColor,
                        ...(showSprites && symbol ? tileStyle(atlas.url, sprite.type) : {}),
                        ...(borders.has(key) ? { boxShadow: "inset 0 0 0 1px yellow" } : {})
                    }}
                    onClick={location ? openLocation : undefined}
                    onFocus={select} onBlur={() => setSelectedSquare(null)}
                    onMouseEnter={select} onMouseLeave={() => setSelectedSquare(null)}>
                    {showSprites && symbol ? null : c}
                </Tag>
            );
        }
    }

    return (
        <section className="map-panel" aria-label="Overworld map">
            <GraphicsControls sprites={sprites} onChange={setSprites} available={!!graphics} error={atlas.error} />
            <p className="map-hint">Outlined tiles are locations. Select one to explore its side-view rooms.</p>
            {selectedSquare && (
                <div className="map-tooltip" role="status">
                    <strong>{selectedSquare.name}</strong> ({selectedSquare.x}, {selectedSquare.y}) / Zone {selectedSquare.isolationZone}
                    {selectedSquare.items.filter(item => (item.number >= 0 && item.number <= 7) ||
                        (item.number >= 14 && item.number <= 15) || (item.number >= 19 && item.number <= 21))
                        .map((item, i) => <div key={i}>{item.name}</div>)}
                </div>
            )}
            <div className="map-scroll" tabIndex={0} aria-label="Scrollable overworld">
                <div className={`map-container${showSprites ? " rom-tiles" : ""}`}>{mapBlocks}</div>
            </div>
        </section>
    );
}
