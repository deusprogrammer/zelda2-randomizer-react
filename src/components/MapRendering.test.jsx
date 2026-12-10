import { fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "jotai";
import { MemoryRouter, useLocation } from "react-router-dom";
import { romAtom } from "../atoms/rom.atom";
import { extractGraphics } from "../lib/zelda2/Z2Graphics";
import MapDisplay from "./MapDisplay";
import MapSideViewDisplay from "./MapSideViewDisplay";

jest.mock("./RomGraphics", () => ({
    ...jest.requireActual("./RomGraphics"),
    useTileAtlas: graphics => ({ url: graphics ? "data:image/png;base64,test" : null, error: null })
}));

const Position = () => {
    const { pathname, search } = useLocation();
    return <div aria-label="Current route">{pathname}{search}</div>;
};
const renderMap = (component, romData = null, path = "/") => render(
    <Provider initialValues={[[romAtom, romData]]}>
        <MemoryRouter initialEntries={[path]}>{component}<Position /></MemoryRouter>
    </Provider>
);
const makeGraphics = () => {
    const rom = new Uint8Array(0x40010);
    rom.set([0x4e, 0x45, 0x53, 0x1a, 8, 16, 0x12, 0]);
    return extractGraphics(rom);
};
const overworld = {
    worldNumber: 0,
    spriteMap: [{ type: 2, length: 0 }, { type: 5, length: 1 }],
    locations: { P2: { x: 0, y: 30, mapSet: 3, continent: 0, mapNumber: 7 } }
};
const level = {
    mapSetNumber: 0,
    header: { widthOfLevelInScreens: 0, noCeiling: 1, initialFloorPosition: 0, groundTiles: 0, backgroundPalette: 0, spritePalette: 0 },
    levelElements: [],
    exits: {
        leftExit: { mapNumber: 63, xCoord: 0 },
        rightExit: { mapNumber: 5, xCoord: 0 },
        upExit: { mapNumber: 0, xCoord: 0 },
        downExit: { mapNumber: 63, xCoord: 0 }
    }
};

test("keeps terrain generation previews functional without a ROM", () => {
    const { container } = renderMap(<MapDisplay maps={[]} overworld={overworld} />);
    expect(screen.getByLabelText("ROM graphics")).toBeDisabled();
    expect(container.querySelectorAll(".map-square")).toHaveLength(3);
    expect(container.querySelector(".rom-tiles")).toBeNull();
    expect(screen.getByText(/no ROM loaded/i)).toBeInTheDocument();
});

test("toggles real-ROM artwork without removing location navigation or inspection", () => {
    const { container } = renderMap(<MapDisplay maps={[]} overworld={overworld} />, { graphics: makeGraphics() });
    const location = screen.getByRole("button", { name: "P2 (0, 30)" });
    expect(container.querySelector(".rom-tiles")).toBeInTheDocument();
    fireEvent.focus(location);
    expect(screen.getByRole("status")).toHaveTextContent("P2");
    fireEvent.click(screen.getByLabelText("ROM graphics"));
    expect(container.querySelector(".rom-tiles")).toBeNull();
    expect(location).toHaveTextContent("P");
    fireEvent.click(location);
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/maps/5/7?palace=P2");
});

test("crops a short room using the logical 64-column stride and retains enemy markers and exits", () => {
    const { container } = renderMap(<MapSideViewDisplay level={level} steps={-1}
        enemyData={{ enemies: [{ x: 2, y: 0, name: "Bot" }] }} />, { graphics: makeGraphics() }, "/maps/0/0?palace=P2");
    expect(container.querySelectorAll(".side-view-block")).toHaveLength(16 * 13);
    expect(container.querySelectorAll(".enemy-marker")).toHaveLength(1);
    expect(container.querySelector(".enemy-marker")).toHaveAttribute("title", "Empty (2, 1) / Bot");
    expect(screen.getByRole("button", { name: "Left" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Up" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("ROM graphics"));
    expect(container.querySelector(".side-view.rom-tiles")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Right" }));
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/maps/0/5?palace=P2");
});

test("updates palace appearance without dropping the room path", () => {
    renderMap(<MapSideViewDisplay level={{ ...level, mapSetNumber: 6 }} steps={-1} />,
        { graphics: makeGraphics() }, "/maps/6/8?palace=P4");
    expect(screen.getByLabelText("Palace appearance")).toHaveValue("P4");
    fireEvent.change(screen.getByLabelText("Palace appearance"), { target: { value: "P6" } });
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/maps/6/8?palace=P6");
});

const gpDropRoom = {
    ...level, mapSetNumber: 7,
    header: { ...level.header, widthOfLevelInScreens: 3 },
    exits: {
        leftExit: { mapNumber: 44, xCoord: 3 },
        downExit: { mapNumber: 0, xCoord: 0 },
        upExit: { mapNumber: 48, xCoord: 2 },
        rightExit: { mapNumber: 46, xCoord: 0 }
    },
    levelElements: [
        { yPosition: 14, advanceCursor: 2, objectNumber: 0 },
        { yPosition: 11, advanceCursor: 4, objectNumber: 0xb1 }
    ]
};

test("follows GP screen-three floor drops downward even while stepping before the hole", () => {
    renderMap(<MapSideViewDisplay level={gpDropRoom} steps={0} />, null, "/maps/7/45?palace=P1");
    const down = screen.getByRole("button", { name: "Down" });
    expect(down).toBeEnabled();
    expect(down.title).toContain("screen 3 to room 48");
    expect(screen.getByRole("button", { name: "Up" })).toBeDisabled();
    fireEvent.click(down);
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/maps/7/48?palace=P1");
});

test("offers separate screen-labeled destinations for multiple floor drops", () => {
    renderMap(<MapSideViewDisplay level={{ ...gpDropRoom, levelElements: [
        ...gpDropRoom.levelElements,
        { yPosition: 14, advanceCursor: 3, objectNumber: 0 },
        { yPosition: 11, advanceCursor: 2, objectNumber: 0xb1 }
    ] }} steps={-1} />, null, "/maps/7/45");
    expect(screen.getByRole("button", { name: "Down (fall, screen 3)" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Down (fall, screen 4)" }));
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/maps/7/46");
});

test("keeps elevator exits separate when a room also contains a floor drop", () => {
    renderMap(<MapSideViewDisplay level={{
        ...gpDropRoom,
        exits: { ...gpDropRoom.exits, downExit: { mapNumber: 9, xCoord: 1 } },
        levelElements: [...gpDropRoom.levelElements,
            { yPosition: 15, advanceCursor: 2, objectNumber: 0x50 }]
    }} steps={-1} />, null, "/maps/7/45");
    expect(screen.getByRole("button", { name: "Up" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Down (fall, screen 3)" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Down", exact: true }));
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/maps/7/9");
});

test("overlays locked doors without replacing their underlying background tiles", () => {
    const palaceLevel = { ...level, mapSetNumber: 5,
        header: { ...level.header, objectSet: 0 },
        levelElements: [{ yPosition: 2, advanceCursor: 1, objectNumber: 5 }]
    };
    const { container } = renderMap(<MapSideViewDisplay level={palaceLevel} steps={-1} />,
        { graphics: makeGraphics() });
    expect(container.querySelector(".entity-art")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Locked door at \(16, 128\)/i })).toBeInTheDocument();
    expect(container.querySelector(".diagnostic-marker")).toBeNull();
    fireEvent.click(screen.getByLabelText("Enemies and items"));
    expect(container.querySelector(".entity-art")).toBeNull();
    expect(container.querySelector(".entity-overlay")).toBeNull();
});

test("keeps overlapping enemies individually inspectable and identifies invisible entities", () => {
    const { container } = renderMap(<MapSideViewDisplay level={level} steps={-1}
        enemyData={{ enemies: [{ x: 2, y: 0, enemyNumber: 11, name: "Bubble generator" },
            { x: 2, y: 0, enemyNumber: 12, name: "Rock generator" }] }} />, { graphics: makeGraphics() });
    expect(screen.getAllByRole("img")).toHaveLength(2);
    expect(screen.getByText(/Bubble generator: Invisible generator/)).toBeInTheDocument();
    expect(screen.getByText(/Rock generator: Invisible generator/)).toBeInTheDocument();
    expect(container.querySelector(".enemy-marker").title).toContain("Bubble generator, Rock generator");
    fireEvent.click(screen.getByLabelText("ROM graphics"));
    expect(container.querySelector(".entity-art")).toBeNull();
    expect(screen.getAllByRole("img")).toHaveLength(2);
});
