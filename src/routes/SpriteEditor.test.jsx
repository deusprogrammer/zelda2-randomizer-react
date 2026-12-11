import { fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import { cleanRomAtom } from "../atoms/rom.atom";
import { tileEditorSessionAtom } from "../atoms/tileset.atom";
import { CHR_OFFSET, CHR_SIZE, spritePaletteOffset } from "../lib/zelda2/Z2Tiles";
import { loadTileset, listTilesets } from "../lib/zelda2/Z2TilesetStorage";
import SpriteEditor from "./SpriteEditor";

test("edits and restores a saved sprite palette without allowing transparency to change", () => {
    localStorage.clear();
    const rom = new Uint8Array(CHR_OFFSET + CHR_SIZE);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x10]);
    const offset = spritePaletteOffset("side-1-sprite-0", 0, 1);
    rom[offset] = 0x18;
    const previousImageData = global.ImageData;
    global.ImageData = class { constructor(width, height) { this.data = new Uint8ClampedArray(width * height * 4); } };
    const context = { putImageData: jest.fn(), clearRect: jest.fn(), drawImage: jest.fn(), fillRect: jest.fn(),
        beginPath: jest.fn(), moveTo: jest.fn(), lineTo: jest.fn(), stroke: jest.fn() };
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
    const { unmount } = render(<Provider initialValues={[
        [cleanRomAtom, rom], [tileEditorSessionAtom, { chr: new Uint8Array(CHR_SIZE), id: null, name: "Palette", dirty: false }]
    ]}><MemoryRouter><SpriteEditor /></MemoryRouter></Provider>);

    expect(screen.getByText(/Changing a color affects every sprite/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change selected palette color" }));
    fireEvent.click(screen.getByRole("button", { name: "NES color $21" }));
    expect(within(screen.getByRole("region", { name: "Palette" })).getByText("$21")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(loadTileset(listTilesets()[0].id).paletteChanges).toEqual({ [offset]: 0x21 });

    fireEvent.change(screen.getByLabelText("Sprite palette"), { target: { value: "side-2-sprite-2" } });
    expect(within(screen.getByRole("region", { name: "Palette" })).getByText("$21")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "NES color $18" }));
    fireEvent.click(screen.getByRole("button", { name: "Use linked color" }));
    expect(within(screen.getByRole("region", { name: "Palette" })).getByText("$21")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Sprite palette"), { target: { value: "lives-sprite" } });
    expect(within(screen.getByRole("region", { name: "Palette" })).getByText("$21")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "NES color $18" }));
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(loadTileset(listTilesets()[0].id).paletteChanges).toEqual({
        [offset]: 0x21, [spritePaletteOffset("lives-sprite", 0, 1)]: 0x18
    });
    fireEvent.click(screen.getByRole("button", { name: "Use linked color" }));
    expect(within(screen.getByRole("region", { name: "Palette" })).getByText("$21")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Sprite palette"), { target: { value: "side-1-sprite-0" } });
    fireEvent.click(screen.getByRole("button", { name: "Color 0" }));
    expect(screen.getByRole("button", { name: "NES color $21" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Color 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Restore selected color" }));
    fireEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
    expect(loadTileset(listTilesets()[0].id).paletteChanges).toBeUndefined();
    unmount();
    jest.restoreAllMocks();
    global.ImageData = previousImageData;
    localStorage.clear();
});
