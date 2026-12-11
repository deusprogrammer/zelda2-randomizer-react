import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";

import { listTilesets, parseTilesetFile, saveTileset, isQuotaError } from "../lib/zelda2/Z2TilesetStorage";

export const VANILLA_TILESET = "";
export const IMPORTED_TILESET = "imported";

/**
 * Chooses the graphics for generated ROMs: the ROM's own tiles, a saved tileset, or a file.
 */
const TilesetPicker = ({ value, onChange, imported, onImport, disabled }) => {
    const [library, setLibrary] = useState(listTilesets);
    const fileInput = useRef(null);

    const importFile = file => {
        const reader = new FileReader();
        reader.addEventListener("load", () => {
            try {
                const tileset = parseTilesetFile(file.name, new Uint8Array(reader.result));
                onImport(tileset);
                onChange(IMPORTED_TILESET);
            } catch (error) {
                toast.error(error.message);
            }
        });
        reader.addEventListener("error", () => toast.error("Unable to read this tileset file."));
        reader.readAsArrayBuffer(file);
    };

    const saveImported = () => {
        try {
            const entry = saveTileset({ name: imported.name, chr: imported.chr, paletteChanges: imported.paletteChanges });
            setLibrary(listTilesets());
            onChange(entry.id);
            toast.success(`Saved "${entry.name}" to this browser.`);
        } catch (error) {
            toast.error(isQuotaError(error) ? "Browser storage is full. Delete unused tilesets in the Tile Editor." : error.message);
        }
    };

    return (
        <div className="tileset-picker">
            <select
                id="tileset-option"
                disabled={disabled}
                value={value}
                onFocus={() => setLibrary(listTilesets())}
                onChange={({ target: { value: next } }) => onChange(next)}
            >
                <option value={VANILLA_TILESET}>Original graphics</option>
                {library.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                {imported && <option value={IMPORTED_TILESET}>{imported.name} (imported file)</option>}
            </select>
            <button type="button" disabled={disabled} onClick={() => fileInput.current.click()}>Import tileset file</button>
            {value === IMPORTED_TILESET && imported && <button type="button" disabled={disabled} onClick={saveImported}>Save to browser</button>}
            <Link to={`${process.env.PUBLIC_URL}/tiles`}>Open Tile Editor</Link>
            <input
                ref={fileInput}
                type="file"
                accept=".json,.chr,.nes"
                hidden
                onChange={event => { const [file] = event.target.files; event.target.value = ""; if (file) importFile(file); }}
            />
        </div>
    );
};

export default TilesetPicker;
