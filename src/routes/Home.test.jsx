import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import FileSaver from "file-saver";
import Home from "./Home";
import { cleanRomAtom, romAtom } from "../atoms/rom.atom";
import { generateEnemyTestRom } from "../lib/rando/EnemyTestRom";
import { toast } from "react-toastify";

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
