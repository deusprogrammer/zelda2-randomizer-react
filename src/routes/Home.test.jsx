import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import FileSaver from "file-saver";
import Home from "./Home";
import { cleanRomAtom, romAtom } from "../atoms/rom.atom";
import { generateEnemyTestRom } from "../lib/rando/EnemyTestRom";
import { toast } from "react-toastify";
import { DEFAULT_FLAGS, formatSeedAndFlags, parseSeedAndFlags } from "../lib/rando/Flags";

jest.mock("react-markdown", () => ({children}) => <div>{children}</div>);
jest.mock("../lib/rando/EnemyTestRom", () => ({
    generateEnemyTestRom: jest.fn(),
    TEST_REGIONS: ["West Hyrule", "Death Mountain", "East Hyrule", "Maze Island"]
}));
jest.mock("../lib/Z2Parser", () => ({parse: bytes => ({rawBytes: bytes, isExtendedRom: true})}));
jest.mock("file-saver", () => ({saveAs: jest.fn()}));
jest.mock("react-toastify", () => ({
    toast: {error: jest.fn(), promise: jest.fn(promise => promise.catch(() => {}))}
}));

const original = new Uint8Array([1, 2, 3]);
const renderHome = () => render(<Provider initialValues={[
    [cleanRomAtom, original],
    [romAtom, {rawBytes: original, isExtendedRom: false}]
]}><MemoryRouter><Home /></MemoryRouter></Provider>);

beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    window.scrollTo = jest.fn();
    localStorage.clear();
    generateEnemyTestRom.mockReturnValue({
        rom: new Uint8Array([4, 5, 6]),
        entrances: [{locationKey: "NORTH_CASTLE", continent: 0, x: 23, y: 52}]
    });
});
afterEach(() => jest.useRealTimers());

