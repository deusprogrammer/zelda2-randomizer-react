import { act, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { Provider } from "jotai";
import App from "./App";
import { restoreVanillaRom } from "./lib/zelda2/Z2RomStorage";
import { getPalaceAnalysis } from "./lib/zelda2/Z2PalaceAnalysis";
import { toast } from "react-toastify";

jest.mock("./lib/zelda2/Z2RomStorage", () => ({ restoreVanillaRom: jest.fn() }));
jest.mock("./lib/zelda2/Z2PalaceAnalysis", () => ({
    ...jest.requireActual("./lib/zelda2/Z2PalaceAnalysis"), getPalaceAnalysis: jest.fn()
}));
jest.mock("./routes/Home", () => () => <div>Upload a ROM</div>);
jest.mock("./routes/Map", () => () => {
    const { useAtom } = require("jotai");
    const { cleanRomAtom, romAtom } = require("./atoms/rom.atom");
    const [rom] = useAtom(romAtom);
    const [clean] = useAtom(cleanRomAtom);
    return <div>{rom && clean === rom.rawBytes ? "Restored map and clean input" : "Missing ROM"}</div>;
});
jest.mock("./routes/TerrainGeneratorTest", () => () => null);
jest.mock("react-markdown", () => ({ children }) => <div>{children}</div>);
jest.mock("react-toastify", () => ({ ToastContainer: () => null, toast: { error: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    getPalaceAnalysis.mockReturnValue({
        roomsDone: () => 1, roomsTotal: 1, subscribe: () => () => {}, promise: Promise.resolve()
    });
    window.history.replaceState({}, "", "/");
});
afterEach(() => {
    window.history.replaceState({}, "", "/");
    jest.restoreAllMocks();
});

test("restores both ROM atoms before a deep-linked room mounts", async () => {
    window.history.replaceState({}, "", "/maps/0/0");
    restoreVanillaRom.mockReturnValue({ rawBytes: new Uint8Array([1, 2, 3]) });
    render(<Provider><App /></Provider>);
    expect(await screen.findByText("Restored map and clean input")).toBeInTheDocument();
    expect(screen.getByText(/Version 3.0.0-rc/)).toBeInTheDocument();
});

test("shows the loading screen and restores only once under StrictMode", async () => {
    let finishRestore, finishAnalysis, notify;
    let done = 0;
    const unsubscribe = jest.fn();
    const saved = { rawBytes: new Uint8Array([1, 2, 3]) };
    getPalaceAnalysis.mockReturnValue({
        roomsDone: () => done, roomsTotal: 3,
        subscribe: callback => { notify = callback; return unsubscribe; },
        promise: new Promise(resolve => { finishAnalysis = resolve; })
    });
    window.history.replaceState({}, "", "/maps/0/0");
    restoreVanillaRom.mockReturnValue(new Promise(resolve => { finishRestore = resolve; }));
    render(<StrictMode><Provider><App /></Provider></StrictMode>);
    expect(screen.getByRole("status")).toHaveTextContent("Checking for a saved ROM");
    expect(screen.queryByText("Restored map and clean input")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    await waitFor(() => expect(restoreVanillaRom).toHaveBeenCalledTimes(1));
    await act(async () => finishRestore(saved));
    expect(getPalaceAnalysis).toHaveBeenCalledWith(saved);
    expect(screen.getByRole("status")).toHaveTextContent("Analyzing palace rooms... 0/3");
    expect(screen.queryByText("Restored map and clean input")).not.toBeInTheDocument();
    act(() => { done = 2; notify(); });
    expect(screen.getByRole("status")).toHaveTextContent("Analyzing palace rooms... 2/3");
    await act(async () => finishAnalysis());
    expect(await screen.findByText("Restored map and clean input")).toBeInTheDocument();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Checking for a saved ROM", { exact: false })).not.toBeInTheDocument();
    expect(restoreVanillaRom).toHaveBeenCalledTimes(1);
});

test("reports palace analysis failures without discarding the restored ROM", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    restoreVanillaRom.mockResolvedValue({ rawBytes: new Uint8Array([1, 2, 3]) });
    getPalaceAnalysis.mockImplementation(() => { throw new Error("Analysis failed"); });
    window.history.replaceState({}, "", "/maps/0/0");
    render(<Provider><App /></Provider>);
    expect(await screen.findByText("Restored map and clean input")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("Unable to prepare palace analysis: Analysis failed");
});

test("reports corrupt or inaccessible storage and leaves file upload available", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    restoreVanillaRom.mockImplementation(() => { throw new Error("Corrupt saved ROM"); });
    render(<Provider><App /></Provider>);
    expect(await screen.findByText("Upload a ROM")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Please select your ROM again"));
    expect(log).toHaveBeenCalled();
});
