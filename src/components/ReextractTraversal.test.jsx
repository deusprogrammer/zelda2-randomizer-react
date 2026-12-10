import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReextractTraversal from "./ReextractTraversal";
import { clearTraversalCache } from "../lib/zelda2/Z2TraversalCache";
import { forgetPalaceAnalysis, getPalaceAnalysis } from "../lib/zelda2/Z2PalaceAnalysis";
import { forgetLocationAnalysis, getLocationAnalysis } from "../lib/zelda2/Z2LocationAnalysis";

jest.mock("../lib/zelda2/Z2TraversalCache", () => ({ clearTraversalCache: jest.fn() }));
jest.mock("../lib/zelda2/Z2PalaceAnalysis", () => ({ forgetPalaceAnalysis: jest.fn(), getPalaceAnalysis: jest.fn() }));
jest.mock("../lib/zelda2/Z2LocationAnalysis", () => ({ forgetLocationAnalysis: jest.fn(), getLocationAnalysis: jest.fn() }));
const romData = { rawBytes: new Uint8Array([1]) };
beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    clearTraversalCache.mockResolvedValue();
    getPalaceAnalysis.mockReturnValue({ promise: Promise.resolve() });
    getLocationAnalysis.mockReturnValue({ settled: () => Promise.resolve(), analyzeAll: jest.fn().mockResolvedValue() });
});

test("re-extract control is hidden outside ADMIN mode", () => {
    render(<ReextractTraversal romData={romData} onComplete={jest.fn()} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("ADMIN re-extraction clears both in-memory runs and persistent data and rebuilds both", async () => {
    localStorage.setItem("mode", "ADMIN");
    const done = jest.fn();
    render(<ReextractTraversal romData={romData} onComplete={done} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toBeDisabled();
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(clearTraversalCache).toHaveBeenCalledWith(romData.rawBytes);
    expect(forgetPalaceAnalysis).toHaveBeenCalledWith(romData.rawBytes);
    expect(forgetLocationAnalysis).toHaveBeenCalledWith(romData.rawBytes);
    expect(getLocationAnalysis(romData).analyzeAll).toHaveBeenCalled();
});

test("cache clearing failures are visible and do not claim a successful re-extraction", async () => {
    localStorage.setItem("mode", "ADMIN");
    clearTraversalCache.mockRejectedValue(new Error("Storage blocked"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {}), done = jest.fn();
    try {
        render(<ReextractTraversal romData={romData} onComplete={done} />);
        fireEvent.click(screen.getByRole("button"));
        expect(await screen.findByRole("alert")).toHaveTextContent("Storage blocked");
        expect(done).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
});