test("generates test hubs from the clean input, shows the guide and downloads the generated seed's filename", async () => {
    renderHome();
    fireEvent.change(screen.getByLabelText("ROM mode"), {target: {value: "ENEMY_TEST"}});
    expect(screen.getByLabelText("Overworld")).toBeDisabled();
    expect(screen.getByLabelText("Monsters")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Adventure seed"), {target: {value: "1234"}});
    fireEvent.click(screen.getByRole("button", {name: "Generate Enemy Test ROM"}));
    expect(screen.getByRole("button", {name: "Generating ROM..."})).toBeDisabled();
    await act(async () => jest.advanceTimersByTime(500));
    expect(generateEnemyTestRom).toHaveBeenCalledWith(original, 1234);
    expect(screen.getByRole("heading", {name: "Enemy test ROM ready"})).toBeInTheDocument();
    expect(screen.getByText("Extended")).toBeInTheDocument();
    expect(screen.queryByText(/ROM is Completable/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Adventure seed"), {target: {value: "5678"}});
    fireEvent.click(screen.getByRole("button", {name: "Download Current ROM"}));
    expect(FileSaver.saveAs.mock.calls[0][0].name).toBe("Z2RA-enemy-test-1234.nes");
    fireEvent.click(screen.getByRole("button", {name: "Generate Enemy Test ROM"}));
    await act(async () => jest.advanceTimersByTime(500));
    expect(generateEnemyTestRom).toHaveBeenLastCalledWith(original, 5678);
    fireEvent.change(screen.getByLabelText("ROM mode"), {target: {value: "ADVENTURE"}});
    expect(screen.getByLabelText("Overworld")).not.toBeDisabled();
    expect(screen.getByLabelText("Monsters")).toHaveValue("VANILLA");
});

test("rejects invalid seeds before generating a ROM", () => {
    renderHome();
    fireEvent.change(screen.getByLabelText("Adventure seed"), {target: {value: "-1"}});
    fireEvent.click(screen.getByRole("button", {name: "Randomize ROM"}));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("integer seed"));
    expect(generateEnemyTestRom).not.toHaveBeenCalled();
});

test("shuffled connections enable generated maps and incompatible options restore vanilla connections", () => {
    renderHome();
    const connections = screen.getByLabelText("Continent connections");
    fireEvent.change(connections, {target: {value: "SHUFFLED"}});
    expect(screen.getByLabelText("Overworld")).toHaveValue("RANDOMIZED");
    expect(screen.queryByLabelText("Death Mountain & Maze Island")).not.toBeInTheDocument();
    expect(connections).toHaveValue("SHUFFLED");
    fireEvent.change(screen.getByLabelText("World style"), {target: {value: "LEGACY_CELLULAR"}});
    expect(connections).toHaveValue("VANILLA");
    fireEvent.change(connections, {target: {value: "SHUFFLED"}});
    expect(screen.getByLabelText("World style")).toHaveValue("CONTINENT");
    fireEvent.change(screen.getByLabelText("Overworld"), {target: {value: "VANILLA"}});
    expect(connections).toHaveValue("VANILLA");
    fireEvent.change(screen.getByLabelText("ROM mode"), {target: {value: "ENEMY_TEST"}});
    expect(connections).toBeDisabled();
    expect(connections).toHaveValue("TEST_LOOP");
});

test("ROM mode is first and related controls stay in named groups", () => {
    renderHome();
    fireEvent.change(screen.getByLabelText("Overworld"), {target: {value: "RANDOMIZED"}});
    expect(screen.getAllByRole("combobox")[0]).toHaveAccessibleName("ROM mode");
    const overworld = within(screen.getByRole("group", {name: "Overworld generation"}));
    expect(overworld.getAllByRole("combobox").map(select => select.id)).toEqual([
        "overworld-option", "overworld-style-option", "overworld-climate-option", "continent-connections-option",
    ]);
    const encounters = within(screen.getByRole("group", {name: "Spells & monsters"}));
    expect(encounters.getByLabelText("Town spells")).toBeInTheDocument();
    expect(encounters.getByLabelText("Monsters")).toBeInTheDocument();
    expect(screen.queryByLabelText("Palace logic")).not.toBeInTheDocument();
    expect(within(screen.getByRole("group", {name: "Palaces"})).getByLabelText("Palace rooms")).toBeInTheDocument();
});

test("shuffled rooms force shuffled keys, including pasted flags, and removed options use automatic values", () => {
    renderHome();
    const keys = screen.getByLabelText("Palace keys");
    fireEvent.change(keys, {target: {value: "VANILLA"}});
    fireEvent.change(screen.getByLabelText("Palace rooms"), {target: {value: "SHUFFLED"}});
    expect(keys).toHaveValue("SHUFFLED");
    expect(keys).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Palace rooms"), {target: {value: "VANILLA"}});
    expect(keys).not.toBeDisabled();
    fireEvent.change(keys, {target: {value: "VANILLA"}});
    expect(keys).toHaveValue("VANILLA");
    const input = screen.getByLabelText(/Share this value/);
    fireEvent.change(input, {target: {value: formatSeedAndFlags(1234, {
        ...DEFAULT_FLAGS, overworld: "RANDOMIZED", specialAreas: "VANILLA", palaceLogic: "META",
        palaceRooms: "SHUFFLED", palaceItems: "VANILLA",
    })}});
    fireEvent.blur(input);
    expect(keys).toHaveValue("SHUFFLED");
    expect(keys).toBeDisabled();
    expect(parseSeedAndFlags(input.value)).toMatchObject({seed: 1234, flags: {
        specialAreas: "GENERATED", palaceLogic: "DERIVED", palaceItems: "SHUFFLED",
    }});
});

test("incompatible pasted continent flags fail explicitly before ROM generation", () => {
    renderHome();
    fireEvent.change(screen.getByLabelText(/Share this value/), {
        target: {value: formatSeedAndFlags(1234, { ...DEFAULT_FLAGS, continentConnections: "SHUFFLED" })},
    });
    fireEvent.click(screen.getByRole("button", {name: "Randomize ROM"}));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("require generated maps"));
    expect(generateEnemyTestRom).not.toHaveBeenCalled();
});
